// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  crearRecomendacionPendiente,
  cuerpoEvaluacion,
  evaluacionesDe,
  rutaAprobar,
  rutaRechazar,
  solicitudesDe,
} from '../../utilidades/escenario-evaluaciones';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { sinErroresDelServidor } from '../../utilidades/escenario-renovacion';
import { conRetencion } from '../../utilidades/inscripciones';
import { lineasJson } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import {
  cuerpoMotivo,
  enviarEvaluacion,
  insertarComentario,
  insertarPropuestaEvaluacion,
  leerComentarios,
  leerPropuestas,
  rutaAnulacionDe,
  rutaAprobacionDe,
  rutaRechazoDe,
} from '../../utilidades/propuestas-041';
import { exigirRutas, retenerFila, RUTAS_NUEVAS_041 } from '../../utilidades/propuestas-041-d';
import { crearUsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 23 de la 041a (crítico, RNF-06): toda resolución que llega a algo no `PENDIENTE` es 409 `SOLICITUD_YA_RESUELTA` con `detalles.estado`, sin escribir ni auditar; dos a la vez, exactamente una
// gana con una sola auditoría; un id que no es UUID, no existe, es de B o es de otro tipo, 404; con el alumno `INACTIVO`, aprobar es 409 `ALUMNO_INACTIVO` y rechazar se puede; 10 rondas de
// resolución, reemplazo y cambio de horario simultáneos sin 500 ni `40P01`. Las carreras deterministas retienen la fila que toda resolución tiene que escribir, así las dos quedan esperando.

const ACCIONES_DE_LA_041 = [
  'EVALUACION_CONFIRMADA',
  'EVALUACION_RECHAZADA',
  'COMENTARIO_CONFIRMADO',
  'COMENTARIO_RECHAZADO',
  'COMENTARIO_ANULADO',
];
const INTERBLOQUEO = /40P01|deadlock|interbloqueo/i;

type Respuesta = Awaited<ReturnType<typeof pedirCrudo>>;

describe('cada propuesta se resuelve una sola vez (criterio 23 de la 041a)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id],
      plan: esc.planUno,
      clasesTotales: 4,
      nombres: 'Rosa',
      apellidos: 'UnaVezZq',
    });
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const deE1 = () => ({ academiaId: A(), alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id });
  const resolver = (ruta: string, cuerpo: unknown, cookie: string = sesiones.secretaria) =>
    pedirCrudo(ctx.app, 'POST', ruta, { cookie, cuerpo });
  const auditoria = async () =>
    (await leerAuditoriaDeAcademia(A())).filter((fila) => ACCIONES_DE_LA_041.includes(fila.accion));
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
  const estadoDe = (respuesta: Respuesta) => (respuesta.body?.['detalles'] as { estado?: string } | undefined)?.estado;
  const erroresDelRegistro = () =>
    lineasJson(lineas).filter((registro) => typeof registro['level'] === 'number' && registro['level'] >= 50);

  function esperarYaResuelta(respuesta: Respuesta, estado: string, contexto = ''): void {
    expect([respuesta.status, codigoDe(respuesta)], `${contexto} ${respuesta.texto.slice(0, 300)}`).toEqual([
      409,
      'SOLICITUD_YA_RESUELTA',
    ]);
    expect(estadoDe(respuesta), contexto).toBe(estado);
  }

  describe('lo que ya no está pendiente', () => {
    it.each(['CONFIRMADA', 'RECHAZADA', 'REEMPLAZADA'] as const)(
      'una evaluación %s: aprobar y rechazar son 409 SOLICITUD_YA_RESUELTA con ese estado, sin escribir ni auditar',
      async (estado) => {
        const id = await insertarPropuestaEvaluacion({ ...deE1(), estado });
        const antes = await instantanea();

        esperarYaResuelta(await resolver(rutaAprobacionDe('evaluaciones', id), {}), estado, 'aprobar');
        esperarYaResuelta(
          await resolver(rutaRechazoDe('evaluaciones', id), cuerpoMotivo(), sesiones.admin),
          estado,
          'rechazar',
        );

        expect(await instantanea()).toEqual(antes);
      },
    );

    it.each(['CONFIRMADA', 'RECHAZADA', 'ANULADA'] as const)(
      'un comentario %s: aprobar y rechazar son 409 SOLICITUD_YA_RESUELTA con ese estado, sin escribir ni auditar',
      async (estado) => {
        const id = await insertarComentario({ ...deE1(), estado });
        const antes = await instantanea();

        esperarYaResuelta(await resolver(rutaAprobacionDe('comentarios', id), {}), estado, 'aprobar');
        esperarYaResuelta(await resolver(rutaRechazoDe('comentarios', id), cuerpoMotivo()), estado, 'rechazar');

        expect(await instantanea()).toEqual(antes);
      },
    );

    it('doble clic en aprobar una evaluación: el primero 200 { id, estado } y el segundo 409 con estado CONFIRMADA, con una sola auditoría', async () => {
      const id = await insertarPropuestaEvaluacion(deE1());

      const primera = await resolver(rutaAprobacionDe('evaluaciones', id), {});
      const segunda = await resolver(rutaAprobacionDe('evaluaciones', id), {});

      expect([primera.status, primera.body], primera.texto.slice(0, 300)).toEqual([200, { id, estado: 'CONFIRMADA' }]);
      esperarYaResuelta(segunda, 'CONFIRMADA');
      expect((await auditoria()).map((fila) => fila.accion)).toEqual(['EVALUACION_CONFIRMADA']);
    });

    it('un comentario ya resuelto de un alumno INACTIVO responde SOLICITUD_YA_RESUELTA, no ALUMNO_INACTIVO', async () => {
      const id = await insertarComentario({ ...deE1(), estado: 'RECHAZADA' });
      await cambiarAlumno(A(), alumno.alumnoId, { estado: 'INACTIVO' });

      esperarYaResuelta(await resolver(rutaAprobacionDe('comentarios', id), {}), 'RECHAZADA');
    });
  });

  describe('ids que no sirven', () => {
    it('un id que no es UUID, que no existe, que es de otra academia o que es de otro tipo es 404 NO_ENCONTRADO en cada resolución, sin escribir ni auditar', async () => {
      // Sin esto, una ruta que todavía no existe respondería el mismo 404.
      exigirRutas(
        ctx.app,
        RUTAS_NUEVAS_041.filter(([, ruta]) => ruta.startsWith('/api/aprobaciones/')),
      );
      const entrenadorB = await crearUsuarioDePrueba({ academiaId: esc.e.B.id, rol: 'ENTRENADOR' });
      const alumnoB = await crearAlumnoDe012(esc, { claseIds: [esc.e.lunesB.id], academia: 'B' });
      const deB = { academiaId: esc.e.B.id, alumnoId: alumnoB.alumnoId, entrenadorId: entrenadorB.id };
      const evaluacion = await insertarPropuestaEvaluacion(deE1());
      const comentario = await insertarComentario(deE1());
      const confirmado = await insertarComentario({ ...deE1(), estado: 'CONFIRMADA' });
      const nivel = await crearRecomendacionPendiente(A(), deE1());
      const evaluacionB = await insertarPropuestaEvaluacion(deB);
      const comentarioB = await insertarComentario(deB);
      const confirmadoB = await insertarComentario({ ...deB, estado: 'CONFIRMADA' });
      const comunes = ['no-es-un-uuid', randomUUID(), nivel];
      const casos: [string, string[], unknown][] = [
        ['evaluaciones/aprobacion', [...comunes, evaluacionB, comentario, confirmado], {}],
        ['evaluaciones/rechazo', [...comunes, evaluacionB, comentario, confirmado], cuerpoMotivo()],
        ['comentarios/aprobacion', [...comunes, comentarioB, evaluacion], {}],
        ['comentarios/rechazo', [...comunes, comentarioB, evaluacion], cuerpoMotivo()],
        ['comentarios/anulacion', [...comunes, confirmadoB, evaluacion], cuerpoMotivo()],
      ];
      // Las recomendaciones de nivel tampoco resuelven una propuesta: su ruta es la de la 013.
      const antes = await instantanea();

      for (const [camino, ids, cuerpo] of casos) {
        const [coleccion, accion] = camino.split('/') as [string, string];
        for (const id of ids) {
          const respuesta = await resolver(`/api/aprobaciones/${coleccion}/${id}/${accion}`, cuerpo);

          expect([respuesta.status, codigoDe(respuesta)], `${camino} ${id}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            404,
            'NO_ENCONTRADO',
          ]);
        }
      }
      for (const id of [evaluacion, comentario]) {
        const aprobacion = await resolver(rutaAprobar(id), {});
        const rechazo = await resolver(rutaRechazar(id), cuerpoMotivo());
        expect([aprobacion.status, rechazo.status], `propuesta ${id} en /cambios-de-nivel`).toEqual([404, 404]);
      }
      expect(await instantanea()).toEqual(antes);
    });
  });

  describe('con el alumno INACTIVO', () => {
    it.each(['evaluaciones', 'comentarios'] as const)(
      'aprobar (%s) es 409 ALUMNO_INACTIVO sin escribir ni auditar, y rechazar es 200',
      async (coleccion) => {
        const id =
          coleccion === 'evaluaciones' ? await insertarPropuestaEvaluacion(deE1()) : await insertarComentario(deE1());
        await cambiarAlumno(A(), alumno.alumnoId, { estado: 'INACTIVO' });
        const antes = await instantanea();

        const aprobacion = await resolver(rutaAprobacionDe(coleccion, id), {});

        expect([aprobacion.status, codigoDe(aprobacion)], aprobacion.texto.slice(0, 300)).toEqual([
          409,
          'ALUMNO_INACTIVO',
        ]);
        expect(await instantanea()).toEqual(antes);
        const rechazo = await resolver(rutaRechazoDe(coleccion, id), cuerpoMotivo());
        expect([rechazo.status, rechazo.body], rechazo.texto.slice(0, 300)).toEqual([200, { id, estado: 'RECHAZADA' }]);
        expect(await auditoria()).toHaveLength(1);
      },
    );
  });

  describe('dos personas a la vez', () => {
    /** Retiene la fila, envía las dos en orden, comprueba que las dos esperaban y que no hubo 5xx ni interbloqueo. */
    async function cruce(
      tabla: 'propuestas_evaluacion' | 'comentarios_alumno',
      id: string,
      enviar: readonly (() => Promise<Respuesta>)[],
    ): Promise<Respuesta[]> {
      const { resultados, todasEsperaron } = await conRetencion<Respuesta>({
        academiaId: A(),
        retener: retenerFila(tabla, A(), id),
        enviar,
        enOrden: true,
        liberar: 'COMMIT',
      });
      expect(todasEsperaron, 'las dos resoluciones debían quedar esperando la fila retenida').toBe(true);
      sinErroresDelServidor(resultados);
      expect(lineas.join('\n')).not.toMatch(INTERBLOQUEO);
      expect(erroresDelRegistro(), 'ninguna operación registró un error').toEqual([]);
      return resultados;
    }

    interface Resolucion {
      nombre: string;
      ruta: (id: string) => string;
      cuerpo: () => unknown;
      estado: string;
      accion: string;
    }
    const APROBAR: Record<'evaluaciones' | 'comentarios', Resolucion> = {
      evaluaciones: {
        nombre: 'aprobar',
        ruta: (id) => rutaAprobacionDe('evaluaciones', id),
        cuerpo: () => ({}),
        estado: 'CONFIRMADA',
        accion: 'EVALUACION_CONFIRMADA',
      },
      comentarios: {
        nombre: 'aprobar',
        ruta: (id) => rutaAprobacionDe('comentarios', id),
        cuerpo: () => ({}),
        estado: 'CONFIRMADA',
        accion: 'COMENTARIO_CONFIRMADO',
      },
    };
    const RECHAZAR: Record<'evaluaciones' | 'comentarios', Resolucion> = {
      evaluaciones: {
        nombre: 'rechazar',
        ruta: (id) => rutaRechazoDe('evaluaciones', id),
        cuerpo: cuerpoMotivo,
        estado: 'RECHAZADA',
        accion: 'EVALUACION_RECHAZADA',
      },
      comentarios: {
        nombre: 'rechazar',
        ruta: (id) => rutaRechazoDe('comentarios', id),
        cuerpo: cuerpoMotivo,
        estado: 'RECHAZADA',
        accion: 'COMENTARIO_RECHAZADO',
      },
    };
    const ANULAR: Resolucion = {
      nombre: 'anular',
      ruta: rutaAnulacionDe,
      cuerpo: cuerpoMotivo,
      estado: 'ANULADA',
      accion: 'COMENTARIO_ANULADO',
    };
    const CARRERAS: [string, 'evaluaciones' | 'comentarios', Resolucion, Resolucion][] = [
      ['dos aprobaciones de una evaluación', 'evaluaciones', APROBAR.evaluaciones, APROBAR.evaluaciones],
      ['aprobar y rechazar una evaluación', 'evaluaciones', APROBAR.evaluaciones, RECHAZAR.evaluaciones],
      ['rechazar y aprobar una evaluación', 'evaluaciones', RECHAZAR.evaluaciones, APROBAR.evaluaciones],
      ['dos aprobaciones de un comentario', 'comentarios', APROBAR.comentarios, APROBAR.comentarios],
      ['aprobar y rechazar un comentario', 'comentarios', APROBAR.comentarios, RECHAZAR.comentarios],
      ['rechazar y aprobar un comentario', 'comentarios', RECHAZAR.comentarios, APROBAR.comentarios],
      ['dos rechazos de un comentario', 'comentarios', RECHAZAR.comentarios, RECHAZAR.comentarios],
      ['dos anulaciones de un comentario', 'comentarios', ANULAR, ANULAR],
    ];

    it.each(CARRERAS)(
      '%s: exactamente una gana (200) y la otra es 409, con una sola auditoría',
      async (_nombre, coleccion, primera, segunda) => {
        const tabla = coleccion === 'evaluaciones' ? 'propuestas_evaluacion' : 'comentarios_alumno';
        const id =
          coleccion === 'evaluaciones'
            ? await insertarPropuestaEvaluacion(deE1())
            : await insertarComentario({ ...deE1(), estado: primera === ANULAR ? 'CONFIRMADA' : 'PENDIENTE' });

        const resultados = await cruce(tabla, id, [
          () => resolver(primera.ruta(id), primera.cuerpo(), sesiones.secretaria),
          () => resolver(segunda.ruta(id), segunda.cuerpo(), sesiones.admin),
        ]);

        const ganadoras = [primera, segunda].filter((_, i) => resultados[i]?.status === 200);
        expect(ganadoras, resultados.map((r) => r.texto.slice(0, 200)).join(' | ')).toHaveLength(1);
        const [ganadora] = ganadoras as [Resolucion];
        esperarYaResuelta(resultados.find((r) => r.status !== 200) as Respuesta, ganadora.estado);
        const filas = coleccion === 'evaluaciones' ? await leerPropuestas(A()) : await leerComentarios(A());
        expect(filas.map((fila) => [fila.id, fila.estado])).toEqual([[id, ganadora.estado]]);
        expect((await auditoria()).map((fila) => fila.accion)).toEqual([ganadora.accion]);
        expect(await evaluacionesDe(A(), alumno.alumnoId)).toHaveLength(
          ganadora.accion === 'EVALUACION_CONFIRMADA' ? 1 : 0,
        );
      },
    );
  });

  it('en 10 rondas de resolución, reemplazo y cambio de horario a la vez no hay 500 ni 40P01 y queda una sola pendiente', async () => {
    for (let ronda = 1; ronda <= 10; ronda += 1) {
      const otro = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], plan: esc.planUno, clasesTotales: 4 });
      const padres = { academiaId: A(), alumnoId: otro.alumnoId, entrenadorId: esc.E1.id };
      const evaluacion = await insertarPropuestaEvaluacion(padres);
      const comentario = await insertarComentario(padres);
      const nivel = await crearRecomendacionPendiente(A(), padres);
      const reemplazo = cuerpoEvaluacion({ observaciones: `ReemplazoDeLaRonda${ronda}Zq` });

      const respuestas = await Promise.all([
        resolver(rutaAprobacionDe('evaluaciones', evaluacion), {}),
        enviarEvaluacion(ctx, sesiones.e1, otro.alumnoId, reemplazo),
        cambiarHorario(ctx, sesiones.admin, otro.matriculaId, [esc.c2.id]),
        resolver(rutaRechazoDe('comentarios', comentario), cuerpoMotivo()),
        resolver(rutaAprobar(nivel), {}, sesiones.admin),
      ]);

      sinErroresDelServidor(respuestas);
      const [aprobacion, envio, cambio, rechazo, deNivel] = respuestas;
      const contexto = `ronda ${ronda}: ${respuestas.map((r) => `${r.status} ${r.texto.slice(0, 120)}`).join(' | ')}`;
      expect(envio.status, contexto).toBe(200);
      expect(rechazo.status, contexto).toBe(200);
      expect(deNivel.status, contexto).toBe(200);
      // El cambio de horario valida con el nivel que lee: si el nivel nuevo llegó antes, la clase AVANZADO ya no le sirve.
      expect([200, 409], contexto).toContain(cambio.status);
      expect([200, 409], contexto).toContain(aprobacion.status);
      if (aprobacion.status === 409) {
        expect([aprobacion.body?.['codigo'], (aprobacion.body?.['detalles'] as { estado?: string })?.estado]).toEqual([
          'SOLICITUD_YA_RESUELTA',
          'REEMPLAZADA',
        ]);
      }
      const propuestas = await leerPropuestas(A(), { alumnoId: otro.alumnoId });
      expect(
        propuestas.filter((fila) => fila.estado === 'PENDIENTE').map((fila) => fila.observaciones),
        contexto,
      ).toEqual([`ReemplazoDeLaRonda${ronda}Zq`]);
      expect(propuestas.find((fila) => fila.id === evaluacion)?.estado, contexto).toBe(
        aprobacion.status === 200 ? 'CONFIRMADA' : 'REEMPLAZADA',
      );
      expect(await evaluacionesDe(A(), otro.alumnoId), contexto).toHaveLength(aprobacion.status === 200 ? 1 : 0);
      expect((await solicitudesDe(A(), otro.alumnoId)).map((fila) => fila.estado)).toEqual(['APROBADA']);
    }
    expect(lineas.join('\n'), 'el registro técnico no menciona un interbloqueo').not.toMatch(INTERBLOQUEO);
    expect(erroresDelRegistro()).toEqual([]);
  }, 120_000);
});
