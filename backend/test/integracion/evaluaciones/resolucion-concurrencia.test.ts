// spec: 013-evaluaciones-nivel (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 13 y 27; D-43 punto 9, aprobada por Bryan el 22/12/2026): el cambio de horario ya no se valida por el nivel de una clase: 200 y las filas con el nivel nuevo.
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterio 12; D-43, P6): el `PUT` de la evaluación crea una propuesta `PENDIENTE` en `propuestas_evaluacion` y no escribe en `evaluaciones`).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  crearRecomendacionPendiente,
  cuerpoEvaluacion,
  cuerpoRechazo,
  evaluacionesDe,
  exigirFuncionalidadDe013,
  leerSolicitudes,
  nivelDelAlumno,
  propuestasDe,
  rutaAprobar,
  rutaEvaluacion,
  rutaRechazar,
} from '../../utilidades/escenario-evaluaciones';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import { retenerAlumno, sinErroresDelServidor } from '../../utilidades/escenario-renovacion';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import { lineasJson } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';

// Criterio 19 (crítico, RNF-06, D-07), la parte de las carreras: una recomendación se resuelve una sola vez. Pruebas deterministas, sin `40P01` ni 500: dos aprobaciones a la vez, una aprobación y un rechazo a la vez, y una aprobación a la vez que un `PUT` de evaluación o un cambio de horario (010c) del mismo alumno. En cada carrera de resoluciones, exactamente
// una responde 200, queda una sola entrada de auditoría y `alumnos.nivel` cambia como mucho una vez.
// Cómo se prueba (como el criterio 39 de la 010c): la prueba retiene la fila del alumno (`SELECT … FOR UPDATE`), envía las dos operaciones una tras otra (cada una cuando la anterior ya quedó esperando), comprueba con `pg_locks` que las dos esperan y recién entonces suelta; así se sabe quién llegó primero a la cola de bloqueos y el resultado es el mismo en cada corrida. Una
// implementación que bloquee en otro orden (la recomendación antes que el alumno, por ejemplo) forma un ciclo con la otra operación y termina en `40P01` (500); una que decida sin bloquear deja que las dos resuelvan.
// Lecturas estrictas elegidas: (1) «sin `40P01`» es: ninguna respuesta 5xx, ningún texto con `40P01`, `deadlock` o `interbloqueo` (ni en las respuestas ni en el registro técnico) y ninguna línea de error en el registro; (2) en las carreras de resoluciones, quien llega primero a la cola resuelve (200) y quien llega después recibe 409 `SOLICITUD_YA_RESUELTA`; (3) el
// `PUT` y la aprobación no dependen uno del otro: los dos responden 200 en los dos órdenes y el nivel cambia una sola vez; (4) el cambio de horario valida con el nivel del alumno que lee en su transacción (DT-20 de 010): si la aprobación se confirma primero, el alumno ya es `INTERMEDIO` y las clases `AVANZADO` de c2 no le sirven (409 `SELECCION_NO_VALIDA`); si el cambio llega primero, se hace (200) y
// la aprobación después también (200: el cambio no toca `alumnos.nivel`); (5) la auditoría que se cuenta es la de `NIVEL_CAMBIADO` y `CAMBIO_NIVEL_RECHAZADO`.

const INTERBLOQUEO = /40P01|deadlock|interbloqueo/i;
const MOTIVO = 'El alumno pidió otro horario';

type Respuesta = Pick<RespuestaApi, 'status' | 'texto' | 'body'>;

describe('una recomendación se resuelve una sola vez, también con dos pedidos a la vez (criterio 19)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    await exigirFuncionalidadDe013(ctx);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const errores = () =>
    lineasJson(lineas).filter((registro) => typeof registro['level'] === 'number' && registro['level'] >= 50);
  const aprobar =
    (solicitudId: string, cookie: string = sesiones.secretaria) =>
    (): Promise<Respuesta> =>
      ctx.http.enviar('POST', rutaAprobar(solicitudId), { cookie, cuerpo: {} });
  const rechazar =
    (solicitudId: string, cookie: string = sesiones.secretaria) =>
    (): Promise<Respuesta> =>
      ctx.http.enviar('POST', rutaRechazar(solicitudId), { cookie, cuerpo: cuerpoRechazo() });
  const auditoriaDeNivel = async () => [
    ...(await leerAuditoriaDeAcademia(A(), 'NIVEL_CAMBIADO')),
    ...(await leerAuditoriaDeAcademia(A(), 'CAMBIO_NIVEL_RECHAZADO')),
  ];

  async function conPendiente(): Promise<{ alumno: AlumnoDeAsistencia; solicitudId: string }> {
    const alumno = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id],
      plan: esc.planUno,
      clasesTotales: 4,
      nombres: 'Ana',
      apellidos: 'CarreraZq',
    });
    const solicitudId = await crearRecomendacionPendiente(A(), { alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id });
    return { alumno, solicitudId };
  }

  /**
   * Retiene la fila del alumno, envía las dos operaciones en el orden pedido (la primera llega primero a la cola), comprueba que las dos esperan y suelta. Comprueba que no hubo 5xx ni interbloqueo, ni en las respuestas ni en el registro técnico.
   * Devuelve las respuestas en el orden en que llegaron.
   */
  async function cruce(alumnoId: string, enviar: readonly (() => Promise<Respuesta>)[]): Promise<Respuesta[]> {
    const { resultados, todasEsperaron } = await conRetencion<Respuesta>({
      academiaId: A(),
      retener: retenerAlumno(A(), alumnoId),
      enviar,
      enOrden: true,
      liberar: 'COMMIT',
    });
    expect(todasEsperaron, 'las dos operaciones debían quedar esperando lo que retuvo la prueba').toBe(true);
    sinErroresDelServidor(resultados);
    expect(lineas.join('\n'), 'el registro técnico no menciona un interbloqueo').not.toMatch(INTERBLOQUEO);
    expect(errores(), 'ninguna operación registró un error').toEqual([]);
    return resultados;
  }

  describe('carreras de resoluciones: exactamente una responde 200, una sola entrada de auditoría y el nivel cambia como mucho una vez', () => {
    it.each([
      ['la secretaria y la misma secretaria (dos clics)', 'secretaria', 'secretaria'],
      ['la secretaria y el administrador', 'secretaria', 'admin'],
    ] as const)(
      'dos aprobaciones a la vez, %s: la primera es 200 y la segunda 409 SOLICITUD_YA_RESUELTA con estado APROBADA',
      async (_nombre, primera, segunda) => {
        const { alumno, solicitudId } = await conPendiente();

        const [uno, dos] = await cruce(alumno.alumnoId, [
          aprobar(solicitudId, sesiones[primera]),
          aprobar(solicitudId, sesiones[segunda]),
        ]);

        expect(uno?.status, uno?.texto.slice(0, 300)).toBe(200);
        expect([dos?.status, dos?.body?.['codigo']], dos?.texto.slice(0, 300)).toEqual([409, 'SOLICITUD_YA_RESUELTA']);
        expect((dos?.body?.['detalles'] as { estado?: string } | undefined)?.estado).toBe('APROBADA');
        expect(await nivelDelAlumno(A(), alumno.alumnoId), 'el nivel cambió una sola vez').toBe('INTERMEDIO');
        expect(await auditoriaDeNivel(), 'una sola entrada de auditoría').toHaveLength(1);
        expect((await leerSolicitudes(A())).map((fila) => fila.estado)).toEqual(['APROBADA']);
      },
    );

    it.each([
      ['la aprobación llega primero', true],
      ['el rechazo llega primero', false],
    ])(
      'una aprobación y un rechazo a la vez, %s: quien llega primero resuelve (200), la otra recibe 409 SOLICITUD_YA_RESUELTA, y la base queda coherente con quien ganó',
      async (_nombre, apruebaPrimero) => {
        const { alumno, solicitudId } = await conPendiente();

        const [primera, segunda] = await cruce(
          alumno.alumnoId,
          apruebaPrimero
            ? [aprobar(solicitudId), rechazar(solicitudId, sesiones.admin)]
            : [rechazar(solicitudId, sesiones.admin), aprobar(solicitudId)],
        );

        expect(primera?.status, primera?.texto.slice(0, 300)).toBe(200);
        expect([segunda?.status, segunda?.body?.['codigo']], segunda?.texto.slice(0, 300)).toEqual([
          409,
          'SOLICITUD_YA_RESUELTA',
        ]);
        const filas = await leerSolicitudes(A());
        const auditoria = await auditoriaDeNivel();
        expect(filas, 'sigue habiendo una sola recomendación').toHaveLength(1);
        expect(auditoria, 'una sola entrada de auditoría').toHaveLength(1);
        if (apruebaPrimero) {
          expect(filas[0]).toMatchObject({ estado: 'APROBADA', motivo_rechazo: null });
          expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
          expect(auditoria[0]?.accion).toBe('NIVEL_CAMBIADO');
        } else {
          expect(filas[0]).toMatchObject({ estado: 'RECHAZADA' });
          expect(filas[0]?.motivo_rechazo).not.toBeNull();
          expect(await nivelDelAlumno(A(), alumno.alumnoId), 'el rechazo ganó: el nivel no cambió').toBe('AVANZADO');
          expect(auditoria[0]?.accion).toBe('CAMBIO_NIVEL_RECHAZADO');
        }
      },
    );

    it('dos rechazos a la vez: el primero es 200 y el segundo 409 SOLICITUD_YA_RESUELTA con estado RECHAZADA, con una sola entrada de auditoría', async () => {
      const { alumno, solicitudId } = await conPendiente();

      const [uno, dos] = await cruce(alumno.alumnoId, [rechazar(solicitudId), rechazar(solicitudId, sesiones.admin)]);

      expect(uno?.status, uno?.texto.slice(0, 300)).toBe(200);
      expect([dos?.status, dos?.body?.['codigo']], dos?.texto.slice(0, 300)).toEqual([409, 'SOLICITUD_YA_RESUELTA']);
      expect((dos?.body?.['detalles'] as { estado?: string } | undefined)?.estado).toBe('RECHAZADA');
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('AVANZADO');
      expect(await auditoriaDeNivel()).toHaveLength(1);
    });
  });

  describe('la aprobación a la vez que otra operación del mismo alumno', () => {
    it.each([
      ['la aprobación llega primero', true],
      ['el PUT llega primero', false],
    ])(
      'un PUT de evaluación del mismo alumno, %s: los dos responden 200, el nivel cambia una sola vez y queda la evaluación y una sola entrada de auditoría',
      async (_nombre, apruebaPrimero) => {
        const { alumno, solicitudId } = await conPendiente();
        const guardar = (): Promise<Respuesta> =>
          ctx.http.enviar('PUT', rutaEvaluacion(alumno.alumnoId), { cookie: sesiones.e1, cuerpo: cuerpoEvaluacion() });

        const respuestas = await cruce(
          alumno.alumnoId,
          apruebaPrimero ? [aprobar(solicitudId), guardar] : [guardar, aprobar(solicitudId)],
        );

        for (const respuesta of respuestas) expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
        expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
        expect((await propuestasDe(A(), alumno.alumnoId)).map((fila) => fila.estado)).toEqual(['PENDIENTE']);
        expect(await evaluacionesDe(A(), alumno.alumnoId), 'la evaluación espera aprobación').toEqual([]);
        expect(await auditoriaDeNivel()).toHaveLength(1);
      },
    );

    it('un cambio de horario (010c) del mismo alumno, si la aprobación llega primero: los dos responden 200 y las filas quedan con el nivel nuevo (038b, criterio 13: se elige día y hora, no una clase de un nivel)', async () => {
      const { alumno, solicitudId } = await conPendiente();

      const [aprobacion, cambio] = await cruce(alumno.alumnoId, [
        aprobar(solicitudId),
        () => cambiarHorario(ctx, sesiones.secretaria, alumno.matriculaId, [esc.c2.id], { motivo: MOTIVO }),
      ]);

      expect(aprobacion?.status, aprobacion?.texto.slice(0, 300)).toBe(200);
      expect(cambio?.status, cambio?.texto.slice(0, 300)).toBe(200);
      const { rows } = await ejecutarComo(
        'propietario',
        'SELECT DISTINCT nivel::text AS nivel FROM matricula_horarios WHERE academia_id = $1::uuid AND matricula_id = $2::uuid',
        [A(), alumno.matriculaId],
        { academiaId: A() },
      );
      expect(rows).toEqual([{ nivel: 'INTERMEDIO' }]);
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
      expect(await auditoriaDeNivel()).toHaveLength(1);
    });

    it('un cambio de horario (010c) del mismo alumno, si el cambio llega primero: el cambio es 200 y la aprobación después también (el cambio no toca el nivel)', async () => {
      const { alumno, solicitudId } = await conPendiente();

      const [cambio, aprobacion] = await cruce(alumno.alumnoId, [
        () => cambiarHorario(ctx, sesiones.secretaria, alumno.matriculaId, [esc.c2.id], { motivo: MOTIVO }),
        aprobar(solicitudId),
      ]);

      expect(cambio?.status, cambio?.texto.slice(0, 300)).toBe(200);
      expect(aprobacion?.status, aprobacion?.texto.slice(0, 300)).toBe(200);
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
      expect(await auditoriaDeNivel()).toHaveLength(1);
    });
  });
});
