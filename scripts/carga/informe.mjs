// `npm run carga:informe -- <carpeta>`: rehace `informe.md` e `informe.json` de una corrida desde sus datos crudos (spec 026, criterios 26 a 28):
// `parametros.json`, `k6-resumen.json`, `proceso.jsonl`, `postgres.jsonl` y, si existe, `verificacion.json`. No escribe en la base y no pide
// confirmación; solo aplica la guarda de `NODE_ENV` (criterio 4). Código de salida: 0 si todas las metas se cumplen, 1 si alguna no, 2 si
// la corrida no es válida (faltan datos o el informe llevaría datos prohibidos).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath } from 'node:url';
import { esPuntoDeEntrada } from '../lib/punto-de-entrada.mjs';
import { cargarEnv } from '../lib/entorno.mjs';
import { comprobarNodeEnv, mensajeYCodigo } from './lib/guardas.mjs';
import {
  acumuladorDeApiLog,
  armarInforme,
  armarInformeDeTareas,
  CODIGO_INVALIDA,
  crecimientoEnElTiempo,
  datosProhibidos,
  leerJsonl,
  resumirK6,
  resumirPostgres,
  resumirProceso,
} from './lib/informe.mjs';

const RUTA_DE_METAS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'metas.json');

/** El tamaño del bloque con que se lee `api.log`: una corrida larga lo deja de cientos de MB y no se carga entero en memoria. */
const BLOQUE_DE_LECTURA = 1024 * 1024;

/**
 * Lee un archivo de texto por líneas, de a bloques, y llama a `alLinea` con cada una (sin cargar el archivo entero). Las líneas se parten por `\n`; una línea
 * cortada al final (la API se detuvo a media escritura) también se entrega.
 */
export function leerPorLineas(ruta, alLinea) {
  const descriptor = fs.openSync(ruta, 'r');
  try {
    const bloque = Buffer.alloc(BLOQUE_DE_LECTURA);
    // Un carácter de varios bytes puede quedar cortado entre dos bloques: el decodificador lo guarda para el siguiente.
    const decodificador = new StringDecoder('utf8');
    let resto = '';
    for (;;) {
      const leidos = fs.readSync(descriptor, bloque, 0, BLOQUE_DE_LECTURA, null);
      if (leidos === 0) break;
      const lineas = (resto + decodificador.write(bloque.subarray(0, leidos))).split('\n');
      resto = lineas.pop() ?? '';
      for (const linea of lineas) alLinea(linea);
    }
    resto += decodificador.end();
    if (resto !== '') alLinea(resto);
  } finally {
    fs.closeSync(descriptor);
  }
}

function leerSiExiste(ruta, leer) {
  return fs.existsSync(ruta) ? leer(fs.readFileSync(ruta, 'utf8')) : null;
}

/**
 * Lee la carpeta de una corrida, escribe el informe y devuelve `{ codigo, markdown, hallazgos }`. Lanza un `Error` si faltan los datos de k6 o
 * si el informe llevaría datos prohibidos (criterio 27).
 */
export function generarInforme(carpeta) {
  const parametros = JSON.parse(fs.readFileSync(path.join(carpeta, 'parametros.json'), 'utf8'));
  if (parametros.escenario === 'tareas') return generarInformeDeTareas(carpeta, parametros);
  const resumenK6 = leerSiExiste(path.join(carpeta, 'k6-resumen.json'), JSON.parse);
  if (!resumenK6) throw new Error('Falta k6-resumen.json: k6 no terminó y no hay informe que armar.');
  const metas = JSON.parse(fs.readFileSync(RUTA_DE_METAS, 'utf8'));
  const proceso = leerSiExiste(path.join(carpeta, 'proceso.jsonl'), (texto) =>
    resumirProceso(leerJsonl(texto), parametros.ventanaDeK6 ?? undefined),
  );
  const postgres = leerSiExiste(path.join(carpeta, 'postgres.jsonl'), (texto) => resumirPostgres(leerJsonl(texto)));
  const verificacion = leerSiExiste(path.join(carpeta, 'verificacion.json'), JSON.parse);
  // Las latencias que vio el servidor (`api.log`), para compararlas con las de k6 (cliente). Sin el registro (una carpeta antigua), no hay tabla.
  const servidor = (() => {
    const ruta = path.join(carpeta, 'api.log');
    if (!fs.existsSync(ruta)) return null;
    const acumulador = acumuladorDeApiLog(parametros.ventanaDeK6 ?? undefined, parametros.escenario);
    try {
      leerPorLineas(ruta, (linea) => acumulador.agregar(linea));
    } catch {
      return null;
    }
    return acumulador.resumen();
  })();
  // La resistencia compara los últimos minutos con los del principio (criterio 38).
  let crecimiento = null;
  if (parametros.escenario === 'resistencia' && parametros.ventanaDeK6) {
    const leer = (archivo) => leerSiExiste(path.join(carpeta, archivo), (texto) => leerJsonl(texto)) ?? [];
    crecimiento = crecimientoEnElTiempo({
      procesos: leer('proceso.jsonl'),
      postgres: leer('postgres.jsonl').filter((l) => l.tipo === 'muestra'),
      desde: parametros.ventanaDeK6.desde,
      hasta: parametros.ventanaDeK6.hasta,
    });
  }
  const informe = armarInforme({
    crecimiento,
    parametros,
    k6: resumirK6(resumenK6, metas),
    proceso,
    postgres,
    verificacion,
    servidor,
    metas,
    usaSubidas: parametros.usaSubidas === true,
  });
  return escribirInforme(carpeta, informe);
}

/** El informe de `tareas` (sin k6): lee `tareas.json`, que escribe `backend/carga/medir-tareas.ts`. */
function generarInformeDeTareas(carpeta, parametros) {
  const tareas = JSON.parse(fs.readFileSync(path.join(carpeta, 'tareas.json'), 'utf8'));
  return escribirInforme(carpeta, armarInformeDeTareas({ parametros, tareas }));
}

/** Escribe `informe.md` e `informe.json` si no llevan datos prohibidos (criterio 27). */
function escribirInforme(carpeta, informe) {
  const usuario = (() => {
    try {
      return os.userInfo().username;
    } catch {
      return undefined;
    }
  })();
  const prohibidos = [
    ...datosProhibidos(informe.markdown, { nombreDelEquipo: os.hostname(), usuario }),
    ...datosProhibidos(JSON.stringify(informe.json), { nombreDelEquipo: os.hostname(), usuario }),
  ];
  if (prohibidos.length > 0) {
    throw new Error(
      `El informe llevaría datos que no puede llevar (${[...new Set(prohibidos)].join(', ')}); no se escribió.`,
    );
  }
  fs.writeFileSync(path.join(carpeta, 'informe.md'), informe.markdown);
  fs.writeFileSync(path.join(carpeta, 'informe.json'), `${JSON.stringify(informe.json, null, 2)}\n`);
  return {
    codigo: informe.codigo,
    markdown: informe.markdown,
    hallazgos: informe.hallazgos,
    titular: informe.titular,
    avisos: informe.avisos ?? [],
  };
}

export async function principal(argv, env = process.env) {
  try {
    cargarEnv(env);
    comprobarNodeEnv(env);
    const carpeta = argv.find((a) => !a.startsWith('--'));
    if (!carpeta) {
      console.error('Indica la carpeta de la corrida: npm run carga:informe -- <carpeta>');
      return CODIGO_INVALIDA;
    }
    const { codigo, hallazgos, avisos } = generarInforme(path.resolve(carpeta));
    console.log(
      `Informe escrito en ${path.join(path.basename(path.resolve(carpeta)), 'informe.md')} (${hallazgos.length} hallazgo(s)).`,
    );
    for (const aviso of avisos) console.log(`Aviso: ${aviso}`);
    return codigo;
  } catch (error) {
    const { mensaje, codigo } = mensajeYCodigo(error);
    console.error(mensaje);
    return codigo === 1 ? CODIGO_INVALIDA : codigo;
  }
}

if (esPuntoDeEntrada(import.meta.url)) {
  process.exitCode = await principal(process.argv.slice(2));
}
