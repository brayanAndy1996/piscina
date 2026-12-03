// spec: 016-clases-particulares (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_CLASE_CANCELADA,
  AHORA_016,
  cancelarClaseApi,
  camposConError,
  claseDe,
  codigoDe,
  cobrarEnEfectivoApi,
  cuerpoCancelacion,
  cuerpoCobroDeClase,
  detallesDe,
  type Escenario016,
  instantaneaCompleta,
  leerClasePorId,
  leerPagosDeClases,
  porCobrarApi,
  prepararEscenarioDe016,
  sembrarClase,
  sembrarPagoDeClase,
} from '../../utilidades/escenario-clases-particulares';
import type { Objeto } from '../../utilidades/inscripciones';

// Criterio 14 (crítico, 8.8, DR-7): `POST /api/clases-particulares/{id}/cancelacion` con `{ motivo }` (3 a 200 caracteres visibles) pasa una `CREADA` o una `AUTORIZADA` sin pago abierto a `CANCELADA` y responde 200. Con un pago pendiente, 409 `PAGO_EN_VERIFICACION` (primero se rechaza el comprobante, DR-12 de 007); `PAGADA` o `REALIZADA`,
// 409 `CLASE_PARTICULAR_NO_CANCELABLE` con `detalles.estado` (DR-7); ya `CANCELADA`, 200 sin escribir ni auditar. Toma las filas en el orden del cobro (criterio 26, en `concurrencia.test.ts`).
// Lecturas estrictas elegidas: (1) un pago `RECHAZADO` no es un pago abierto: una `AUTORIZADA` cuyo último pago fue rechazado se cancela; (2) el motivo se guarda recortado; (3) una cancelación repetida (200) conserva el motivo y el instante de la primera; (4) el 409 por pago pendiente va antes que ningún otro cambio de la clase y no escribe; (5) el estado de la clase decide antes que el pago
// (una PAGADA responde `CLASE_PARTICULAR_NO_CANCELABLE`, no `PAGO_EN_VERIFICACION`).

describe('cancelar una clase particular (criterio 14)', () => {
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
  const cancelar = (id: string, cuerpo: Objeto = cuerpoCancelacion(), cookie: string | undefined = esc.cookies.admin) =>
    cancelarClaseApi(ctx, cookie, id, cuerpo);

  describe('lo que se cancela', () => {
    it.each(['CREADA', 'AUTORIZADA'] as const)(
      'una clase %s sin pago abierto pasa a CANCELADA: 200 con { claseParticular }, con quién, cuándo y por qué',
      async (estado) => {
        const clase = await sembrarClase(esc, { estado });

        const respuesta = await cancelar(clase.id, { motivo: '  La persona viaja esa semana  ' }, esc.cookies.admin2);

        expect(respuesta.status, respuesta.texto).toBe(200);
        expect(Object.keys(respuesta.body ?? {})).toEqual(['claseParticular']);
        expect(claseDe(respuesta)).toMatchObject({
          id: clase.id,
          estado: 'CANCELADA',
          cancelacion: { en: AHORA_016.toISOString(), motivo: 'La persona viaja esa semana' },
        });
        const fila = await leerClasePorId(A(), clase.id);
        expect(fila).toMatchObject({
          estado: 'CANCELADA',
          cancelada_por: esc.e.adminA2.id,
          motivo_cancelacion: 'La persona viaja esa semana',
          precio: '50.00',
          alumno_id: clase.alumnoId,
        });
        expect(fila.cancelada_en?.getTime()).toBe(AHORA_016.getTime());
        expect(fila.actualizado_en.getTime()).toBe(AHORA_016.getTime());
      },
    );

    it('una AUTORIZADA cuyo último pago fue rechazado se cancela (un pago rechazado no es abierto)', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
      await sembrarPagoDeClase(esc, clase, { estado: 'RECHAZADO' });

      const respuesta = await cancelar(clase.id);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(claseDe(respuesta).estado).toBe('CANCELADA');
      expect((await leerPagosDeClases(A())).map((p) => p.estado)).toEqual(['RECHAZADO']);
    });

    it('el motivo de 3 y de 200 caracteres se acepta', async () => {
      const una = await sembrarClase(esc, { estado: 'CREADA' });
      const otra = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '13:00' });

      expect((await cancelar(una.id, { motivo: 'abc' })).status).toBe(200);
      expect((await cancelar(otra.id, { motivo: 'm'.repeat(200) })).status).toBe(200);
    });

    it('una clase cancelada ya no aparece en «por cobrar» y no se cobra (409 CLASE_PARTICULAR_NO_COBRABLE)', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
      await cancelar(clase.id);

      const lista = await porCobrarApi(ctx, esc.cookies.secretaria);
      const cobro = await cobrarEnEfectivoApi(ctx, esc.cookies.secretaria, clase.id, cuerpoCobroDeClase('50'));

      expect((lista.body?.['clasesParticulares'] as { id: string }[]).map((c) => c.id)).not.toContain(clase.id);
      expect([cobro.status, codigoDe(cobro)]).toEqual([409, 'CLASE_PARTICULAR_NO_COBRABLE']);
      expect(await leerPagosDeClases(A())).toEqual([]);
    });
  });

  describe('lo que no se cancela', () => {
    it('una AUTORIZADA con un pago pendiente de verificación responde 409 PAGO_EN_VERIFICACION y no cambia nada (primero se rechaza el comprobante)', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
      await sembrarPagoDeClase(esc, clase);
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await cancelar(clase.id);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'PAGO_EN_VERIFICACION']);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_CANCELADA)).toEqual([]);
    });

    it.each(['PAGADA', 'REALIZADA'] as const)(
      'una clase %s responde 409 CLASE_PARTICULAR_NO_CANCELABLE con detalles.estado y no cambia nada (no hay devoluciones)',
      async (estado) => {
        const clase = await sembrarClase(esc, { estado });
        const antes = await instantaneaCompleta(ctx, esc);

        const respuesta = await cancelar(clase.id);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([
          409,
          'CLASE_PARTICULAR_NO_CANCELABLE',
        ]);
        expect(detallesDe(respuesta)['estado']).toBe(estado);
        expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      },
    );

    it('rechazado el comprobante en verificación, la clase vuelve a poder cancelarse', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
      const pago = await sembrarPagoDeClase(esc, clase);
      const bloqueada = await cancelar(clase.id);
      const rechazo = await ctx.http.post(
        `/api/pagos/${pago.id}/rechazo`,
        { motivo: 'La imagen no se lee' },
        { cookie: esc.cookies.admin },
      );

      const despues = await cancelar(clase.id);

      expect([bloqueada.status, codigoDe(bloqueada)]).toEqual([409, 'PAGO_EN_VERIFICACION']);
      expect(rechazo.status, rechazo.texto).toBe(200);
      expect(despues.status, despues.texto).toBe(200);
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('CANCELADA');
    });
  });

  describe('una clase ya CANCELADA: 200 sin escribir ni auditar', () => {
    it('responde 200 con la clase como está, conservando el motivo, quién y cuándo de la primera cancelación', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA' });
      await cancelar(clase.id, { motivo: 'El primer motivo' });
      const antes = await instantaneaCompleta(ctx, esc);
      const fila = await leerClasePorId(A(), clase.id);

      const repetida = await cancelar(clase.id, { motivo: 'Otro motivo distinto' }, esc.cookies.admin2);

      expect(repetida.status, repetida.texto).toBe(200);
      expect(claseDe(repetida)).toMatchObject({ estado: 'CANCELADA', cancelacion: { motivo: 'El primer motivo' } });
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerClasePorId(A(), clase.id)).toEqual(fila);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_CANCELADA)).toHaveLength(1);
    });

    it('una clase sembrada como CANCELADA responde 200 sin cambiar nada', async () => {
      const clase = await sembrarClase(esc, { estado: 'CANCELADA' });
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await cancelar(clase.id);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });
  });

  describe('el cuerpo: 400 SOLICITUD_INVALIDA', () => {
    it.each([
      ['sin motivo', {}],
      ['un motivo de 2 caracteres', { motivo: 'ab' }],
      ['un motivo de solo espacios', { motivo: '       ' }],
      ['un motivo de 201 caracteres', { motivo: 'm'.repeat(201) }],
      ['un motivo que no es texto', { motivo: 12345 }],
    ] as [string, Objeto][])('%s', async (_nombre, cuerpo) => {
      const clase = await sembrarClase(esc, { estado: 'CREADA' });
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await cancelar(clase.id, cuerpo);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(respuesta)).toContain('motivo');
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it.each([
      ['la academia', { academiaId: randomUUID() }],
      ['el estado', { estado: 'CANCELADA' }],
      ['quién cancela', { canceladaPor: randomUUID() }],
    ] as [string, Objeto][])(
      '%s en el cuerpo es un campo de más y responde 400, sin cancelar',
      async (_nombre, extra) => {
        const clase = await sembrarClase(esc, { estado: 'CREADA' });

        const respuesta = await cancelar(clase.id, { ...cuerpoCancelacion(), ...extra });

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
        expect((await leerClasePorId(A(), clase.id)).estado).toBe('CREADA');
      },
    );
  });
});
