// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type FilaAuditoria, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { pedirCrudo } from '../../utilidades/escenario-panel';
import {
  insertarComentario,
  insertarPropuestaEvaluacion,
  rutaAnulacionDe,
  rutaAprobacionDe,
  rutaRechazoDe,
} from '../../utilidades/propuestas-041';

// Criterio 25 de la 041a (crítico, RN-22, RNF-06): confirmar, rechazar y anular escriben una entrada (`EVALUACION_CONFIRMADA`, `EVALUACION_RECHAZADA`, `COMENTARIO_CONFIRMADO`, `COMENTARIO_RECHAZADO`,
// `COMENTARIO_ANULADO`) con el actor, la IP, los ids del alumno y del entrenador, el estado antes y después y el motivo. Sin el texto del comentario ni la evaluación, que pueden hablar de salud. Un 4xx no
// audita. El nivel conserva las suyas (lo prueban las pruebas de la 013).
// Lecturas elegidas: los ids del alumno y del entrenador pueden ir en `entidad_id`, `datos_antes` o `datos_despues`; el estado va como `estado` en `datos_antes` y `datos_despues` (como `CAMBIO_NIVEL_RECHAZADO`); el
// motivo, en la columna `motivo`.

const TEXTO = 'ElComentarioHablaDeSuAsmaZq';
const OBSERVACIONES = 'LasObservacionesHablanDeSuAsmaZq';
const MOTIVO = 'MotivoEscritoPorRecepcionZq';
const DATOS_QUE_NO_VAN = [
  TEXTO,
  OBSERVACIONES,
  'observaciones',
  'texto',
  'crol',
  'espalda',
  'resistencia',
  'tiempo',
  '1737',
  'AVANZADO',
  'INTERMEDIO',
];

describe('la auditoría de las resoluciones (criterio 25 de la 041a)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c2.id], nombres: 'Aurora', apellidos: 'AuditadaZq' });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const deE1 = () => ({ academiaId: A(), alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id });
  const propuesta = () =>
    insertarPropuestaEvaluacion({
      ...deE1(),
      campos: {
        nivel_crol: 'INTERMEDIO',
        nivel_espalda: 'AVANZADO',
        tiempo_25m_cs: 1737,
        observaciones: OBSERVACIONES,
      },
    });
  const resolver = (ruta: string, cuerpo: unknown, cookie: string) =>
    pedirCrudo(ctx.app, 'POST', ruta, { cookie, cuerpo });
  const entradas = async (accion: string) => leerAuditoriaDeAcademia(A(), accion);

  interface Caso {
    nombre: string;
    accion: string;
    antes: string;
    despues: string;
    motivo: string | null;
    preparar: () => Promise<string>;
    ruta: (id: string) => string;
    cuerpo: unknown;
  }
  const CASOS: Caso[] = [
    {
      nombre: 'confirmar una evaluación',
      accion: 'EVALUACION_CONFIRMADA',
      antes: 'PENDIENTE',
      despues: 'CONFIRMADA',
      motivo: null,
      preparar: propuesta,
      ruta: (id) => rutaAprobacionDe('evaluaciones', id),
      cuerpo: {},
    },
    {
      nombre: 'rechazar una evaluación',
      accion: 'EVALUACION_RECHAZADA',
      antes: 'PENDIENTE',
      despues: 'RECHAZADA',
      motivo: MOTIVO,
      preparar: propuesta,
      ruta: (id) => rutaRechazoDe('evaluaciones', id),
      cuerpo: { motivo: MOTIVO },
    },
    {
      nombre: 'confirmar un comentario',
      accion: 'COMENTARIO_CONFIRMADO',
      antes: 'PENDIENTE',
      despues: 'CONFIRMADA',
      motivo: null,
      preparar: () => insertarComentario({ ...deE1(), texto: TEXTO }),
      ruta: (id) => rutaAprobacionDe('comentarios', id),
      cuerpo: {},
    },
    {
      nombre: 'rechazar un comentario',
      accion: 'COMENTARIO_RECHAZADO',
      antes: 'PENDIENTE',
      despues: 'RECHAZADA',
      motivo: MOTIVO,
      preparar: () => insertarComentario({ ...deE1(), texto: TEXTO }),
      ruta: (id) => rutaRechazoDe('comentarios', id),
      cuerpo: { motivo: MOTIVO },
    },
    {
      nombre: 'anular un comentario',
      accion: 'COMENTARIO_ANULADO',
      antes: 'CONFIRMADA',
      despues: 'ANULADA',
      motivo: MOTIVO,
      preparar: () => insertarComentario({ ...deE1(), texto: TEXTO, estado: 'CONFIRMADA' }),
      ruta: rutaAnulacionDe,
      cuerpo: { motivo: MOTIVO },
    },
  ];

  it.each(CASOS)(
    '$nombre escribe una sola entrada $accion con actor, IP, ids, estado antes y después y motivo, sin el texto ni la evaluación',
    async (caso) => {
      const id = await caso.preparar();
      const antes = await leerAuditoriaDeAcademia(A());

      const respuesta = await resolver(caso.ruta(id), caso.cuerpo, sesiones.admin);

      expect([respuesta.status, respuesta.body], respuesta.texto.slice(0, 300)).toEqual([
        200,
        { id, estado: caso.despues },
      ]);
      const nuevas = (await leerAuditoriaDeAcademia(A())).filter((fila) => !antes.some((una) => una.id === fila.id));
      expect(
        nuevas.map((fila) => fila.accion),
        'una sola entrada',
      ).toEqual([caso.accion]);
      const [fila] = nuevas as [FilaAuditoria];
      expect(fila).toMatchObject({ actor_tipo: 'USUARIO', actor_id: esc.e.adminA.id });
      expect(fila.ip).toMatch(/^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/);
      expect(fila.datos_antes).toMatchObject({ estado: caso.antes });
      expect(fila.datos_despues).toMatchObject({ estado: caso.despues });
      expect(fila.motivo).toBe(caso.motivo);
      const completa = JSON.stringify(fila);
      expect(completa, 'el id del alumno').toContain(alumno.alumnoId);
      expect(completa, 'el id del entrenador').toContain(esc.E1.id);
      const datos = JSON.stringify([fila.datos_antes, fila.datos_despues]);
      for (const prohibido of DATOS_QUE_NO_VAN) {
        expect(datos, `la auditoría no lleva «${prohibido}»`).not.toContain(prohibido);
      }
      expect(completa).not.toContain(TEXTO);
      expect(completa).not.toContain(OBSERVACIONES);
      expect(completa).not.toContain(alumno.dni);
    },
  );

  it('el actor es quien resuelve: la secretaria queda como actor de la suya', async () => {
    const id = await propuesta();

    await resolver(rutaAprobacionDe('evaluaciones', id), {}, sesiones.secretaria);

    expect((await entradas('EVALUACION_CONFIRMADA')).map((fila) => fila.actor_id)).toEqual([esc.e.secretariaA.id]);
  });

  it('lo que responde 4xx no audita: ya resuelta, alumno inactivo, cuerpo inválido, id de otro tipo, sin permiso y sin sesión', async () => {
    const resuelta = await insertarComentario({ ...deE1(), estado: 'CONFIRMADA' });
    const pendiente = await propuesta();
    const antes = await leerAuditoriaDeAcademia(A());

    const respuestas = [
      await resolver(rutaAprobacionDe('comentarios', resuelta), {}, sesiones.admin),
      await resolver(rutaRechazoDe('evaluaciones', pendiente), {}, sesiones.admin),
      await resolver(rutaAprobacionDe('comentarios', pendiente), {}, sesiones.admin),
      await resolver(rutaAnulacionDe(resuelta), {}, sesiones.admin),
      await resolver(rutaAprobacionDe('evaluaciones', pendiente), {}, sesiones.e1),
      await resolver(rutaAprobacionDe('evaluaciones', pendiente), {}, 'aq_sesion=no'),
    ];

    expect(respuestas.map((respuesta) => respuesta.status)).toEqual([409, 400, 404, 400, 403, 401]);
    expect(await leerAuditoriaDeAcademia(A())).toEqual(antes);
  });
});
