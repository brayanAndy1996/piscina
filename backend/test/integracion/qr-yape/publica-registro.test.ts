// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TEXTO_REDACTADO } from '../../../src/infraestructura/registro/opciones-registro';
import { sembrarCobrable } from '../../utilidades/escenario-pagos';
import {
  type AppQr,
  crearAppQr,
  type EscenarioQr,
  pedirQrPublico,
  prepararEscenarioQr,
  sembrarCobrableDeB,
  sembrarQr,
} from '../../utilidades/escenario-qr-yape';
import { tokenAleatorio } from '../../utilidades/inscripciones';
import { TEXTO_DE_RUTA_EN_EL_ERROR } from '../../utilidades/inscripciones-005b';
import { desde } from '../../utilidades/inscripciones-ronda1';
import { crearDestinoDeRegistro, esperarHasta } from '../../utilidades/modulos';
import { fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 6.6 (crítico): el token no queda en el registro técnico (como la subida del comprobante), con éxito, con 404, con 403, con el archivo ilegible y con el 429. Va en su propio archivo, con una sola aplicación y la primera del proceso: el registro de pino (nivel y redacción) es global del proceso.
// Lectura estricta elegida: el aviso de un archivo ilegible tampoco lleva la clave ni la ruta, como en el logo (022, criterio 19).

describe('criterio 6.6: el registro técnico de la imagen pública del QR', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppQr;
  let esc: EscenarioQr;

  beforeAll(async () => {
    ctx = await crearAppQr({
      nivelRegistro: 'trace',
      destinoRegistro: destino,
      conLimites: true,
      ipPorCabecera: true,
    });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioQr(ctx);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('criterio 6.6: ninguna línea lleva el token, la clave ni la ruta, y la cabecera sale redactada si aparece', async () => {
    const qr = await sembrarQr(ctx.raiz, esc.e.A.id);
    const cliente = await sembrarCobrable(esc.e);
    const deOtra = await sembrarCobrableDeB(esc.e);
    const inexistente = tokenAleatorio();
    const pedir = (token: string, nombreCorto = 'academia-a') =>
      pedirQrPublico(ctx, token, {
        nombreCorto,
        headers: { ...desde('203.0.113.61'), referer: `https://academia.test/a/${nombreCorto}/solicitud/${token}` },
      });

    expect((await pedir(cliente.token)).status).toBe(200);
    expect((await pedir(inexistente)).status).toBe(404);
    expect((await pedir(deOtra.token)).status).toBe(404);
    ctx.almacenDeLogo.fallarLeer = true;
    expect((await pedir(cliente.token)).status).toBe(404);
    ctx.almacenDeLogo.fallarLeer = false;
    await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');
    expect((await pedir(deOtra.token, 'academia-b')).status).toBe(403);
    let ultimo = 0;
    for (let i = 0; i < 30; i++) ultimo = (await pedir(cliente.token)).status;
    expect(ultimo).toBe(429);
    await esperarHasta(() => lineas.length > 0);

    expect(lineas.length, 'control: el registro se capturó (al menos el aviso del límite)').toBeGreaterThan(0);
    const registro = lineas.join('\n');
    for (const secreto of [
      cliente.token,
      inexistente,
      deOtra.token,
      qr.clave,
      'academias/',
      TEXTO_DE_RUTA_EN_EL_ERROR,
    ]) {
      expect(registro).not.toContain(secreto);
    }
    for (const coincidencia of registro.matchAll(/"x-token-solicitud":\s*"((?:[^"\\]|\\.)*)"/g)) {
      expect(coincidencia[1]).toBe(TEXTO_REDACTADO);
    }
  });
});
