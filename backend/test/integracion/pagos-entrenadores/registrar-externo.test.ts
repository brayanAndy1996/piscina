// spec: 019-pagos-entrenadores (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  aDosDecimales,
  cerrarCajaDePrueba,
  crearCajaDePrueba,
  enLima,
  HOY,
  instantaneaDeCaja,
  IP_LOCAL,
} from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { leerPagoEntrenador, leerPagosEntrenadores } from '../../utilidades/pagos-entrenadores';
import {
  ACCION_PAGO_REGISTRADO,
  type AppPagos,
  CLAVES_DE_PAGO_ENTRENADOR,
  cookiesDePagos,
  crearAppPagosEntrenadores,
  crearEscenarioDePagosEntrenadores,
  cuerpoPagoExterno,
  type EscenarioPagosEntrenadores,
  exigirRutasDePagosEntrenadores,
  pagoDe,
  registrarPago,
  sembrarIngresoEnCaja,
  UUID_RE,
} from '../../utilidades/pagos-entrenadores-api';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 8 (crítico, HU-39, RN-31, RN-35, RN-22): dado E1 de A, cuando el ADMIN envía POST /api/pagos-entrenadores con { claveIdempotencia,
// entrenadorId: E1, periodo: '2026-11', monto: '1200.00', concepto: 'Sueldo de noviembre', origen: 'EXTERNO', fechaPago }, responde 201 con { pagoEntrenador }
// (pagoEntrenadorSchema): estado 'CANCELADO', origen 'EXTERNO', movimientoCaja null, anulacion null, el entrenador (id, nombres, apellidos, activo),
// registradoPor y registradoEn, sin DNI. Registra PAGO_ENTRENADOR_REGISTRADO (entidad pago_entrenador, entidadId el id, actor USUARIO, IP) con
// datosDespues { entrenadorId, periodo, monto, fechaPago, concepto, origen, movimientoCajaId: null }. No toca la caja: con la caja abierta, cerrada, de
// otro día o sin caja, `cajas` y `movimientos_caja` no cambian. El monto se guarda tal como llega ('1200.5' se guarda 1200.50): el sistema no lo calcula,
// no lo sugiere ni lo redondea (D-02; el redondeo de D-03 es del cobro). El concepto se guarda, se audita y se compara recortado (criterio 9).
// Lecturas estrictas elegidas: (1) el `periodo` de la API es `AAAA-MM` y el de la base el primer día del mes; el de la auditoría se acepta en cualquiera de
// las dos formas (la spec no la fija); (2) el monto de la auditoría es un texto numérico, comparado por su valor con dos decimales; (3) la fecha de pago
// del ejemplo (30/11) es futura para el reloj de estas pruebas (11/11), así que se usa el 10/11.

describe('criterio 8: registrar un pago externo', () => {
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
  });

  it('criterio 8: el ADMIN registra el pago externo: 201 con { pagoEntrenador } con todos sus campos, sin DNI, y Cache-Control: no-store', async () => {
    const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoExterno(e.e1.id));

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect(respuesta.cacheControl).toBe('no-store');
    expect(Object.keys(respuesta.body ?? {})).toEqual(['pagoEntrenador']);
    const pago = pagoDe(respuesta);
    expect(Object.keys(pago).sort()).toEqual(CLAVES_DE_PAGO_ENTRENADOR);
    expect(pago.id).toMatch(UUID_RE);
    expect(pago).toMatchObject({
      estado: 'CANCELADO',
      origen: 'EXTERNO',
      movimientoCaja: null,
      anulacion: null,
      periodo: '2026-11',
      monto: '1200.00',
      fechaPago: '2026-11-10',
      concepto: 'Sueldo de noviembre',
      entrenador: { id: e.e1.id, nombres: 'Mario', apellidos: 'Castro Vega', activo: true },
      registradoPor: { id: e.adminA.id, nombres: 'Rosa', apellidos: 'Alvarez' },
    });
    expect(Object.keys(pago.entrenador).sort()).toEqual(['activo', 'apellidos', 'id', 'nombres']);
    expect(Object.keys(pago.registradoPor).sort()).toEqual(['apellidos', 'id', 'nombres']);
    expect(Date.parse(pago.registradoEn)).toBe(AHORA_PRUEBAS.getTime());
    for (const dni of [e.e1.dni, e.adminA.dni]) expect(respuesta.texto, 'el DNI nunca sale').not.toContain(dni);
  });

  it('criterio 8: en la base queda una fila CANCELADA, EXTERNA, sin movimiento ni anulación, con la clave, el periodo como primer día del mes y quién la registró', async () => {
    const clave = randomUUID();

    const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoExterno(e.e1.id, { claveIdempotencia: clave }));

    expect(respuesta.status, respuesta.texto).toBe(201);
    const filas = await leerPagosEntrenadores(e.A.id);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      id: pagoDe(respuesta).id,
      academia_id: e.A.id,
      entrenador_id: e.e1.id,
      periodo: '2026-11-01',
      monto: '1200.00',
      fecha_pago: '2026-11-10',
      concepto: 'Sueldo de noviembre',
      origen: 'EXTERNO',
      movimiento_caja_id: null,
      estado: 'CANCELADO',
      registrado_por: e.adminA.id,
      registrado_en: AHORA_PRUEBAS.toISOString(),
      anulado_por: null,
      anulado_en: null,
      motivo_anulacion: null,
      clave_idempotencia: clave,
    });
  });

  it('criterio 8: registra una sola auditoría PAGO_ENTRENADOR_REGISTRADO (entidad pago_entrenador, el id del pago, actor USUARIO con su IP) con datosDespues { entrenadorId, periodo, monto, fechaPago, concepto, origen, movimientoCajaId: null }', async () => {
    const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoExterno(e.e1.id));

    const filas = await leerAuditoriaDeAcademia(e.A.id, ACCION_PAGO_REGISTRADO);
    expect(filas).toHaveLength(1);
    const fila = filas[0];
    expect(fila?.entidad).toBe('pago_entrenador');
    expect(fila?.entidad_id).toBe(pagoDe(respuesta).id);
    expect(fila?.actor_tipo).toBe('USUARIO');
    expect(fila?.actor_id).toBe(e.adminA.id);
    expect(fila?.ip).toMatch(IP_LOCAL);
    const datos = fila?.datos_despues as Record<string, unknown>;
    expect(Object.keys(datos).sort()).toEqual(
      ['concepto', 'entrenadorId', 'fechaPago', 'monto', 'movimientoCajaId', 'origen', 'periodo'].sort(),
    );
    expect(datos).toMatchObject({
      entrenadorId: e.e1.id,
      fechaPago: '2026-11-10',
      concepto: 'Sueldo de noviembre',
      origen: 'EXTERNO',
      movimientoCajaId: null,
    });
    expect(String(datos['periodo'])).toMatch(/^2026-11(-01)?$/);
    expect(typeof datos['monto']).toBe('string');
    expect(aDosDecimales(datos['monto'])).toBe('1200.00');
    expect(JSON.stringify(fila), 'el DNI nunca se audita').not.toContain(e.e1.dni);
    expect(await leerAuditoriaDeAcademia(e.A.id)).toHaveLength(1);
  });

  describe('el monto se guarda tal como llega: el sistema no lo calcula, no lo sugiere ni lo redondea (D-02)', () => {
    it.each([
      ['1200.5', '1200.50'],
      ['1200', '1200.00'],
      ['1200.55', '1200.55'],
      ['1200.99', '1200.99'],
      ['0.01', '0.01'],
      ['99999.99', '99999.99'],
      ['1234.56', '1234.56'],
    ])('criterio 8: el monto "%s" se guarda y se responde como "%s", sin redondear al sol', async (llega, guardado) => {
      const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoExterno(e.e1.id, { monto: llega }));

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(pagoDe(respuesta).monto).toBe(guardado);
      expect((await leerPagosEntrenadores(e.A.id))[0]?.monto).toBe(guardado);
      const auditoria = await leerAuditoriaDeAcademia(e.A.id, ACCION_PAGO_REGISTRADO);
      expect(aDosDecimales((auditoria[0]?.datos_despues as { monto: unknown }).monto)).toBe(guardado);
    });
  });

  describe('el concepto, recortado', () => {
    it('criterio 8: el concepto con espacios alrededor se guarda, se responde y se audita recortado, con sus letras tal cual', async () => {
      const respuesta = await registrarPago(
        ctx,
        cookies.admin,
        cuerpoPagoExterno(e.e1.id, { concepto: '   Sueldo de noviembre: café, ñandú y Привет   ' }),
      );

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(pagoDe(respuesta).concepto).toBe('Sueldo de noviembre: café, ñandú y Привет');
      expect((await leerPagosEntrenadores(e.A.id))[0]?.concepto).toBe('Sueldo de noviembre: café, ñandú y Привет');
      const auditoria = await leerAuditoriaDeAcademia(e.A.id, ACCION_PAGO_REGISTRADO);
      expect((auditoria[0]?.datos_despues as { concepto: string }).concepto).toBe(
        'Sueldo de noviembre: café, ñandú y Привет',
      );
    });
  });

  describe('las fechas y los periodos válidos', () => {
    it.each([
      ['hoy', HOY],
      ['ayer', '2026-11-10'],
      ['el primer día del mes', '2026-11-01'],
      ['un mes antes', '2026-10-15'],
      ['hace un año', '2025-11-11'],
    ])('criterio 8: una fechaPago de %s (%s) se acepta y se guarda tal cual', async (_nombre, fechaPago) => {
      const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoExterno(e.e1.id, { fechaPago }));

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(pagoDe(respuesta).fechaPago).toBe(fechaPago);
      expect((await leerPagosEntrenadores(e.A.id))[0]?.fecha_pago).toBe(fechaPago);
    });

    it.each([
      ['el mes actual', '2026-11', '2026-11-01'],
      ['un mes anterior', '2026-10', '2026-10-01'],
      ['el mes siguiente (adelanto)', '2026-12', '2026-12-01'],
      ['hace un año', '2025-11', '2025-11-01'],
    ])(
      'criterio 8: el periodo de %s (%s) se acepta y en la base queda el primer día del mes',
      async (_n, periodo, enLaBase) => {
        const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoExterno(e.e1.id, { periodo }));

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect(pagoDe(respuesta).periodo).toBe(periodo);
        expect((await leerPagosEntrenadores(e.A.id))[0]?.periodo).toBe(enLaBase);
      },
    );

    it('criterio 8 (casos límite): dos pagos al mismo entrenador por el mismo periodo, con claves distintas, se aceptan (quincenas, adelanto y saldo)', async () => {
      const primero = await registrarPago(ctx, cookies.admin, cuerpoPagoExterno(e.e1.id, { monto: '600.00' }));
      const segundo = await registrarPago(
        ctx,
        cookies.admin,
        cuerpoPagoExterno(e.e1.id, { monto: '600.00', concepto: 'Segunda quincena' }),
      );

      expect([primero.status, segundo.status]).toEqual([201, 201]);
      expect(pagoDe(primero).id).not.toBe(pagoDe(segundo).id);
      expect(await leerPagosEntrenadores(e.A.id)).toHaveLength(2);
      expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_PAGO_REGISTRADO)).toHaveLength(2);
    });
  });

  describe('no toca la caja: con la caja abierta, cerrada, de otro día o sin caja, cajas y movimientos_caja no cambian', () => {
    const ESCENARIOS: [string, () => Promise<void>][] = [
      ['sin caja', () => Promise.resolve()],
      [
        'con la caja de hoy abierta y con efectivo',
        async () => {
          const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '300.00' });
          await sembrarIngresoEnCaja(e.A.id, caja, e.secretariaA.id, '100.00');
        },
      ],
      [
        'con la caja de hoy cerrada',
        async () => {
          const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '300.00' });
          await cerrarCajaDePrueba(e.A.id, caja.id, e.secretariaA.id);
        },
      ],
      [
        'con la caja abierta de otro día',
        async () => {
          await crearCajaDePrueba(e.A.id, e.secretariaA.id, { fecha: '2026-11-05', monto_inicial: '300.00' });
        },
      ],
      [
        'con la caja de otro día cerrada',
        async () => {
          const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { fecha: '2026-11-05' });
          await cerrarCajaDePrueba(e.A.id, caja.id, e.secretariaA.id, { cerradoEn: enLima('2026-11-05', '18:00') });
        },
      ],
    ];

    it.each(ESCENARIOS.map(([nombre], indice) => ({ nombre, indice })))(
      'criterio 8: $nombre: el pago externo se acepta (201) y la caja queda exactamente igual',
      async ({ indice }) => {
        await (ESCENARIOS[indice] as (typeof ESCENARIOS)[number])[1]();
        const antes = await instantaneaDeCaja(e.A.id);

        const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoExterno(e.e1.id, { monto: '1200.00' }));

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect(await instantaneaDeCaja(e.A.id)).toBe(antes);
        expect(await leerAuditoriaDeAcademia(e.A.id, 'CAJA_EGRESO_REGISTRADO')).toHaveLength(0);
        const fila = await leerPagoEntrenador(e.A.id, pagoDe(respuesta).id);
        expect(fila?.movimiento_caja_id).toBeNull();
      },
    );
  });
});
