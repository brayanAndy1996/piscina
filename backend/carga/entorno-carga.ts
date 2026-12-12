// El entorno de los programas de carga escritos en TypeScript (sembrar, verificar y medir). El lanzador en Node (`scripts/carga/`) ya aplicó las
// guardas del spec 026 (criterios 1 a 5); estos programas se pueden ejecutar solos con `tsx`, así que repiten lo esencial: nunca con
// `NODE_ENV=production`, solo una base que termina en `_carga` y solo en un servidor local o permitido. Los mensajes no llevan la URL ni la clave.
import { cargarEnvDeLaRaiz, leerVariable, problemaDeUrlDeConexion } from '../src/cli/conexion';

export const SUFIJO_DE_LA_BASE = '_carga';
const SERVIDORES_LOCALES = ['127.0.0.1', 'localhost', '::1'];

export class ErrorDeEntornoDeCarga extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'ErrorDeEntornoDeCarga';
  }
}

export interface EntornoDeCarga {
  /** La conexión del dueño a la base de carga. No se imprime. */
  readonly urlCarga: string;
  /** La conexión del rol de la API (`aquagestion_app`) a la misma base. No se imprime. */
  readonly urlApp: string;
  readonly base: string;
}

/** La URL del rol de la API sobre la base de carga: el servidor, el puerto y la base de `urlCarga`, y el usuario y la clave de `urlApp`. */
export function urlDelRolAppSobre(urlCarga: string, urlApp: string): string {
  const resultado = new URL(urlCarga);
  const app = new URL(urlApp);
  resultado.username = app.username;
  resultado.password = app.password;
  return resultado.toString();
}

/** Lee y comprueba el entorno; lanza `ErrorDeEntornoDeCarga` si algo no cuadra. Carga el `.env` de la raíz sin pisar lo ya definido. */
export function leerEntornoDeCarga(env: NodeJS.ProcessEnv = process.env): EntornoDeCarga {
  cargarEnvDeLaRaiz();
  if ((env['NODE_ENV'] ?? '').trim().toLowerCase() === 'production') {
    throw new ErrorDeEntornoDeCarga('La carga no corre con NODE_ENV=production.');
  }
  const urlCarga = leerVariable(env, 'DATABASE_URL_CARGA');
  if (urlCarga === undefined) throw new ErrorDeEntornoDeCarga('Falta la variable DATABASE_URL_CARGA.');
  const problema = problemaDeUrlDeConexion(urlCarga, 'DATABASE_URL_CARGA');
  if (problema) throw new ErrorDeEntornoDeCarga(problema);
  const url = new URL(urlCarga);
  const base = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!/^[a-z_][a-z0-9_]*$/.test(base) || !base.endsWith(SUFIJO_DE_LA_BASE)) {
    throw new ErrorDeEntornoDeCarga(`La base de DATABASE_URL_CARGA debe terminar en ${SUFIJO_DE_LA_BASE}.`);
  }
  const servidor = url.hostname.toLowerCase().replace(/^\[/, '').replace(/\]$/, '');
  const permitidos = (leerVariable(env, 'CARGA_HOSTS_PERMITIDOS') ?? '')
    .split(',')
    .map((parte) => parte.trim().toLowerCase())
    .filter((parte) => parte !== '');
  if (!SERVIDORES_LOCALES.includes(servidor) && !permitidos.includes(servidor)) {
    throw new ErrorDeEntornoDeCarga('El servidor de DATABASE_URL_CARGA no es local ni está en CARGA_HOSTS_PERMITIDOS.');
  }
  for (const otra of ['DATABASE_URL', 'DATABASE_URL_PRUEBAS']) {
    const valor = leerVariable(env, otra);
    if (valor === undefined) continue;
    try {
      const u = new URL(valor);
      const mismoServidor = u.hostname.toLowerCase() === url.hostname.toLowerCase();
      if (mismoServidor && (u.port || '5432') === (url.port || '5432') && u.pathname === url.pathname) {
        throw new ErrorDeEntornoDeCarga(`DATABASE_URL_CARGA apunta a la misma base que ${otra}.`);
      }
    } catch (error) {
      if (error instanceof ErrorDeEntornoDeCarga) throw error;
    }
  }
  const urlApp = leerVariable(env, 'DATABASE_URL_APP');
  if (urlApp === undefined) throw new ErrorDeEntornoDeCarga('Falta la variable DATABASE_URL_APP (el rol de la API).');
  return { urlCarga, urlApp: urlDelRolAppSobre(urlCarga, urlApp), base };
}

/**
 * La guarda de lo que corre sobre la base de carga con el rol de la API (la medición de tareas): `DATABASE_URL_APP` debe apuntar a una base que termina en
 * `_carga`, en un servidor local o permitido. No exige `DATABASE_URL_CARGA` ni rechaza `NODE_ENV=production`: el lanzador arma ese entorno a propósito
 * (la API de carga corre en producción y sin las demás URLs). Lanza `ErrorDeEntornoDeCarga`; los mensajes no llevan la URL ni la clave.
 */
export function comprobarEntornoDeLaApiDeCarga(env: NodeJS.ProcessEnv = process.env): void {
  const urlApp = leerVariable(env, 'DATABASE_URL_APP');
  if (urlApp === undefined) throw new ErrorDeEntornoDeCarga('Falta la variable DATABASE_URL_APP (el rol de la API).');
  const problema = problemaDeUrlDeConexion(urlApp, 'DATABASE_URL_APP');
  if (problema) throw new ErrorDeEntornoDeCarga(problema);
  const url = new URL(urlApp);
  const base = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!/^[a-z_][a-z0-9_]*$/.test(base) || !base.endsWith(SUFIJO_DE_LA_BASE)) {
    throw new ErrorDeEntornoDeCarga(`La base de DATABASE_URL_APP debe terminar en ${SUFIJO_DE_LA_BASE}.`);
  }
  const servidor = url.hostname.toLowerCase().replace(/^\[/, '').replace(/\]$/, '');
  const permitidos = (leerVariable(env, 'CARGA_HOSTS_PERMITIDOS') ?? '')
    .split(',')
    .map((parte) => parte.trim().toLowerCase())
    .filter((parte) => parte !== '');
  if (!SERVIDORES_LOCALES.includes(servidor) && !permitidos.includes(servidor)) {
    throw new ErrorDeEntornoDeCarga('El servidor de DATABASE_URL_APP no es local ni está en CARGA_HOSTS_PERMITIDOS.');
  }
}
