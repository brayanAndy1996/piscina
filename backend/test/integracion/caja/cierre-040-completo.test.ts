// spec: 040-cierre-caja (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_CAJA_CERRADA,
  type AppCaja,
  type CajaDePrueba,
  cajaDe,
  cookiesDeCaja,
  crearAlumnoDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEgresoDePrueba,
  crearEscenarioDeCaja,
  crearIngresoDePrueba,
  cuerpoCierre,
  type EscenarioCaja,
  exigirRutasDeCaja,
  leerCajas,
  rutaCaja,
} from '../../utilidades/caja';
import { desglose, leerCierresConDesglose, ultimoCierreDe } from '../../utilidades/cierre-040-c';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 6 (crítico, HU-27, D-43): cierre completo de punta a punta. La caja de S1 con S/ 100.00 iniciales, un cobro de 42.00 en efectivo,
// uno de 88.00 por Yape, uno de 120.00 por transferencia y un egreso de 15.50; S1 cuenta 126.50, declara "88" de Yape y "120.00" de
// transferencia y escribe quién recibió. Responde 200 con la caja CERRADA y la base guarda lo mismo.

/** 100 + 20 + 5 + 1 + 0.50 = 126.50. */
const DESGLOSE_126_50 = { billete100: 1, billete20: 1, moneda5: 1, moneda1: 1, moneda050: 1 };

describe('el cierre completo por método y por denominación (criterio 6)', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let caja: CajaDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    exigirRutasDeCaja(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
    const alumno = await crearAlumnoDeCaja(e.A.id);
    await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, { monto: '42.00', metodo: 'EFECTIVO' });
    await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, { monto: '88.00', metodo: 'YAPE' });
    await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, {
      monto: '120.00',
      metodo: 'TRANSFERENCIA',
    });
    await crearEgresoDePrueba(e.A.id, caja.id, e.secretariaA.id, { monto: '15.50' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const cerrar = () =>
    ctx.http.post(
      rutaCaja(caja.id, '/cierre'),
      cookies.secretaria,
      cuerpoCierre({
        claveIdempotencia: randomUUID(),
        desglose: desglose(DESGLOSE_126_50),
        declaradoYape: '88',
        declaradoTransferencia: '120.00',
        recibidoPor: 'Rosa Alvarez',
        ultimoMovimientoVisto: 4,
      }),
    );

  it('criterio 6: responde 200 con { caja } CERRADA y el cierre lleva el desglose, los tres declarados, las diferencias en "0.00", CUADRA y quién recibió', async () => {
    const respuesta = await cerrar();

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(respuesta.cacheControl).toBe('no-store');
    expect(cajaDe(respuesta).estado).toBe('CERRADA');
    expect(cajaDe(respuesta).cierres).toHaveLength(1);
    const cierre = ultimoCierreDe(respuesta);
    expect(cierre).toMatchObject({
      numero: 1,
      montoInicial: '100.00',
      ingresos: { efectivo: '42.00', yape: '88.00', transferencia: '120.00' },
      egresos: { efectivo: '15.50' },
      esperado: { efectivo: '126.50', yape: '88.00', transferencia: '120.00' },
      montoDeclarado: '126.50',
      declaradoYape: '88.00',
      declaradoTransferencia: '120.00',
      diferencia: '0.00',
      diferenciaYape: '0.00',
      diferenciaTransferencia: '0.00',
      diferenciaTotal: '0.00',
      resultado: 'CUADRA',
      recibidoPor: 'Rosa Alvarez',
      observacion: null,
      tardio: false,
      movimientosHasta: 4,
      reapertura: null,
    });
    expect(cierre.desglose).toEqual(desglose(DESGLOSE_126_50));
    expect(Object.keys(cierre).sort()).toEqual(
      [
        'cerradoEn',
        'cerradoPor',
        'declaradoTransferencia',
        'declaradoYape',
        'desglose',
        'diferencia',
        'diferenciaTotal',
        'diferenciaTransferencia',
        'diferenciaYape',
        'egresos',
        'esperado',
        'ingresos',
        'montoDeclarado',
        'montoInicial',
        'movimientosHasta',
        'numero',
        'observacion',
        'reapertura',
        'recibidoPor',
        'resultado',
        'tardio',
      ].sort(),
    );
  });

  it('criterio 6: la base guarda lo mismo (columnas del desglose, declarados, diferencias y quién recibió), la caja queda CERRADA y hay una sola auditoría', async () => {
    const respuesta = await cerrar();
    expect(respuesta.status, respuesta.texto).toBe(200);

    const cierres = await leerCierresConDesglose(e.A.id);
    expect(cierres).toHaveLength(1);
    expect(cierres[0]).toMatchObject({
      caja_id: caja.id,
      numero: 1,
      cerrado_por: e.secretariaA.id,
      movimientos_hasta: 4,
      esperado_efectivo: '126.50',
      monto_declarado: '126.50',
      diferencia: '0.00',
      declarado_yape: '88.00',
      declarado_transferencia: '120.00',
      diferencia_yape: '0.00',
      diferencia_transferencia: '0.00',
      observacion: null,
      recibido_por: 'Rosa Alvarez',
    });
    expect(cierres[0]?.desglose).toEqual(desglose(DESGLOSE_126_50));
    expect((await leerCajas(e.A.id))[0]?.estado).toBe('CERRADA');
    expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_CAJA_CERRADA)).toHaveLength(1);
  });
});
