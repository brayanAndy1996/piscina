import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { BrowserContext } from '@playwright/test';
import { JWT_SECRETO_E2E, urlAppSobrePruebas } from './entorno-de-la-api';

// Una segunda API, solo para una E2E que necesita una hora concreta (035b, criterio 30): es la misma API ya compilada (`backend/dist`, la que arranca
// Playwright) contra la misma base de pruebas, pero con el reloj movido (`reloj-desplazado.mjs`). La web es la de siempre: el contexto del navegador
// manda sus `/api/...` a esta otra API. Funciona igual en Windows, Mac y Linux (solo Node).

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PRECARGA = pathToFileURL(path.join(raiz, 'e2e', 'utilidades', 'reloj-desplazado.mjs')).href;
const ESPERA_DE_ARRANQUE_MS = 60_000;

export interface ApiConReloj {
  readonly puerto: number;
  /** Mueve el reloj de la API: desde ese instante sigue avanzando. */
  fijarReloj(instante: Date): Promise<void>;
  detener(): Promise<void>;
}

function puertoLibre(): Promise<number> {
  return new Promise((resolver, rechazar) => {
    const servidor = net.createServer();
    servidor.on('error', rechazar);
    servidor.listen(0, '127.0.0.1', () => {
      const direccion = servidor.address();
      const puerto = typeof direccion === 'object' && direccion ? direccion.port : 0;
      servidor.close(() => resolver(puerto));
    });
  });
}

export async function arrancarApiConReloj(instante: Date): Promise<ApiConReloj> {
  const baseDatosPruebas = process.env['DATABASE_URL_PRUEBAS'];
  const almacen = process.env['AQUA_ALMACEN_E2E'];
  if (!baseDatosPruebas || !almacen) throw new Error('Faltan las variables de las E2E (DATABASE_URL_PRUEBAS).');
  const puerto = await puertoLibre();
  const hijo = spawn(process.execPath, ['--import', PRECARGA, path.join('dist', 'main.js')], {
    cwd: path.join(raiz, 'backend'),
    env: {
      ...process.env,
      PUERTO_API: String(puerto),
      DATABASE_URL: baseDatosPruebas,
      DATABASE_URL_APP: urlAppSobrePruebas(baseDatosPruebas),
      JWT_SECRETO: JWT_SECRETO_E2E(),
      ALMACEN_DIRECTORIO: almacen,
      TAREAS_PROGRAMADAS: 'inactivas',
      CORREO_PROVEEDOR: 'ninguno',
      AQUA_RELOJ_DESFASE_MS: String(instante.getTime() - Date.now()),
    },
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  let errores = '';
  hijo.stderr?.on('data', (trozo: Buffer) => {
    errores = (errores + trozo.toString('utf8')).slice(-2000);
  });
  const salida = new Promise<void>((resolver) => hijo.once('exit', () => resolver()));
  const detener = async () => {
    if (hijo.exitCode === null && hijo.signalCode === null) hijo.kill();
    await salida;
  };

  const limite = Date.now() + ESPERA_DE_ARRANQUE_MS;
  for (;;) {
    const viva = await fetch(`http://127.0.0.1:${puerto}/api/salud`).then(
      (respuesta) => respuesta.ok,
      () => false,
    );
    if (viva) break;
    if (hijo.exitCode !== null || Date.now() > limite) {
      await detener();
      throw new Error(`La API con el reloj movido no arrancó.\n${errores}`);
    }
    await new Promise((resolver) => setTimeout(resolver, 250));
  }

  return {
    puerto,
    fijarReloj: (nuevo) =>
      new Promise<void>((resolver, rechazar) => {
        hijo.once('message', () => resolver());
        hijo.send({ desfaseMs: nuevo.getTime() - Date.now() }, (error) => {
          if (error) rechazar(error);
        });
      }),
    detener,
  };
}

/** Manda los `/api/...` de este contexto a `api` y fija el «hoy» del navegador (`setFixedTime` no toca los temporizadores). */
export async function usarApiConReloj(contexto: BrowserContext, api: ApiConReloj, instante: Date): Promise<void> {
  await contexto.clock.setFixedTime(instante);
  await contexto.route(
    (url) => url.pathname.startsWith('/api/'),
    async (ruta) => {
      const url = new URL(ruta.request().url());
      url.port = String(api.puerto);
      await ruta.fulfill({ response: await ruta.fetch({ url: url.toString(), maxRedirects: 0 }) });
    },
  );
}
