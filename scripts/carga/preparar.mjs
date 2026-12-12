// `npm run carga:preparar -- --confirmar <base>`: recrea la base de carga (solo la de DATABASE_URL_CARGA), la migra, la siembra y verifica el
// aislamiento (spec 026, criterios 1 a 6, 12 a 22). Las guardas se aplican antes de conectarse a nada; la base se borra y se crea solo si
// las comprobaciones 1 a 5 están en verde. Código de salida: 0 bien, 1 fallo, 2 guarda o siembra no válida.
// Uso: node scripts/carga/preparar.mjs --confirmar <base> [--semilla N] [--ahora ISO] [--academias N] [--alumnos N] [--meses-historia N]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import pg from 'pg';
import {
  asegurarRolApp,
  problemasDeConfiguracionDelRol,
  problemasDeLaBase,
  revocarTemporales,
} from '../crear-bases.mjs';
import { cargarEnv, leerUrlApp, raizProyecto, USUARIO_APP } from '../lib/entorno.mjs';
import { esPuntoDeEntrada } from '../lib/punto-de-entrada.mjs';
import {
  aplicarGuardas,
  CODIGO_DE_GUARDA,
  ErrorDeGuarda,
  exigirBaseSinDatosAjenos,
  mensajeYCodigo,
  PREFIJO_DE_ACADEMIA,
  SUFIJO_DE_LA_BASE,
} from './lib/guardas.mjs';

const citar = (identificador) => `"${identificador.replaceAll('"', '""')}"`;

export const CARPETA_DE_ESTADO = path.join(raizProyecto, 'resultados-carga', 'estado');

export const OPCIONES_DE_PREPARAR = {
  confirmar: { type: 'string' },
  semilla: { type: 'string' },
  ahora: { type: 'string' },
  academias: { type: 'string' },
  alumnos: { type: 'string' },
  'meses-historia': { type: 'string' },
  // 026b (criterio 37): deja las matrículas del mes anterior sin finalizar, para medir el cierre de mes.
  'mes-anterior-abierto': { type: 'boolean', default: false },
};

/** Los parámetros de la siembra que se pasan tal cual a `sembrar.ts`. */
export function argumentosDeSiembra(valores) {
  const argumentos = [];
  for (const nombre of ['semilla', 'ahora', 'academias', 'alumnos', 'meses-historia']) {
    if (valores[nombre] !== undefined) argumentos.push(`--${nombre}`, String(valores[nombre]));
  }
  if (valores['mes-anterior-abierto'] === true) argumentos.push('--mes-anterior-abierto');
  return argumentos;
}

function clienteDe(carga, base) {
  return new pg.Client({
    host: carga.host,
    port: carga.puerto,
    user: carga.usuario,
    password: carga.clave,
    database: base,
    connectionTimeoutMillis: 5000,
  });
}

/** El `pg.Client` conectado con el `search_path` fijo, como hace `db:crear`. */
async function conectar(carga, base) {
  const cliente = clienteDe(carga, base);
  try {
    await cliente.connect();
  } catch (error) {
    const motivo = error instanceof Error ? error.message : String(error);
    throw new Error(`No se pudo conectar a PostgreSQL en ${carga.host}:${carga.puerto} (${motivo}).`, { cause: error });
  }
  await cliente.query('SET search_path = pg_catalog, public, pg_temp');
  return cliente;
}

/**
 * Criterio 5: lo que tiene una base de carga que ya existe, solo en cantidades. Se lee con el contexto de plataforma (la seguridad por
 * fila sigue encendida para el dueño). Una base sin tablas cuenta como vacía.
 * @returns {Promise<{ academiasAjenas: number, superadmins: number, filasSinAcademiaDeCarga: number }>}
 */
export async function leerDatosAjenos(cliente) {
  const vacio = { academiasAjenas: 0, superadmins: 0, filasSinAcademiaDeCarga: 0 };
  const existe = await cliente.query(
    `SELECT pg_catalog.to_regclass('public.academias') IS NOT NULL AS academias, pg_catalog.to_regclass('public.superadmins') IS NOT NULL AS superadmins`,
  );
  if (!existe.rows[0]?.academias) return vacio;
  await cliente.query('BEGIN READ ONLY');
  try {
    await cliente.query(
      `SELECT pg_catalog.set_config('app.academia_id', '', true), pg_catalog.set_config('app.plataforma', 'si', true)`,
    );
    const academias = await cliente.query(
      `SELECT count(*)::int AS n FROM public.academias WHERE pg_catalog.left(nombre_corto, ${PREFIJO_DE_ACADEMIA.length}) <> $1`,
      [PREFIJO_DE_ACADEMIA],
    );
    let superadmins = 0;
    if (existe.rows[0].superadmins) {
      superadmins = (await cliente.query('SELECT count(*)::int AS n FROM public.superadmins')).rows[0].n;
    }
    const tablas = await cliente.query(
      `SELECT c.table_name::text AS tabla
         FROM information_schema.columns c
         JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
        WHERE c.table_schema = 'public' AND c.column_name = 'academia_id' AND t.table_type = 'BASE TABLE'
        ORDER BY 1`,
    );
    // La seguridad por fila sigue encendida para el dueño: el contexto de plataforma no abre las tablas del negocio. Por eso las filas
    // de una academia que no es de carga se cuentan con el contexto de esa academia, una por una.
    const ajenas = await cliente.query(
      `SELECT id::text AS id FROM public.academias WHERE pg_catalog.left(nombre_corto, ${PREFIJO_DE_ACADEMIA.length}) <> $1`,
      [PREFIJO_DE_ACADEMIA],
    );
    let sinAcademia = 0;
    for (const { id } of ajenas.rows) {
      await cliente.query(
        `SELECT pg_catalog.set_config('app.academia_id', $1, true), pg_catalog.set_config('app.plataforma', '', true)`,
        [id],
      );
      for (const { tabla } of tablas.rows) {
        if (!/^[a-z_][a-z0-9_]*$/.test(tabla)) continue;
        sinAcademia += (await cliente.query(`SELECT count(*)::int AS n FROM public.${citar(tabla)}`)).rows[0].n;
      }
    }
    return { academiasAjenas: academias.rows[0].n, superadmins, filasSinAcademiaDeCarga: sinAcademia };
  } finally {
    await cliente.query('ROLLBACK');
  }
}

/**
 * Criterio 5: conecta con la base de carga que ya existe y lanza `ErrorDeGuarda` (código 2) si tiene datos ajenos. La usan `carga:preparar`
 * (antes de borrarla) y `carga:correr --sin-sembrar` (antes de lanzar la API sobre ella). No modifica nada.
 * @param {{ host: string, puerto: number, usuario: string, clave: string, base: string }} carga
 */
export async function comprobarBaseSinDatosAjenos(carga) {
  const cliente = await conectar(carga, carga.base);
  try {
    exigirBaseSinDatosAjenos(await leerDatosAjenos(cliente), carga.base);
  } finally {
    await cliente.end();
  }
}

/** Los nombres cortos de las academias que hay en la base (con el contexto de plataforma, solo lectura). */
export async function leerNombresDeAcademias(cliente) {
  const existe = await cliente.query(`SELECT pg_catalog.to_regclass('public.academias') IS NOT NULL AS academias`);
  if (!existe.rows[0]?.academias) return [];
  await cliente.query('BEGIN READ ONLY');
  try {
    await cliente.query(
      `SELECT pg_catalog.set_config('app.academia_id', '', true), pg_catalog.set_config('app.plataforma', 'si', true)`,
    );
    const r = await cliente.query('SELECT nombre_corto::text AS nombre FROM public.academias');
    return r.rows.map((f) => f.nombre);
  } finally {
    await cliente.query('ROLLBACK');
  }
}

/** Los nombres del manifiesto que la base no tiene (la parte pura). */
export function academiasQueFaltan(nombresDelManifiesto, nombresDeLaBase) {
  const hay = new Set(nombresDeLaBase);
  return nombresDelManifiesto.filter((nombre) => !hay.has(nombre));
}

/**
 * `carga:correr --sin-sembrar`: la base existente debe estar libre de datos ajenos (criterio 5) y tener las academias del manifiesto; si no,
 * `ErrorDeGuarda` (código 2) y no se lanza nada.
 */
export async function comprobarBaseParaReutilizar({ carga, manifiesto }) {
  let cliente;
  try {
    cliente = await conectar(carga, carga.base);
  } catch (error) {
    throw new ErrorDeGuarda(
      `No se pudo abrir la base de carga ${carga.base} (¿existe? corre carga:preparar): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    exigirBaseSinDatosAjenos(await leerDatosAjenos(cliente), carga.base);
    const faltan = academiasQueFaltan(
      manifiesto.academias.map((a) => a.nombreCorto),
      await leerNombresDeAcademias(cliente),
    );
    if (faltan.length > 0) {
      throw new ErrorDeGuarda(
        `La base ${carga.base} no tiene ${faltan.length} de las academias de la siembra (manifiesto.json): no corresponden entre sí. Corre carga:preparar.`,
      );
    }
  } finally {
    await cliente.end();
  }
}

/** La CLI de `tsx` del backend, para ejecutar un `.ts` sin shell y sin depender de `npx`. */
export function rutaDeTsx(raiz = raizProyecto) {
  const requerir = createRequire(path.join(raiz, 'backend', 'package.json'));
  const paqueteJson = requerir.resolve('tsx/package.json');
  const paquete = requerir(paqueteJson);
  const bin = typeof paquete.bin === 'string' ? paquete.bin : paquete.bin.tsx;
  return path.join(path.dirname(paqueteJson), bin);
}

/** Ejecuta un hijo de Node con la salida heredada (o guardada si es silencioso); devuelve su código de salida. */
function correrNode(argumentos, { cwd, env, silencioso = false }) {
  return new Promise((resolver, rechazar) => {
    const hijo = spawn(process.execPath, argumentos, {
      cwd,
      env,
      stdio: silencioso ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    });
    const salida = [];
    hijo.stdout?.on('data', (trozo) => salida.push(trozo));
    hijo.stderr?.on('data', (trozo) => salida.push(trozo));
    hijo.once('error', rechazar);
    hijo.once('close', (codigo) => {
      // Una salida silenciosa solo se muestra si el hijo falló.
      if (silencioso && codigo !== 0) process.stderr.write(Buffer.concat(salida));
      resolver(codigo ?? 1);
    });
  });
}

/** Ejecuta un programa de `backend/carga/` con `tsx`. */
export function correrTsx(archivo, argumentos, env) {
  return correrNode([rutaDeTsx(), path.join('carga', archivo), ...argumentos], {
    cwd: path.join(raizProyecto, 'backend'),
    env,
  });
}

/** Mide un paso y lo imprime: "paso: N s". */
async function paso(registrar, nombre, trabajo) {
  const inicio = performance.now();
  try {
    return await trabajo();
  } finally {
    registrar(`${nombre}: ${((performance.now() - inicio) / 1000).toFixed(1)} s`);
  }
}

/**
 * Recrea la base de carga y la migra (pasos 2 a 4 del plan). `carga` es lo que devuelve `aplicarGuardas` y `env` el entorno ya
 * comprobado. Lanza `ErrorDeGuarda` (código 2) si la base tiene datos ajenos o si el rol de la API no es seguro.
 */
export async function recrearYMigrar({ env, carga, registrar = console.log }) {
  if (!carga.base.endsWith(SUFIJO_DE_LA_BASE)) {
    throw new ErrorDeGuarda(`Solo se recrea una base que termina en ${SUFIJO_DE_LA_BASE}.`);
  }
  const app = leerUrlApp(env);
  if (app.usuario !== USUARIO_APP) throw new ErrorDeGuarda(`El usuario de DATABASE_URL_APP debe ser ${USUARIO_APP}.`);
  if (app.usuario === carga.usuario) {
    throw new ErrorDeGuarda('DATABASE_URL_APP debe usar un usuario distinto del de DATABASE_URL_CARGA.');
  }
  const cliente = await conectar(carga, 'postgres');
  try {
    // La base que ya existe, primero: si tiene datos ajenos, no se toca nada (ni siquiera el rol de la API).
    const existe = await cliente.query('SELECT 1 FROM pg_catalog.pg_database WHERE datname = $1', [carga.base]);
    if (existe.rowCount) await comprobarBaseSinDatosAjenos(carga);
    // Luego el rol de la API: si no es seguro, no se toca nada.
    try {
      await asegurarRolApp(cliente, { usuario: app.usuario, clave: app.clave });
      const problemasDelRol = await problemasDeConfiguracionDelRol(cliente, app.usuario);
      if (problemasDelRol.length > 0) throw new Error(problemasDelRol.map((p) => `- ${p}`).join('\n'));
    } catch (error) {
      throw new ErrorDeGuarda(
        `El rol de la API no es seguro, y sin él la seguridad por academia no protege nada. No se modificó nada.\n${error instanceof Error ? error.message : String(error)}`,
      );
    }
    await paso(registrar, 'recrear la base', async () => {
      // Justo antes de borrar: solo una base que termina en _carga.
      if (!carga.base.endsWith(SUFIJO_DE_LA_BASE)) throw new ErrorDeGuarda('La base a borrar no termina en _carga.');
      await cliente.query(`DROP DATABASE IF EXISTS ${citar(carga.base)} WITH (FORCE)`);
      await cliente.query(`CREATE DATABASE ${citar(carga.base)}`);
      await revocarTemporales(cliente, { base: carga.base, usuarioApp: app.usuario });
    });
    const urlCarga = env['DATABASE_URL_CARGA'];
    const codigo = await paso(registrar, 'migrar (prisma migrate deploy)', () =>
      correrNode([path.join(raizProyecto, 'scripts', 'prisma.mjs'), 'migrate', 'deploy'], {
        cwd: raizProyecto,
        env: { ...env, DATABASE_URL: urlCarga },
        silencioso: true,
      }),
    );
    if (codigo !== 0) throw new Error('La migración de la base de carga falló.');
    const problemas = await problemasDeLaBase(cliente, (base) => conectar(carga, base), {
      base: carga.base,
      usuarioApp: app.usuario,
    });
    if (problemas.length > 0) {
      throw new ErrorDeGuarda(
        `El rol de la API no es seguro en la base de carga.\n${problemas.map((p) => `- ${p}`).join('\n')}`,
      );
    }
  } finally {
    await cliente.end();
  }
}

/** Siembra y verifica. Devuelve el código de salida (0, 1 o 2). */
export async function sembrarYVerificar({ env, valores, registrar = console.log }) {
  const hijoEnv = { ...env };
  const codigoSiembra = await paso(registrar, 'sembrar', () =>
    correrTsx('sembrar.ts', ['--estado', CARPETA_DE_ESTADO, ...argumentosDeSiembra(valores)], hijoEnv),
  );
  if (codigoSiembra !== 0) return codigoSiembra === CODIGO_DE_GUARDA ? CODIGO_DE_GUARDA : 1;
  const codigoVerificacion = await paso(registrar, 'verificar el aislamiento', () =>
    correrTsx('verificar-aislamiento.ts', ['--estado', CARPETA_DE_ESTADO], hijoEnv),
  );
  return codigoVerificacion === 0 ? 0 : CODIGO_DE_GUARDA;
}

/**
 * El comando completo. Devuelve el código de salida.
 * @param {{ cargarEnv?: boolean }} [opciones] `cargarEnv: false` no lee el `.env` del repositorio (las pruebas)
 */
export async function principal(argv, env = process.env, opciones = {}) {
  const registrar = (texto) => console.log(texto);
  try {
    if (opciones.cargarEnv !== false) cargarEnv(env);
    const { values } = parseArgs({ args: argv, options: OPCIONES_DE_PREPARAR, strict: true });
    const carga = aplicarGuardas(env, { escribe: true, confirmar: values.confirmar, comando: 'carga:preparar' });
    const inicio = performance.now();
    registrar(`Preparando la base ${carga.base} (se borra y se crea de nuevo).`);
    await recrearYMigrar({ env, carga, registrar });
    const codigo = await sembrarYVerificar({ env, valores: values, registrar });
    const total = ((performance.now() - inicio) / 1000).toFixed(1);
    registrar(
      codigo === 0 ? `Base de carga lista en ${total} s.` : `La preparación terminó con código ${codigo} (${total} s).`,
    );
    return codigo;
  } catch (error) {
    const { mensaje, codigo } = mensajeYCodigo(error);
    console.error(mensaje);
    return codigo;
  }
}

if (esPuntoDeEntrada(import.meta.url)) {
  process.exitCode = await principal(process.argv.slice(2));
}
