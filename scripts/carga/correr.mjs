// `npm run carga:correr -- <escenario> --confirmar <base>`: siembra la base de carga (salvo `--sin-sembrar`), lanza la API de carga con el medidor,
// muestrea PostgreSQL, corre k6 y escribe el informe (spec 026, criterios 4, 9, 22 a 25, 28 y 30). Todo lo que lanza (la API, el muestreo y k6)
// se detiene siempre: al terminar, al fallar y con Ctrl+C. Código de salida: 0 si todas las metas se cumplen, 1 si alguna no, 2 si la corrida
// no fue válida (guardas, siembra inválida, API que no arranca, k6 ausente u hora no válida para el escenario).
// `--minutos` tiene dos sentidos según el escenario: la duración de toda la corrida en `mixto-pico` y `resistencia`, y la de cada escalón en `estres`; en
// los dos, la hora pico del perfil va comprimida en 10 minutos de llegadas (el informe lo repite).
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { cargarEnv, leerUrlApp, raizProyecto } from '../lib/entorno.mjs';
import { esPuntoDeEntrada } from '../lib/punto-de-entrada.mjs';
import { aplicarGuardas, ErrorDeGuarda, mensajeYCodigo } from './lib/guardas.mjs';
import { clasificarCorteDelEstres } from './lib/corte.mjs';
import {
  comprobarCajaYMes,
  comprobarFranjaPico,
  enLima,
  horaParaSembrarYCorrerQr,
  MARGEN_DEL_QR_MINUTOS,
  motivoDeCorridaSinQr,
} from './lib/hora.mjs';
import { CODIGO_INVALIDA } from './lib/informe.mjs';
import { encontrarK6, mensajeDeInstalacion } from './lib/k6.mjs';
import { iniciarMuestreo } from './lib/muestreo-pg.mjs';
import { buscarEscenario, duracionDeLaCorridaMinutos, multiplicadorDe } from './lib/perfiles.mjs';
import {
  CARPETA_DE_ESTADO,
  comprobarBaseParaReutilizar,
  correrTsx,
  OPCIONES_DE_PREPARAR,
  recrearYMigrar,
  sembrarYVerificar,
} from './preparar.mjs';
import { generarInforme } from './informe.mjs';

const CARPETA_DE_SCRIPTS = path.join(raizProyecto, 'scripts', 'carga');
const CARPETA_DE_RESULTADOS = path.join(raizProyecto, 'resultados-carga');
const CARPETA_DE_IMAGENES = path.join(CARPETA_DE_RESULTADOS, 'imagenes');
const PUERTO_POR_DEFECTO = 3100;
const POOL_POR_DEFECTO = 10;
const ESPERA_DE_SALUD_MS = 60_000;
const ESPERA_DE_CIERRE_MS = 10_000;
const RANGO_DE_IPS_POR_DEFECTO = '127.0.1.1-127.0.8.254';
const VARIABLES_DEL_SISTEMA = [
  'PATH',
  'Path',
  'SystemRoot',
  'SYSTEMROOT',
  'TEMP',
  'TMP',
  'TMPDIR',
  'HOME',
  'USERPROFILE',
  'LANG',
  'PATHEXT',
  'ComSpec',
];

const OPCIONES = {
  ...OPCIONES_DE_PREPARAR,
  'sin-sembrar': { type: 'boolean', default: false },
  'sin-compilar': { type: 'boolean', default: false },
  detalle: { type: 'boolean', default: false },
  pool: { type: 'string' },
  hilos: { type: 'string' },
  multiplicador: { type: 'string' },
  puerto: { type: 'string' },
  minutos: { type: 'string' },
  // Solo `misma-ip` (spec 027, criterio 28): la API de carga arranca con `PROXIES_DE_CONFIANZA=loopback` y k6 hace de proxy en loopback.
  'detras-de-proxy': { type: 'boolean', default: false },
};

/** Los procesos hijos vivos, para no dejar ninguno suelto. */
const hijos = new Set();

/** Lanza un proceso sin shell y lo registra. */
function lanzar(comando, argumentos, opciones) {
  const hijo = spawn(comando, argumentos, opciones);
  hijos.add(hijo);
  hijo.once('close', () => hijos.delete(hijo));
  hijo.on('error', () => hijos.delete(hijo));
  return hijo;
}

/** Detiene un hijo con SIGTERM y, si a los 10 s sigue vivo, con SIGKILL (en Windows `kill` ya termina el proceso). Siempre por su PID. */
export function detener(hijo, esperaMs = ESPERA_DE_CIERRE_MS) {
  return new Promise((resolver) => {
    if (hijo.exitCode !== null || hijo.signalCode !== null) {
      resolver();
      return;
    }
    const duro = setTimeout(() => {
      try {
        hijo.kill('SIGKILL');
      } catch {
        // Ya terminó.
      }
    }, esperaMs);
    hijo.once('close', () => {
      clearTimeout(duro);
      resolver();
    });
    try {
      hijo.kill('SIGTERM');
    } catch {
      clearTimeout(duro);
      resolver();
    }
  });
}

async function detenerTodos() {
  await Promise.all([...hijos].map((hijo) => detener(hijo)));
}

/** Nunca queda un hijo vivo si el proceso termina por otra vía (excepción no manejada, `process.exit`). */
process.once('exit', () => {
  for (const hijo of hijos) {
    try {
      hijo.kill('SIGKILL');
    } catch {
      // Ya terminó.
    }
  }
});

/**
 * Variables del sistema mínimas para un proceso hijo: nada del `.env` ni del entorno de quien llama (criterio 23). Cada una una sola vez,
 * sin distinguir mayúsculas: en Windows `PATH` y `Path` son la misma variable y un entorno con las dos no es válido para `spawn`.
 */
export function entornoMinimo(env) {
  const base = {};
  const vistas = new Set();
  for (const nombre of VARIABLES_DEL_SISTEMA) {
    const clave = nombre.toLowerCase();
    if (vistas.has(clave) || env[nombre] === undefined) continue;
    vistas.add(clave);
    base[nombre] = env[nombre];
  }
  return base;
}

/** `true` si algo ya escucha en el puerto. */
function puertoOcupado(puerto) {
  return new Promise((resolver) => {
    const servidor = net.createServer();
    servidor.once('error', () => resolver(true));
    servidor.once('listening', () => servidor.close(() => resolver(false)));
    servidor.listen(puerto);
  });
}

/** ¿Acepta el sistema escuchar en otra dirección del rango de loopback (127.0.1.1)? En Mac hace falta un alias (spec, casos límite). */
function rangoDeLoopbackDisponible() {
  return new Promise((resolver) => {
    const servidor = net.createServer();
    servidor.once('error', () => resolver(false));
    servidor.once('listening', () => servidor.close(() => resolver(true)));
    servidor.listen(0, '127.0.1.1');
  });
}

function entero(valor, porDefecto, nombre, minimo, maximo) {
  if (valor === undefined) return porDefecto;
  const numero = Number(valor);
  if (!Number.isInteger(numero) || numero < minimo || numero > maximo) {
    throw new ErrorDeGuarda(`${nombre} debe ser un entero entre ${minimo} y ${maximo}.`);
  }
  return numero;
}

/** Los archivos que cuentan para decidir si hay que compilar: el código del backend y de los contratos (no las pruebas). */
function ultimoCambioDelCodigo() {
  let ultimo = 0;
  const recorrer = (carpeta) => {
    for (const entrada of fs.readdirSync(carpeta, { withFileTypes: true })) {
      if (entrada.name === 'node_modules' || entrada.name === 'dist') continue;
      const ruta = path.join(carpeta, entrada.name);
      if (entrada.isDirectory()) recorrer(ruta);
      else if (/\.(ts|json|prisma)$/.test(entrada.name) && !/\.test\.ts$/.test(entrada.name)) {
        ultimo = Math.max(ultimo, fs.statSync(ruta).mtimeMs);
      }
    }
  };
  recorrer(path.join(raizProyecto, 'backend', 'src'));
  recorrer(path.join(raizProyecto, 'packages', 'contratos', 'src'));
  return ultimo;
}

/** ¿Falta `backend/dist/main.js` o es anterior al último cambio de `backend/src` y `packages/contratos/src`? (criterio 22) */
export function hayQueCompilar(raiz = raizProyecto) {
  const salida = path.join(raiz, 'backend', 'dist', 'main.js');
  if (!fs.existsSync(salida)) return true;
  return fs.statSync(salida).mtimeMs < ultimoCambioDelCodigo();
}

/** `npm run build` de los contratos y del backend, sin shell en Mac y Linux, y con `npm.cmd` en Windows. */
async function compilar(env) {
  const trabajos = [
    ['run', 'build', '-w', '@aquagestion/contratos'],
    ['run', 'build', '-w', '@aquagestion/backend'],
  ];
  for (const argumentos of trabajos) {
    const codigo = await new Promise((resolver, rechazar) => {
      const ejecutable = env['npm_execpath'];
      const hijo = ejecutable
        ? lanzar(process.execPath, [ejecutable, ...argumentos], {
            cwd: raizProyecto,
            stdio: ['ignore', 'pipe', 'pipe'],
            env,
          })
        : lanzar(process.platform === 'win32' ? 'npm.cmd' : 'npm', argumentos, {
            cwd: raizProyecto,
            stdio: ['ignore', 'pipe', 'pipe'],
            env,
            shell: process.platform === 'win32',
          });
      const salida = [];
      hijo.stdout.on('data', (t) => salida.push(t));
      hijo.stderr.on('data', (t) => salida.push(t));
      hijo.once('error', rechazar);
      hijo.once('close', (c) => {
        if (c !== 0) process.stderr.write(Buffer.concat(salida));
        resolver(c ?? 1);
      });
    });
    if (codigo !== 0)
      throw new Error('No se pudo compilar el backend (npm run build). Corrige los errores y vuelve a intentarlo.');
  }
}

function leerManifiesto() {
  const ruta = path.join(CARPETA_DE_ESTADO, 'manifiesto.json');
  if (!fs.existsSync(ruta)) return null;
  return JSON.parse(fs.readFileSync(ruta, 'utf8'));
}

/** Espera `GET /api/salud` en 200 hasta `ESPERA_DE_SALUD_MS`; falla antes si la API termina. */
async function esperarSalud(puerto, api) {
  const limite = Date.now() + ESPERA_DE_SALUD_MS;
  while (Date.now() < limite) {
    if (api.exitCode !== null)
      throw new Error('La API de carga terminó antes de responder (mira api.log en la carpeta de la corrida).');
    try {
      const respuesta = await fetch(`http://127.0.0.1:${puerto}/api/salud`, { signal: AbortSignal.timeout(2000) });
      if (respuesta.status === 200) return;
    } catch {
      // Todavía no escucha.
    }
    await new Promise((resolver) => setTimeout(resolver, 500));
  }
  throw new Error(
    `La API de carga no respondió GET /api/salud en ${ESPERA_DE_SALUD_MS / 1000} s (mira api.log en la carpeta de la corrida).`,
  );
}

function commitCorto() {
  const r = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: raizProyecto, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

async function versionDePostgres(carga) {
  const cliente = new pg.Client({
    host: carga.host,
    port: carga.puerto,
    user: carga.usuario,
    password: carga.clave,
    database: carga.base,
  });
  try {
    await cliente.connect();
    const r = await cliente.query('SHOW server_version');
    return String(r.rows[0].server_version).split(' ')[0];
  } catch {
    return null;
  } finally {
    await cliente.end().catch(() => undefined);
  }
}

function nombreDeLaCarpeta(escenario, instante) {
  const marca = instante
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')
    .replace('T', '-');
  return `${marca}-${escenario}`;
}

/** La URL del rol de la API sobre la base de carga (sin imprimirla). */
function urlDeLaApi(env) {
  const app = leerUrlApp(env);
  const url = new URL(env['DATABASE_URL_CARGA']);
  url.username = app.usuario;
  url.password = app.clave;
  return url.toString();
}

/** Lanza la API de carga con el entorno del criterio 23, construido desde cero. */
function lanzarApi({ env, puerto, pool, hilos, carpeta, archivoDelMedidor, detrasDeProxy = false }) {
  const entorno = {
    ...entornoMinimo(env),
    NODE_ENV: 'production',
    DATABASE_URL_APP: urlDeLaApi(env),
    // Vacías, no ausentes: la API carga el `.env` de la raíz sin pisar lo ya definido, y estas dos no deben llegar de ahí (criterio 23).
    DATABASE_URL: '',
    DATABASE_URL_PRUEBAS: '',
    DATABASE_URL_CARGA: '',
    JWT_SECRETO: crypto.randomBytes(32).toString('hex'),
    PUERTO_API: String(puerto),
    ALMACEN_DIRECTORIO: path.join(carpeta, 'almacen'),
    DATABASE_POOL_MAX: String(pool),
    TAREAS_PROGRAMADAS: 'activas',
    CARGA_MEDIDOR_ARCHIVO: archivoDelMedidor,
    // Vacía, no ausente (la API carga el `.env` de la raíz sin pisar lo ya definido): solo `misma-ip --detras-de-proxy` la fija en `loopback`, que simula el
    // proxy del hosting (spec 027, criterio 28). Los límites siguen siendo los de producción.
    PROXIES_DE_CONFIANZA: detrasDeProxy ? 'loopback' : '',
  };
  if (hilos !== undefined) entorno['UV_THREADPOOL_SIZE'] = String(hilos);
  const registro = fs.openSync(path.join(carpeta, 'api.log'), 'a');
  const api = lanzar(
    process.execPath,
    [
      '--require',
      path.join(CARPETA_DE_SCRIPTS, 'medidor-api.cjs'),
      path.join(raizProyecto, 'backend', 'dist', 'main.js'),
    ],
    {
      cwd: raizProyecto,
      env: entorno,
      stdio: ['ignore', registro, registro],
    },
  );
  api.once('close', () => fs.closeSync(registro));
  return api;
}

/** Lanza k6 con la salida heredada. Devuelve el proceso y la promesa de su código de salida. */
function lanzarK6({
  ejecutable,
  escenario,
  nombre,
  carpeta,
  puerto,
  multiplicador,
  minutosDisponibles,
  detalle,
  rangoDeIps,
  minutos,
  qrDisponible,
  detrasDeProxy = false,
}) {
  const entorno = {
    ...entornoMinimo(process.env),
    BASE_URL: `http://127.0.0.1:${puerto}`,
    MANIFIESTO: path.join(CARPETA_DE_ESTADO, 'manifiesto.json'),
    METAS: path.join(CARPETA_DE_SCRIPTS, 'metas.json'),
    CARPETA: carpeta,
    ESCENARIO: nombre,
    MINUTOS_DISPONIBLES: String(minutosDisponibles),
    MULTIPLICADOR: String(multiplicador),
    MINUTOS: String(minutos),
    IMAGENES: CARPETA_DE_IMAGENES,
    QR_DISPONIBLE: qrDisponible ? '1' : '0',
    K6_NO_USAGE_REPORT: 'true',
    ...(detrasDeProxy ? { DETRAS_DE_PROXY: '1' } : {}),
  };
  // Solo los escenarios que simulan muchos clientes (`necesitaIps`) reciben el rango de loopback; los demás salen de una sola IP.
  if (escenario.necesitaIps && rangoDeIps) entorno['K6_LOCAL_IPS'] = rangoDeIps;
  const argumentos = ['run', '--quiet', '--no-usage-report'];
  if (detalle) argumentos.push('--out', `json=${path.join(carpeta, 'detalle.json')}`);
  argumentos.push(path.join(CARPETA_DE_SCRIPTS, 'k6', escenario.archivo));
  const k6 = lanzar(ejecutable, argumentos, { cwd: carpeta, env: entorno, stdio: 'inherit' });
  const resultado = new Promise((resolver, rechazar) => {
    k6.once('error', rechazar);
    k6.once('close', (codigo) => resolver(codigo ?? 1));
  });
  return { proceso: k6, resultado };
}

/**
 * Espera a k6 vigilando la API de carga: si la API termina mientras k6 corre, detiene k6 y lo avisa (la corrida no es válida, código 2).
 * @param {import('node:child_process').ChildProcess} api
 * @param {{ proceso: import('node:child_process').ChildProcess, resultado: Promise<number> }} k6
 * @returns {Promise<{ codigo: number, apiCaida: boolean }>}
 */
export async function esperarK6VigilandoLaApi(api, k6) {
  let apiCaida = false;
  const alCaerLaApi = () => {
    apiCaida = true;
    void detener(k6.proceso);
  };
  api.once('close', alCaerLaApi);
  if (api.exitCode !== null || api.signalCode !== null) alCaerLaApi();
  try {
    return { codigo: await k6.resultado, apiCaida };
  } finally {
    api.removeListener('close', alCaerLaApi);
  }
}

/** El QR gasta las asistencias de hoy: la siembra ya no sirve para otro escenario de QR (se anota antes de lanzar k6). */
function marcarSiembraConQr(manifiesto) {
  manifiesto.ultimaCorridaConQr = enLima(new Date()).fecha;
  fs.writeFileSync(path.join(CARPETA_DE_ESTADO, 'manifiesto.json'), JSON.stringify(manifiesto));
}

/**
 * Lo que k6 contó como creado, por academia, para la verificación posterior: `creados` (las asistencias del QR) y los contadores de la 026b
 * (`pagos_efectivo`, `cobrado_yape`…), que salen del resumen como `nombre{academia:carga-1}`.
 */
export function contadoresDeK6(resumen) {
  const creados = {};
  const contadores = {};
  for (const [nombre, metrica] of Object.entries(resumen.metricas)) {
    const m = /^([a-z_0-9]+)\{academia:([a-z0-9-]+)\}$/.exec(nombre);
    if (!m) continue;
    const cuenta = metrica.valores.count ?? 0;
    if (m[1] === 'creados') creados[m[2]] = cuenta;
    else (contadores[m[1]] ??= {})[m[2]] = cuenta;
  }
  return { creados, contadores };
}

/** La siembra ya no sirve para repetir un escenario que escribe lo mismo (renovaciones, inscripciones, claves cambiadas): se anota antes de lanzar k6. */
function marcarSiembraGastada(manifiesto, nombre) {
  manifiesto.siembraGastadaPor = [...new Set([...(manifiesto.siembraGastadaPor ?? []), nombre])];
  fs.writeFileSync(path.join(CARPETA_DE_ESTADO, 'manifiesto.json'), JSON.stringify(manifiesto));
}

/** Lo que el lanzador dice en la consola cuando una corrida con QR opcional va sin QR: los tres motivos de DT-43 por separado. */
export function textoDeLaCorridaSinQr(sinQr) {
  const fin = 'esta corrida va sin el goteo de QR (la meta del QR no se verifica).';
  if (sinQr.motivo === 'qr-de-hoy-gastado')
    return `La siembra ya gastó el QR de hoy (los alumnos de la franja ya tienen su asistencia): ${fin} Siembra de nuevo para un QR.`;
  if (sinQr.motivo === 'clase-sin-tiempo')
    return `Hay una clase en curso, pero a la franja le quedan ${sinQr.minutosDeLaFranja} minutos y la corrida necesita ${sinQr.minutosNecesarios} (su duración más ${MARGEN_DEL_QR_MINUTOS} de margen): ${fin}`;
  return `No hay una clase en curso (la de la franja sembrada): ${fin}`;
}

/** El código de k6 que significa "umbrales sin cumplir" (99); todo lo demás distinto de 0 es una corrida inválida. */
const CODIGO_DE_K6_UMBRALES = 99;

/**
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} env
 * @param {{ cargarEnv?: boolean }} [opciones] `cargarEnv: false` no lee el `.env` del repositorio (las pruebas)
 */
export async function principal(argv, env = process.env, opciones = {}) {
  const registrar = (texto) => console.log(texto);
  const alAbortar = async () => {
    console.error('\nInterrumpido: se detiene la API, el muestreo y k6.');
    await detenerTodos();
    process.exit(CODIGO_INVALIDA);
  };
  process.once('SIGINT', alAbortar);
  process.once('SIGTERM', alAbortar);
  let muestreo = null;
  let api = null;
  try {
    if (opciones.cargarEnv !== false) cargarEnv(env);
    const { values, positionals } = parseArgs({ args: argv, options: OPCIONES, allowPositionals: true, strict: true });
    const carga = aplicarGuardas(env, { escribe: true, confirmar: values.confirmar, comando: 'carga:correr' });
    const buscado = buscarEscenario(positionals[0]);
    if ('problema' in buscado) throw new ErrorDeGuarda(buscado.problema);
    const { escenario } = buscado;
    const nombre = positionals[0];
    const detrasDeProxy = values['detras-de-proxy'] === true;
    if (detrasDeProxy && nombre !== 'misma-ip')
      throw new ErrorDeGuarda('--detras-de-proxy solo sirve con el escenario misma-ip.');
    const puerto = entero(values.puerto, PUERTO_POR_DEFECTO, '--puerto', 1024, 65535);
    const pool = entero(values.pool, POOL_POR_DEFECTO, '--pool', 1, 100);
    const hilos = values.hilos === undefined ? undefined : entero(values.hilos, 4, '--hilos', 1, 1024);
    const multiplicador = multiplicadorDe(escenario, values.multiplicador);
    const minutos = entero(values.minutos, escenario.minutos ?? 10, '--minutos', 1, 240);
    if (!(multiplicador > 0 && multiplicador <= 20))
      throw new ErrorDeGuarda('--multiplicador debe ser un número mayor que 0 y de hasta 20.');

    // k6: sin él no se hace nada más (criterio 29). El lanzador nunca lo instala.
    const k6 = escenario.sinK6 ? { version: null } : encontrarK6();
    if ('problema' in k6) throw new ErrorDeGuarda(`${k6.problema}\n${mensajeDeInstalacion()}`);

    // La hora, antes de gastar minutos en sembrar (criterios 30 y casos límite).
    const ahora = new Date();
    if (escenario.usaQr && !values['sin-sembrar']) {
      const hora = horaParaSembrarYCorrerQr(ahora);
      if (!hora.ok) throw new ErrorDeGuarda(hora.mensaje);
    }
    if (escenario.usaCaja) {
      const caja = comprobarCajaYMes(ahora);
      if (!caja.ok) throw new ErrorDeGuarda(caja.mensaje);
    }
    if (await puertoOcupado(puerto))
      throw new ErrorDeGuarda(`El puerto ${puerto} ya está ocupado: cierra lo que lo usa o elige otro con --puerto.`);
    // El rango de loopback solo importa a los escenarios que simulan muchos clientes (`necesitaIps`); los de la 026a no lo usan.
    let rangoDeIps;
    if (escenario.necesitaIps) {
      rangoDeIps = env['K6_LOCAL_IPS'] ?? RANGO_DE_IPS_POR_DEFECTO;
      if (!(await rangoDeLoopbackDisponible())) {
        throw new ErrorDeGuarda(
          'Este equipo no acepta direcciones del rango 127.0.0.0/8 distintas de 127.0.0.1 (en Mac hace falta un alias: sudo ifconfig lo0 alias 127.0.1.1 up). El escenario necesita muchos clientes con su propia IP.',
        );
      }
    }

    if (!values['sin-compilar'] && hayQueCompilar()) {
      registrar('Compilando el backend (npm run build de los contratos y del backend)...');
      await compilar(env);
    } else if (!fs.existsSync(path.join(raizProyecto, 'backend', 'dist', 'main.js'))) {
      throw new ErrorDeGuarda('Falta backend/dist/main.js y se pidió --sin-compilar.');
    }

    // Las imágenes de prueba (criterio 39), si el escenario las sube: se generan una vez y se reutilizan.
    if (escenario.usaImagenes) {
      const codigo = await correrTsx('imagenes.ts', ['--carpeta', CARPETA_DE_IMAGENES], { ...env });
      if (codigo !== 0) throw new ErrorDeGuarda('No se pudieron generar las imágenes de prueba.');
    }

    // La siembra (los pasos de `carga:preparar`), salvo --sin-sembrar.
    if (!values['sin-sembrar']) {
      registrar(`Preparando la base ${carga.base}...`);
      await recrearYMigrar({ env, carga, registrar });
      const codigo = await sembrarYVerificar({ env, valores: values, registrar });
      if (codigo !== 0) throw new ErrorDeGuarda('La siembra no es válida: no se corre ninguna medición.');
    }
    const manifiesto = leerManifiesto();
    if (!manifiesto)
      throw new ErrorDeGuarda(
        'No hay siembra (resultados-carga/estado/manifiesto.json): corre carga:preparar o quita --sin-sembrar.',
      );
    // Con --sin-sembrar la base no se recrea, así que la guarda 5 (sin datos ajenos) se aplica aquí, antes de lanzar la API sobre ella.
    if (values['sin-sembrar']) await comprobarBaseParaReutilizar({ carga, manifiesto });

    if (escenario.gastaSiembra && values['sin-sembrar'] && (manifiesto.siembraGastadaPor ?? []).length > 0) {
      throw new ErrorDeGuarda(
        `Esta siembra ya la usó ${manifiesto.siembraGastadaPor.join(', ')} (renovaciones, inscripciones o claves cambiadas): siembra de nuevo (quita --sin-sembrar).`,
      );
    }
    let minutosDisponibles = 30;
    // Los escenarios con QR opcional (subidas, mixto) lo usan solo si hay una clase en curso con tiempo para toda la corrida (su duración más un margen);
    // si no, corren sin QR y el informe lo dice (DT-43). Con la clase ya terminada, cada escaneo sería un 409 barato que falsea la comparación.
    let qrDisponible = escenario.usaQr === true;
    let sinQr = null;
    if (escenario.qrOpcional) {
      const franja = manifiesto.franjaPico ? comprobarFranjaPico(new Date(), manifiesto.franjaPico) : { ok: false };
      const hoy = enLima(new Date()).fecha;
      const gastado = values['sin-sembrar'] && manifiesto.ultimaCorridaConQr === hoy;
      const duracion = duracionDeLaCorridaMinutos(nombre, minutos);
      sinQr = motivoDeCorridaSinQr(new Date(), manifiesto.franjaPico, { gastado, duracionDeLaCorrida: duracion });
      qrDisponible = sinQr === null;
      if (qrDisponible) minutosDisponibles = franja.minutosRestantes;
      else registrar(textoDeLaCorridaSinQr(sinQr));
    }
    if (escenario.usaQr) {
      const hoy = enLima(new Date()).fecha;
      if (values['sin-sembrar'] && manifiesto.ultimaCorridaConQr === hoy) {
        throw new ErrorDeGuarda(
          'Esta siembra ya corrió un escenario de QR hoy: los alumnos ya tienen su asistencia. Siembra de nuevo (quita --sin-sembrar).',
        );
      }
      const franja = comprobarFranjaPico(new Date(), manifiesto.franjaPico);
      if (!franja.ok) throw new ErrorDeGuarda(franja.mensaje);
      minutosDisponibles = franja.minutosRestantes;
    }

    // Carpeta de la corrida.
    const inicio = new Date();
    const carpeta = path.join(CARPETA_DE_RESULTADOS, nombreDeLaCarpeta(nombre, inicio));
    fs.mkdirSync(path.join(carpeta, 'almacen'), { recursive: true });
    const parametros = {
      version: 1,
      escenario: nombre,
      inicio: inicio.toISOString(),
      semilla: manifiesto.semilla,
      academias: manifiesto.academias.length,
      alumnos: manifiesto.academias.reduce((suma, a) => suma + a.alumnos.length, 0),
      mesesDeHistoria: manifiesto.mesesDeHistoria,
      pool,
      hilos: hilos ?? null,
      multiplicador,
      minutosDisponibles: Math.floor(minutosDisponibles),
      usaSubidas: escenario.usaSubidas === true,
      minutos: escenario.minutos === undefined ? null : minutos,
      qr: qrDisponible,
      // Solo `misma-ip` (spec 027, criterio 28): con la bandera, la API confía en el loopback y k6 hace de proxy.
      ...(nombre === 'misma-ip' ? { detrasDeProxy } : {}),
      // Si la corrida va sin QR, por qué (sin clase en curso, clase sin tiempo suficiente o QR de hoy gastado): el informe lo dice (DT-43).
      ...(sinQr
        ? {
            motivoSinQr: sinQr.motivo,
            minutosDeLaFranja: sinQr.minutosDeLaFranja,
            minutosNecesariosDelQr: sinQr.minutosNecesarios,
          }
        : {}),
      entorno: {
        sistema: `${os.type()} ${os.release()}`,
        arquitectura: os.arch(),
        modeloDeCpu: os.cpus()[0]?.model?.trim() ?? null,
        nucleos: os.cpus().length,
        ramMb: Math.round(os.totalmem() / 1024 / 1024),
        node: process.version,
        postgres: await versionDePostgres(carga),
        k6: k6.version,
        commit: commitCorto(),
      },
    };

    // `tareas` no usa k6 ni la API: llama a los servicios con el contexto de la aplicación (criterio 37).
    if (escenario.sinK6) {
      parametros.mesAnteriorAbierto = values['mes-anterior-abierto'] === true;
      fs.writeFileSync(path.join(carpeta, 'parametros.json'), `${JSON.stringify(parametros, null, 2)}\n`);
      const entornoDeTareas = {
        ...entornoMinimo(env),
        NODE_ENV: 'production',
        DATABASE_URL_APP: urlDeLaApi(env),
        DATABASE_URL: '',
        DATABASE_URL_PRUEBAS: '',
        DATABASE_URL_CARGA: '',
        JWT_SECRETO: crypto.randomBytes(32).toString('hex'),
        PUERTO_API: String(puerto),
        ALMACEN_DIRECTORIO: path.join(carpeta, 'almacen'),
        DATABASE_POOL_MAX: String(pool),
        TAREAS_PROGRAMADAS: 'inactivas',
      };
      registrar(`Corriendo ${nombre} (${escenario.descripcion})...`);
      // El cierre de mes y las faltas escriben: la siembra ya no sirve para otra corrida (se anota antes de empezar).
      if (escenario.gastaSiembra) marcarSiembraGastada(manifiesto, nombre);
      const codigoDeLaMedicion = await correrTsx(
        'medir-tareas.ts',
        ['--estado', CARPETA_DE_ESTADO, '--salida', path.join(carpeta, 'tareas.json')],
        entornoDeTareas,
      );
      if (!fs.existsSync(path.join(carpeta, 'tareas.json'))) {
        throw new ErrorDeGuarda('La medición de las tareas no dejó su resultado: la corrida no es válida.');
      }
      if (codigoDeLaMedicion === 2)
        throw new ErrorDeGuarda('La medición de las tareas no es válida (ver la salida de arriba).');
      const { codigo, hallazgos } = generarInforme(carpeta);
      registrar(
        `Informe: ${path.join('resultados-carga', path.basename(carpeta), 'informe.md')} (${hallazgos.length} hallazgo(s)).`,
      );
      registrar(
        codigo === 0
          ? 'Todas las metas del escenario se cumplen.'
          : 'Alguna meta del escenario no se cumple (ver el informe).',
      );
      return codigo;
    }

    // La API de carga, el muestreo y k6.
    const archivoDelMedidor = path.join(carpeta, 'proceso.jsonl');
    api = lanzarApi({ env, puerto, pool, hilos, carpeta, archivoDelMedidor, detrasDeProxy });
    await esperarSalud(puerto, api);
    registrar(`API de carga lista en el puerto ${puerto}.`);
    muestreo = await iniciarMuestreo({ carga, archivo: path.join(carpeta, 'postgres.jsonl') });
    const desde = new Date();
    const inicioK6 = Date.now();
    registrar(`Corriendo ${nombre} (${escenario.descripcion})...`);
    // Se anota antes de lanzar k6: aunque falle o se interrumpa con Ctrl+C después de crear asistencias, la siembra no se reutiliza.
    if (qrDisponible) marcarSiembraConQr(manifiesto);
    if (escenario.gastaSiembra) marcarSiembraGastada(manifiesto, nombre);
    const latido = setInterval(
      () => registrar(`  k6 en curso: ${Math.round((Date.now() - inicioK6) / 1000)} s`),
      30_000,
    );
    let resultadoDeK6;
    try {
      resultadoDeK6 = await esperarK6VigilandoLaApi(
        api,
        lanzarK6({
          ejecutable: k6.ejecutable,
          escenario,
          nombre,
          carpeta,
          puerto,
          multiplicador,
          minutosDisponibles,
          detalle: values.detalle,
          rangoDeIps,
          minutos,
          qrDisponible,
          detrasDeProxy,
        }),
      );
    } finally {
      clearInterval(latido);
    }
    const codigoDeK6 = resultadoDeK6.codigo;
    parametros.ventanaDeK6 = { desde: inicioK6, hasta: Date.now() };
    await muestreo.detener();
    muestreo = null;
    await detener(api);
    api = null;

    if (resultadoDeK6.apiCaida) {
      throw new ErrorDeGuarda(
        'La API de carga terminó mientras corría k6 (mira api.log en la carpeta de la corrida): la corrida no es válida.',
      );
    }
    if (codigoDeK6 !== 0 && codigoDeK6 !== CODIGO_DE_K6_UMBRALES) {
      throw new ErrorDeGuarda(
        `k6 terminó con el código ${codigoDeK6}: la corrida no es válida (ver la salida de arriba).`,
      );
    }
    if (!fs.existsSync(path.join(carpeta, 'k6-resumen.json')))
      throw new ErrorDeGuarda('k6 no dejó su resumen: la corrida no es válida.');
    fs.writeFileSync(path.join(carpeta, 'parametros.json'), `${JSON.stringify(parametros, null, 2)}\n`);

    // Verificación posterior de las escrituras (criterio 41), con el dueño y por academia.
    let toleraCorte = false;
    if (escenario.escribe) {
      const resumenDeK6 = JSON.parse(fs.readFileSync(path.join(carpeta, 'k6-resumen.json'), 'utf8'));
      fs.writeFileSync(path.join(carpeta, 'creados-k6.json'), JSON.stringify(contadoresDeK6(resumenDeK6)));
      // El estrés para al romper una meta, a media iteración: lo que estaba en vuelo quedó escrito sin contarse. Solo se tolera ese corte real (una meta de
      // latencia o de errores rota); un cruce entre academias también sale con el código 99 de k6 y nunca se tolera: es un fallo del aislamiento.
      if (codigoDeK6 === CODIGO_DE_K6_UMBRALES && nombre === 'estres') {
        const corte = clasificarCorteDelEstres(resumenDeK6, { minutosPorEscalon: minutos });
        toleraCorte = corte.toleraCorte;
        if (corte.cruce) {
          console.error(
            'CRUCE ENTRE ACADEMIAS: k6 cortó el estrés porque una respuesta trajo personas de otra academia (fallo crítico del aislamiento). No se tolera ninguna diferencia en la verificación.',
          );
        }
      }
      const codigoDeVerificacion = await correrTsx(
        'verificar-corrida.ts',
        [
          '--creados',
          path.join(carpeta, 'creados-k6.json'),
          '--desde',
          desde.toISOString(),
          '--estado',
          CARPETA_DE_ESTADO,
          '--salida',
          path.join(carpeta, 'verificacion.json'),
          ...(toleraCorte ? ['--tolera-corte'] : []),
        ],
        { ...env },
      );
      if (codigoDeVerificacion === 2 && !fs.existsSync(path.join(carpeta, 'verificacion.json'))) {
        throw new ErrorDeGuarda('No se pudo verificar lo escrito: la corrida no es válida.');
      }
    }

    const { codigo, hallazgos, titular, avisos } = generarInforme(carpeta);
    registrar(
      `Informe: ${path.join('resultados-carga', path.basename(carpeta), 'informe.md')} (${hallazgos.length} hallazgo(s)).`,
    );
    // Lo que el informe avisa (muestras insuficientes, excepción de DT-36, QR por debajo del multiplicador) también sale en la consola.
    for (const aviso of avisos ?? []) registrar(`Aviso: ${aviso}`);
    registrar(
      titular ??
        (codigo === 0
          ? 'Todas las metas del escenario se cumplen.'
          : 'Alguna meta del escenario no se cumple (ver el informe).'),
    );
    return codigo;
  } catch (error) {
    const { mensaje, codigo } = mensajeYCodigo(error);
    console.error(mensaje);
    return codigo === 1 ? CODIGO_INVALIDA : codigo;
  } finally {
    // Siempre: ni la API ni el muestreo ni k6 se quedan vivos.
    if (muestreo) await muestreo.detener().catch(() => undefined);
    if (api) await detener(api);
    await detenerTodos();
    process.removeListener('SIGINT', alAbortar);
    process.removeListener('SIGTERM', alAbortar);
  }
}

if (esPuntoDeEntrada(import.meta.url)) {
  process.exitCode = await principal(process.argv.slice(2));
}
