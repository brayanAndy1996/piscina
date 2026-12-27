import { createServer, get, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { conPlazo, cortarSiNoAvanza, LecturaSinRespuesta } from './plazos';

// 044, criterio 13 (ronda 1): una lectura colgada se abandona con el corte o con el plazo, y un cliente que no recibe pierde la conexión.

const nunca = () => new Promise<string>(() => undefined);

describe('conPlazo', () => {
  it('devuelve el resultado o el error del trabajo', async () => {
    const senal = new AbortController().signal;
    await expect(conPlazo(Promise.resolve('listo'), senal, 1_000)).resolves.toBe('listo');
    await expect(conPlazo(Promise.reject(new Error('falta')), senal, 1_000)).rejects.toThrow('falta');
  });

  it('con la señal activada, antes o durante, termina enseguida con AbortError', async () => {
    const control = new AbortController();
    const espera = conPlazo(nunca(), control.signal, 60_000);
    control.abort();
    await expect(espera).rejects.toMatchObject({ name: 'AbortError' });
    await expect(conPlazo(nunca(), control.signal, 60_000)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('pasado el plazo, LecturaSinRespuesta', async () => {
    await expect(conPlazo(nunca(), new AbortController().signal, 20)).rejects.toBeInstanceOf(LecturaSinRespuesta);
  });
});

describe('cortarSiNoAvanza', () => {
  const CONTENIDO = Buffer.alloc(30 * 1024 * 1024, 1);
  let servidor: Server;
  let cierre: Promise<void>;

  async function escuchar(): Promise<number> {
    cierre = new Promise((resolver) => {
      servidor = createServer((_solicitud, respuesta) => {
        respuesta.once('close', resolver);
        cortarSiNoAvanza(respuesta, 300);
        respuesta.setHeader('Content-Length', String(CONTENIDO.length));
        respuesta.end(CONTENIDO);
      });
    });
    await new Promise<void>((resolver) => servidor.listen(0, '127.0.0.1', resolver));
    return (servidor.address() as AddressInfo).port;
  }
  afterEach(() => {
    servidor.closeAllConnections();
    servidor.close();
  });

  it('corta a quien no lee', async () => {
    const puerto = await escuchar();
    const cliente = connect(puerto, '127.0.0.1');
    cliente.on('error', () => undefined);
    cliente.pause();
    cliente.write('GET / HTTP/1.1\r\nHost: x\r\n\r\n');

    // Sin leer nada, el servidor cierra solo; después se ve que solo llegó lo que cabía en la conexión.
    await cierre;
    const recibidos = await new Promise<number>((resolver) => {
      let total = 0;
      cliente.on('data', (trozo: Buffer) => (total += trozo.length));
      cliente.on('close', () => resolver(total));
      cliente.resume();
    });
    expect(recibidos).toBeLessThan(CONTENIDO.length);
  });

  it('no corta a quien lee despacio pero avanza, aunque tarde más que el plazo', async () => {
    const puerto = await escuchar();
    const inicio = Date.now();
    const recibidos = await new Promise<number>((resolver, rechazar) => {
      get({ host: '127.0.0.1', port: puerto }, (respuesta) => {
        let total = 0;
        let desdeLaPausa = 0;
        respuesta.on('data', (trozo: Buffer) => {
          total += trozo.length;
          desdeLaPausa += trozo.length;
          if (desdeLaPausa < 3 * 1024 * 1024) return;
          desdeLaPausa = 0;
          respuesta.pause();
          setTimeout(() => respuesta.resume(), 80);
        });
        respuesta.on('end', () => resolver(total));
        respuesta.on('error', rechazar);
      }).on('error', rechazar);
    });

    expect(recibidos).toBe(CONTENIDO.length);
    expect(Date.now() - inicio, 'tardó más que el plazo').toBeGreaterThan(300);
  });
});
