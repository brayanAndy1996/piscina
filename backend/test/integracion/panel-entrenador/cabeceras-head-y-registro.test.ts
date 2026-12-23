// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  RUTA_MI_HORARIO,
  rutaFichaDelPersonal,
  rutaMiAlumno,
  rutaMiAsistencia,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { codigoDe, grabarSentencias, pedirCrudo } from '../../utilidades/escenario-panel';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';

// Criterio 18 de la 012 (prueba obligatoria, Ley 29733, criterio 43 de 002): las respuestas 200 de las rutas del entrenador y de la ficha de recepción llevan `Cache-Control: no-store`; `HEAD`
// sobre `/api/mi-horario` y `/api/mis-alumnos/…` responde 404 sin leer las tablas del negocio (los dos prefijos están en `PREFIJOS_SIN_HEAD`); con el registro técnico en `debug`, ninguna línea de
// estas peticiones lleva nombres, edades, textos de la ficha médica ni el cuerpo de la respuesta.

describe('cabeceras, HEAD y registro técnico del panel del entrenador (criterio 18)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'debug', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id],
      conApoderado: true,
      dni: '37123456',
      fechaNacimiento: '2013-08-17',
      nombres: 'Zoilo',
      apellidos: 'Registrado Unico',
    });
    await ejecutarComo(
      'propietario',
      `UPDATE fichas_medicas SET alergias = 'ALERGIA-DEL-REGISTRO-ZQ', enfermedades = 'ENFERMEDAD-DEL-REGISTRO-ZQ'
        WHERE academia_id = $1::uuid AND alumno_id = $2::uuid`,
      [esc.e.A.id, alumno.alumnoId],
      { academiaId: esc.e.A.id },
    );
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (ruta: string, metodo = 'GET', cookie: string | undefined = sesiones.e1) =>
    pedirCrudo(ctx.app, metodo, ruta, { cookie });

  it.each([
    ['GET /api/mi-horario', (): string => RUTA_MI_HORARIO, 'e1'],
    ['GET /api/mis-alumnos/{id}', (): string => rutaMiAlumno(alumno.alumnoId), 'e1'],
    ['GET /api/mis-alumnos/{id}/asistencias', (): string => rutaMiAsistencia(alumno.alumnoId), 'e1'],
    [
      'GET /api/mis-alumnos/{id}/asistencias?mes=2026-10',
      (): string => rutaMiAsistencia(alumno.alumnoId, '2026-10'),
      'e1',
    ],
    ['GET /api/alumnos/{id}/ficha (administrador)', (): string => rutaFichaDelPersonal(alumno.alumnoId), 'admin'],
    ['GET /api/alumnos/{id}/ficha (secretaria)', (): string => rutaFichaDelPersonal(alumno.alumnoId), 'secretaria'],
  ] as const)('%s: la respuesta 200 lleva Cache-Control: no-store', async (_nombre, ruta, rol) => {
    const respuesta = await pedir(ruta(), 'GET', sesiones[rol]);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(respuesta.headers['cache-control']).toBe('no-store');
  });

  it('HEAD sobre /api/mi-horario y /api/mis-alumnos/… responde 404 NO_ENCONTRADO sin cuerpo y sin leer las tablas del negocio, con la sesión del entrenador, con la del personal y sin sesión', async () => {
    const TABLAS =
      /\b(alumnos|matriculas|matricula_horarios|horarios_con_clase|asistencias|inasistencias|configuraciones|pagos|planes|clases|fichas_medicas|apoderados)\b/i;
    const rutas = [
      RUTA_MI_HORARIO,
      `${RUTA_MI_HORARIO}/`,
      rutaMiAlumno(alumno.alumnoId),
      rutaMiAsistencia(alumno.alumnoId),
      rutaMiAsistencia(alumno.alumnoId, '2026-11'),
      '/api/mis-alumnos',
      '/api/MI-HORARIO',
      '/api/MIS-ALUMNOS/x',
    ];

    for (const [nombre, cookie] of [
      ['entrenador', sesiones.e1],
      ['secretaria', sesiones.secretaria],
      ['sin sesión', undefined],
    ] as const) {
      for (const ruta of rutas) {
        const { resultado, sentencias } = await grabarSentencias(() => pedir(ruta, 'HEAD', cookie));

        if (cookie === undefined) {
          // Sin sesión responde lo mismo que otra ruta sin HEAD de la API, como `/api/mi-carnet`.
          const delCarnet = await pedir('/api/mi-carnet', 'HEAD', cookie);
          expect([resultado.status, resultado.texto], `${nombre} ${ruta}`).toEqual([delCarnet.status, delCarnet.texto]);
        } else {
          expect([resultado.status, resultado.texto], `${nombre} ${ruta}`).toEqual([404, '']);
        }
        expect(
          sentencias.filter((sentencia) => TABLAS.test(sentencia) && !/\b(usuarios|academias)\b/i.test(sentencia)),
          `${nombre} ${ruta}: HEAD no lee las tablas del negocio`,
        ).toEqual([]);
      }
    }
    // Un GET sigue funcionando después de los HEAD.
    expect((await pedir(RUTA_MI_HORARIO)).status).toBe(200);
  });

  it('con el registro técnico en debug, ninguna línea de estas peticiones lleva nombres, edades, textos de la ficha médica ni el cuerpo de la respuesta', async () => {
    lineas.length = 0;
    const respuestas = [
      await pedir(RUTA_MI_HORARIO),
      await pedir(rutaMiAlumno(alumno.alumnoId)),
      await pedir(rutaMiAsistencia(alumno.alumnoId)),
      await pedir(rutaMiAsistencia(alumno.alumnoId, '2026-10')),
      await pedir(rutaMiAsistencia(alumno.alumnoId, 'no-es-un-mes')),
      await pedir(rutaFichaDelPersonal(alumno.alumnoId), 'GET', sesiones.admin),
      await pedir(RUTA_MI_HORARIO, 'HEAD'),
      await pedir(RUTA_MI_HORARIO, 'POST'),
    ];

    expect(respuestas.map((respuesta) => respuesta.status)).toEqual([200, 200, 200, 200, 400, 200, 404, 404]);
    expect(lineas.length, 'el registro técnico en debug debe tener líneas de estas peticiones').toBeGreaterThan(0);
    const registro = lineas.join('\n');
    for (const secreto of [
      alumno.dni,
      'Zoilo',
      'Registrado Unico',
      'ALERGIA-DEL-REGISTRO-ZQ',
      'ENFERMEDAD-DEL-REGISTRO-ZQ',
      '"edad"',
      '"dni"',
      '"nombres"',
      '"apellidos"',
      '"avisoMedico"',
      '"fichaMedica"',
      '"alergias"',
      '"registros"',
      '"mesesDeAsistencia"',
      // El id del alumno sí viaja en la dirección que el registro anota (como en `/api/alumnos/{id}/carnet`): no es un dato de la ficha.
      alumno.matriculaId,
      alumno.token,
    ]) {
      expect(registro, `el registro no puede llevar «${secreto}»`).not.toContain(secreto);
    }
    for (const respuesta of respuestas.filter((uno) => uno.status === 200)) {
      expect(registro, 'el registro no lleva el cuerpo de la respuesta').not.toContain(respuesta.texto);
    }
    expect(codigoDe(respuestas[4] as { body: Record<string, unknown> | null })).toBe('SOLICITUD_INVALIDA');
  });
});
