// spec: 019-pagos-entrenadores (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 18 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): el pago desde caja usa la caja abierta del administrador que paga, así que las cajas de las pruebas las abre, las cierra y las siembra el administrador;
// sin reapertura, el caso de la caja cerrada por error se resuelve abriendo una caja nueva, y una caja de la secretaria no sirve para pagar. Lo demás no cambia.
// Actualizada por la 040 (spec 040-cierre-caja, criterio 15 y P-1): el pago desde caja va de diez en diez céntimos: "300.10", "250.10", "0.10" y "99999.90" en lugar de un céntimo más o suelto. Cada borde del efectivo disponible y del orden de las respuestas se sigue probando.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AYER,
  cajaDe,
  camposConError,
  cerrarCajaDePrueba,
  crearCajaDePrueba,
  crearEgresoDePrueba,
  detallesDe,
  enLima,
  HOY,
  leerMovimientos,
} from '../../utilidades/caja';
import { leerPagosEntrenadores } from '../../utilidades/pagos-entrenadores';
import {
  type AppPagos,
  cookiesDePagos,
  crearAppPagosEntrenadores,
  crearEscenarioDePagosEntrenadores,
  cuerpoPagoDesdeCaja,
  cuerpoPagoExterno,
  type EscenarioPagosEntrenadores,
  estadoYCodigo,
  exigirRutasDePagosEntrenadores,
  instantaneaDeLasDos,
  mensajeDe,
  MENSAJE_SIN_CAJA_PARA_PAGAR,
  pagoDe,
  registrarPago,
  sembrarIngresoEnCaja,
} from '../../utilidades/pagos-entrenadores-api';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 13 (crítico, RN-17, RN-35, criterios 19 a 21 de 006, DR-4 de 006): con DESDE_CAJA, después del 400, del 401, de la clave, del entrenador y de las fechas:
//   a) si A no tiene caja abierta (ninguna, o la de hoy ya cerrada), 409 SIN_CAJA_ABIERTA (mensaje: «Abre la caja antes de pagar desde caja»);
//   b) con la caja de A abierta el 30/11 y nunca cerrada, a las 2026-12-01T05:00:00Z, 409 CAJA_DE_OTRO_DIA con `detalles: { cajaId, fecha }`; a las
//      2026-12-01T04:59:59.999Z se acepta, con `fechaPago` '2026-11-30'; lo mismo con TZ=Asia/Tokyo y en el cambio de año;
//   c) con efectivo disponible S/ 300.00, un pago de '300.10' responde 409 EFECTIVO_INSUFICIENTE con `detalles: { disponible: '300.00' }`, y uno de '300.00' se
//      acepta y deja el esperado en '0.00'. Los ingresos por Yape y transferencia no cuentan como disponible.
// En los tres casos no queda pago, ni movimiento, ni auditoría: la transacción completa se revierte. Orden: SIN_CAJA_ABIERTA -> CAJA_DE_OTRO_DIA ->
// EFECTIVO_INSUFICIENTE -> 201. Casos límite: «Caja abierta de ayer a las 00:05» (el pago desde caja responde CAJA_DE_OTRO_DIA; el pago externo sí se registra) y
// «Caja cerrada por error a mediodía» (SIN_CAJA_ABIERTA hasta que el administrador la reabra, DR-1 de 006).
// Lecturas estrictas elegidas: las pruebas de la carrera con el cierre (criterio 15) están en la tarea de idempotencia y concurrencia; aquí la caja está
// quieta. Los pagos que se rechazan por la fecha de la caja llevan un periodo válido para el instante de la prueba.

const ZONA_ORIGINAL = process.env['TZ'];

describe('criterio 13: sin caja, caja de otro día o sin efectivo', () => {
  let ctx: AppPagos;
  let e: EscenarioPagosEntrenadores;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppPagosEntrenadores();
  });
  beforeEach(async () => {
    exigirRutasDePagosEntrenadores(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDePagosEntrenadores();
    cookies = cookiesDePagos(e);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const estado = () => instantaneaDeLasDos(e);
  const pagarDesdeCaja = (sobre = {}) => registrarPago(ctx, cookies.admin, cuerpoPagoDesdeCaja(e.e1.id, sobre));

  /** No queda pago, ni movimiento, ni auditoría: A y B quedan exactamente como estaban. */
  async function sinHuellas(antes: { a: string; b: string }) {
    expect(await estado()).toEqual(antes);
  }

  describe('a) sin caja abierta: 409 SIN_CAJA_ABIERTA', () => {
    it('criterio 13 a: sin ninguna caja responde 409 SIN_CAJA_ABIERTA con el mensaje «Abre la caja antes de pagar desde caja» y no escribe nada', async () => {
      const antes = await estado();

      const respuesta = await pagarDesdeCaja();

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'SIN_CAJA_ABIERTA']);
      expect(mensajeDe(respuesta)).toBe(MENSAJE_SIN_CAJA_PARA_PAGAR);
      await sinHuellas(antes);
    });

    it('criterio 13 a: con la caja de hoy ya cerrada responde 409 SIN_CAJA_ABIERTA y no escribe nada', async () => {
      const caja = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '500.00' });
      await cerrarCajaDePrueba(e.A.id, caja.id, e.adminA.id);
      const antes = await estado();

      const respuesta = await pagarDesdeCaja();

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'SIN_CAJA_ABIERTA']);
      expect(mensajeDe(respuesta)).toBe(MENSAJE_SIN_CAJA_PARA_PAGAR);
      await sinHuellas(antes);
    });

    it('criterio 13 a: con solo la caja de ayer cerrada (y ninguna de hoy) responde 409 SIN_CAJA_ABIERTA', async () => {
      const ayer = await crearCajaDePrueba(e.A.id, e.adminA.id, { fecha: AYER, monto_inicial: '500.00' });
      await cerrarCajaDePrueba(e.A.id, ayer.id, e.adminA.id, { cerradoEn: enLima(AYER, '18:00') });
      const antes = await estado();

      const respuesta = await pagarDesdeCaja();

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'SIN_CAJA_ABIERTA']);
      await sinHuellas(antes);
    });

    it('criterio 13 a (casos límite, 030): una caja cerrada por error a mediodía responde SIN_CAJA_ABIERTA (no hay reapertura); el administrador abre una caja nueva y entonces el pago se acepta y sale de la nueva', async () => {
      const caja = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '500.00' });
      await cerrarCajaDePrueba(e.A.id, caja.id, e.adminA.id);
      const cerrada = await pagarDesdeCaja();
      expect(estadoYCodigo(cerrada), cerrada.texto).toEqual([409, 'SIN_CAJA_ABIERTA']);

      const nueva = await ctx.http.post('/api/cajas', cookies.admin, {
        claveIdempotencia: randomUUID(),
        montoInicial: '500.00',
      });
      expect(nueva.status, nueva.texto).toBe(201);
      const respuesta = await pagarDesdeCaja();

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(pagoDe(respuesta).movimientoCaja?.cajaId).toBe((nueva.body?.['caja'] as { id: string }).id);
      expect(pagoDe(respuesta).movimientoCaja?.cajaId).not.toBe(caja.id);
    });

    it('criterio 13 a (030): con la caja de la secretaria abierta y el administrador sin caja, el pago desde caja responde 409 SIN_CAJA_ABIERTA (cada persona paga desde la suya) y no escribe nada', async () => {
      await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '500.00' });
      const antes = await estado();

      const respuesta = await pagarDesdeCaja();

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'SIN_CAJA_ABIERTA']);
      expect(mensajeDe(respuesta)).toBe(MENSAJE_SIN_CAJA_PARA_PAGAR);
      await sinHuellas(antes);
    });

    it('criterio 13 a: el pago externo no necesita caja: con la caja cerrada se registra', async () => {
      const caja = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '500.00' });
      await cerrarCajaDePrueba(e.A.id, caja.id, e.adminA.id);

      const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoExterno(e.e1.id));

      expect(respuesta.status, respuesta.texto).toBe(201);
    });
  });

  describe('b) la caja de otro día: 409 CAJA_DE_OTRO_DIA', () => {
    it.each(['UTC', 'Asia/Tokyo'])(
      'criterio 13 b (casos límite, TZ=%s): la caja abierta de ayer a las 00:05 de hoy en Lima responde CAJA_DE_OTRO_DIA al pago desde caja y el pago externo sí se registra',
      async (zona) => {
        process.env['TZ'] = zona;
        const ayer = await crearCajaDePrueba(e.A.id, e.adminA.id, { fecha: AYER, monto_inicial: '500.00' });
        const ahora = enLima(HOY, '00:05');
        ctx.reloj.fijar(ahora);
        const admin = cookiesDePagos(e, ahora).admin;
        const antes = await estado();

        const desdeCaja = await registrarPago(ctx, admin, cuerpoPagoDesdeCaja(e.e1.id));

        expect(estadoYCodigo(desdeCaja), desdeCaja.texto).toEqual([409, 'CAJA_DE_OTRO_DIA']);
        expect(detallesDe(desdeCaja)).toEqual({ cajaId: ayer.id, fecha: AYER });
        await sinHuellas(antes);
        const externo = await registrarPago(ctx, admin, cuerpoPagoExterno(e.e1.id));
        expect(externo.status, externo.texto).toBe(201);
      },
    );

    describe.each(['UTC', 'Asia/Tokyo'])('con el proceso en TZ=%s', (zona) => {
      beforeEach(() => {
        process.env['TZ'] = zona;
      });

      const CASOS: { nombre: string; fecha: string; instante: string; periodo: string; esperado: 201 | 409 }[] = [
        {
          nombre: 'a las 23:59:59.999 del 30/11 en Lima se acepta',
          fecha: '2026-11-30',
          instante: '2026-12-01T04:59:59.999Z',
          periodo: '2026-11',
          esperado: 201,
        },
        {
          nombre: 'a las 00:00 del 1/12 en Lima responde CAJA_DE_OTRO_DIA',
          fecha: '2026-11-30',
          instante: '2026-12-01T05:00:00.000Z',
          periodo: '2026-11',
          esperado: 409,
        },
        {
          nombre: 'a las 19:30 del 30/11 en Lima (en UTC ya es el 1/12) se acepta',
          fecha: '2026-11-30',
          instante: '2026-12-01T00:30:00.000Z',
          periodo: '2026-11',
          esperado: 201,
        },
        {
          nombre: 'cambio de año: a las 23:59:59.999 del 31/12 se acepta',
          fecha: '2026-12-31',
          instante: '2027-01-01T04:59:59.999Z',
          periodo: '2026-12',
          esperado: 201,
        },
        {
          nombre: 'cambio de año: a las 00:00 del 1/1 responde CAJA_DE_OTRO_DIA',
          fecha: '2026-12-31',
          instante: '2027-01-01T05:00:00.000Z',
          periodo: '2026-12',
          esperado: 409,
        },
        {
          nombre: 'dentro del mes: a las 00:00 del día siguiente responde CAJA_DE_OTRO_DIA',
          fecha: '2026-11-15',
          instante: '2026-11-16T05:00:00.000Z',
          periodo: '2026-11',
          esperado: 409,
        },
        {
          nombre: 'dos días después responde CAJA_DE_OTRO_DIA',
          fecha: '2026-11-15',
          instante: '2026-11-17T15:00:00.000Z',
          periodo: '2026-11',
          esperado: 409,
        },
      ];

      it.each(CASOS)(
        'criterio 13 b: la caja abierta del $fecha, $nombre',
        async ({ fecha, instante, periodo, esperado }) => {
          const ahora = new Date(instante);
          const caja = await crearCajaDePrueba(e.A.id, e.adminA.id, { fecha, monto_inicial: '500.00' });
          ctx.reloj.fijar(ahora);
          const cookie = cookiesDePagos(e, ahora).admin;
          const antes = await estado();

          const respuesta = await registrarPago(ctx, cookie, cuerpoPagoDesdeCaja(e.e1.id, { periodo }));

          expect(respuesta.status, respuesta.texto).toBe(esperado);
          if (esperado === 201) {
            const pago = pagoDe(respuesta);
            expect(pago.fechaPago, 'la fecha de la caja').toBe(fecha);
            expect(pago.movimientoCaja).toEqual({ cajaId: caja.id, fecha, numero: 1 });
            expect((await leerPagosEntrenadores(e.A.id))[0]?.fecha_pago).toBe(fecha);
            return;
          }
          expect(estadoYCodigo(respuesta)).toEqual([409, 'CAJA_DE_OTRO_DIA']);
          expect(detallesDe(respuesta)).toEqual({ cajaId: caja.id, fecha });
          await sinHuellas(antes);
        },
      );
    });
  });

  describe('c) el efectivo disponible', () => {
    it('criterio 13 c: con S/ 300.00 disponibles, un pago de "300.10" responde 409 EFECTIVO_INSUFICIENTE con { disponible: "300.00" } y no escribe nada', async () => {
      await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '300.00' });
      const antes = await estado();

      const respuesta = await pagarDesdeCaja({ monto: '300.10' });

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'EFECTIVO_INSUFICIENTE']);
      expect(detallesDe(respuesta)).toEqual({ disponible: '300.00' });
      await sinHuellas(antes);
    });

    it('criterio 13 c: uno de "300.00" se acepta (todo el efectivo) y deja el esperado en "0.00"', async () => {
      const caja = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '300.00' });

      const respuesta = await pagarDesdeCaja({ monto: '300.00' });

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(pagoDe(respuesta).movimientoCaja).toEqual({ cajaId: caja.id, fecha: HOY, numero: 1 });
      const actual = cajaDe(await ctx.http.get('/api/cajas/actual', cookies.admin));
      expect(actual.resumen.esperado.efectivo).toBe('0.00');
      expect(actual.resumen.egresos.efectivo).toBe('300.00');
    });

    it('criterio 13 c: los ingresos por Yape y transferencia no cuentan como disponible: con S/ 500.00 en cada uno, "300.10" sigue siendo 409 con disponible "300.00"', async () => {
      const caja = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '300.00' });
      await sembrarIngresoEnCaja(e.A.id, caja, e.adminA.id, '500.00', 'YAPE');
      await sembrarIngresoEnCaja(e.A.id, caja, e.adminA.id, '500.00', 'TRANSFERENCIA');
      const antes = await estado();

      const respuesta = await pagarDesdeCaja({ monto: '300.10' });

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'EFECTIVO_INSUFICIENTE']);
      expect(detallesDe(respuesta)).toEqual({ disponible: '300.00' });
      await sinHuellas(antes);
    });

    it('criterio 13 c: el disponible es el esperado en efectivo: suma los ingresos en efectivo y resta los egresos que ya salieron', async () => {
      const caja = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '300.00' });
      await sembrarIngresoEnCaja(e.A.id, caja, e.adminA.id, '50.00', 'EFECTIVO');
      await crearEgresoDePrueba(e.A.id, caja.id, e.adminA.id, { monto: '100.00' });
      const antes = await estado();

      const rechazado = await pagarDesdeCaja({ monto: '250.10' });

      expect(estadoYCodigo(rechazado), rechazado.texto).toEqual([409, 'EFECTIVO_INSUFICIENTE']);
      expect(detallesDe(rechazado)).toEqual({ disponible: '250.00' });
      await sinHuellas(antes);
      const aceptado = await pagarDesdeCaja({ monto: '250.00' });
      expect(aceptado.status, aceptado.texto).toBe(201);
      expect((await leerMovimientos(e.A.id)).filter((m) => m.concepto === 'PAGO_ENTRENADOR')).toHaveLength(1);
    });

    it('criterio 13 c (casos límite): una caja con mucho Yape y sin efectivo no sirve para pagar ni S/ 0.10', async () => {
      const caja = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '0.00' });
      await sembrarIngresoEnCaja(e.A.id, caja, e.adminA.id, '900.00', 'YAPE');
      const antes = await estado();

      const respuesta = await pagarDesdeCaja({ monto: '0.10' });

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'EFECTIVO_INSUFICIENTE']);
      expect(detallesDe(respuesta)).toEqual({ disponible: '0.00' });
      await sinHuellas(antes);
    });
  });

  describe('el orden de las respuestas con DESDE_CAJA', () => {
    it('criterio 13: el 400 del esquema va antes que la caja: un monto inválido sin caja abierta responde 400, no SIN_CAJA_ABIERTA', async () => {
      const respuesta = await pagarDesdeCaja({ monto: '0' });

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    });

    it('criterio 13: las fechas van antes que la caja: un periodo de M+2 sin caja abierta responde 400 en periodo, no SIN_CAJA_ABIERTA', async () => {
      const antes = await estado();

      const respuesta = await pagarDesdeCaja({ periodo: '2027-02' });

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(respuesta)).toContain('periodo');
      await sinHuellas(antes);
    });

    it('criterio 13: SIN_CAJA_ABIERTA va antes que EFECTIVO_INSUFICIENTE y CAJA_DE_OTRO_DIA antes que EFECTIVO_INSUFICIENTE', async () => {
      const sinCaja = await pagarDesdeCaja({ monto: '99999.90' });
      expect(estadoYCodigo(sinCaja), sinCaja.texto).toEqual([409, 'SIN_CAJA_ABIERTA']);
      const ayer = await crearCajaDePrueba(e.A.id, e.adminA.id, { fecha: AYER, monto_inicial: '10.00' });

      const deOtroDia = await pagarDesdeCaja({ monto: '99999.90' });

      expect(estadoYCodigo(deOtroDia), deOtroDia.texto).toEqual([409, 'CAJA_DE_OTRO_DIA']);
      expect(detallesDe(deOtroDia)).toEqual({ cajaId: ayer.id, fecha: AYER });
    });
  });
});
