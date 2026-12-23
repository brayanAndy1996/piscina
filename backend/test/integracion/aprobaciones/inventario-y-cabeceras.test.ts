// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PREFIJOS_SIN_HEAD } from '../../../src/modulos/caja/head-sin-ruta';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { grabarSentencias, pedirCrudo } from '../../utilidades/escenario-panel';
import {
  cuerpoComentario,
  insertarComentario,
  insertarPropuestaEvaluacion,
  rutaAnulacionDe,
  rutaAprobacionDe,
  RUTA_APROBACIONES,
  RUTA_BUSCAR,
  RUTA_COMENTARIOS_DEL_PANEL,
  rutaComentariosDelPersonal,
  RUTA_MIS_PROPUESTAS,
  rutaMisComentarios,
  rutaRechazoDe,
} from '../../utilidades/propuestas-041';
import { exigirRutas, permisoDeLaRuta, RUTAS_NUEVAS_041 } from '../../utilidades/propuestas-041-d';

// Criterio 30 de la 041a (crítico, D-14), la parte de las rutas nuevas (el inventario de escrituras del entrenador lo cambia `panel-entrenador/inventario-de-escrituras`): todas llevan `no-store` y `HEAD`
// responde 404 (`/aprobaciones` y `/mis-propuestas` en `PREFIJOS_SIN_HEAD`), sin leer las tablas del negocio.

const TABLAS =
  /\b(alumnos|matriculas|clases|horarios_con_clase|matricula_horarios|evaluaciones|solicitudes_cambio_nivel|propuestas_evaluacion|comentarios_alumno|fichas_medicas|apoderados)\b/i;

describe('cabeceras, HEAD e inventario de las rutas nuevas (criterio 30 de la 041a)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;
  let ids: { evaluacion: string; evaluacionB: string; comentario: string; comentarioB: string; confirmado: string };

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Hector', apellidos: 'CabecerasZq' });
    const deE1 = { academiaId: esc.e.A.id, alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id };
    ids = {
      evaluacion: await insertarPropuestaEvaluacion(deE1),
      evaluacionB: await insertarPropuestaEvaluacion({ ...deE1, entrenadorId: esc.E2.id }),
      comentario: await insertarComentario(deE1),
      comentarioB: await insertarComentario(deE1),
      confirmado: await insertarComentario({ ...deE1, estado: 'CONFIRMADA' }),
    };
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('las rutas nuevas del contrato están registradas, cada una con su permiso', () => {
    exigirRutas(ctx.app, RUTAS_NUEVAS_041);

    expect(RUTAS_NUEVAS_041.map(([metodo, ruta]) => [metodo, ruta, permisoDeLaRuta(ctx.app, metodo, ruta)])).toEqual(
      RUTAS_NUEVAS_041.map((fila) => [...fila]),
    );
  });

  it('/aprobaciones y /mis-propuestas están en PREFIJOS_SIN_HEAD', () => {
    expect(PREFIJOS_SIN_HEAD).toEqual(expect.arrayContaining(['/aprobaciones', '/mis-propuestas']));
  });

  it('las respuestas 200 y 201 de las rutas nuevas llevan Cache-Control: no-store', async () => {
    exigirRutas(ctx.app, RUTAS_NUEVAS_041);
    const enviar = (metodo: string, ruta: string, cookie: string, cuerpo?: unknown) =>
      pedirCrudo(ctx.app, metodo, ruta, { cookie, cuerpo });
    const casos: [string, () => ReturnType<typeof enviar>, number][] = [
      ['buscar', () => enviar('POST', RUTA_BUSCAR, sesiones.e1, { texto: 'Hector' }), 200],
      ['GET comentarios del entrenador', () => enviar('GET', rutaMisComentarios(alumno.alumnoId), sesiones.e1), 200],
      [
        'POST comentario (201)',
        () => enviar('POST', rutaMisComentarios(alumno.alumnoId), sesiones.e1, cuerpoComentario()),
        201,
      ],
      ['GET /api/mis-propuestas', () => enviar('GET', RUTA_MIS_PROPUESTAS, sesiones.e1), 200],
      ['GET /api/aprobaciones', () => enviar('GET', RUTA_APROBACIONES, sesiones.secretaria), 200],
      [
        'GET comentarios del personal',
        () => enviar('GET', rutaComentariosDelPersonal(alumno.alumnoId), sesiones.admin),
        200,
      ],
      ['GET comentarios del panel', () => enviar('GET', RUTA_COMENTARIOS_DEL_PANEL, alumno.cookie), 200],
      [
        'aprobar evaluación',
        () => enviar('POST', rutaAprobacionDe('evaluaciones', ids.evaluacion), sesiones.secretaria, {}),
        200,
      ],
      [
        'rechazar evaluación',
        () =>
          enviar('POST', rutaRechazoDe('evaluaciones', ids.evaluacionB), sesiones.secretaria, { motivo: 'Revisar' }),
        200,
      ],
      [
        'aprobar comentario',
        () => enviar('POST', rutaAprobacionDe('comentarios', ids.comentario), sesiones.secretaria, {}),
        200,
      ],
      [
        'rechazar comentario',
        () => enviar('POST', rutaRechazoDe('comentarios', ids.comentarioB), sesiones.secretaria, { motivo: 'Revisar' }),
        200,
      ],
      [
        'anular comentario',
        () => enviar('POST', rutaAnulacionDe(ids.confirmado), sesiones.secretaria, { motivo: 'Revisar' }),
        200,
      ],
    ];

    for (const [nombre, pedido, estado] of casos) {
      const respuesta = await pedido();

      expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 300)}`).toBe(estado);
      expect(respuesta.headers['cache-control'], nombre).toBe('no-store');
    }
  });

  it('HEAD sobre cualquier ruta nueva responde 404 sin cuerpo y sin leer las tablas del negocio', async () => {
    exigirRutas(ctx.app, RUTAS_NUEVAS_041);
    const rutas = [
      RUTA_APROBACIONES,
      `${RUTA_APROBACIONES}/`,
      '/api/APROBACIONES?tipo=NIVEL',
      rutaAprobacionDe('evaluaciones', ids.evaluacion),
      rutaRechazoDe('comentarios', ids.comentario),
      rutaAnulacionDe(ids.confirmado),
      RUTA_MIS_PROPUESTAS,
      '/api/Mis-Propuestas/',
      RUTA_BUSCAR,
      rutaMisComentarios(alumno.alumnoId),
      rutaComentariosDelPersonal(alumno.alumnoId),
      RUTA_COMENTARIOS_DEL_PANEL,
    ];

    for (const [nombre, cookie] of [
      ['secretaria', sesiones.secretaria],
      ['entrenador', sesiones.e1],
      ['alumno', alumno.cookie],
      ['sin sesión', undefined],
    ] as const) {
      for (const ruta of rutas) {
        const { resultado, sentencias } = await grabarSentencias(() => pedirCrudo(ctx.app, 'HEAD', ruta, { cookie }));

        if (cookie === undefined) {
          const delCarnet = await pedirCrudo(ctx.app, 'HEAD', '/api/mi-carnet');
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
  });
});
