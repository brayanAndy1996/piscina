// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): no hay recuperaciones ni particulares en domingo: las del domingo 13/12 pasan al sábado 19/12. No cambia ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  asistenciasDe,
  clasesUsadasDe,
  en,
  enLima,
  marcar,
  rechazoDe,
  resultadoDe,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  anularCierreApi,
  codigoDe,
  crearAlumnoDeDiciembre,
  cuerpoCierre,
  detallesDe,
  type Escenario017,
  filaBloqueada,
  leerCierres,
  LUNES_7_DIC,
  observarMientrasEspera,
  registrarCierreApi,
  retenerConsultivoDeCierres,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import {
  crearClaseApi,
  cruce,
  cuerpoAlta,
  retenerPersona,
  sembrarPersona,
  sinErroresDelServidor,
} from '../../utilidades/escenario-clases-particulares';
import { ejecutarFaltas, inasistenciasDe, registrarPosterior } from '../../utilidades/escenario-faltas';
import {
  ACCION_RECUPERACION_ASIGNADA,
  ACCION_RECUPERACION_CAMBIADA,
  asignarRecuperacionApi,
  cuerpoCambioDeRecuperacion,
  cuerpoRecuperacion,
  leerRecuperaciones,
  prepararEscenarioDe017b,
  SABADO_12_DIC,
  sembrarCierreConRecuperacion,
} from '../../utilidades/escenario-recuperaciones';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';

// Criterios 27 y 33 (críticos, DR-9, DR-11): pruebas deterministas, sin `40P01` ni 500, con la espera comprobada con `pg_blocking_pids`. Dos marcados de la misma recuperación con claves distintas (201 y `ASISTENCIA_YA_REGISTRADA`; una fila y un descuento); un cambio de la recuperación y un marcado en el borde de su inicio (o el cambio 200 y el marcado `FUERA_DE_HORARIO`, o el marcado 201 y el cambio `RECUPERACION_YA_EMPEZO`); la anulación del
// cierre y un marcado de su recuperación; la tarea y un registro posterior de la recuperación (sin falta sin cubrir junto a la asistencia); una asignación y el alta de una particular del mismo entrenador a la misma hora, a la vez: una 200 o 201 y la otra `ENTRENADOR_OCUPADO`.
// Lecturas estrictas elegidas: (1) como en la 017a, la prueba retiene el consultivo exclusivo (o la fila del alumno) y envía las peticiones una a una, cada una cuando la anterior ya quedó esperando: el orden de llegada a la cola decide quién gana; (2) el reloj de la API es uno solo para las dos peticiones, así que en el borde de la ventana el resultado depende del orden y del instante fijado, y la prueba fija los dos casos (un instante antes del
// inicio y el inicio exacto); (3) la tarea de faltas y el registro posterior se prueban en los dos órdenes: sea cual sea el que gane, el registro posterior responde 201 y no queda ninguna falta sin cubrir junto a la asistencia; (4) una asignación y el registro de un cierre se serializan por el consultivo exclusivo: la primera gana y la segunda recibe `RECUPERACION_EN_EL_CIERRE` o `HORARIO_CERRADO`.

const INICIO_DE_LA_RECUPERACION = enLima(SABADO_12_DIC, '19:00');
const UN_INSTANTE_ANTES = new Date(INICIO_DE_LA_RECUPERACION.getTime() - 1);
const A_LAS_19_05 = enLima(SABADO_12_DIC, '19:05');
const AL_TERMINAR = enLima(SABADO_12_DIC, '20:00');

describe('las recuperaciones a la vez con el marcado, las faltas, las particulares y los cierres (criterios 27 y 33)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe017b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const exclusivo = () => retenerConsultivoDeCierres(A(), 'EXCLUSIVO');
  const alumnoDe19 = () => crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id] });
  const delLunes = () =>
    sembrarCierreConRecuperacion(esc, { cierre: { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' } });
  const codigo = (respuesta: RespuestaApi): [number, string | undefined] => [respuesta.status, codigoDe(respuesta)];

  describe('marcar', () => {
    it('dos marcados de la misma recuperación con claves distintas: 201 y ASISTENCIA_YA_REGISTRADA, una fila RECUPERACION y un descuento', async () => {
      await delLunes();
      const alumno = await alumnoDe19();
      const cookie = en(ctx, esc, A_LAS_19_05).secretaria;

      const respuestas = await cruce(A(), retenerPersona(A(), alumno.alumnoId), [
        () => marcar(ctx, 'QR', cookie, alumno),
        () => marcar(ctx, 'MANUAL', cookie, alumno),
      ]);

      // Las dos esperan el `FOR SHARE` del alumno, que no se excluyen entre sí: cuál gana la matrícula no está garantizado, así que no se asume el orden.
      expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
      const [creada, rechazada] = [201, 409].map(
        (estado) => respuestas.find((r) => r.status === estado) as RespuestaApi,
      );
      expect(resultadoDe(creada as RespuestaApi, 201).asistencia.fecha).toBe(SABADO_12_DIC);
      rechazoDe(rechazada as RespuestaApi, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
      const filas = await asistenciasDe(A(), alumno.alumnoId);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ tipo: 'RECUPERACION', fecha: SABADO_12_DIC });
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
    });

    it('el mismo pedido dos veces con la misma clave: 201 y 200 con repetida true, una fila y un descuento', async () => {
      await delLunes();
      const alumno = await alumnoDe19();
      const cookie = en(ctx, esc, A_LAS_19_05).secretaria;
      const claveIdempotencia = '9d3c1a72-5b6e-4a1f-8c40-2e7f6b1d0a93';

      const respuestas = await cruce(A(), retenerPersona(A(), alumno.alumnoId), [
        () => marcar(ctx, 'QR', cookie, alumno, { claveIdempotencia }),
        () => marcar(ctx, 'QR', cookie, alumno, { claveIdempotencia }),
      ]);

      // Ídem: el orden en que se atienden no está garantizado; una es la creada (201) y la otra la repetida (200).
      expect(respuestas.map((r) => r.status).sort()).toEqual([200, 201]);
      expect(resultadoDe(respuestas.find((r) => r.status === 200) as RespuestaApi, 200).repetida).toBe(true);
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
    });
  });

  describe('el cambio de la recuperación y el marcado en el borde de su inicio', () => {
    const cambio = () => cuerpoCambioDeRecuperacion({ fecha: '2026-12-19', horaInicio: '10:00' });

    it('un instante antes del inicio, con el cambio primero: el cambio responde 200 y el marcado FUERA_DE_HORARIO; no queda ninguna asistencia', async () => {
      const { cierre } = await delLunes();
      const alumno = await alumnoDe19();
      const sesiones = en(ctx, esc, UN_INSTANTE_ANTES);

      const respuestas = await cruce(A(), exclusivo(), [
        () => asignarRecuperacionApi(ctx, sesiones.admin, cierre.id, esc.lunes19.id, cambio()),
        () => marcar(ctx, 'QR', sesiones.secretaria, alumno),
      ]);

      expect(respuestas[0]?.status, respuestas[0]?.texto.slice(0, 300)).toBe(200);
      rechazoDe(respuestas[1] as RespuestaApi, 'FUERA_DE_HORARIO', 'AMARILLA');
      expect(await asistenciasDe(A(), alumno.alumnoId)).toEqual([]);
      expect((await leerRecuperaciones(A()))[0]).toMatchObject({ fecha: '2026-12-19', hora_inicio: '10:00' });
    });

    it.each([
      ['el marcado primero', 'marcado'],
      ['el cambio primero', 'cambio'],
    ])(
      'en el inicio exacto, con %s: el marcado responde 201 y el cambio RECUPERACION_YA_EMPEZO; la recuperación no cambia',
      async (_nombre, primero) => {
        const { cierre } = await delLunes();
        const alumno = await alumnoDe19();
        const sesiones = en(ctx, esc, INICIO_DE_LA_RECUPERACION);
        const marcado = () => marcar(ctx, 'QR', sesiones.secretaria, alumno);
        const cambiar = () => asignarRecuperacionApi(ctx, sesiones.admin, cierre.id, esc.lunes19.id, cambio());

        const respuestas = await cruce(
          A(),
          exclusivo(),
          primero === 'marcado' ? [marcado, cambiar] : [cambiar, marcado],
        );

        const [delMarcado, delCambio] = primero === 'marcado' ? respuestas : [respuestas[1], respuestas[0]];
        expect(resultadoDe(delMarcado as RespuestaApi, 201).asistencia).toMatchObject({
          fecha: SABADO_12_DIC,
          estadoLlegada: 'PUNTUAL',
        });
        expect(codigo(delCambio as RespuestaApi)).toEqual([409, 'RECUPERACION_YA_EMPEZO']);
        expect((await asistenciasDe(A(), alumno.alumnoId)).map((fila) => fila.tipo)).toEqual(['RECUPERACION']);
        expect((await leerRecuperaciones(A()))[0]).toMatchObject({ fecha: SABADO_12_DIC, hora_inicio: '19:00' });
      },
    );
  });

  describe('la anulación del cierre y el marcado de su recuperación', () => {
    const conRecuperacionAnterior = () =>
      sembrarCierreConRecuperacion(esc, {
        cierre: { fecha: '2026-12-21', horaInicio: '19:00', horaFin: '20:00' },
        recuperacion: { fecha: SABADO_12_DIC, horaInicio: '19:00' },
      });

    it.each([
      ['la anulación primero', 'anulacion'],
      ['el marcado primero', 'marcado'],
    ])(
      'con la recuperación en curso y %s: el marcado responde 201 y la anulación RECUPERACION_YA_EMPEZO; el cierre sigue vigente',
      async (_nombre, primero) => {
        const { cierre } = await conRecuperacionAnterior();
        const alumno = await alumnoDe19();
        const sesiones = en(ctx, esc, A_LAS_19_05);
        const marcado = () => marcar(ctx, 'QR', sesiones.secretaria, alumno);
        const anular = () => anularCierreApi(ctx, sesiones.admin, cierre.id);

        const respuestas = await cruce(A(), exclusivo(), primero === 'marcado' ? [marcado, anular] : [anular, marcado]);

        const [delMarcado, deLaAnulacion] = primero === 'marcado' ? respuestas : [respuestas[1], respuestas[0]];
        expect(resultadoDe(delMarcado as RespuestaApi, 201).asistencia.fecha).toBe(SABADO_12_DIC);
        expect(codigo(deLaAnulacion as RespuestaApi)).toEqual([409, 'RECUPERACION_YA_EMPEZO']);
        expect((await leerCierres(A()))[0]?.estado).toBe('VIGENTE');
        expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
      },
    );

    it('un instante antes del inicio, con la anulación primero: la anulación responde 200 y el marcado FUERA_DE_HORARIO; nunca una asistencia con el cierre anulado', async () => {
      const { cierre } = await conRecuperacionAnterior();
      const alumno = await alumnoDe19();
      const sesiones = en(ctx, esc, UN_INSTANTE_ANTES);

      const respuestas = await cruce(A(), exclusivo(), [
        () => anularCierreApi(ctx, sesiones.admin, cierre.id),
        () => marcar(ctx, 'QR', sesiones.secretaria, alumno),
      ]);

      expect(respuestas[0]?.status, respuestas[0]?.texto.slice(0, 300)).toBe(200);
      rechazoDe(respuestas[1] as RespuestaApi, 'FUERA_DE_HORARIO', 'AMARILLA');
      expect((await leerCierres(A()))[0]?.estado).toBe('ANULADO');
      expect(await asistenciasDe(A(), alumno.alumnoId)).toEqual([]);
    });
  });

  describe('la tarea de faltas y el registro posterior de la recuperación', () => {
    it.each([
      ['la tarea primero', 'tarea'],
      ['el registro posterior primero', 'posterior'],
    ])(
      'con %s: el registro posterior responde 201 y no queda ninguna falta sin cubrir junto a la asistencia',
      async (_nombre, primero) => {
        await delLunes();
        const alumno = await alumnoDe19();
        const cookie = en(ctx, esc, AL_TERMINAR).secretaria;
        const tarea = async (): Promise<unknown> => {
          await ejecutarFaltas(ctx, AL_TERMINAR);
          return 'tarea';
        };
        const posterior = (): Promise<unknown> =>
          registrarPosterior(ctx, cookie, alumno.alumnoId, SABADO_12_DIC, '19:05');

        const { resultados, todasEsperaron } = await conRetencion<unknown>({
          academiaId: A(),
          retener: exclusivo(),
          enviar: primero === 'tarea' ? [tarea, posterior] : [posterior, tarea],
          enOrden: true,
          liberar: 'COMMIT',
        });

        expect(todasEsperaron, 'las dos debían quedar esperando el consultivo').toBe(true);
        const delPosterior = (primero === 'tarea' ? resultados[1] : resultados[0]) as RespuestaApi;
        sinErroresDelServidor([delPosterior]);
        expect(resultadoDe(delPosterior, 201).asistencia.registroPosterior).toBe(true);
        const filas = await asistenciasDe(A(), alumno.alumnoId);
        expect(filas).toHaveLength(1);
        expect(filas[0]).toMatchObject({ tipo: 'RECUPERACION', registro_posterior: true });
        const faltas = await inasistenciasDe(A(), alumno.alumnoId);
        expect(faltas.every((falta) => falta.asistencia_id === filas[0]?.id)).toBe(true);
        expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
      },
    );
  });

  describe('el orden de bloqueos de la asignación (criterio 26)', () => {
    it('la asignación que espera el consultivo exclusivo ya tiene las filas del actor y del entrenador y no las de los alumnos, las matrículas ni la clase; al soltarlo, responde 200', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' });
      const alumno = await alumnoDe19();

      const respuesta = await observarMientrasEspera({
        academiaId: A(),
        retener: exclusivo(),
        enviar: () => asignarRecuperacionApi(ctx, esc.cookies.admin, cierre.id, esc.lunes19.id, cuerpoRecuperacion()),
        durante: async () => {
          expect(await filaBloqueada(A(), 'usuarios', esc.e.adminA.id), 'la fila del actor').toBe(true);
          expect(await filaBloqueada(A(), 'usuarios', esc.e.entrenadorA.id), 'la fila del entrenador').toBe(true);
          expect(await filaBloqueada(A(), 'alumnos', alumno.alumnoId), 'la fila del alumno').toBe(false);
          expect(await filaBloqueada(A(), 'matriculas', alumno.matriculaId), 'la fila de la matrícula').toBe(false);
          expect(await filaBloqueada(A(), 'clases', esc.lunes19.id), 'la fila de la clase (sin cupos)').toBe(false);
        },
      });

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect(await leerRecuperaciones(A())).toHaveLength(1);
    });
  });

  describe('dos asignaciones a la vez', () => {
    it('el mismo contenido dos veces: 200 y 200, una sola fila y una sola auditoría', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' });

      const respuestas = await cruce(A(), exclusivo(), [
        () => asignarRecuperacionApi(ctx, esc.cookies.admin, cierre.id, esc.lunes19.id, cuerpoRecuperacion()),
        () => asignarRecuperacionApi(ctx, esc.cookies.admin2, cierre.id, esc.lunes19.id, cuerpoRecuperacion()),
      ]);

      expect(respuestas.map((r) => r.status)).toEqual([200, 200]);
      expect(await leerRecuperaciones(A())).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_RECUPERACION_ASIGNADA)).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_RECUPERACION_CAMBIADA)).toEqual([]);
    });

    it('dos primeras asignaciones distintas: gana la primera y la segunda, al ser un cambio sin motivo, responde MOTIVO_OBLIGATORIO', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' });

      const respuestas = await cruce(A(), exclusivo(), [
        () => asignarRecuperacionApi(ctx, esc.cookies.admin, cierre.id, esc.lunes19.id, cuerpoRecuperacion()),
        () =>
          asignarRecuperacionApi(
            ctx,
            esc.cookies.admin2,
            cierre.id,
            esc.lunes19.id,
            cuerpoRecuperacion({ fecha: '2026-12-19', horaInicio: '10:00' }),
          ),
      ]);

      expect(respuestas[0]?.status, respuestas[0]?.texto.slice(0, 300)).toBe(200);
      expect(codigo(respuestas[1] as RespuestaApi)).toEqual([409, 'MOTIVO_OBLIGATORIO']);
      const filas = await leerRecuperaciones(A());
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ fecha: SABADO_12_DIC, hora_inicio: '19:00' });
      expect(await leerAuditoriaDeAcademia(A(), ACCION_RECUPERACION_ASIGNADA)).toHaveLength(1);
    });

    it('dos clases del mismo entrenador a la misma fecha y hora: 200 y ENTRENADOR_OCUPADO con tipo RECUPERACION, una sola fila', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, todoElDia: true });

      const respuestas = await cruce(A(), exclusivo(), [
        () => asignarRecuperacionApi(ctx, esc.cookies.admin, cierre.id, esc.lunes19.id, cuerpoRecuperacion()),
        () => asignarRecuperacionApi(ctx, esc.cookies.admin2, cierre.id, esc.e.lunes.id, cuerpoRecuperacion()),
      ]);

      expect(respuestas[0]?.status, respuestas[0]?.texto.slice(0, 300)).toBe(200);
      expect(codigo(respuestas[1] as RespuestaApi)).toEqual([409, 'ENTRENADOR_OCUPADO']);
      expect(detallesDe(respuestas[1] as RespuestaApi)['choque']).toMatchObject({ tipo: 'RECUPERACION' });
      expect(await leerRecuperaciones(A())).toHaveLength(1);
    });
  });

  describe('una asignación y el alta de una particular del mismo entrenador a la misma hora (criterio 27)', () => {
    it('con la asignación primero: la asignación 200 y la particular ENTRENADOR_OCUPADO con tipo RECUPERACION', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' });
      const persona = await sembrarPersona(A());
      const sesiones = en(ctx, esc, ctx.reloj.ahora());

      const respuestas = await cruce(A(), exclusivo(), [
        () =>
          asignarRecuperacionApi(
            ctx,
            sesiones.admin,
            cierre.id,
            esc.lunes19.id,
            cuerpoRecuperacion({ horaInicio: '10:00' }),
          ),
        () =>
          crearClaseApi(
            ctx,
            sesiones.admin2,
            cuerpoAlta(persona.id, esc.e.entrenadorA.id, { fecha: SABADO_12_DIC, horaInicio: '10:00' }),
          ),
      ]);

      expect(respuestas[0]?.status, respuestas[0]?.texto.slice(0, 300)).toBe(200);
      expect(codigo(respuestas[1] as RespuestaApi)).toEqual([409, 'ENTRENADOR_OCUPADO']);
      expect(detallesDe(respuestas[1] as RespuestaApi)['choque']).toMatchObject({ tipo: 'RECUPERACION' });
    });

    it('con la particular primero: la particular 201 y la asignación ENTRENADOR_OCUPADO con tipo CLASE_PARTICULAR; no queda ninguna recuperación', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' });
      const persona = await sembrarPersona(A());
      const sesiones = en(ctx, esc, ctx.reloj.ahora());

      const respuestas = await cruce(A(), exclusivo(), [
        () =>
          crearClaseApi(
            ctx,
            sesiones.admin2,
            cuerpoAlta(persona.id, esc.e.entrenadorA.id, { fecha: SABADO_12_DIC, horaInicio: '10:00' }),
          ),
        () =>
          asignarRecuperacionApi(
            ctx,
            sesiones.admin,
            cierre.id,
            esc.lunes19.id,
            cuerpoRecuperacion({ horaInicio: '10:00' }),
          ),
      ]);

      expect(respuestas[0]?.status, respuestas[0]?.texto.slice(0, 300)).toBe(201);
      expect(codigo(respuestas[1] as RespuestaApi)).toEqual([409, 'ENTRENADOR_OCUPADO']);
      expect(detallesDe(respuestas[1] as RespuestaApi)['choque']).toMatchObject({ tipo: 'CLASE_PARTICULAR' });
      expect(await leerRecuperaciones(A())).toEqual([]);
    });
  });

  describe('una asignación y el registro de un cierre en esa franja', () => {
    const cierreDelSabado = () => cuerpoCierre({ fecha: SABADO_12_DIC, horaInicio: '19:00', horaFin: '20:00' });

    it('con la asignación primero: 200 y el cierre RECUPERACION_EN_EL_CIERRE', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' });

      const respuestas = await cruce(A(), exclusivo(), [
        () => asignarRecuperacionApi(ctx, esc.cookies.admin, cierre.id, esc.lunes19.id, cuerpoRecuperacion()),
        () => registrarCierreApi(ctx, esc.cookies.admin2, cierreDelSabado()),
      ]);

      expect(respuestas[0]?.status, respuestas[0]?.texto.slice(0, 300)).toBe(200);
      expect(codigo(respuestas[1] as RespuestaApi)).toEqual([409, 'RECUPERACION_EN_EL_CIERRE']);
      expect(await leerCierres(A())).toHaveLength(1);
    });

    it('con el cierre primero: 201 y la asignación HORARIO_CERRADO; no queda ninguna recuperación', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' });

      const respuestas = await cruce(A(), exclusivo(), [
        () => registrarCierreApi(ctx, esc.cookies.admin2, cierreDelSabado()),
        () => asignarRecuperacionApi(ctx, esc.cookies.admin, cierre.id, esc.lunes19.id, cuerpoRecuperacion()),
      ]);

      expect(respuestas[0]?.status, respuestas[0]?.texto.slice(0, 300)).toBe(201);
      expect(codigo(respuestas[1] as RespuestaApi)).toEqual([409, 'HORARIO_CERRADO']);
      expect(await leerRecuperaciones(A())).toEqual([]);
    });
  });
});
