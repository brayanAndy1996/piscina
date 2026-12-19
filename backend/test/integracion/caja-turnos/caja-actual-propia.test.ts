// spec: 030-caja-por-turnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  AYER,
  type AppCaja,
  cajaDe,
  cerrarCajaDePrueba,
  cookiesDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEgresoDePrueba,
  crearEscenarioDeCaja,
  enLima,
  type EscenarioCaja,
  exigirRutasDeCaja,
  HOY,
  instantaneaDeCaja,
  retenerCaja,
} from '../../utilidades/caja';
import { abrirRetenedor, conLimite } from '../../utilidades/planes-clases';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 14 (crítico, D-39 punto 3): `GET /api/cajas/actual` responde `{ caja }` con la caja ABIERTA de quien pide (de hoy o de otro día, con `deOtroDia`); si no
// tiene, la caja de hoy de quien pide cerrada más reciente (mayor `abierta_en`); si tampoco, `null`. Nunca devuelve la caja de otra persona: con S1 abierta y S2
// sin caja, S2 recibe `null`; el administrador recibe la suya o `null`, nunca la de S1. Forma, orden y lectura sin bloqueos, como el criterio 28 de 006.

describe('criterio 14: «mi caja» (GET /api/cajas/actual)', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    exigirRutasDeCaja(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const actual = (cookie: string) => ctx.http.get('/api/cajas/actual', cookie);

  it('criterio 14: con la caja de S1 abierta y S2 sin caja, S2 recibe { caja: null } y el administrador también, nunca la de S1', async () => {
    const deS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id);

    const deS2 = await actual(cookies.secretaria2);
    const deAdmin = await actual(cookies.admin);
    const delDuenio = await actual(cookies.secretaria);

    expect(deS2.status, deS2.texto).toBe(200);
    expect(deS2.cacheControl).toBe('no-store');
    expect(deS2.body).toEqual({ caja: null });
    expect(deAdmin.body).toEqual({ caja: null });
    expect(cajaDe(delDuenio).id).toBe(deS1.id);
  });

  it('criterio 14: cada persona con su caja abierta recibe la suya, con quién la abrió', async () => {
    const deS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
    const deS2 = await crearCajaDePrueba(e.A.id, e.secretariaA2.id, { monto_inicial: '50.00' });
    const deAdmin = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '0.00' });

    const respuestas = {
      s1: cajaDe(await actual(cookies.secretaria)),
      s2: cajaDe(await actual(cookies.secretaria2)),
      admin: cajaDe(await actual(cookies.admin)),
    };

    expect(respuestas.s1).toMatchObject({ id: deS1.id, montoInicial: '100.00', abiertaPor: { id: e.secretariaA.id } });
    expect(respuestas.s2).toMatchObject({ id: deS2.id, montoInicial: '50.00', abiertaPor: { id: e.secretariaA2.id } });
    expect(respuestas.admin).toMatchObject({ id: deAdmin.id, montoInicial: '0.00', abiertaPor: { id: e.adminA.id } });
  });

  it('criterio 14: la caja abierta de otro día de quien pide viene con deOtroDia true y gana sobre una caja cerrada de hoy', async () => {
    const cerradaDeHoy = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
    await cerrarCajaDePrueba(e.A.id, cerradaDeHoy.id, e.secretariaA.id, { cerradoEn: enLima(HOY, '09:30') });
    const pendiente = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { fecha: AYER });

    const respuesta = await actual(cookies.secretaria);

    expect(cajaDe(respuesta)).toMatchObject({ id: pendiente.id, estado: 'ABIERTA', fecha: AYER, deOtroDia: true });
  });

  it('criterio 14: sin caja abierta, la caja de hoy de quien pide cerrada más reciente (mayor abierta_en); las de otras personas no cuentan', async () => {
    const primera = await crearCajaDePrueba(e.A.id, e.secretariaA.id, {
      abierta_en: enLima(HOY, '07:00'),
      estado: 'CERRADA',
    });
    const ultima = await crearCajaDePrueba(e.A.id, e.secretariaA.id, {
      abierta_en: enLima(HOY, '09:00'),
      estado: 'CERRADA',
    });
    await crearCajaDePrueba(e.A.id, e.secretariaA2.id, { abierta_en: enLima(HOY, '09:30'), estado: 'CERRADA' });
    await crearCajaDePrueba(e.A.id, e.secretariaA.id, { fecha: AYER, estado: 'CERRADA' });

    const deS1 = cajaDe(await actual(cookies.secretaria));
    const deAdmin = await actual(cookies.admin);

    expect(deS1.id, 'la más reciente de hoy es la de las 09:00').toBe(ultima.id);
    expect(deS1.id).not.toBe(primera.id);
    expect(deS1.estado).toBe('CERRADA');
    expect(deAdmin.body, 'el administrador no tiene caja: no recibe la cerrada de otra persona').toEqual({
      caja: null,
    });
  });

  it('criterio 14: una caja cerrada de otro día y sin caja de hoy responde { caja: null }', async () => {
    const vieja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { fecha: AYER });
    await cerrarCajaDePrueba(e.A.id, vieja.id, e.secretariaA.id);

    const respuesta = await actual(cookies.secretaria);

    expect(respuesta.body).toEqual({ caja: null });
  });

  it('criterio 14: nunca devuelve una caja de B', async () => {
    await crearCajaDePrueba(e.B.id, e.secretariaB.id);

    const respuesta = await actual(cookies.secretaria);

    expect(respuesta.body).toEqual({ caja: null });
  });

  it('criterio 14: la caja trae sus movimientos, el resumen y sus cierres como en 006 (la caja de quien pide, con lo que otras personas registraron antes del cambio no se mezcla: solo los suyos)', async () => {
    const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
    await crearEgresoDePrueba(e.A.id, caja.id, e.secretariaA.id, { monto: '15.50' });

    const respuesta = cajaDe(await actual(cookies.secretaria));

    expect(respuesta.resumen).toEqual({
      ingresos: { efectivo: '0.00', yape: '0.00', transferencia: '0.00' },
      egresos: { efectivo: '15.50' },
      esperado: { efectivo: '84.50', yape: '0.00', transferencia: '0.00' },
      ultimoMovimiento: 1,
    });
    expect(respuesta.movimientos.map((m) => m.numero)).toEqual([1]);
    expect(respuesta.cierres).toEqual([]);
  });

  it('criterio 14: lectura sin escritura ni auditoría', async () => {
    await crearCajaDePrueba(e.A.id, e.secretariaA.id);
    const antes = {
      filas: await instantaneaDeCaja(e.A.id),
      auditoria: JSON.stringify(await leerAuditoriaDeAcademia(e.A.id)),
    };

    await actual(cookies.secretaria);
    await actual(cookies.secretaria2);
    await actual(cookies.admin);

    expect(await instantaneaDeCaja(e.A.id)).toBe(antes.filas);
    expect(JSON.stringify(await leerAuditoriaDeAcademia(e.A.id))).toBe(antes.auditoria);
  });

  it('criterio 14: no bloquea: mientras la prueba retiene la fila de la caja de S1 con FOR UPDATE, la lectura responde sin esperar', async () => {
    const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
    await crearCajaDePrueba(e.A.id, e.secretariaA2.id);
    const retenedor = await abrirRetenedor(e.A.id);
    try {
      await retenerCaja(e.A.id, caja.id)(retenedor);

      const respuesta = await conLimite(
        actual(cookies.secretaria),
        'GET /api/cajas/actual esperó el bloqueo de la caja (debe leer sin bloquear)',
      );
      const deLaOtra = await conLimite(
        actual(cookies.secretaria2),
        'GET /api/cajas/actual de otra persona esperó un bloqueo',
      );

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(cajaDe(respuesta).id).toBe(caja.id);
      expect(deLaOtra.status, deLaOtra.texto).toBe(200);
    } finally {
      await retenedor.liberar('ROLLBACK');
    }
  });
});
