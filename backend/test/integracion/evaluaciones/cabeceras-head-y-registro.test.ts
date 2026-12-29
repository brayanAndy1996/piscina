// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  crearEvaluacionSembrada,
  crearRecomendacionPendiente,
  cuerpoEvaluacion,
  cuerpoRechazo,
  cuerpoRecomendacion,
  RUTA_BANDEJA,
  RUTA_MI_PROGRESO,
  rutaAprobar,
  rutaEvaluacion,
  rutaEvaluaciones,
  rutaProgresoDelPersonal,
  rutaRechazar,
  rutaRecomendar,
} from '../../utilidades/escenario-evaluaciones';
import { codigoDe, grabarSentencias, pedirCrudo } from '../../utilidades/escenario-panel';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';

// Criterio 25 de la 013 (prueba obligatoria, Ley 29733, criterio 43 de 002): las respuestas 200 y 201 de las rutas nuevas llevan `Cache-Control: no-store`; `HEAD` sobre `/api/cambios-de-nivel` y lo que cuelga responde 404 sin leer las
// tablas del negocio (`/cambios-de-nivel` está en `PREFIJOS_SIN_HEAD`, igual que `/mis-alumnos`, `/alumnos` y `/mi-panel`); con el registro técnico en `debug`, ninguna línea lleva nombres, observaciones, motivos ni el cuerpo.

describe('cabeceras, HEAD y registro técnico de las evaluaciones y del cambio de nivel (criterio 25)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;
  let otro: AlumnoDeAsistencia;
  let solicitudId = '';

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'debug', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id],
      dni: '37123499',
      nombres: 'Zoilo',
      apellidos: 'RegistradoUnicoZq',
    });
    otro = await crearAlumnoDe012(esc, { claseIds: [esc.c1b.id], nombres: 'Olga', apellidos: 'OtraRegistradaZq' });
    await crearEvaluacionSembrada(
      esc.e.A.id,
      { alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id },
      { observaciones: 'OBSERVACION-DEL-REGISTRO-ZQ' },
    );
    solicitudId = await crearRecomendacionPendiente(
      esc.e.A.id,
      { alumnoId: otro.alumnoId, entrenadorId: esc.E1.id },
      { motivo: 'MOTIVO-DEL-REGISTRO-ZQ' },
    );
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (ruta: string, metodo = 'GET', cookie: string | undefined = sesiones.e1, cuerpo?: unknown) =>
    pedirCrudo(ctx.app, metodo, ruta, { cookie, cuerpo });

  it('las respuestas 200 y 201 de las ocho rutas llevan Cache-Control: no-store', async () => {
    const tercero = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
    const casos: [
      string,
      () => Promise<{ status: number; headers: Record<string, string | string[] | undefined> }>,
      number,
    ][] = [
      ['GET …/evaluaciones', () => pedir(rutaEvaluaciones(alumno.alumnoId)), 200],
      ['PUT …/evaluacion', () => pedir(rutaEvaluacion(alumno.alumnoId), 'PUT', sesiones.e1, cuerpoEvaluacion()), 200],
      [
        'POST …/recomendacion-nivel (201)',
        () => pedir(rutaRecomendar(tercero.alumnoId), 'POST', sesiones.e1, cuerpoRecomendacion()),
        201,
      ],
      [
        'POST …/recomendacion-nivel (200, repetida)',
        () => pedir(rutaRecomendar(tercero.alumnoId), 'POST', sesiones.e1, cuerpoRecomendacion()),
        200,
      ],
      ['GET /api/cambios-de-nivel', () => pedir(RUTA_BANDEJA, 'GET', sesiones.secretaria), 200],
      [
        'GET /api/alumnos/{id}/progreso',
        () => pedir(rutaProgresoDelPersonal(alumno.alumnoId), 'GET', sesiones.admin),
        200,
      ],
      ['GET /api/mi-panel/progreso', () => pedir(RUTA_MI_PROGRESO, 'GET', alumno.cookie), 200],
      ['POST …/aprobacion', () => pedir(rutaAprobar(solicitudId), 'POST', sesiones.secretaria, {}), 200],
    ];

    for (const [nombre, enviar, estado] of casos) {
      const respuesta = await enviar();

      expect(respuesta.status, nombre).toBe(estado);
      expect(respuesta.headers['cache-control'], nombre).toBe('no-store');
    }
  });

  it('POST …/rechazo también lleva Cache-Control: no-store', async () => {
    const respuesta = await pedir(rutaRechazar(solicitudId), 'POST', sesiones.secretaria, cuerpoRechazo());

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(respuesta.headers['cache-control']).toBe('no-store');
  });

  it('HEAD sobre /api/cambios-de-nivel y lo que cuelga responde 404 sin cuerpo y sin leer las tablas del negocio, con la sesión del personal, con la del entrenador y sin sesión', async () => {
    const TABLAS =
      /\b(alumnos|matriculas|matricula_horarios|horarios_con_clase|asistencias|inasistencias|configuraciones|pagos|planes|clases|evaluaciones|solicitudes_cambio_nivel|fichas_medicas|apoderados)\b/i;
    const rutas = [
      RUTA_BANDEJA,
      `${RUTA_BANDEJA}/`,
      rutaAprobar(solicitudId),
      rutaRechazar(solicitudId),
      '/api/CAMBIOS-DE-NIVEL',
      rutaEvaluaciones(alumno.alumnoId),
      rutaEvaluacion(alumno.alumnoId),
      rutaProgresoDelPersonal(alumno.alumnoId),
      RUTA_MI_PROGRESO,
    ];

    for (const [nombre, cookie] of [
      ['secretaria', sesiones.secretaria],
      ['entrenador', sesiones.e1],
      ['sin sesión', undefined],
    ] as const) {
      for (const ruta of rutas) {
        const { resultado, sentencias } = await grabarSentencias(() => pedir(ruta, 'HEAD', cookie));

        if (cookie === undefined) {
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
    expect((await pedir(RUTA_BANDEJA, 'GET', sesiones.secretaria)).status).toBe(200);
  });

  it('con el registro técnico en debug, ninguna línea lleva nombres, observaciones, motivos ni el cuerpo de las respuestas o de los pedidos', async () => {
    lineas.length = 0;
    const respuestas = [
      await pedir(rutaEvaluaciones(alumno.alumnoId)),
      await pedir(
        rutaEvaluacion(alumno.alumnoId),
        'PUT',
        sesiones.e1,
        cuerpoEvaluacion({ observaciones: 'OBSERVACION-ENVIADA-ZQ' }),
      ),
      await pedir(
        rutaRecomendar(alumno.alumnoId),
        'POST',
        sesiones.e1,
        cuerpoRecomendacion({ motivo: 'MOTIVO-ENVIADO-ZQ' }),
      ),
      await pedir(RUTA_BANDEJA, 'GET', sesiones.secretaria),
      await pedir(rutaProgresoDelPersonal(alumno.alumnoId), 'GET', sesiones.admin),
      await pedir(RUTA_MI_PROGRESO, 'GET', alumno.cookie),
      await pedir(
        rutaRechazar(solicitudId),
        'POST',
        sesiones.secretaria,
        cuerpoRechazo({ motivo: 'RECHAZO-ENVIADO-ZQ' }),
      ),
      await pedir(rutaEvaluacion(alumno.alumnoId), 'PUT', sesiones.e1, cuerpoEvaluacion({ crol: 'EXPERTO' })),
    ];

    expect(respuestas.map((respuesta) => respuesta.status)).toEqual([200, 200, 201, 200, 200, 200, 200, 400]);
    expect(lineas.length, 'el registro técnico en debug debe tener líneas de estas peticiones').toBeGreaterThan(0);
    const registro = lineas.join('\n');
    for (const secreto of [
      alumno.dni,
      'Zoilo',
      'RegistradoUnicoZq',
      'Olga',
      'OtraRegistradaZq',
      'OBSERVACION-DEL-REGISTRO-ZQ',
      'OBSERVACION-ENVIADA-ZQ',
      'MOTIVO-DEL-REGISTRO-ZQ',
      'MOTIVO-ENVIADO-ZQ',
      'RECHAZO-ENVIADO-ZQ',
      'EXPERTO',
      '"observaciones"',
      '"motivo"',
      '"nombres"',
      '"apellidos"',
      '"tiempo25m"',
      '"nivelPropuesto"',
      esc.E1.nombres,
      esc.E1.apellidos,
    ]) {
      expect(registro, `el registro no puede llevar «${secreto}»`).not.toContain(secreto);
    }
    for (const respuesta of respuestas.filter((uno) => uno.status === 200 || uno.status === 201)) {
      expect(registro, 'el registro no lleva el cuerpo de la respuesta').not.toContain(respuesta.texto);
    }
    expect(codigoDe(respuestas[7] as { body: Record<string, unknown> | null })).toBe('SOLICITUD_INVALIDA');
  });
});
