// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { cabeceraDe, codigoDeLogo } from '../../utilidades/escenario-logo';
import { abrirCajaDeHoy, cuerpoCobro, rutaCobro, sembrarCobrable } from '../../utilidades/escenario-pagos';
import { sembrarEnVerificacion, sembrarRechazada } from '../../utilidades/escenario-pagos-007b';
import { grabarSentencias, instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import {
  type AppQr,
  crearAppQr,
  type EscenarioQr,
  pedirQrPublico,
  pngDeQr,
  prepararEscenarioQr,
  type QrSembrado,
  quitarQr,
  rutaQrPublico,
  sembrarCobrableDeB,
  sembrarConfirmada,
  sembrarQr,
} from '../../utilidades/escenario-qr-yape';
import { tokenAleatorio, type SolicitudSembrada } from '../../utilidades/inscripciones';
import { archivosBajo } from '../../utilidades/inscripciones-005b';
import { fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 6.6 (crítico, DT-6, D-23): `GET /api/a/{nombreCorto}/solicitudes/qr-yape` con el token en `X-Token-Solicitud` (nunca en la dirección: `?token=` se ignora). Responde el PNG solo si el token es de una solicitud de esa academia que puede pagarse en ese instante, con la regla de
// `datosDePago` (`PENDIENTE_PAGO` o `PAGO_RECHAZADO`, con los mismos bordes de vencimiento y de fin de mes), y la academia tiene QR. Si no, 404 `NO_ENCONTRADO` con el mismo cuerpo. Academia suspendida, 403. Cabeceras de 6.5. No escribe ni audita.

describe('criterio 6.6: la imagen pública del QR, solo con el token', () => {
  let ctx: AppQr;
  let esc: EscenarioQr;
  let deA: QrSembrado;
  let deB: QrSembrado;
  let cliente: SolicitudSembrada;

  beforeAll(async () => {
    ctx = await crearAppQr();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioQr(ctx);
    deA = await sembrarQr(ctx.raiz, esc.e.A.id, { png: await pngDeQr('qr-de-A') });
    deB = await sembrarQr(ctx.raiz, esc.e.B.id, { png: await pngDeQr('qr-de-B', 320) });
    cliente = await sembrarCobrable(esc.e);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  type Respuesta = Awaited<ReturnType<typeof pedirQrPublico>>;

  function esLaImagen(respuesta: Respuesta, png: Buffer): void {
    expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
    expect(respuesta.cuerpo.equals(png)).toBe(true);
    expect(cabeceraDe(respuesta, 'content-type')).toBe('image/png');
    expect(cabeceraDe(respuesta, 'cache-control')).toBe('no-store');
    expect(cabeceraDe(respuesta, 'x-content-type-options')).toBe('nosniff');
    expect(cabeceraDe(respuesta, 'cross-origin-resource-policy')).toBe('same-origin');
    expect(cabeceraDe(respuesta, 'content-disposition')).toBe('inline; filename="qr-yape.png"');
  }

  function esNoEncontrado(respuesta: Respuesta, descripcion = ''): void {
    expect(respuesta.status, `${descripcion} ${respuesta.texto.slice(0, 120)}`).toBe(404);
    expect(codigoDeLogo(respuesta), descripcion).toBe('NO_ENCONTRADO');
    expect(cabeceraDe(respuesta, 'cache-control'), descripcion).toBe('no-store');
    expect(cabeceraDe(respuesta, 'content-type'), descripcion).toMatch(/^application\/json/);
  }

  it('criterio 6.6: con el token de una solicitud PENDIENTE_PAGO responde el PNG, sin sesión', async () => {
    esLaImagen(await pedirQrPublico(ctx, cliente.token), deA.png);
  });

  it('criterio 6.6: con el token de una solicitud PAGO_RECHAZADO también', async () => {
    const rechazada = await sembrarRechazada(esc.e);

    esLaImagen(await pedirQrPublico(ctx, rechazada.token), deA.png);
  });

  it('criterio 6.6: la consulta ?token= se ignora, con o sin la cabecera', async () => {
    const soloEnLaDireccion = await pedirQrPublico(ctx, null, {
      ruta: `${rutaQrPublico('academia-a')}?token=${cliente.token}`,
    });
    const cabeceraMala = await pedirQrPublico(ctx, tokenAleatorio(), {
      ruta: `${rutaQrPublico('academia-a')}?token=${cliente.token}`,
    });
    const cabeceraBuena = await pedirQrPublico(ctx, cliente.token, {
      ruta: `${rutaQrPublico('academia-a')}?token=${tokenAleatorio()}`,
    });

    esNoEncontrado(soloEnLaDireccion, 'solo en la dirección');
    esNoEncontrado(cabeceraMala, 'cabecera mala');
    esLaImagen(cabeceraBuena, deA.png);
  });

  it('criterio 6.6: el token en la ruta no existe como dirección', async () => {
    const respuesta = await pedirQrPublico(ctx, null, { ruta: `${rutaQrPublico('academia-a')}/${cliente.token}` });

    expect(respuesta.status).toBe(404);
    expect(respuesta.cuerpo.equals(deA.png)).toBe(false);
  });

  it('criterio 6.6: todo lo que no puede pagarse responde 404 con el mismo cuerpo y sin leer el archivo', async () => {
    const enVerificacion = await sembrarEnVerificacion(esc.e);
    const confirmada = await sembrarConfirmada(ctx, esc);
    const vencida = await sembrarCobrable(esc.e, { estado: 'VENCIDA' });
    const reservaVencida = await sembrarCobrable(esc.e, { estado: 'PENDIENTE_PAGO_VENCIDA' });
    const cancelada = await sembrarCobrable(esc.e, { estado: 'CANCELADA' });
    const deOtraAcademia = await sembrarCobrableDeB(esc.e);
    ctx.almacenDeLogo.llamadas.length = 0;
    const casos: [string, string | null][] = [
      ['sin cabecera', null],
      ['vacío', ''],
      ['texto cualquiera', 'x'],
      ['token inexistente', tokenAleatorio()],
      ['token en mayúsculas', cliente.token.toUpperCase()],
      ['token con un carácter de más', `${cliente.token}a`],
      ['token cortado', cliente.token.slice(0, -1)],
      ['token repetido', `${cliente.token}, ${cliente.token}`],
      ['token larguísimo', 'a'.repeat(4000)],
      ['de otra academia', deOtraAcademia.token],
      ['en verificación', enVerificacion.token],
      ['confirmada', confirmada.token],
      ['vencida', vencida.token],
      ['reserva vencida', reservaVencida.token],
      ['cancelada', cancelada.token],
    ];
    const cuerpos = new Set<string>();

    for (const [nombre, token] of casos) {
      const respuesta = await pedirQrPublico(ctx, token);
      esNoEncontrado(respuesta, nombre);
      cuerpos.add(respuesta.texto);
    }

    expect([...cuerpos]).toHaveLength(1);
    expect(ctx.almacenDeLogo.operaciones('leer')).toEqual([]);
  });

  it('criterio 6.6: el borde de la reserva: en el instante del vencimiento ya no; un milisegundo antes, sí', async () => {
    const justo = await sembrarCobrable(esc.e, { reservaVenceEn: new Date(ctx.reloj.ahora().getTime()) });
    const casi = await sembrarCobrable(esc.e, { reservaVenceEn: new Date(ctx.reloj.ahora().getTime() + 1) });

    esNoEncontrado(await pedirQrPublico(ctx, justo.token), 'justo');
    esLaImagen(await pedirQrPublico(ctx, casi.token), deA.png);
  });

  it('criterio 6.6: el fin de mes en Lima: PAGO_RECHAZADO lo da hasta las 23:59:59.999 del 30/11 y a las 00:00 del 1/12 no', async () => {
    const rechazada = await sembrarRechazada(esc.e);

    ctx.reloj.fijar(new Date('2026-12-01T04:59:59.999Z'));
    const antes = await pedirQrPublico(ctx, rechazada.token);
    ctx.reloj.fijar(new Date('2026-12-01T05:00:00.000Z'));
    const despues = await pedirQrPublico(ctx, rechazada.token);

    esLaImagen(antes, deA.png);
    esNoEncontrado(despues, 'mes terminado');
  });

  it('criterio 6.6: una solicitud deja de dar el QR en cuanto se confirma', async () => {
    esLaImagen(await pedirQrPublico(ctx, cliente.token), deA.png);
    await abrirCajaDeHoy(esc.e);
    const cobro = await ctx.http.post(rutaCobro(cliente.solicitudId), cuerpoCobro('42.00'), {
      cookie: esc.cookies.secretaria,
    });
    expect(cobro.status, cobro.texto).toBe(201);

    esNoEncontrado(await pedirQrPublico(ctx, cliente.token), 'confirmada');
  });

  it('criterio 6.6 y D-23: cada academia da solo su QR y un token no cruza de academia', async () => {
    const deOtra = await sembrarCobrableDeB(esc.e);

    esLaImagen(await pedirQrPublico(ctx, deOtra.token, { nombreCorto: 'academia-b' }), deB.png);
    esNoEncontrado(await pedirQrPublico(ctx, cliente.token, { nombreCorto: 'academia-b' }), 'token de A en B');
    esNoEncontrado(await pedirQrPublico(ctx, deOtra.token), 'token de B en A');
    const conTrampas = await pedirQrPublico(ctx, cliente.token, {
      headers: { 'x-academia-id': esc.e.B.id, 'x-nombre-corto': 'academia-b' },
    });
    esLaImagen(conTrampas, deA.png);
  });

  it('criterio 6.6: sin QR (nunca hubo o se quitó) responde el mismo 404 aunque B tenga el suyo', async () => {
    const inexistente = await pedirQrPublico(ctx, tokenAleatorio());

    expect((await quitarQr(ctx, esc.cookies.admin)).status).toBe(204);
    const quitado = await pedirQrPublico(ctx, cliente.token);

    esNoEncontrado(quitado, 'quitado');
    expect(quitado.texto).toBe(inexistente.texto);
  });

  it('criterio 6.6: con el archivo ilegible, el mismo 404, sin la clave ni la ruta', async () => {
    const inexistente = await pedirQrPublico(ctx, tokenAleatorio());
    ctx.almacenDeLogo.fallarLeer = true;

    const respuesta = await pedirQrPublico(ctx, cliente.token);

    esNoEncontrado(respuesta, 'ilegible');
    expect(respuesta.texto).toBe(inexistente.texto);
    expect(respuesta.texto).not.toContain('academias/');
  });

  it('criterio 6.6: con la academia suspendida, 403 ACADEMIA_SUSPENDIDA sin la imagen; la otra sigue', async () => {
    const deOtra = await sembrarCobrableDeB(esc.e);
    await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');

    const respuesta = await pedirQrPublico(ctx, cliente.token);

    expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(403);
    expect(codigoDeLogo(respuesta)).toBe('ACADEMIA_SUSPENDIDA');
    expect(ctx.almacenDeLogo.operaciones('leer')).toEqual([]);
    esLaImagen(await pedirQrPublico(ctx, deOtra.token, { nombreCorto: 'academia-b' }), deB.png);
  });

  it('criterio 6.6: una academia que no existe responde 404 sin la imagen', async () => {
    const respuesta = await pedirQrPublico(ctx, cliente.token, { nombreCorto: 'no-existe' });

    expect(respuesta.status).toBe(404);
    expect(ctx.almacenDeLogo.operaciones('leer')).toEqual([]);
  });

  it('criterio 6.6: no escribe ni audita, con éxito ni con rechazo', async () => {
    const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
    const archivos = archivosBajo(ctx.raiz);

    const { sentencias } = await grabarSentencias(async () => {
      esLaImagen(await pedirQrPublico(ctx, cliente.token), deA.png);
      esNoEncontrado(await pedirQrPublico(ctx, tokenAleatorio()));
    });

    expect(sentencias.length, 'control: se grabaron las sentencias').toBeGreaterThan(0);
    expect(sentencias.filter((sql) => /^\s*(insert|update|delete|truncate|merge)\b/i.test(sql))).toEqual([]);
    expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(antes);
    expect(await leerAuditoriaDeAcademia(esc.e.A.id)).toEqual([]);
    expect(archivosBajo(ctx.raiz)).toEqual(archivos);
  });
});
