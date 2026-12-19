// spec: 030-caja-por-turnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AYER,
  type AppCaja,
  cerrarCajaDePrueba,
  codigoDe,
  cookiesDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  cuerpoApertura,
  cuerpoCierre,
  cuerpoEgreso,
  type EscenarioCaja,
  exigirRutasDeCaja,
  rutaCaja,
} from '../../utilidades/caja';
import { MENSAJE_CAJA_CERRADA_030 } from '../../utilidades/caja-turnos';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 22 (crítico, por ser la respuesta de RN-17; D-39): los mensajes de SIN_CAJA_ABIERTA y CAJA_DE_OTRO_DIA no cambian. CAJA_CERRADA dice: «La caja está cerrada. Abre una caja
// nueva para seguir; si hay que corregir algo, el administrador registra un ajuste.». Ya no se producen CAJA_DEL_DIA_CERRADA ni HAY_OTRA_CAJA_ABIERTA.

describe('los mensajes de la caja (criterio 22)', () => {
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

  const mensajeDe = (respuesta: { body: Record<string, unknown> | null }) => String(respuesta.body?.['mensaje']);

  it('criterio 22: un egreso en una caja CERRADA responde 409 CAJA_CERRADA con el mensaje nuevo (abre una caja nueva; el administrador registra un ajuste)', async () => {
    const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
    await cerrarCajaDePrueba(e.A.id, caja.id, e.secretariaA.id);

    const respuesta = await ctx.http.post(rutaCaja(caja.id, '/egresos'), cookies.secretaria, cuerpoEgreso());

    expect(respuesta.status, respuesta.texto).toBe(409);
    expect(codigoDe(respuesta)).toBe('CAJA_CERRADA');
    expect(mensajeDe(respuesta)).toBe(MENSAJE_CAJA_CERRADA_030);
    expect(mensajeDe(respuesta)).not.toMatch(/reabra|reabrir/i);
  });

  it('criterio 22: cerrar una caja ya cerrada con otra clave responde 409 CAJA_CERRADA con el mismo mensaje', async () => {
    const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
    await cerrarCajaDePrueba(e.A.id, caja.id, e.secretariaA.id);

    const respuesta = await ctx.http.post(rutaCaja(caja.id, '/cierre'), cookies.secretaria, cuerpoCierre());

    expect(respuesta.status, respuesta.texto).toBe(409);
    expect(codigoDe(respuesta)).toBe('CAJA_CERRADA');
    expect(mensajeDe(respuesta)).toBe(MENSAJE_CAJA_CERRADA_030);
  });

  it('criterio 22: un egreso en una caja abierta de otro día responde 409 CAJA_DE_OTRO_DIA con el mensaje de siempre', async () => {
    const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { fecha: AYER });

    const respuesta = await ctx.http.post(rutaCaja(caja.id, '/egresos'), cookies.secretaria, cuerpoEgreso());

    expect(respuesta.status, respuesta.texto).toBe(409);
    expect(codigoDe(respuesta)).toBe('CAJA_DE_OTRO_DIA');
    expect(mensajeDe(respuesta)).toBe(
      `La caja del ${AYER} sigue abierta y ya no admite movimientos. Ciérrala y abre la de hoy.`,
    );
  });

  it('criterio 22: ninguna apertura responde ya CAJA_DEL_DIA_CERRADA ni HAY_OTRA_CAJA_ABIERTA, en ningún caso', async () => {
    const cerrada = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
    await cerrarCajaDePrueba(e.A.id, cerrada.id, e.secretariaA.id);
    await crearCajaDePrueba(e.A.id, e.secretariaA2.id);
    const codigos: string[] = [];

    for (const cookie of [cookies.secretaria, cookies.secretaria2, cookies.admin]) {
      const respuesta = await ctx.http.post('/api/cajas', cookie, cuerpoApertura());
      codigos.push(String(respuesta.status) + ' ' + String(codigoDe(respuesta)));
    }

    expect(codigos).toEqual(['201 undefined', '409 CAJA_YA_ABIERTA', '201 undefined']);
    expect(codigos.join(' ')).not.toMatch(/CAJA_DEL_DIA_CERRADA|HAY_OTRA_CAJA_ABIERTA/);
  });
});
