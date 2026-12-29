// spec: 040-cierre-caja (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  camposConError,
  cookiesDeCaja,
  crearAlumnoDeCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  crearIngresoDePrueba,
  cuerpoCierre,
  type EscenarioCaja,
  HOY,
  instantaneaDeCaja,
  leerMovimientos,
  rutaCaja,
} from '../../utilidades/caja';
import { desglose, leerCierresConDesglose, ultimoCierreDe } from '../../utilidades/cierre-040-c';
import { type AppReportes, crearAppReportes, cuerpoJson, rutaDe } from '../../utilidades/reportes';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 13 (crítico, D-39, 006 DR-5, P-2): un cobro de S/ 80.00 pagado por Yape y anotado en efectivo. Contando S/ 100.00 y declarando
// S/ 80.00 de Yape, el cierre queda con efectivo -80.00, Yape +80.00, total 0.00, MIXTO y su observación. Ni el cierre ni otra ruta cambian el
// método del movimiento, y R1 y R2 siguen mostrando el método registrado.

describe('un cobro anotado con otro método (criterio 13)', () => {
  let ctx: AppReportes;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let cajaId: string;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_PRUEBAS });
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
    cajaId = caja.id;
    const alumno = await crearAlumnoDeCaja(e.A.id);
    await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, { monto: '80.00', metodo: 'EFECTIVO' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const cerrar = (sobre: Record<string, unknown> = {}) =>
    ctx.http.enviar(
      'POST',
      rutaCaja(cajaId, '/cierre'),
      cookies.secretaria,
      cuerpoCierre({
        claveIdempotencia: randomUUID(),
        desglose: desglose({ billete100: 1 }),
        declaradoYape: '80.00',
        declaradoTransferencia: '0',
        recibidoPor: 'Rosa Alvarez',
        ultimoMovimientoVisto: 1,
        ...sobre,
      }),
    );

  it('criterio 13 y 9: con total 0.00 pero sobra en Yape y falta en efectivo, sin observación responde 400 en `observacion` y no escribe', async () => {
    const antes = await instantaneaDeCaja(e.A.id);

    const respuesta = await cerrar();

    expect(respuesta.status, respuesta.texto).toBe(400);
    expect(camposConError(respuesta)).toEqual(['observacion']);
    expect(await instantaneaDeCaja(e.A.id)).toBe(antes);
  });

  it('criterio 13: con la observación, efectivo -80.00, Yape +80.00, total 0.00 y MIXTO, y el movimiento sigue anotado en efectivo', async () => {
    const antes = await leerMovimientos(e.A.id);

    const respuesta = await cerrar({ observacion: 'El cobro de 80 entró por Yape' });

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(ultimoCierreDe(respuesta)).toMatchObject({
      diferencia: '-80.00',
      diferenciaYape: '80.00',
      diferenciaTransferencia: '0.00',
      diferenciaTotal: '0.00',
      resultado: 'MIXTO',
      observacion: 'El cobro de 80 entró por Yape',
    });
    expect(await leerCierresConDesglose(e.A.id)).toMatchObject([
      { diferencia: '-80.00', diferencia_yape: '80.00', diferencia_transferencia: '0.00' },
    ]);
    expect(await leerMovimientos(e.A.id), 'el cierre no cambia el movimiento').toEqual(antes);
    expect(antes[0]?.metodo).toBe('EFECTIVO');
  });

  it('criterio 13: no hay ruta para cambiar el método del movimiento y R1 y R2 muestran el método registrado', async () => {
    const respuesta = await cerrar({ observacion: 'El cobro de 80 entró por Yape' });
    expect(respuesta.status, respuesta.texto).toBe(200);
    const movimiento = (await leerMovimientos(e.A.id))[0];
    const ruta = rutaCaja(cajaId, `/movimientos/${movimiento?.id ?? ''}`);
    for (const metodo of ['PUT', 'PATCH']) {
      const cambio = await ctx.http.enviar(metodo, ruta, cookies.admin, { metodo: 'YAPE' });
      expect(cambio.status, `${metodo}: ${cambio.texto}`).toBe(404);
    }
    expect((await leerMovimientos(e.A.id))[0]?.metodo).toBe('EFECTIVO');

    const consulta = `desde=${HOY}&hasta=${HOY}`;
    const r1 = cuerpoJson(await ctx.http.get(rutaDe('ingresos', undefined, consulta), cookies.admin));
    expect((r1['ingresos'] as Record<string, unknown>)['total']).toMatchObject({
      efectivo: '80.00',
      yape: '0.00',
      transferencia: '0.00',
    });
    const r2 = cuerpoJson(await ctx.http.get(rutaDe('ingresos-diarios', undefined, consulta), cookies.admin));
    expect(r2['cobros']).toMatchObject([{ metodo: 'EFECTIVO', monto: '80.00' }]);
  });
});
