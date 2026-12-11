// Guardas de seguridad de las pruebas de carga (spec 026, criterios 1 a 5 y 7). Es la parte pura: no abre ninguna conexión ni escribe nada.
// Todo mensaje nombra la variable y el problema, nunca la URL, el usuario ni la contraseña.
import { analizarUrlPostgres, esNombreValido } from '../../lib/entorno.mjs';

/** Código de salida de una guarda que impide seguir (criterio 28: la corrida no fue válida). */
export const CODIGO_DE_GUARDA = 2;

/** Prefijo del nombre corto de toda academia sembrada por la carga (criterio 5). */
export const PREFIJO_DE_ACADEMIA = 'carga-';

/** Sufijo obligatorio del nombre de la base de carga (criterio 1). */
export const SUFIJO_DE_LA_BASE = '_carga';

/** Servidores que siempre se aceptan para la base de carga (criterio 2). */
export const SERVIDORES_LOCALES = Object.freeze(['127.0.0.1', 'localhost', '::1']);

export class ErrorDeGuarda extends Error {
  /** @param {string} mensaje */
  constructor(mensaje) {
    super(mensaje);
    this.name = 'ErrorDeGuarda';
    this.codigoDeSalida = CODIGO_DE_GUARDA;
  }
}

/** El nombre de servidor como lo compara la guarda: minúsculas y sin los corchetes de una dirección IPv6 de una URL. */
export function normalizarServidor(host) {
  return String(host).trim().toLowerCase().replace(/^\[/, '').replace(/\]$/, '');
}

/** Las tres formas de nombrar el equipo local son el mismo servidor para comparar con las otras bases (criterio 1). */
function servidorParaComparar(host) {
  const normalizado = normalizarServidor(host);
  return SERVIDORES_LOCALES.includes(normalizado) ? 'local' : normalizado;
}

/** ¿Las dos conexiones apuntan al mismo servidor, puerto y base? No se miran el usuario, la contraseña ni la cadena de consulta. */
export function mismaBase(a, b) {
  return servidorParaComparar(a.host) === servidorParaComparar(b.host) && a.puerto === b.puerto && a.base === b.base;
}

/**
 * Los servidores extra permitidos de `CARGA_HOSTS_PERMITIDOS`: lista separada por comas, sin vacíos, en minúsculas (criterio 2).
 * @param {string | undefined} valor
 */
export function leerServidoresPermitidos(valor) {
  if (valor === undefined) return [];
  return valor
    .split(',')
    .map((parte) => normalizarServidor(parte))
    .filter((parte) => parte !== '');
}

/**
 * Criterio 4: la carga nunca corre con `NODE_ENV=production` en el entorno de quien llama (variable del proceso o `.env`). Se compara sin
 * distinguir mayúsculas ni espacios: ante la duda, se niega.
 * @param {Readonly<Record<string, string | undefined>>} env
 */
export function comprobarNodeEnv(env) {
  const valor = env['NODE_ENV'];
  if (typeof valor === 'string' && valor.trim().toLowerCase() === 'production') {
    throw new ErrorDeGuarda(
      'Los comandos carga:* no se ejecutan con NODE_ENV=production en el entorno (variable del proceso o .env): son pruebas que ' +
        'borran y recrean una base. La API de carga recibe NODE_ENV=production del arnés, solo en su proceso.',
    );
  }
}

/**
 * Criterios 1 y 2: la base de carga sale solo de `DATABASE_URL_CARGA`. Lanza `ErrorDeGuarda` si falta, no es una URL de PostgreSQL, lleva
 * parámetros de conexión prohibidos, su base no termina en `_carga`, coincide con `DATABASE_URL` o `DATABASE_URL_PRUEBAS`, o su servidor
 * no es local ni está en `CARGA_HOSTS_PERMITIDOS`. Devuelve la conexión descompuesta (con la contraseña: quien la usa no la imprime).
 * @param {Readonly<Record<string, string | undefined>>} env
 */
export function leerBaseDeCarga(env) {
  let carga;
  try {
    carga = analizarUrlPostgres(env['DATABASE_URL_CARGA'], 'DATABASE_URL_CARGA');
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : 'La variable DATABASE_URL_CARGA no es válida.';
    throw new ErrorDeGuarda(
      `${mensaje} La base de las pruebas de carga se define solo en DATABASE_URL_CARGA (mira .env.example).`,
    );
  }
  if (!esNombreValido(carga.base) || !carga.base.endsWith(SUFIJO_DE_LA_BASE)) {
    throw new ErrorDeGuarda(
      `La base de DATABASE_URL_CARGA debe llamarse con minúsculas, dígitos y guiones bajos, y terminar en ${SUFIJO_DE_LA_BASE}: ` +
        'así nunca es la de desarrollo ni la de pruebas.',
    );
  }
  for (const variable of ['DATABASE_URL', 'DATABASE_URL_PRUEBAS']) {
    const valor = env[variable];
    if (typeof valor !== 'string' || valor.trim() === '') continue;
    let otra;
    try {
      otra = analizarUrlPostgres(valor, variable);
    } catch {
      // Una URL que no se puede leer no puede ser la misma base que la de carga; esa variable no se usa aquí.
      continue;
    }
    if (mismaBase(carga, otra)) {
      throw new ErrorDeGuarda(
        `DATABASE_URL_CARGA apunta al mismo servidor, puerto y base que ${variable}. La base de carga es otra: se borra y se recrea en cada preparación.`,
      );
    }
  }
  const servidor = normalizarServidor(carga.host);
  const permitidos = leerServidoresPermitidos(env['CARGA_HOSTS_PERMITIDOS']);
  if (!SERVIDORES_LOCALES.includes(servidor) && !permitidos.includes(servidor)) {
    throw new ErrorDeGuarda(
      'El servidor de DATABASE_URL_CARGA no es 127.0.0.1, localhost ni ::1, ni está en CARGA_HOSTS_PERMITIDOS. ' +
        'Si de verdad es una base de carga en otro servidor, agrega su nombre a CARGA_HOSTS_PERMITIDOS (lista separada por comas).',
    );
  }
  return carga;
}

/**
 * Criterio 3: un comando que escribe en la base pide `--confirmar <nombre>` con el nombre exacto de la base de carga.
 * @param {string | undefined} confirmado el valor de `--confirmar`
 * @param {string} base
 * @param {string} [comando] el comando de npm que se está ejecutando, para el ejemplo del mensaje
 */
export function comprobarConfirmacion(confirmado, base, comando = 'carga:preparar') {
  if (confirmado === base) return;
  const quien =
    comando === 'carga:correr'
      ? `Este comando siembra y mide sobre la base de carga ${base} (la borra y la vuelve a crear, salvo con --sin-sembrar). Confírmalo con --confirmar ${base} (con npm: npm run carga:correr -- <escenario> --confirmar ${base}).`
      : `Este comando borra y vuelve a crear la base de carga ${base}. Confírmalo con --confirmar ${base} (con npm: npm run ${comando} -- --confirmar ${base}).`;
  throw new ErrorDeGuarda(
    confirmado === undefined
      ? quien
      : `El valor de --confirmar no coincide con la base de carga ${base}: escríbelo exactamente, --confirmar ${base}.`,
  );
}

/**
 * Criterio 5 (la parte pura): lo que se encontró en una base de carga que ya existe. Devuelve los problemas, solo con cantidades.
 * @param {{ academiasAjenas: number, superadmins: number, filasSinAcademiaDeCarga: number }} hallazgo
 * @returns {string[]}
 */
export function problemasDeDatosAjenos(hallazgo) {
  const problemas = [];
  if (hallazgo.academiasAjenas > 0) {
    problemas.push(`${hallazgo.academiasAjenas} academia(s) cuyo nombre corto no empieza con ${PREFIJO_DE_ACADEMIA}`);
  }
  if (hallazgo.superadmins > 0) problemas.push(`${hallazgo.superadmins} superadmin(s)`);
  if (hallazgo.filasSinAcademiaDeCarga > 0) {
    problemas.push(
      `${hallazgo.filasSinAcademiaDeCarga} fila(s) en tablas del negocio sin ninguna academia ${PREFIJO_DE_ACADEMIA}`,
    );
  }
  return problemas;
}

/** Lanza `ErrorDeGuarda` si `problemasDeDatosAjenos` encontró algo (criterio 5). No modifica nada. */
export function exigirBaseSinDatosAjenos(hallazgo, base) {
  const problemas = problemasDeDatosAjenos(hallazgo);
  if (problemas.length === 0) return;
  throw new ErrorDeGuarda(
    `La base ${base} ya existe y no parece una base de carga: tiene ${problemas.join('; ')}. No se modificó nada. ` +
      'Revisa que DATABASE_URL_CARGA apunte a la base correcta o bórrala a mano si de verdad es desechable.',
  );
}

/**
 * Aplica las guardas 1 a 4 sin conectarse a nada. `escribe` es verdadero para `carga:preparar` y `carga:correr` (piden confirmación).
 * @param {Readonly<Record<string, string | undefined>>} env
 * @param {{ escribe: boolean, confirmar?: string | undefined, comando?: string }} opciones
 */
export function aplicarGuardas(env, { escribe, confirmar, comando }) {
  comprobarNodeEnv(env);
  const carga = leerBaseDeCarga(env);
  if (escribe) comprobarConfirmacion(confirmar, carga.base, comando);
  return carga;
}

/** Imprime el error de una guarda (o cualquier otro) sin datos sensibles y devuelve el código de salida. */
export function mensajeYCodigo(error) {
  if (error instanceof ErrorDeGuarda) return { mensaje: error.message, codigo: error.codigoDeSalida };
  return { mensaje: error instanceof Error ? error.message : String(error), codigo: 1 };
}
