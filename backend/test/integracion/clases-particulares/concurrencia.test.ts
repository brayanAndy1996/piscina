// spec: 016-clases-particulares (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 15 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): el administrador abre su caja de hoy (cada persona cobra con la suya) para los cobros que hace. Lo demás no cambia.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cuerpoCierre, leerCajas, leerMovimientos, retenerCaja, rutaCaja } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { crearCajaDePrueba } from '../../utilidades/caja';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_CAJA_INGRESO,
  ACCION_CLASE_CANCELADA,
  ACCION_PAGO_APROBADO,
  ACCION_PAGO_RECHAZADO,
  ACCION_PAGO_REGISTRADO,
  aprobarPagoApi,
  cancelarClaseApi,
  claseDe,
  cobrarEnEfectivoApi,
  codigoDe,
  comprobarInvariantesDeClases,
  crearClaseApi,
  cruce,
  cuerpoAlta,
  cuerpoCancelacion,
  cuerpoCobroDeClase,
  cuerpoReprogramacion,
  datosDeComprobanteDeClase,
  detallesDe,
  type Escenario016,
  FECHA_CLASE,
  leerClasePorId,
  leerClases,
  leerIngresosDeClases,
  leerPagosDeClases,
  prepararEscenarioDe016,
  rechazarPagoApi,
  reprogramarClaseApi,
  retenerClase,
  retenerPersona,
  retenerUsuario,
  sembrarClase,
  sembrarPagoDeClase,
  sembrarPersona,
  sinErroresDelServidor,
  subirComprobanteDeClase,
} from '../../utilidades/escenario-clases-particulares';
import { cuerpoCobro, rutaCobro, sembrarCobrable } from '../../utilidades/escenario-pagos';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import { crearEntrenadorDePrueba } from '../../utilidades/planes-clases';

// Criterio 26 (crítico, «Orden de bloqueos con la caja» de 006, RN-13): toda transacción sobre una clase particular toma, en este orden, `usuarios` (actor, y el entrenador si se asigna) → `alumnos` (`FOR UPDATE`; el alta, `FOR SHARE`) → `clases_particulares` (`FOR UPDATE`) → `pagos` de la
// clase (`FOR UPDATE`) → la caja, al final. Pruebas deterministas (espera comprobada con `pg_blocking_pids`, que lee `pg_locks`), sin `40P01` ni 500: dos cobros con claves distintas (uno 201 y el otro `CLASE_PARTICULAR_YA_PAGADA`); un cobro en efectivo y un comprobante (uno gana y el otro 409);
// un cobro y una cancelación (o el cobro 201 y la cancelación `CLASE_PARTICULAR_NO_CANCELABLE`, o la cancelación 200 y el cobro `CLASE_PARTICULAR_NO_COBRABLE`); una aprobación y una cancelación; un cobro y una reprogramación (los dos 200 o 201); y, a la vez, el cobro de una particular
// y el de una solicitud del mismo alumno, un cierre de caja, la desactivación del entrenador y el alta de otra particular del mismo entrenador. Nunca queda una clase `PAGADA` sin su pago confirmado ni un pago confirmado de una clase que no está `PAGADA` o `REALIZADA`.
// Lecturas estrictas elegidas: (1) la prueba retiene con `FOR UPDATE` una fila que las dos operaciones necesitan (la clase; la persona; la caja; la fila del entrenador), envía las dos en un orden conocido (cada una cuando la anterior ya está esperando, así se sabe quién llegó primero a la cola de
// bloqueos), comprueba que las dos esperan y suelta: gana la que llegó primero, y el resultado de la otra es el que la spec nombra para ese orden; (2) «el cobro y la cancelación»: en cualquier orden, ninguna escribe la mitad: una clase `PAGADA` no se cancela (`CLASE_PARTICULAR_NO_CANCELABLE`, el estado decide antes que
// el pago) y una `CANCELADA` no se cobra (`CLASE_PARTICULAR_NO_COBRABLE`); (3) el comprobante primero deja el pago `PENDIENTE_VERIFICACION` y el cobro en efectivo responde `PAGO_EN_VERIFICACION`; (4) el cierre que llega primero cierra la caja y el cobro responde `SIN_CAJA_ABIERTA`; el cobro que llega primero entra a
// la caja y el cierre (que había visto 0 movimientos) responde 409; (5) la desactivación del entrenador no necesita nada de lo que toma el cobro, así que se corre a la vez, sin retención, varias veces: solo se exige que no haya error y que las dos terminen; (6) el alta que llega primero a la fila del
// entrenador gana: si la desactivación llegó antes, el alta responde `ENTRENADOR_NO_VALIDO`; si llegó después, el alta se crea y la desactivación responde 200 (las clases no cambian).

describe('las clases particulares a la vez: orden de bloqueos, un solo ganador y sin interbloqueos (criterio 26)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016(ctx);
    // Cada persona cobra con su caja (030): el administrador abre la suya además de la de la secretaria de la escena.
    await crearCajaDePrueba(esc.e.A.id, esc.e.adminA.id, { monto_inicial: '100.00' });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const autorizada = (sobre: Parameters<typeof sembrarClase>[1] = {}) =>
    sembrarClase(esc, { estado: 'AUTORIZADA', ...sobre });
  const cobrar = (claseId: string, cookie: string | undefined = esc.cookies.secretaria) =>
    cobrarEnEfectivoApi(ctx, cookie, claseId, cuerpoCobroDeClase('50'));
  const subir = (claseId: string, cookie: string | undefined = esc.cookies.secretaria) =>
    subirComprobanteDeClase(ctx, claseId, { cookie, datos: datosDeComprobanteDeClase(), plazoMs: 25_000 });
  const cancelar = (claseId: string, cookie: string | undefined = esc.cookies.admin) =>
    cancelarClaseApi(ctx, cookie, claseId, cuerpoCancelacion());
  const reprogramar = (claseId: string, cookie: string | undefined = esc.cookies.admin) =>
    reprogramarClaseApi(ctx, cookie, claseId, cuerpoReprogramacion(esc.e.entrenadorA.id, { horaInicio: '15:00' }));
  const resumen = (r: RespuestaApi): [number, string | undefined] => [r.status, codigoDe(r)];
  const dos = (r: RespuestaApi[]) => r as [RespuestaApi, RespuestaApi];
  const textos = (r: RespuestaApi[]) => r.map((x) => x.texto.slice(0, 200)).join(' | ');

  describe('sobre la misma clase', () => {
    it('dos cobros con claves distintas: el primero 201 y el otro 409 CLASE_PARTICULAR_YA_PAGADA; queda un pago, un movimiento y un ticket', async () => {
      const clase = await autorizada();

      const resultados = dos(
        await cruce(A(), retenerClase(A(), clase.id), [
          () => cobrar(clase.id, esc.cookies.secretaria),
          () => cobrar(clase.id, esc.cookies.admin),
        ]),
      );

      expect([resumen(resultados[0])[0], resumen(resultados[1])], textos(resultados)).toEqual([
        201,
        [409, 'CLASE_PARTICULAR_YA_PAGADA'],
      ]);
      expect(await leerPagosDeClases(A())).toHaveLength(1);
      expect(await leerMovimientos(A())).toHaveLength(1);
      expect((await leerPagosDeClases(A()))[0]?.numero_ticket).toBe(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO)).toHaveLength(1);
      await comprobarInvariantesDeClases(A());
    });

    it('un cobro en efectivo y después un comprobante: el cobro 201 y el comprobante 409 CLASE_PARTICULAR_YA_PAGADA; no queda archivo ni pago pendiente', async () => {
      const clase = await autorizada();

      const resultados = dos(
        await cruce(A(), retenerClase(A(), clase.id), [
          () => cobrar(clase.id),
          () => subir(clase.id, esc.cookies.admin),
        ]),
      );

      expect([resultados[0].status, resumen(resultados[1])], textos(resultados)).toEqual([
        201,
        [409, 'CLASE_PARTICULAR_YA_PAGADA'],
      ]);
      expect((await leerPagosDeClases(A())).map((p) => [p.metodo, p.estado])).toEqual([['EFECTIVO', 'CONFIRMADO']]);
      expect(await leerAuditoriaDeAcademia(A(), 'PAGO_COMPROBANTE_REGISTRADO')).toEqual([]);
      await comprobarInvariantesDeClases(A());
    });

    it('un comprobante y después un cobro en efectivo: el comprobante 201 (pendiente) y el cobro 409 PAGO_EN_VERIFICACION; no entra nada a la caja', async () => {
      const clase = await autorizada();

      const resultados = dos(
        await cruce(A(), retenerClase(A(), clase.id), [
          () => subir(clase.id),
          () => cobrar(clase.id, esc.cookies.admin),
        ]),
      );

      expect([resultados[0].status, resumen(resultados[1])], textos(resultados)).toEqual([
        201,
        [409, 'PAGO_EN_VERIFICACION'],
      ]);
      expect((await leerPagosDeClases(A())).map((p) => p.estado)).toEqual(['PENDIENTE_VERIFICACION']);
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('AUTORIZADA');
      expect(await leerMovimientos(A())).toEqual([]);
      await comprobarInvariantesDeClases(A());
    });

    it('un cobro y después una cancelación: el cobro 201 y la cancelación 409 CLASE_PARTICULAR_NO_CANCELABLE (la clase queda PAGADA)', async () => {
      const clase = await autorizada();

      const resultados = dos(
        await cruce(A(), retenerClase(A(), clase.id), [() => cobrar(clase.id), () => cancelar(clase.id)]),
      );

      expect([resultados[0].status, resumen(resultados[1])], textos(resultados)).toEqual([
        201,
        [409, 'CLASE_PARTICULAR_NO_CANCELABLE'],
      ]);
      expect(detallesDe(resultados[1])['estado']).toBe('PAGADA');
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('PAGADA');
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_CANCELADA)).toEqual([]);
      await comprobarInvariantesDeClases(A());
    });

    it('una cancelación y después un cobro: la cancelación 200 y el cobro 409 CLASE_PARTICULAR_NO_COBRABLE (la clase queda CANCELADA, sin pago ni ingreso)', async () => {
      const clase = await autorizada();

      const resultados = dos(
        await cruce(A(), retenerClase(A(), clase.id), [() => cancelar(clase.id), () => cobrar(clase.id)]),
      );

      expect([resultados[0].status, resumen(resultados[1])], textos(resultados)).toEqual([
        200,
        [409, 'CLASE_PARTICULAR_NO_COBRABLE'],
      ]);
      expect(detallesDe(resultados[1])['estado']).toBe('CANCELADA');
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('CANCELADA');
      expect(await leerPagosDeClases(A())).toEqual([]);
      expect(await leerMovimientos(A())).toEqual([]);
      await comprobarInvariantesDeClases(A());
    });

    it('una aprobación y después una cancelación: la aprobación 200 y la cancelación 409 CLASE_PARTICULAR_NO_CANCELABLE (la clase queda PAGADA)', async () => {
      const clase = await autorizada();
      const pendiente = await sembrarPagoDeClase(esc, clase);

      const resultados = dos(
        await cruce(A(), retenerClase(A(), clase.id), [
          () => aprobarPagoApi(ctx, esc.cookies.secretaria, pendiente.id),
          () => cancelar(clase.id),
        ]),
      );

      expect([resultados[0].status, resumen(resultados[1])], textos(resultados)).toEqual([
        200,
        [409, 'CLASE_PARTICULAR_NO_CANCELABLE'],
      ]);
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('PAGADA');
      expect(await leerIngresosDeClases(A())).toHaveLength(1);
      await comprobarInvariantesDeClases(A());
    });

    it('una cancelación y después una aprobación: la cancelación 409 PAGO_EN_VERIFICACION (primero se rechaza el comprobante) y la aprobación 200 (la clase queda PAGADA)', async () => {
      const clase = await autorizada();
      const pendiente = await sembrarPagoDeClase(esc, clase);

      const resultados = dos(
        await cruce(A(), retenerClase(A(), clase.id), [
          () => cancelar(clase.id),
          () => aprobarPagoApi(ctx, esc.cookies.secretaria, pendiente.id),
        ]),
      );

      expect([resumen(resultados[0]), resultados[1].status], textos(resultados)).toEqual([
        [409, 'PAGO_EN_VERIFICACION'],
        200,
      ]);
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('PAGADA');
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_CANCELADA)).toEqual([]);
      await comprobarInvariantesDeClases(A());
    });

    it('una aprobación y después un rechazo del mismo pago: la aprobación 200 y el rechazo 409 PAGO_YA_CONFIRMADO', async () => {
      const clase = await autorizada();
      const pendiente = await sembrarPagoDeClase(esc, clase);

      const resultados = dos(
        await cruce(A(), retenerClase(A(), clase.id), [
          () => aprobarPagoApi(ctx, esc.cookies.secretaria, pendiente.id),
          () => rechazarPagoApi(ctx, esc.cookies.admin, pendiente.id),
        ]),
      );

      expect([resultados[0].status, resumen(resultados[1])], textos(resultados)).toEqual([
        200,
        [409, 'PAGO_YA_CONFIRMADO'],
      ]);
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('PAGADA');
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_RECHAZADO)).toEqual([]);
      await comprobarInvariantesDeClases(A());
    });

    it('un rechazo y después una aprobación del mismo pago: el rechazo 200 y la aprobación 409 PAGO_YA_RECHAZADO (la clase sigue AUTORIZADA, sin ingreso)', async () => {
      const clase = await autorizada();
      const pendiente = await sembrarPagoDeClase(esc, clase);

      const resultados = dos(
        await cruce(A(), retenerClase(A(), clase.id), [
          () => rechazarPagoApi(ctx, esc.cookies.admin, pendiente.id),
          () => aprobarPagoApi(ctx, esc.cookies.secretaria, pendiente.id),
        ]),
      );

      expect([resultados[0].status, resumen(resultados[1])], textos(resultados)).toEqual([
        200,
        [409, 'PAGO_YA_RECHAZADO'],
      ]);
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('AUTORIZADA');
      expect(await leerIngresosDeClases(A())).toEqual([]);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_APROBADO)).toEqual([]);
      await comprobarInvariantesDeClases(A());
    });

    it.each([
      ['el cobro primero', true],
      ['la reprogramación primero', false],
    ])(
      'un cobro y una reprogramación (%s): 201 y 200; la clase queda PAGADA con el horario nuevo y un solo pago',
      async (_orden, cobroPrimero) => {
        const clase = await autorizada();
        const operaciones = [() => cobrar(clase.id), () => reprogramar(clase.id)];
        if (!cobroPrimero) operaciones.reverse();

        const resultados = dos(await cruce(A(), retenerClase(A(), clase.id), operaciones));

        const [cobro, reprogramacion] = cobroPrimero ? resultados : [resultados[1], resultados[0]];
        expect([cobro.status, reprogramacion.status], textos(resultados)).toEqual([201, 200]);
        expect(await leerClasePorId(A(), clase.id)).toMatchObject({ estado: 'PAGADA', hora_inicio: '15:00' });
        expect(await leerPagosDeClases(A())).toHaveLength(1);
        expect(await leerMovimientos(A())).toHaveLength(1);
        await comprobarInvariantesDeClases(A());
      },
    );

    it('cinco clases, cada una con un cobro, un comprobante, una cancelación y una reprogramación a la vez y sin retención: ninguna respuesta es 5xx ni de interbloqueo, y nunca queda una clase PAGADA sin su pago ni un pago confirmado de otra', async () => {
      for (let i = 0; i < 5; i++) {
        const clase = await autorizada({ horaInicio: `${String(8 + i * 2).padStart(2, '0')}:00` });

        const respuestas = await Promise.all([
          cobrar(clase.id),
          subir(clase.id, esc.cookies.admin),
          cancelar(clase.id),
          reprogramar(clase.id, esc.cookies.admin2),
        ]);

        sinErroresDelServidor(respuestas);
        await comprobarInvariantesDeClases(A());
      }
      for (const clase of await leerClases(A())) {
        const pagos = (await leerPagosDeClases(A())).filter((p) => p.clase_particular_id === clase.id);
        expect(pagos.filter((p) => p.estado !== 'RECHAZADO').length).toBeLessThanOrEqual(1);
      }
    });
  });

  describe('a la vez con el cobro de una clase particular', () => {
    it.each([
      ['el cobro de la particular primero', true],
      ['el cobro de la solicitud primero', false],
    ])(
      'el cobro de una solicitud de la misma persona (%s): 201 los dos, con los tickets 1 y 2 y dos ingresos',
      async (_orden, particularPrimero) => {
        const solicitud = await sembrarCobrable(esc.e);
        const clase = await autorizada({ alumnoId: solicitud.alumnoId });
        const cobroDeLaSolicitud = () =>
          ctx.http.post(rutaCobro(solicitud.solicitudId), cuerpoCobro('42.00'), { cookie: esc.cookies.admin });
        const operaciones = [() => cobrar(clase.id), cobroDeLaSolicitud];
        if (!particularPrimero) operaciones.reverse();

        const resultados = await cruce(A(), retenerPersona(A(), solicitud.alumnoId), operaciones);

        expect(
          resultados.map((r) => r.status),
          textos(resultados),
        ).toEqual([201, 201]);
        expect(
          (await leerPagos(A())).map((p) => p.numero_ticket).sort(),
          'los tickets son 1 y 2 en el orden en que se confirmaron',
        ).toEqual([1, 2]);
        expect(await leerMovimientos(A())).toHaveLength(2);
        expect((await leerClasePorId(A(), clase.id)).estado).toBe('PAGADA');
        await comprobarInvariantesDeClases(A());
      },
    );

    it('un cierre de caja después del cobro (el cobro llega primero a la caja): el cobro 201 y el cierre 409 (había visto 0 movimientos); la caja sigue abierta con el ingreso', async () => {
      const clase = await autorizada();
      const cierre = () => ctx.http.post(rutaCaja(esc.cajaA, '/cierre'), cuerpoCierre(), { cookie: esc.cookies.admin });

      const resultados = dos(await cruce(A(), retenerCaja(A(), esc.cajaA), [() => cobrar(clase.id), cierre]));

      expect([resultados[0].status, resultados[1].status], textos(resultados)).toEqual([201, 409]);
      expect((await leerCajas(A())).find((c) => c.id === esc.cajaA)?.estado).toBe('ABIERTA');
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CAJA_INGRESO)).toHaveLength(1);
      await comprobarInvariantesDeClases(A());
    });

    it('un cierre de caja antes del cobro (el cierre llega primero a la caja): el cierre 200 y el cobro 409 SIN_CAJA_ABIERTA; no queda pago, ingreso ni clase PAGADA', async () => {
      const clase = await autorizada();
      const cierre = () => ctx.http.post(rutaCaja(esc.cajaA, '/cierre'), cuerpoCierre(), { cookie: esc.cookies.admin });

      const resultados = dos(await cruce(A(), retenerCaja(A(), esc.cajaA), [cierre, () => cobrar(clase.id)]));

      expect([resultados[0].status, resumen(resultados[1])], textos(resultados)).toEqual([
        200,
        [409, 'SIN_CAJA_ABIERTA'],
      ]);
      expect((await leerCajas(A())).find((c) => c.id === esc.cajaA)?.estado).toBe('CERRADA');
      expect(await leerPagosDeClases(A())).toEqual([]);
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('AUTORIZADA');
      await comprobarInvariantesDeClases(A());
    });

    it('la desactivación del entrenador de la clase, tres veces a la vez con el cobro y sin retención: los cobros 201, las desactivaciones 200 y las clases no cambian de entrenador', async () => {
      for (let i = 0; i < 3; i++) {
        const entrenador = await crearEntrenadorDePrueba(A(), {
          nombres: `Entrenador${i}`,
          apellidos: 'De la carrera',
        });
        const clase = await autorizada({
          entrenadorId: entrenador.id,
          horaInicio: `${String(8 + i * 2).padStart(2, '0')}:00`,
        });

        const [cobro, desactivacion] = await Promise.all([
          cobrar(clase.id),
          ctx.http.post(`/api/usuarios/${entrenador.id}/desactivar`, {}, { cookie: esc.cookies.admin2 }),
        ]);

        sinErroresDelServidor([cobro, desactivacion]);
        expect([cobro.status, desactivacion.status], `${cobro.texto} | ${desactivacion.texto}`).toEqual([201, 200]);
        expect(await leerClasePorId(A(), clase.id)).toMatchObject({ estado: 'PAGADA', entrenador_id: entrenador.id });
      }
      await comprobarInvariantesDeClases(A());
    });

    it.each([
      ['el cobro primero', true],
      ['el alta primero', false],
    ])(
      'el alta de otra clase particular de la misma persona y del mismo entrenador (%s): 201 los dos; la primera PAGADA y la nueva CREADA',
      async (_orden, cobroPrimero) => {
        const clase = await autorizada();
        const alta = () =>
          crearClaseApi(
            ctx,
            esc.cookies.admin,
            cuerpoAlta(clase.alumnoId, esc.e.entrenadorA.id, { horaInicio: '12:00', fecha: FECHA_CLASE }),
          );
        const operaciones = [() => cobrar(clase.id), alta];
        if (!cobroPrimero) operaciones.reverse();

        const resultados = await cruce(A(), retenerPersona(A(), clase.alumnoId), operaciones);

        expect(
          resultados.map((r) => r.status),
          textos(resultados),
        ).toEqual([201, 201]);
        expect((await leerClasePorId(A(), clase.id)).estado).toBe('PAGADA');
        const clases = await leerClases(A());
        expect(clases).toHaveLength(2);
        expect(clases.map((c) => c.estado).sort()).toEqual(['CREADA', 'PAGADA']);
        await comprobarInvariantesDeClases(A());
      },
    );
  });

  describe('el entrenador a la vez', () => {
    it('el alta y después la desactivación del entrenador (el alta llega primero a su fila): el alta 201 y la desactivación 200; la clase nace con el entrenador que ya quedó inactivo', async () => {
      const persona = await sembrarPersona(A());
      const entrenador = esc.entrenadorA2;

      const resultados = dos(
        await cruce(A(), retenerUsuario(A(), entrenador.id), [
          () => crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(persona.id, entrenador.id)),
          () => ctx.http.post(`/api/usuarios/${entrenador.id}/desactivar`, {}, { cookie: esc.cookies.admin2 }),
        ]),
      );

      expect([resultados[0].status, resultados[1].status], textos(resultados)).toEqual([201, 200]);
      expect(claseDe(resultados[0]).entrenador.id).toBe(entrenador.id);
      expect(await leerClases(A())).toHaveLength(1);
    });

    it('la desactivación y después el alta (la desactivación llega primero a su fila): la desactivación 200 y el alta 409 ENTRENADOR_NO_VALIDO; no queda clase', async () => {
      const persona = await sembrarPersona(A());
      const entrenador = esc.entrenadorA2;

      const resultados = dos(
        await cruce(A(), retenerUsuario(A(), entrenador.id), [
          () => ctx.http.post(`/api/usuarios/${entrenador.id}/desactivar`, {}, { cookie: esc.cookies.admin2 }),
          () => crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(persona.id, entrenador.id)),
        ]),
      );

      expect([resultados[0].status, resumen(resultados[1])], textos(resultados)).toEqual([
        200,
        [409, 'ENTRENADOR_NO_VALIDO'],
      ]);
      expect(await leerClases(A())).toEqual([]);
    });

    it('dos altas del mismo entrenador con horarios que se cruzan: la primera 201 y la otra 409 ENTRENADOR_OCUPADO con el choque; queda una sola clase', async () => {
      const una = await sembrarPersona(A());
      const otra = await sembrarPersona(A());
      const entrenador = esc.entrenadorA2;

      const resultados = dos(
        await cruce(A(), retenerUsuario(A(), entrenador.id), [
          () => crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(una.id, entrenador.id, { horaInicio: '10:00' })),
          () => crearClaseApi(ctx, esc.cookies.admin2, cuerpoAlta(otra.id, entrenador.id, { horaInicio: '10:30' })),
        ]),
      );

      expect([resultados[0].status, resumen(resultados[1])], textos(resultados)).toEqual([
        201,
        [409, 'ENTRENADOR_OCUPADO'],
      ]);
      expect(detallesDe(resultados[1])['choque']).toMatchObject({ tipo: 'CLASE_PARTICULAR', fecha: FECHA_CLASE });
      const clases = await leerClases(A());
      expect(clases).toHaveLength(1);
      expect(clases[0]).toMatchObject({ alumno_id: una.id, hora_inicio: '10:00' });
    });

    it('dos altas con horarios que se cruzan pero con entrenadores distintos, a la vez: las dos 201', async () => {
      const persona = await sembrarPersona(A());

      const resultados = await cruce(A(), retenerPersona(A(), persona.id), [
        () =>
          crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(persona.id, esc.entrenadorA2.id, { horaInicio: '10:00' })),
        () =>
          crearClaseApi(ctx, esc.cookies.admin2, cuerpoAlta(persona.id, esc.e.entrenadorA.id, { horaInicio: '10:30' })),
      ]);

      expect(
        resultados.map((r) => r.status),
        textos(resultados),
      ).toEqual([201, 201]);
      expect(await leerClases(A())).toHaveLength(2);
    });
  });
});
