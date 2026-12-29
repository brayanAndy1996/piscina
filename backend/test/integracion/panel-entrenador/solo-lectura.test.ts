// spec: 012-panel-entrenador (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { insertarAuditoria, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  enLima,
  filaAsistenciaValida,
  insertarAsistencia,
  type AlumnoDeAsistencia,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  conLimiteCorto,
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  RUTA_MI_HORARIO,
  rutaFichaDelPersonal,
  rutaMiAlumno,
  rutaMiAsistencia,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { filaInasistenciaValida, insertarInasistencia } from '../../utilidades/escenario-faltas';
import { codigoDe, grabarSentencias, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { abrirRetenedor } from '../../utilidades/planes-clases';

// Criterio 8 (crítico, DR-5): después de llamar 20 veces a cada ruta del entrenador y a `GET /api/alumnos/{id}/ficha`, ninguna fila de `usuarios`, `alumnos`, `apoderados`, `fichas_medicas`, `clases`, `matriculas`, `matricula_clases`, `pagos`, `asistencias`, `inasistencias`, `movimientos_caja` ni `auditoria` cambia (comparación del contenido de cada tabla, como dueño), y no se registra
// auditoría. Cada lectura corre en una sola transacción de la academia `REPEATABLE READ` (DT-7), sin `FOR UPDATE`, `FOR SHARE` ni bloqueos consultivos. `POST`, `PUT`, `PATCH` y `DELETE` sobre `/api/mi-horario`, `/api/mis-alumnos/{id}`, `.../asistencias` y `/api/alumnos/{id}/ficha` responden 404 como una ruta inexistente.
// Lecturas estrictas elegidas: se comparan todas las tablas del negocio de A y de B (un superconjunto de las del criterio); «una sola transacción» es que las sentencias de las tablas de la lectura (`clases`, `alumnos`, `matriculas`, `matricula_clases`, `asistencias`, `inasistencias`, `fichas_medicas` y `apoderados`) llegan todas dentro de una misma transacción (la de la sesión, que lee `usuarios` y `academias`, es
// otra), que empieza con BEGIN, termina con COMMIT y declara `REPEATABLE READ` en alguna de sus sentencias (en `BEGIN ISOLATION LEVEL REPEATABLE READ` o en `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`); «sin bloqueos» se prueba de dos maneras: ninguna sentencia lleva `FOR UPDATE`, `FOR SHARE`, `FOR NO KEY UPDATE`, `FOR KEY SHARE`, `LOCK` ni `advisory`, y con las filas del alumno, de su matrícula y
// de su clase retenidas con `FOR UPDATE` las rutas responden sin esperar; la ficha de recepción se pide con el administrador y con la secretaria; «404 como una ruta inexistente» es el mismo estado, código y texto que un método sobre una dirección que no existe, con y sin cuerpo.

const AHORA = enLima('2026-11-15', '10:00:00.000');

describe('las rutas del entrenador y la ficha de recepción solo leen (criterio 8)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    alumno = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id],
      conApoderado: true,
      fechaNacimiento: '2013-08-17',
      nombres: 'Ana',
      apellidos: 'SoloLecturaZq',
    });
    const A = esc.e.A.id;
    const llegada = enLima('2026-11-02', '18:03');
    await insertarAsistencia(
      'propietario',
      A,
      filaAsistenciaValida(
        {
          alumnoId: alumno.alumnoId,
          matriculaId: alumno.matriculaId,
          claseId: esc.c1.id,
          usuarioId: esc.e.secretariaA.id,
        },
        { fecha: '2026-11-02', llegada_en: llegada, registrado_en: llegada },
      ),
    );
    await insertarInasistencia(
      'propietario',
      A,
      filaInasistenciaValida(
        { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaId, claseId: esc.c1.id },
        { fecha: '2026-11-09', registrada_en: enLima('2026-11-09', '19:05') },
      ),
    );
    await insertarAuditoria(A, 'ACCION_PREVIA_A');
    sesiones = sesionesDe012(ctx, esc, AHORA);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
  const pedir = (ruta: string, cookie: string, metodo = 'GET') => pedirCrudo(ctx.app, metodo, ruta, { cookie });

  /** Las rutas de lectura con la cookie que las pide. */
  const CASOS: [string, () => string, () => string][] = [
    ['GET /api/mi-horario', () => RUTA_MI_HORARIO, () => sesiones.e1],
    ['GET /api/mis-alumnos/{id}', () => rutaMiAlumno(alumno.alumnoId), () => sesiones.e1],
    ['GET /api/mis-alumnos/{id}/asistencias', () => rutaMiAsistencia(alumno.alumnoId), () => sesiones.e1],
    [
      'GET /api/mis-alumnos/{id}/asistencias?mes=2026-11',
      () => rutaMiAsistencia(alumno.alumnoId, '2026-11'),
      () => sesiones.e1,
    ],
    [
      'GET /api/mis-alumnos/{id}/asistencias?mes=2026-10',
      () => rutaMiAsistencia(alumno.alumnoId, '2026-10'),
      () => sesiones.e1,
    ],
    ['GET /api/alumnos/{id}/ficha (administrador)', () => rutaFichaDelPersonal(alumno.alumnoId), () => sesiones.admin],
    [
      'GET /api/alumnos/{id}/ficha (secretaria)',
      () => rutaFichaDelPersonal(alumno.alumnoId),
      () => sesiones.secretaria,
    ],
  ];

  describe('20 lecturas de cada ruta no cambian ninguna tabla ni dejan auditoría', () => {
    it.each(CASOS)('%s', async (_nombre, ruta, cookie) => {
      const antes = await instantanea();
      const auditoriaAntes = await leerAuditoriaDeAcademia(A());

      for (let vez = 0; vez < 20; vez += 1) {
        const respuesta = await pedir(ruta(), cookie());
        expect(respuesta.status, `vez ${vez + 1}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
      }

      expect(await instantanea()).toEqual(antes);
      expect(await leerAuditoriaDeAcademia(A())).toEqual(auditoriaAntes);
      expect(await leerAuditoriaDeAcademia(esc.e.B.id)).toEqual([]);
    });
  });

  describe('una sola transacción de la academia REPEATABLE READ, sin bloqueos', () => {
    const TABLAS_DE_LA_LECTURA =
      /\b(clases|alumnos|matriculas|matricula_horarios|horarios_con_clase|asistencias|inasistencias|fichas_medicas|apoderados)\b/i;
    const BLOQUEOS = /\bfor\s+(update|share|no\s+key\s+update|key\s+share)\b|\block\s+table\b|advisory/i;
    const ESCRITURAS = /^(insert|update|delete|truncate|merge|alter|drop|create)\b/i;

    it.each(CASOS)(
      '%s: las lecturas llegan todas en una misma transacción REPEATABLE READ, sin FOR UPDATE, FOR SHARE ni bloqueos consultivos y sin escribir',
      async (nombre, ruta, cookie) => {
        await pedir(ruta(), cookie());

        const { resultado, sentencias, transacciones } = await grabarSentencias(() => pedir(ruta(), cookie()));

        expect(resultado.status, resultado.texto.slice(0, 200)).toBe(200);
        const conTablasDeLaLectura = transacciones.filter((transaccion) =>
          transaccion.some((sentencia) => TABLAS_DE_LA_LECTURA.test(sentencia)),
        );
        expect(conTablasDeLaLectura, 'las lecturas ocurren en una sola transacción').toHaveLength(1);
        const unica = conTablasDeLaLectura[0] as string[];
        expect(unica[0], 'la transacción empieza con BEGIN').toMatch(/^begin\b/i);
        expect(unica.at(-1), 'y termina con COMMIT').toMatch(/^commit\b/i);
        expect(
          unica.some((sentencia) => /isolation\s+level\s+repeatable\s+read/i.test(sentencia)),
          `la transacción declara REPEATABLE READ: ${unica.slice(0, 3).join(' | ')}`,
        ).toBe(true);
        // Las rutas del entrenador deciden con las matrículas; la ficha de recepción (criterio 21) solo lee `alumnos`, `fichas_medicas` y `apoderados`.
        const esFichaDeRecepcion = nombre.startsWith('GET /api/alumnos/');
        const tablaEsperada = esFichaDeRecepcion ? /\balumnos\b/i : /\bmatriculas\b/i;
        expect(
          unica.some((sentencia) => tablaEsperada.test(sentencia)),
          esFichaDeRecepcion ? 'lee los alumnos en esa transacción' : 'lee las matrículas en esa transacción',
        ).toBe(true);
        expect(
          sentencias.filter((sentencia) => BLOQUEOS.test(sentencia)),
          'sin bloqueos',
        ).toEqual([]);
        expect(
          sentencias.filter((sentencia) => ESCRITURAS.test(sentencia)),
          'sin escrituras',
        ).toEqual([]);
      },
    );

    it('con la fila del alumno, la de sus matrículas y la de su clase retenidas con FOR UPDATE, las rutas del entrenador y la ficha de recepción responden sin esperar', async () => {
      const retenedor = await abrirRetenedor(A());
      try {
        await retenedor.consultar('SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
          A(),
          alumno.alumnoId,
        ]);
        await retenedor.consultar(
          'SELECT id FROM matriculas WHERE academia_id = $1::uuid AND alumno_id = $2::uuid ORDER BY id FOR UPDATE',
          [A(), alumno.alumnoId],
        );
        await retenedor.consultar('SELECT id FROM clases WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
          A(),
          esc.c1.id,
        ]);

        const respuestas = await conLimiteCorto(Promise.all(CASOS.map(([, ruta, cookie]) => pedir(ruta(), cookie()))));

        for (const respuesta of respuestas) expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
        expect(await retenedor.sesionesEsperando(), 'ninguna lectura espera una fila').toBe(0);
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    });
  });

  describe('POST, PUT, PATCH y DELETE sobre las rutas responden 404 como una ruta inexistente', () => {
    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('%s', async (metodo) => {
      const antes = await instantanea();
      for (const [cookie, rutas] of [
        [
          sesiones.e1,
          [
            RUTA_MI_HORARIO,
            rutaMiAlumno(alumno.alumnoId),
            rutaMiAsistencia(alumno.alumnoId),
            rutaMiAsistencia(alumno.alumnoId, '2026-11'),
          ],
        ],
        [sesiones.admin, [rutaFichaDelPersonal(alumno.alumnoId)]],
        [sesiones.secretaria, [rutaFichaDelPersonal(alumno.alumnoId)]],
      ] as const) {
        const inexistente = await pedir('/api/ruta-que-no-existe-012', cookie, metodo);

        for (const ruta of rutas) {
          const sinCuerpo = await pedir(ruta, cookie, metodo);
          const conCuerpo = await pedirCrudo(ctx.app, metodo, ruta, { cookie, cuerpo: {} });

          for (const respuesta of [sinCuerpo, conCuerpo]) {
            expect(
              [respuesta.status, codigoDe(respuesta)],
              `${metodo} ${ruta}: ${respuesta.texto.slice(0, 200)}`,
            ).toEqual([404, 'NO_ENCONTRADO']);
            expect(respuesta.texto, `${metodo} ${ruta}`).toBe(inexistente.texto);
          }
        }
      }

      expect(await instantanea()).toEqual(antes);
    });
  });
});
