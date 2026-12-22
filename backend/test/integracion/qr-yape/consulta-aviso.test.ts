// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fijarFilaConfiguracion } from '../../utilidades/configuracion';
import { pngNegro } from '../../utilidades/escenario-logo';
import { sembrarCobrable } from '../../utilidades/escenario-pagos';
import {
  consultarPorCodigo,
  consultarPorToken,
  sembrarEnVerificacion,
  sembrarRechazada,
} from '../../utilidades/escenario-pagos-007b';
import {
  type AppQr,
  crearAppQr,
  type EscenarioQr,
  pedirQrPublico,
  prepararEscenarioQr,
  quitarQr,
  sembrarCobrableDeB,
  sembrarConfirmada,
  sembrarQr,
  subirQr,
} from '../../utilidades/escenario-qr-yape';
import { type Objeto, rutaPublica } from '../../utilidades/inscripciones';

// Criterio 6.7 (crítico, D-05, D-23): en la respuesta del seguimiento (por token y por código con DNI), `academia.datosDePago` suma `qrYape: true` solo cuando ya trae datos de pago por la regla de 6.6 y la academia tiene QR; si no, la clave no está (ni `false` ni `null`). Con QR y sin otro dato de
// pago: `datosDePago: { qrYape: true }`. La configuración y las lecturas públicas de la academia no cambian.

describe('criterio 6.7: qrYape en la consulta del seguimiento', () => {
  let ctx: AppQr;
  let esc: EscenarioQr;

  beforeAll(async () => {
    ctx = await crearAppQr();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioQr(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const academiaDe = (respuesta: { body: Objeto | null; status: number; texto: string }): Objeto => {
    expect(respuesta.status, respuesta.texto).toBe(200);
    return respuesta.body?.['academia'] as Objeto;
  };
  const SIN_DATOS = { nombre: 'Academia A', telefono: null };
  const CON_QR = { ...SIN_DATOS, datosDePago: { qrYape: true } };

  it('criterio 6.7: con QR y sin otro dato de pago, datosDePago es { qrYape: true } por token y por código con DNI', async () => {
    await sembrarQr(ctx.raiz, esc.e.A.id);
    const cliente = await sembrarCobrable(esc.e);

    const porToken = await consultarPorToken(ctx, cliente.token);
    const porCodigo = await consultarPorCodigo(ctx, cliente.codigo, cliente.dni);

    expect(academiaDe(porToken)).toEqual(CON_QR);
    expect(academiaDe(porCodigo)).toEqual(CON_QR);
    for (const respuesta of [porToken, porCodigo]) {
      expect(respuesta.texto).not.toMatch(/academias\/|sha256|qr-yape-/);
    }
  });

  it('criterio 6.7: viaja junto a los demás datos de pago, también con PAGO_RECHAZADO', async () => {
    await sembrarQr(ctx.raiz, esc.e.A.id);
    await fijarFilaConfiguracion(esc.e.A.id, 'yape_numero', '987654321');
    await fijarFilaConfiguracion(esc.e.A.id, 'yape_titular', 'Academia Delfines SAC');
    const rechazada = await sembrarRechazada(esc.e);

    for (const respuesta of [
      await consultarPorToken(ctx, rechazada.token),
      await consultarPorCodigo(ctx, rechazada.codigo, rechazada.dni),
    ]) {
      expect(academiaDe(respuesta)['datosDePago']).toEqual({
        yapeNumero: '987654321',
        yapeTitular: 'Academia Delfines SAC',
        qrYape: true,
      });
    }
  });

  it('criterio 6.7: subir el QR por la configuración lo anuncia y quitarlo quita la clave', async () => {
    await fijarFilaConfiguracion(esc.e.A.id, 'yape_numero', '987654321');
    const cliente = await sembrarCobrable(esc.e);
    expect(academiaDe(await consultarPorToken(ctx, cliente.token))['datosDePago']).toEqual({
      yapeNumero: '987654321',
    });

    expect((await subirQr(ctx, esc.cookies.admin, pngNegro(200, 200))).status).toBe(200);
    expect(academiaDe(await consultarPorToken(ctx, cliente.token))['datosDePago']).toEqual({
      yapeNumero: '987654321',
      qrYape: true,
    });

    expect((await quitarQr(ctx, esc.cookies.admin)).status).toBe(204);
    const despues = await consultarPorToken(ctx, cliente.token);
    expect(academiaDe(despues)['datosDePago']).toEqual({ yapeNumero: '987654321' });
    expect(despues.texto).not.toContain('qrYape');
  });

  it('criterio 6.7: sin QR y sin datos de pago responde exactamente { nombre, telefono }, aunque B tenga QR', async () => {
    await sembrarQr(ctx.raiz, esc.e.B.id);
    const cliente = await sembrarCobrable(esc.e);

    const respuesta = await consultarPorToken(ctx, cliente.token);

    expect(academiaDe(respuesta)).toEqual(SIN_DATOS);
    expect(respuesta.texto).not.toContain('qrYape');
  });

  it('criterio 6.7 y D-23: cada academia anuncia solo su QR', async () => {
    await sembrarQr(ctx.raiz, esc.e.A.id);
    const deA = await sembrarCobrable(esc.e);
    const deB = await sembrarCobrableDeB(esc.e);

    const enB = await consultarPorToken(ctx, deB.token, 'academia-b');

    expect(academiaDe(await consultarPorToken(ctx, deA.token))).toEqual(CON_QR);
    expect(academiaDe(enB)).not.toHaveProperty('datosDePago');
    expect((await consultarPorToken(ctx, deA.token, 'academia-b')).status).toBe(404);
  });

  it('criterio 6.7: lo que no puede pagarse no lo anuncia, y coincide con lo que entrega la imagen', async () => {
    await sembrarQr(ctx.raiz, esc.e.A.id);
    const ahora = ctx.reloj.ahora().getTime();
    const solicitudes: [string, { token: string }, boolean][] = [
      ['pendiente', await sembrarCobrable(esc.e), true],
      ['rechazada', await sembrarRechazada(esc.e), true],
      ['un milisegundo antes de vencer', await sembrarCobrable(esc.e, { reservaVenceEn: new Date(ahora + 1) }), true],
      ['en el instante de vencer', await sembrarCobrable(esc.e, { reservaVenceEn: new Date(ahora) }), false],
      ['en verificación', await sembrarEnVerificacion(esc.e), false],
      ['confirmada', await sembrarConfirmada(ctx, esc), false],
      ['vencida', await sembrarCobrable(esc.e, { estado: 'VENCIDA' }), false],
      ['reserva vencida', await sembrarCobrable(esc.e, { estado: 'PENDIENTE_PAGO_VENCIDA' }), false],
      ['cancelada', await sembrarCobrable(esc.e, { estado: 'CANCELADA' }), false],
    ];

    for (const [nombre, solicitud, puede] of solicitudes) {
      const consulta = await consultarPorToken(ctx, solicitud.token);
      const imagen = await pedirQrPublico(ctx, solicitud.token);

      expect(academiaDe(consulta), nombre).toEqual(puede ? CON_QR : SIN_DATOS);
      expect(imagen.status, nombre).toBe(puede ? 200 : 404);
    }
  });

  it('criterio 6.7: el fin de mes en Lima apaga el aviso de una PAGO_RECHAZADO', async () => {
    await sembrarQr(ctx.raiz, esc.e.A.id);
    const rechazada = await sembrarRechazada(esc.e);

    ctx.reloj.fijar(new Date('2026-12-01T04:59:59.999Z'));
    const antes = await consultarPorToken(ctx, rechazada.token);
    ctx.reloj.fijar(new Date('2026-12-01T05:00:00.000Z'));
    const despues = await consultarPorToken(ctx, rechazada.token);

    expect(academiaDe(antes)).toEqual(CON_QR);
    expect(academiaDe(despues)).toEqual(SIN_DATOS);
  });

  it('criterio 6.7: la configuración y las lecturas públicas de la academia no cambian con un QR', async () => {
    await sembrarQr(ctx.raiz, esc.e.A.id);

    const configuracion = await ctx.http.get('/api/configuracion', { cookie: esc.cookies.admin });
    const academia = await ctx.http.get(rutaPublica('academia-a'));
    const formulario = await ctx.http.get(rutaPublica('academia-a', '/inscripcion'));
    const cambio = await ctx.http.patch('/api/configuracion', esc.cookies.admin, { qrYape: true });

    for (const respuesta of [configuracion, academia, formulario]) {
      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.texto).not.toMatch(/qrYape|qr-yape|datosDePago/);
    }
    expect(cambio.status).toBe(400);
  });
});
