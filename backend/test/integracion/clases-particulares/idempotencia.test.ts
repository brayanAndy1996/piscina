// spec: 016-clases-particulares (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerMovimientos } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_CAJA_INGRESO,
  ACCION_CLASE_AUTORIZADA,
  ACCION_CLASE_CANCELADA,
  ACCION_CLASE_CREADA,
  ACCION_CLASE_REPROGRAMADA,
  ACCION_PAGO_APROBADO,
  ACCION_PAGO_COMPROBANTE_REGISTRADO,
  ACCION_PAGO_REGISTRADO,
  aprobarPagoApi,
  autorizarClaseApi,
  cancelarClaseApi,
  claseDe,
  cobrarEnEfectivoApi,
  comprobarInvariantesDeClases,
  crearClaseApi,
  cruce,
  cuerpoAlta,
  cuerpoCancelacion,
  cuerpoCobroDeClase,
  cuerpoReprogramacion,
  datosDeComprobanteDeClase,
  type Escenario016,
  leerClasePorId,
  leerClases,
  leerIngresosDeClases,
  leerPagosDeClases,
  pagoDeRespuesta,
  prepararEscenarioDe016,
  reprogramarClaseApi,
  retenerClase,
  retenerUsuario,
  sembrarClase,
  sembrarPagoDeClase,
  sembrarPersona,
  subirComprobanteDeClase,
} from '../../utilidades/escenario-clases-particulares';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import { archivosBajo } from '../../utilidades/inscripciones-005b';

// Criterio 25 (crítico, idempotencia de `CLAUDE.md`): un doble clic o un reintento nunca duplica: el cobro con la misma clave deja un pago, un movimiento, un ticket y una auditoría; el comprobante con la misma clave, un pago y un archivo; aprobar dos veces, un movimiento; el alta con la misma
// clave, una clase; autorizar, cancelar o reprogramar dos veces lo mismo, una auditoría.
// Lecturas estrictas elegidas: (1) «dos veces a la vez» es el doble clic: las dos peticiones llegan juntas a la fila de la clase (o, en el alta, a la fila del entrenador) que retiene la prueba, la espera se comprueba con `pg_blocking_pids` (que lee `pg_locks`) y recién entonces se suelta; (2) la
// que llega primero responde 201 (o 200 si ya estaba hecho) y la otra, 200 con lo mismo: no se fija cuál es cuál, solo que son un 201 y un 200 con el mismo cuerpo; (3) autorizar, cancelar y reprogramar dos veces a la vez responden 200 las dos; (4) ninguna respuesta es 5xx ni habla de un
// interbloqueo.

describe('idempotencia de las escrituras de las clases particulares (criterio 25)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const autorizada = (sobre: Parameters<typeof sembrarClase>[1] = {}) =>
    sembrarClase(esc, { estado: 'AUTORIZADA', ...sobre });
  const estados = (respuestas: readonly { status: number }[]) => respuestas.map((r) => r.status).sort();
  const par = (respuestas: RespuestaApi[]) => respuestas as [RespuestaApi, RespuestaApi];

  describe('el cobro en efectivo', () => {
    it('dos cobros a la vez con la misma clave: un 201 y un 200 con el mismo pago; queda un pago, un movimiento, un ticket y una auditoría', async () => {
      const clase = await autorizada();
      const cuerpo = cuerpoCobroDeClase('50');

      const respuestas = await cruce(A(), retenerClase(A(), clase.id), [
        () => cobrarEnEfectivoApi(ctx, esc.cookies.secretaria, clase.id, cuerpo),
        () => cobrarEnEfectivoApi(ctx, esc.cookies.secretaria, clase.id, cuerpo),
      ]);

      expect(estados(respuestas), respuestas.map((r) => r.texto).join(' | ')).toEqual([200, 201]);
      expect(pagoDeRespuesta(par(respuestas)[0]).id).toBe(pagoDeRespuesta(par(respuestas)[1]).id);
      expect(claseDe(par(respuestas)[0]).estado).toBe('PAGADA');
      expect(claseDe(par(respuestas)[1]).estado).toBe('PAGADA');
      const pagos = await leerPagosDeClases(A());
      expect(pagos).toHaveLength(1);
      expect(pagos[0]).toMatchObject({ estado: 'CONFIRMADO', numero_ticket: 1 });
      expect(await leerMovimientos(A())).toHaveLength(1);
      expect(await leerIngresosDeClases(A())).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO)).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CAJA_INGRESO)).toHaveLength(1);
      await comprobarInvariantesDeClases(A());
    });

    it('tres reintentos seguidos con la misma clave responden 200 con lo mismo y no escriben nada más', async () => {
      const clase = await autorizada();
      const cuerpo = cuerpoCobroDeClase('50');
      const primero = await cobrarEnEfectivoApi(ctx, esc.cookies.secretaria, clase.id, cuerpo);

      for (let i = 0; i < 3; i++) {
        const repetido = await cobrarEnEfectivoApi(ctx, esc.cookies.secretaria, clase.id, cuerpo);

        expect(repetido.status, repetido.texto).toBe(200);
        expect(repetido.body).toEqual(primero.body);
      }
      expect(primero.status, primero.texto).toBe(201);
      expect(await leerPagosDeClases(A())).toHaveLength(1);
      expect(await leerMovimientos(A())).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO)).toHaveLength(1);
    });
  });

  describe('el comprobante de Yape o transferencia', () => {
    it('dos comprobantes a la vez con la misma clave y los mismos datos: un 201 y un 200; queda un pago pendiente, un archivo y una auditoría', async () => {
      const clase = await autorizada();
      const datos = datosDeComprobanteDeClase();
      const subir = () =>
        subirComprobanteDeClase(ctx, clase.id, { cookie: esc.cookies.secretaria, datos, plazoMs: 25_000 });

      const respuestas = await cruce(A(), retenerClase(A(), clase.id), [subir, subir]);

      expect(estados(respuestas), respuestas.map((r) => r.texto).join(' | ')).toEqual([200, 201]);
      expect(pagoDeRespuesta(par(respuestas)[0]).id).toBe(pagoDeRespuesta(par(respuestas)[1]).id);
      const pagos = await leerPagosDeClases(A());
      expect(pagos).toHaveLength(1);
      expect(pagos[0]).toMatchObject({ estado: 'PENDIENTE_VERIFICACION', clase_particular_id: clase.id });
      expect(archivosBajo(ctx.raiz), 'el archivo de la repetición se borra: queda uno solo').toEqual([
        pagos[0]?.comprobante_clave,
      ]);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_COMPROBANTE_REGISTRADO)).toHaveLength(1);
      expect(await leerMovimientos(A())).toEqual([]);
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('AUTORIZADA');
    });
  });

  describe('aprobar dos veces', () => {
    it('dos aprobaciones a la vez del mismo pago (la secretaria y el administrador): 200 las dos con el mismo pago; queda un movimiento, un ticket y una auditoría', async () => {
      const clase = await autorizada();
      const pendiente = await sembrarPagoDeClase(esc, clase);

      const respuestas = await cruce(A(), retenerClase(A(), clase.id), [
        () => aprobarPagoApi(ctx, esc.cookies.secretaria, pendiente.id),
        () => aprobarPagoApi(ctx, esc.cookies.admin, pendiente.id),
      ]);

      expect(estados(respuestas), respuestas.map((r) => r.texto).join(' | ')).toEqual([200, 200]);
      expect(pagoDeRespuesta(par(respuestas)[0])).toEqual(pagoDeRespuesta(par(respuestas)[1]));
      expect(await leerMovimientos(A())).toHaveLength(1);
      expect((await leerPagosDeClases(A())).map((p) => [p.estado, p.numero_ticket])).toEqual([['CONFIRMADO', 1]]);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_APROBADO)).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CAJA_INGRESO)).toHaveLength(1);
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('PAGADA');
      await comprobarInvariantesDeClases(A());
    });
  });

  describe('el alta', () => {
    it('dos altas a la vez con la misma clave y el mismo pedido: un 201 y un 200 con la misma clase; queda una clase y una auditoría de creación', async () => {
      const persona = await sembrarPersona(A());
      const cuerpo = cuerpoAlta(persona.id, esc.entrenadorA2.id);

      const respuestas = await cruce(A(), retenerUsuario(A(), esc.entrenadorA2.id), [
        () => crearClaseApi(ctx, esc.cookies.admin, cuerpo),
        () => crearClaseApi(ctx, esc.cookies.admin, cuerpo),
      ]);

      expect(estados(respuestas), respuestas.map((r) => r.texto).join(' | ')).toEqual([200, 201]);
      expect(claseDe(par(respuestas)[0]).id).toBe(claseDe(par(respuestas)[1]).id);
      expect(await leerClases(A())).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_CREADA)).toHaveLength(1);
    });

    it('la misma clave con otro pedido, a la vez, deja una sola clase: el que llega primero se crea y el otro responde 409 CLAVE_YA_USADA', async () => {
      const persona = await sembrarPersona(A());
      const clave = randomUUID();
      const uno = cuerpoAlta(persona.id, esc.entrenadorA2.id, { claveIdempotencia: clave });
      const otro = cuerpoAlta(persona.id, esc.entrenadorA2.id, { claveIdempotencia: clave, precio: '60' });

      const respuestas = await cruce(A(), retenerUsuario(A(), esc.entrenadorA2.id), [
        () => crearClaseApi(ctx, esc.cookies.admin, uno),
        () => crearClaseApi(ctx, esc.cookies.admin, otro),
      ]);

      expect(respuestas.map((r) => r.status)).toEqual([201, 409]);
      expect(respuestas[1]?.body?.['codigo']).toBe('CLAVE_YA_USADA');
      expect(await leerClases(A())).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_CREADA)).toHaveLength(1);
    });
  });

  describe('autorizar, cancelar y reprogramar dos veces', () => {
    it('dos autorizaciones a la vez: 200 las dos; la clase queda AUTORIZADA con quien la autorizó primero y una sola auditoría', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA' });

      const respuestas = await cruce(A(), retenerClase(A(), clase.id), [
        () => autorizarClaseApi(ctx, esc.cookies.admin, clase.id),
        () => autorizarClaseApi(ctx, esc.cookies.admin2, clase.id),
      ]);

      expect(estados(respuestas), respuestas.map((r) => r.texto).join(' | ')).toEqual([200, 200]);
      const fila = await leerClasePorId(A(), clase.id);
      expect(fila.estado).toBe('AUTORIZADA');
      expect([esc.e.adminA.id, esc.e.adminA2.id]).toContain(fila.autorizada_por);
      const auditoria = await leerAuditoriaDeAcademia(A(), ACCION_CLASE_AUTORIZADA);
      expect(auditoria).toHaveLength(1);
      expect(auditoria[0]?.actor_id).toBe(fila.autorizada_por);
    });

    it('dos cancelaciones a la vez con el mismo motivo: 200 las dos; la clase queda CANCELADA y hay una sola auditoría', async () => {
      const clase = await autorizada();

      const respuestas = await cruce(A(), retenerClase(A(), clase.id), [
        () => cancelarClaseApi(ctx, esc.cookies.admin, clase.id, cuerpoCancelacion()),
        () => cancelarClaseApi(ctx, esc.cookies.admin2, clase.id, cuerpoCancelacion()),
      ]);

      expect(estados(respuestas), respuestas.map((r) => r.texto).join(' | ')).toEqual([200, 200]);
      const fila = await leerClasePorId(A(), clase.id);
      expect(fila).toMatchObject({ estado: 'CANCELADA', motivo_cancelacion: 'La persona no puede asistir' });
      const auditoria = await leerAuditoriaDeAcademia(A(), ACCION_CLASE_CANCELADA);
      expect(auditoria).toHaveLength(1);
      expect(auditoria[0]?.actor_id).toBe(fila.cancelada_por);
    });

    it('dos reprogramaciones a la vez con el mismo pedido: 200 las dos; la clase queda con el horario nuevo y hay una sola auditoría', async () => {
      const clase = await autorizada();
      const cuerpo = cuerpoReprogramacion(esc.e.entrenadorA.id, { horaInicio: '15:00' });

      const respuestas = await cruce(A(), retenerClase(A(), clase.id), [
        () => reprogramarClaseApi(ctx, esc.cookies.admin, clase.id, cuerpo),
        () => reprogramarClaseApi(ctx, esc.cookies.admin2, clase.id, cuerpo),
      ]);

      expect(estados(respuestas), respuestas.map((r) => r.texto).join(' | ')).toEqual([200, 200]);
      expect(await leerClasePorId(A(), clase.id)).toMatchObject({ estado: 'AUTORIZADA', hora_inicio: '15:00' });
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_REPROGRAMADA)).toHaveLength(1);
    });
  });
});
