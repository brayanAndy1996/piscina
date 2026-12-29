// spec: 019-pagos-entrenadores (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 18 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): el pago desde caja sale de la caja abierta del administrador que paga, así que la caja de las pruebas la abre el administrador. Lo demás no cambia.
// Actualizada por la 040 (spec 040-cierre-caja, criterio 15 y P-1): solo desde caja: «otro monto» pasa de un céntimo más a diez céntimos más ("300.10"). El pago externo no cambia.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_CAJA_EGRESO,
  type AppCaja,
  cerrarCajaDePrueba,
  codigoDe,
  crearAppCaja,
  crearCajaDePrueba,
  cuerpoEgreso,
  enLima,
  HOY,
  leerMovimientos,
  type Objeto,
  rutaCaja,
} from '../../utilidades/caja';
import {
  ACCION_PAGO_ANULADO,
  ACCION_PAGO_REGISTRADO,
  cuerpoDesdeCaja,
  cuerpoExterno,
  type Escenario019,
  instantaneaDe019,
  pagoDe,
  prepararEscenario019,
  rutaAnulacion,
  RUTA_PAGOS_ENTRENADORES,
} from '../../utilidades/pagos-entrenadores-api-2';
import { crearEntrenadorDePrueba, leerPagosEntrenadores } from '../../utilidades/pagos-entrenadores';
import { actualizarUsuario, cookieDeUsuario } from '../../utilidades/usuarios';

// Criterio 14 (crítico, regla de idempotencia de `CLAUDE.md`), parte secuencial. Dado un pago registrado con la clave K:
//  - otro envío con la clave K y los mismos datos (concepto recortado; '300' y '300.00' son el mismo monto) responde 200 con `{ pagoEntrenador }` tal como
//    está ahora (también si ya está anulado), sin otro pago, otro movimiento ni otra auditoría, aunque la caja ya esté cerrada, sea de otro día o el
//    entrenador esté inactivo: la clave se mira antes que el entrenador, las fechas y la caja;
//  - con la clave K y otro entrenador, periodo, monto, concepto, origen o `fechaPago`, 409 CLAVE_YA_USADA sin escribir;
//  - una clave de B no choca con una de A, y la clave de un egreso menor de A usada como clave del pago tampoco choca (DT-6: la clave del egreso del pago
//    es el id del pago, generado en el servidor).
// Los dos envíos simultáneos están en `concurrencia.test.ts`.

describe('doble clic y reintento de un pago a entrenador (criterio 14)', () => {
  let ctx: AppCaja;
  let x: Escenario019;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    x = await prepararEscenario019(ctx);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const A = () => x.e.A.id;
  const registrar = (cuerpo: Objeto, cookie: string = x.cookies.admin) =>
    ctx.http.post(RUTA_PAGOS_ENTRENADORES, cookie, cuerpo);
  const abrirCaja = (montoInicial = '500.00') => crearCajaDePrueba(A(), x.e.adminA.id, { monto_inicial: montoInicial });

  describe('el mismo envío otra vez: 200 con el pago tal como está ahora, sin escribir ni auditar', () => {
    it('criterio 14: un pago externo repetido con los mismos datos responde 200 con el mismo pagoEntrenador; queda un pago, una auditoría y la caja no cambia', async () => {
      await abrirCaja();
      const cuerpo = cuerpoExterno(x.e1.id);
      const primero = await registrar(cuerpo);
      expect(primero.status, primero.texto).toBe(201);
      const antes = await instantaneaDe019(A());

      const repetido = await registrar(cuerpo);

      expect(repetido.status, repetido.texto).toBe(200);
      expect(pagoDe(repetido)).toEqual(pagoDe(primero));
      expect(await instantaneaDe019(A())).toBe(antes);
      expect(await leerPagosEntrenadores(A())).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO)).toHaveLength(1);
      expect(await leerMovimientos(A()), 'un pago externo no toca la caja').toHaveLength(0);
    });

    it('criterio 14: el monto y el concepto se comparan normalizados: "1200.5" y "1200.50", y el concepto recortado, son el mismo envío', async () => {
      const clave = randomUUID();
      const primero = await registrar(cuerpoExterno(x.e1.id, { claveIdempotencia: clave, monto: '1200.5' }));
      expect(primero.status, primero.texto).toBe(201);
      const antes = await instantaneaDe019(A());

      const repetido = await registrar(
        cuerpoExterno(x.e1.id, {
          claveIdempotencia: clave,
          monto: '1200.50',
          concepto: '  Sueldo de noviembre  ',
        }),
      );

      expect(repetido.status, repetido.texto).toBe(200);
      expect(pagoDe(repetido).id).toBe(pagoDe(primero).id);
      expect(pagoDe(repetido).monto).toBe('1200.50');
      expect(pagoDe(repetido).concepto).toBe('Sueldo de noviembre');
      expect(await instantaneaDe019(A())).toBe(antes);
    });

    it('criterio 14: un pago desde caja repetido ("300" y "300.00" son el mismo monto) responde 200 con el mismo movimientoCaja; queda un movimiento y una auditoría de cada acción', async () => {
      await abrirCaja();
      const clave = randomUUID();
      const primero = await registrar(cuerpoDesdeCaja(x.e1.id, { claveIdempotencia: clave, monto: '300' }));
      expect(primero.status, primero.texto).toBe(201);
      const antes = await instantaneaDe019(A());

      const repetido = await registrar(
        cuerpoDesdeCaja(x.e1.id, { claveIdempotencia: clave, monto: '300.00', concepto: ' Sueldo de noviembre ' }),
      );

      expect(repetido.status, repetido.texto).toBe(200);
      expect(pagoDe(repetido)).toEqual(pagoDe(primero));
      expect(pagoDe(repetido).movimientoCaja).not.toBeNull();
      expect(await instantaneaDe019(A())).toBe(antes);
      expect(await leerMovimientos(A())).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CAJA_EGRESO)).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO)).toHaveLength(1);
    });

    it('criterio 14: aunque la caja ya esté cerrada, el reintento de un pago desde caja responde 200 con el mismo pago y no escribe', async () => {
      const caja = await abrirCaja();
      const cuerpo = cuerpoDesdeCaja(x.e1.id);
      const primero = await registrar(cuerpo);
      expect(primero.status, primero.texto).toBe(201);
      await cerrarCajaDePrueba(A(), caja.id, x.e.adminA.id);
      const antes = await instantaneaDe019(A());

      const repetido = await registrar(cuerpo);

      expect(repetido.status, repetido.texto).toBe(200);
      expect(pagoDe(repetido)).toEqual(pagoDe(primero));
      expect(await instantaneaDe019(A())).toBe(antes);
    });

    it('criterio 14: aunque la caja sea de otro día (el reloj pasó al día siguiente), el reintento responde 200 con el mismo pago y no escribe', async () => {
      await abrirCaja();
      const cuerpo = cuerpoDesdeCaja(x.e1.id);
      const primero = await registrar(cuerpo);
      expect(primero.status, primero.texto).toBe(201);
      const manana = enLima('2026-11-12', '10:00');
      ctx.reloj.fijar(manana);
      const cookieDeManana = cookieDeUsuario(x.e.adminA, manana);
      const antes = await instantaneaDe019(A());

      const repetido = await registrar(cuerpo, cookieDeManana);

      expect(repetido.status, repetido.texto).toBe(200);
      expect(pagoDe(repetido)).toEqual(pagoDe(primero));
      expect(await instantaneaDe019(A())).toBe(antes);
    });

    it.each(['EXTERNO', 'DESDE_CAJA'] as const)(
      'criterio 14: aunque el entrenador esté inactivo, el reintento de un pago %s responde 200 con el pago tal como está ahora (entrenador.activo: false)',
      async (origen) => {
        await abrirCaja();
        const cuerpo = origen === 'EXTERNO' ? cuerpoExterno(x.e1.id) : cuerpoDesdeCaja(x.e1.id);
        const primero = await registrar(cuerpo);
        expect(primero.status, primero.texto).toBe(201);
        expect(pagoDe(primero).entrenador.activo).toBe(true);
        await actualizarUsuario(A(), x.e1.id, { estado: 'INACTIVO' });
        const antes = await instantaneaDe019(A());

        const repetido = await registrar(cuerpo);

        expect(repetido.status, repetido.texto).toBe(200);
        expect(pagoDe(repetido).id).toBe(pagoDe(primero).id);
        expect(pagoDe(repetido).entrenador).toEqual({ ...pagoDe(primero).entrenador, activo: false });
        expect(await instantaneaDe019(A())).toBe(antes);
      },
    );

    it('criterio 14: si el pago ya está anulado, el reintento responde 200 con el pago anulado y no escribe ni audita', async () => {
      const cuerpo = cuerpoExterno(x.e1.id);
      const primero = await registrar(cuerpo);
      expect(primero.status, primero.texto).toBe(201);
      const anulado = await ctx.http.post(rutaAnulacion(pagoDe(primero).id), x.cookies.admin, {
        motivo: 'Monto equivocado',
      });
      expect(anulado.status, anulado.texto).toBe(200);
      const antes = await instantaneaDe019(A());

      const repetido = await registrar(cuerpo);

      expect(repetido.status, repetido.texto).toBe(200);
      expect(pagoDe(repetido).estado).toBe('ANULADO');
      expect(pagoDe(repetido).anulacion?.motivo).toBe('Monto equivocado');
      expect(pagoDe(repetido)).toEqual(pagoDe(anulado));
      expect(await instantaneaDe019(A())).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO)).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_ANULADO)).toHaveLength(1);
    });
  });

  describe('la clave K con otros datos: 409 CLAVE_YA_USADA sin escribir', () => {
    const CAMBIOS_DE_UN_EXTERNO: [string, (e: Escenario019) => Objeto][] = [
      ['otro entrenador', (e) => ({ entrenadorId: e.e2.id })],
      ['otro periodo', () => ({ periodo: '2026-10' })],
      ['otro monto', () => ({ monto: '1200.01' })],
      ['otro concepto', () => ({ concepto: 'Sueldo de octubre' })],
      ['otra fecha de pago', () => ({ fechaPago: '2026-11-09' })],
      ['otro origen (DESDE_CAJA, con la caja abierta)', () => ({ origen: 'DESDE_CAJA', fechaPago: undefined })],
    ];
    const CAMBIOS_DE_UN_PAGO_DESDE_CAJA: [string, (e: Escenario019) => Objeto][] = [
      ['otro entrenador', (e) => ({ entrenadorId: e.e2.id })],
      ['otro periodo', () => ({ periodo: '2026-10' })],
      ['otro monto', () => ({ monto: '300.10' })],
      ['otro concepto', () => ({ concepto: 'Adelanto de noviembre' })],
      ['otro origen (EXTERNO)', () => ({ origen: 'EXTERNO', fechaPago: HOY })],
    ];

    it.each(CAMBIOS_DE_UN_EXTERNO)(
      'criterio 14: un pago externo registrado y la misma clave con %s responde 409 CLAVE_YA_USADA; no cambia nada',
      async (_nombre, cambio) => {
        await abrirCaja();
        const clave = randomUUID();
        const primero = await registrar(cuerpoExterno(x.e1.id, { claveIdempotencia: clave }));
        expect(primero.status, primero.texto).toBe(201);
        const antes = await instantaneaDe019(A());

        const respuesta = await registrar(cuerpoExterno(x.e1.id, { claveIdempotencia: clave, ...cambio(x) }));

        expect(respuesta.status, respuesta.texto).toBe(409);
        expect(codigoDe(respuesta)).toBe('CLAVE_YA_USADA');
        expect(await instantaneaDe019(A())).toBe(antes);
      },
    );

    it.each(CAMBIOS_DE_UN_PAGO_DESDE_CAJA)(
      'criterio 14: un pago desde caja registrado y la misma clave con %s responde 409 CLAVE_YA_USADA; no cambia nada',
      async (_nombre, cambio) => {
        await abrirCaja();
        const clave = randomUUID();
        const primero = await registrar(cuerpoDesdeCaja(x.e1.id, { claveIdempotencia: clave }));
        expect(primero.status, primero.texto).toBe(201);
        const antes = await instantaneaDe019(A());

        const respuesta = await registrar(cuerpoDesdeCaja(x.e1.id, { claveIdempotencia: clave, ...cambio(x) }));

        expect(respuesta.status, respuesta.texto).toBe(409);
        expect(codigoDe(respuesta)).toBe('CLAVE_YA_USADA');
        expect(await instantaneaDe019(A())).toBe(antes);
      },
    );
  });

  describe('la clave se mira antes que el entrenador, las fechas y la caja', () => {
    it.each([
      ['un entrenadorId que no existe', () => ({ entrenadorId: randomUUID() })],
      ['un periodo fuera del rango de hoy (2030-01)', () => ({ periodo: '2030-01' })],
      ['una fecha de pago futura', () => ({ fechaPago: '2026-12-31' })],
      ['el origen DESDE_CAJA sin ninguna caja abierta', () => ({ origen: 'DESDE_CAJA', fechaPago: undefined })],
    ] as [string, () => Objeto][])(
      'criterio 14: la clave K de un pago externo con %s responde 409 CLAVE_YA_USADA (no ENTRENADOR_NO_VALIDO, 400 ni SIN_CAJA_ABIERTA)',
      async (_nombre, cambio) => {
        const clave = randomUUID();
        const primero = await registrar(cuerpoExterno(x.e1.id, { claveIdempotencia: clave }));
        expect(primero.status, primero.texto).toBe(201);
        const antes = await instantaneaDe019(A());

        const respuesta = await registrar(cuerpoExterno(x.e1.id, { claveIdempotencia: clave, ...cambio() }));

        expect(respuesta.status, respuesta.texto).toBe(409);
        expect(codigoDe(respuesta)).toBe('CLAVE_YA_USADA');
        expect(await instantaneaDe019(A())).toBe(antes);
      },
    );

    it('criterio 14: la clave K de un pago desde caja con un monto mayor que el efectivo responde 409 CLAVE_YA_USADA (no EFECTIVO_INSUFICIENTE)', async () => {
      await abrirCaja('500.00');
      const clave = randomUUID();
      const primero = await registrar(cuerpoDesdeCaja(x.e1.id, { claveIdempotencia: clave }));
      expect(primero.status, primero.texto).toBe(201);
      const antes = await instantaneaDe019(A());

      const respuesta = await registrar(cuerpoDesdeCaja(x.e1.id, { claveIdempotencia: clave, monto: '900.00' }));

      expect(respuesta.status, respuesta.texto).toBe(409);
      expect(codigoDe(respuesta)).toBe('CLAVE_YA_USADA');
      expect(await instantaneaDe019(A())).toBe(antes);
    });
  });

  describe('las claves de otras academias y las de los egresos menores no chocan', () => {
    it('criterio 14: una clave de B no choca con una de A: el administrador de B registra con la misma clave a un entrenador de B y responde 201; cada academia queda con su pago', async () => {
      const clave = randomUUID();
      const entrenadorB = await crearEntrenadorDePrueba(x.e.B.id, { nombres: 'Bruno', apellidos: 'Bravo Soto' });
      const deA = await registrar(cuerpoExterno(x.e1.id, { claveIdempotencia: clave }));
      expect(deA.status, deA.texto).toBe(201);

      const deB = await registrar(cuerpoExterno(entrenadorB.id, { claveIdempotencia: clave }), x.cookies.adminB);

      expect(deB.status, deB.texto).toBe(201);
      expect(pagoDe(deB).id).not.toBe(pagoDe(deA).id);
      expect(pagoDe(deB).entrenador.id).toBe(entrenadorB.id);
      expect(await leerPagosEntrenadores(x.e.A.id)).toHaveLength(1);
      expect(await leerPagosEntrenadores(x.e.B.id)).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(x.e.A.id, ACCION_PAGO_REGISTRADO)).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(x.e.B.id, ACCION_PAGO_REGISTRADO)).toHaveLength(1);
    });

    it('criterio 14 (DT-6): la clave de un egreso menor de A usada como clave del pago desde caja no choca: responde 201, y la clave de su egreso es el id del pago', async () => {
      const caja = await abrirCaja();
      const clave = randomUUID();
      const egreso = await ctx.http.post(
        rutaCaja(caja.id, '/egresos'),
        x.cookies.admin,
        cuerpoEgreso({ claveIdempotencia: clave, monto: '20.00' }),
      );
      expect(egreso.status, egreso.texto).toBe(201);

      const pago = await registrar(cuerpoDesdeCaja(x.e1.id, { claveIdempotencia: clave }));

      expect(pago.status, pago.texto).toBe(201);
      const movimientos = await leerMovimientos(A());
      expect(movimientos).toHaveLength(2);
      const delEgresoMenor = movimientos.find((m) => m.concepto === 'EGRESO_MENOR');
      const delPago = movimientos.find((m) => m.concepto === 'PAGO_ENTRENADOR');
      expect(delEgresoMenor?.clave_idempotencia).toBe(clave);
      expect(delPago?.clave_idempotencia, 'la clave del egreso del pago es el id del pago (DT-6)').toBe(
        pagoDe(pago).id,
      );
      expect(pagoDe(pago).id).not.toBe(clave);
    });

    it('criterio 14 (DT-6): la clave de un pago desde caja usada como clave de un egreso menor tampoco choca: el egreso responde 201', async () => {
      const caja = await abrirCaja();
      const clave = randomUUID();
      const pago = await registrar(cuerpoDesdeCaja(x.e1.id, { claveIdempotencia: clave }));
      expect(pago.status, pago.texto).toBe(201);

      const egreso = await ctx.http.post(
        rutaCaja(caja.id, '/egresos'),
        x.cookies.admin,
        cuerpoEgreso({ claveIdempotencia: clave, monto: '20.00' }),
      );

      expect(egreso.status, egreso.texto).toBe(201);
      expect(await leerMovimientos(A())).toHaveLength(2);
    });
  });
});
