// spec: 030-caja-por-turnos (pruebas protegidas)
// Actualizada por la 040 (spec 040-cierre-caja, criterio 15 y P-1): «otro monto» de la clave repetida pasa de un céntimo más a diez céntimos más ("20.10").
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_CAJA_AJUSTE,
  AYER,
  type AppCaja,
  type CajaDePrueba,
  type Objeto,
  cajaDe,
  codigoDe,
  cookiesDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  cuerpoCierre,
  cuerpoEgreso,
  type EscenarioCaja,
  instantaneaDeCaja,
  leerMovimientos,
  movimientoDe,
  type RespuestaCaja,
  retenerUsuarios,
  rutaCaja,
} from '../../utilidades/caja';
import {
  crearCajaCerradaDePrueba,
  cuerpoAjuste,
  exigirRutaDeAjustes,
  rutaAjusteDeCaja,
} from '../../utilidades/caja-turnos';
import { conRetencion } from '../../utilidades/inscripciones';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 27 (crítico, regla de idempotencia de CLAUDE.md): doble clic en el ajuste. Con la clave K ya usada en un ajuste de C, otro envío con K y los mismos `tipo`, `monto` (equivalentes: "20" y
// "20.00"), motivo recortado y `cajaCorregidaId` responde 200 con el mismo movimiento y la caja como está ahora, sin otra fila ni auditoría, aunque C ya esté cerrada. Con K y otros datos, o K de un egreso,
// 409 CLAVE_YA_USADA. Dos envíos simultáneos con K dejan una fila; uno responde 201 y el otro 200.

describe('doble clic en el ajuste (criterio 27)', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let cajaAdmin: CajaDePrueba;
  let corregida: CajaDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    exigirRutaDeAjustes(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    corregida = await crearCajaCerradaDePrueba(e.A.id, e.secretariaA.id, { fecha: AYER });
    cajaAdmin = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '100.00' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const ajustar = (cuerpo: unknown, cookie = cookies.admin, id = cajaAdmin.id) =>
    ctx.http.post(rutaAjusteDeCaja(id), cookie, cuerpo);
  const auditorias = () => leerAuditoriaDeAcademia(e.A.id, ACCION_CAJA_AJUSTE);
  const base = (): Objeto => cuerpoAjuste(corregida.id, { monto: '20.00', motivo: 'Faltó registrar un sobre' });
  async function estado() {
    return { cajas: await instantaneaDeCaja(e.A.id), auditoria: JSON.stringify(await leerAuditoriaDeAcademia(e.A.id)) };
  }

  it('criterio 27: el mismo envío otra vez responde 200 con el mismo movimiento y la caja como está ahora, sin otra fila ni otra auditoría', async () => {
    const cuerpo = base();
    const primera = await ajustar(cuerpo);
    expect(primera.status, primera.texto).toBe(201);
    const antes = await estado();

    const repetida = await ajustar(cuerpo);

    expect(repetida.status, repetida.texto).toBe(200);
    expect(repetida.cacheControl).toBe('no-store');
    expect(movimientoDe(repetida)).toEqual(movimientoDe(primera));
    expect(cajaDe(repetida)).toEqual(cajaDe(primera));
    expect(await estado()).toEqual(antes);
    expect(await leerMovimientos(e.A.id)).toHaveLength(1);
    expect(await auditorias()).toHaveLength(1);
  });

  it('criterio 27: los datos equivalentes son los mismos datos: monto "20" y "20.00", y el motivo con espacios de más', async () => {
    const clave = randomUUID();
    const primera = await ajustar(
      cuerpoAjuste(corregida.id, { claveIdempotencia: clave, monto: '20', motivo: 'Faltó un sobre' }),
    );
    expect(primera.status, primera.texto).toBe(201);

    const repetida = await ajustar(
      cuerpoAjuste(corregida.id, { claveIdempotencia: clave, monto: '20.00', motivo: '  Faltó un sobre  ' }),
    );

    expect(repetida.status, repetida.texto).toBe(200);
    expect(movimientoDe(repetida).id).toBe(movimientoDe(primera).id);
    expect(await leerMovimientos(e.A.id)).toHaveLength(1);
  });

  it('criterio 27: la caja que devuelve el reintento es la de ahora: con otros movimientos ya registrados después, los trae', async () => {
    const cuerpo = base();
    const primera = await ajustar(cuerpo);
    await ctx.http.post(rutaCaja(cajaAdmin.id, '/egresos'), cookies.admin, cuerpoEgreso({ monto: '10.00' }));

    const repetida = await ajustar(cuerpo);

    expect(repetida.status, repetida.texto).toBe(200);
    expect(movimientoDe(repetida).id).toBe(movimientoDe(primera).id);
    expect(cajaDe(repetida).movimientos).toHaveLength(2);
    expect(cajaDe(repetida).resumen.ultimoMovimiento).toBe(2);
  });

  it('criterio 27: aunque C ya esté cerrada, el reintento responde 200 con la caja CERRADA y su cierre (no 409 CAJA_CERRADA)', async () => {
    const cuerpo = base();
    const primera = await ajustar(cuerpo);
    const cierre = await ctx.http.post(
      rutaCaja(cajaAdmin.id, '/cierre'),
      cookies.admin,
      cuerpoCierre({ montoDeclarado: '120.00', ultimoMovimientoVisto: 1 }),
    );
    expect(cierre.status, cierre.texto).toBe(200);
    const antes = await estado();

    const repetida = await ajustar(cuerpo);

    expect(repetida.status, repetida.texto).toBe(200);
    expect(movimientoDe(repetida).id).toBe(movimientoDe(primera).id);
    expect(cajaDe(repetida)).toMatchObject({ id: cajaAdmin.id, estado: 'CERRADA' });
    expect(cajaDe(repetida).cierres).toHaveLength(1);
    expect(await estado()).toEqual(antes);
  });

  it.each([
    ['otro tipo', { tipo: 'EGRESO' }],
    ['otro monto', { monto: '20.10' }],
    ['otro motivo', { motivo: 'Otro motivo distinto' }],
  ] as [string, Objeto][])(
    'criterio 27: la misma clave con %s responde 409 CLAVE_YA_USADA sin escribir ni auditar',
    async (_nombre, cambio) => {
      const cuerpo = base();
      await ajustar(cuerpo);
      const antes = await estado();

      const repetida = await ajustar({ ...cuerpo, ...cambio });

      expect(repetida.status, repetida.texto).toBe(409);
      expect(codigoDe(repetida)).toBe('CLAVE_YA_USADA');
      expect(await estado()).toEqual(antes);
    },
  );

  it('criterio 27: la misma clave con otra caja corregida responde 409 CLAVE_YA_USADA sin escribir', async () => {
    const otra = await crearCajaCerradaDePrueba(e.A.id, e.secretariaA2.id, { fecha: '2026-11-05' });
    const cuerpo = base();
    await ajustar(cuerpo);
    const antes = await estado();

    const repetida = await ajustar({ ...cuerpo, cajaCorregidaId: otra.id });

    expect(repetida.status, repetida.texto).toBe(409);
    expect(codigoDe(repetida)).toBe('CLAVE_YA_USADA');
    expect(await estado()).toEqual(antes);
  });

  it('criterio 27: la misma clave en el ajuste de otra caja (la del segundo administrador) responde 409 CLAVE_YA_USADA y no registra nada', async () => {
    const deAdmin2 = await crearCajaDePrueba(e.A.id, e.adminA2.id);
    const cuerpo = base();
    await ajustar(cuerpo);
    const antes = await estado();

    const repetida = await ajustar(cuerpo, cookies.admin2, deAdmin2.id);

    expect(repetida.status, repetida.texto).toBe(409);
    expect(codigoDe(repetida)).toBe('CLAVE_YA_USADA');
    expect(await estado()).toEqual(antes);
  });

  it('criterio 27: la clave de un egreso usada en un ajuste responde 409 CLAVE_YA_USADA (y la de un ajuste usada en un egreso también)', async () => {
    const claveDelEgreso = randomUUID();
    const egreso = await ctx.http.post(
      rutaCaja(cajaAdmin.id, '/egresos'),
      cookies.admin,
      cuerpoEgreso({ claveIdempotencia: claveDelEgreso, monto: '10.00' }),
    );
    expect(egreso.status, egreso.texto).toBe(201);
    const claveDelAjuste = randomUUID();
    const ajuste = await ajustar(cuerpoAjuste(corregida.id, { claveIdempotencia: claveDelAjuste }));
    expect(ajuste.status, ajuste.texto).toBe(201);
    const antes = await estado();

    const ajusteConClaveDeEgreso = await ajustar(cuerpoAjuste(corregida.id, { claveIdempotencia: claveDelEgreso }));
    const egresoConClaveDeAjuste = await ctx.http.post(
      rutaCaja(cajaAdmin.id, '/egresos'),
      cookies.admin,
      cuerpoEgreso({ claveIdempotencia: claveDelAjuste, monto: '10.00' }),
    );

    expect(ajusteConClaveDeEgreso.status, ajusteConClaveDeEgreso.texto).toBe(409);
    expect(codigoDe(ajusteConClaveDeEgreso)).toBe('CLAVE_YA_USADA');
    expect(egresoConClaveDeAjuste.status, egresoConClaveDeAjuste.texto).toBe(409);
    expect(codigoDe(egresoConClaveDeAjuste)).toBe('CLAVE_YA_USADA');
    expect(await estado()).toEqual(antes);
  });

  it('criterio 27: una clave de B no choca con una de A: el mismo UUID registra un ajuste en A aunque B ya lo usó', async () => {
    const clave = randomUUID();
    const deB = await crearCajaDePrueba(e.B.id, e.adminB.id);
    const corregidaB = await crearCajaCerradaDePrueba(e.B.id, e.secretariaB.id, { fecha: AYER });
    const enB = await ctx.http.post(
      rutaAjusteDeCaja(deB.id),
      cookies.adminB,
      cuerpoAjuste(corregidaB.id, { claveIdempotencia: clave }),
    );
    expect(enB.status, enB.texto).toBe(201);

    const enA = await ajustar(cuerpoAjuste(corregida.id, { claveIdempotencia: clave }));

    expect(enA.status, enA.texto).toBe(201);
    expect(await leerMovimientos(e.A.id)).toHaveLength(1);
  });

  it('criterio 27: dos envíos simultáneos con la misma clave dejan una sola fila y una sola auditoría: uno responde 201 y el otro 200', async () => {
    const cuerpo = base();

    const { resultados, todasEsperaron } = await conRetencion({
      academiaId: e.A.id,
      retener: retenerUsuarios(e.A.id, [e.adminA.id]),
      enviar: [() => ajustar(cuerpo), () => ajustar(cuerpo)],
      liberar: 'ROLLBACK',
    });

    expect(todasEsperaron, 'los dos envíos no quedaron esperando la fila del actor').toBe(true);
    expect(resultados.map((r: RespuestaCaja) => r.status).sort(), resultados.map((r) => r.texto).join(' | ')).toEqual([
      200, 201,
    ]);
    expect(await leerMovimientos(e.A.id)).toHaveLength(1);
    expect(await auditorias()).toHaveLength(1);
    expect(new Set(resultados.map((r) => movimientoDe(r).id)).size).toBe(1);
  });
});
