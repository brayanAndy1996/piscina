// Instala k6 en `.herramientas/k6/` (spec 026, criterio 29, DT-12): descarga la versión fijada desde las versiones publicadas de k6 en
// GitHub para el sistema y la arquitectura del equipo, comprueba su SHA-256 con el archivo de sumas de esa versión y la descomprime con
// JavaScript puro (sin `tar`, `unzip` ni comandos de Unix). Si la suma no coincide no deja nada y termina con código 2.
// Uso: npm run carga:instalar-k6
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { cargarEnv, raizProyecto } from '../lib/entorno.mjs';
import { esPuntoDeEntrada } from '../lib/punto-de-entrada.mjs';
import { comprobarNodeEnv, ErrorDeGuarda, mensajeYCodigo } from './lib/guardas.mjs';
import {
  archivoDeK6,
  CARPETA_DE_K6,
  extraerEjecutable,
  rutaDeK6Instalado,
  sha256,
  sumaDeArchivo,
  VERSION_DE_K6,
  versionDelEjecutable,
} from './lib/k6.mjs';

/** El tamaño máximo que se acepta descargar (el archivo de k6 pesa unos 30 MB). */
const TAMANO_MAXIMO = 300 * 1024 * 1024;

async function descargarPorHttp(url) {
  let respuesta;
  try {
    respuesta = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(180_000) });
  } catch (error) {
    const motivo = error instanceof Error ? error.message : String(error);
    throw new ErrorDeGuarda(
      `No se pudo descargar ${url} (${motivo}). Si tu red usa un proxy, ejecuta el comando con NODE_USE_ENV_PROXY=1 ` +
        '(Node 22.21 o más) o instala k6 con tu gestor de paquetes (mira la guía).',
    );
  }
  if (!respuesta.ok) {
    throw new ErrorDeGuarda(`No se pudo descargar ${url}: respuesta ${respuesta.status}.`);
  }
  const bytes = Buffer.from(await respuesta.arrayBuffer());
  if (bytes.length > TAMANO_MAXIMO) throw new ErrorDeGuarda('La descarga es más grande de lo esperado: se descarta.');
  return bytes;
}

/**
 * Descarga, comprueba y deja k6 en `<raiz>/.herramientas/k6/`. `descargar` se inyecta para las pruebas.
 * Devuelve `{ ruta, version }`. Lanza `ErrorDeGuarda` (código 2) si algo no cuadra, sin dejar archivos.
 */
export async function instalarK6({
  raiz = raizProyecto,
  plataforma = process.platform,
  arquitectura = process.arch,
  version = VERSION_DE_K6,
  descargar = descargarPorHttp,
  preguntarVersion = versionDelEjecutable,
} = {}) {
  let archivo;
  try {
    archivo = archivoDeK6({ plataforma, arquitectura, version });
  } catch (error) {
    throw new ErrorDeGuarda(error instanceof Error ? error.message : String(error));
  }
  console.log(`Descargando k6 ${version} (${archivo.nombre})…`);
  const sumas = (await descargar(archivo.urlDeSumas)).toString('utf8');
  const esperada = sumaDeArchivo(sumas, archivo.nombre);
  if (esperada === undefined) {
    throw new ErrorDeGuarda(`El archivo de sumas de k6 ${version} no trae ${archivo.nombre}: no se instala nada.`);
  }
  const bytes = await descargar(archivo.url);
  if (sha256(bytes) !== esperada) {
    // Todo se descargó en memoria: no queda nada en disco que borrar.
    throw new ErrorDeGuarda(
      `La suma SHA-256 de ${archivo.nombre} no coincide con la publicada para k6 ${version}: se descartó lo descargado y no se instaló nada.`,
    );
  }
  let ejecutable;
  try {
    ejecutable = extraerEjecutable(bytes, archivo);
  } catch (error) {
    throw new ErrorDeGuarda(error instanceof Error ? error.message : String(error));
  }
  const destino = rutaDeK6Instalado({ raiz, plataforma });
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  const temporal = `${destino}.descarga`;
  try {
    fs.writeFileSync(temporal, ejecutable, { mode: 0o755 });
    fs.renameSync(temporal, destino);
  } finally {
    fs.rmSync(temporal, { force: true });
  }
  fs.chmodSync(destino, 0o755);
  const instalada = preguntarVersion(destino);
  if (instalada === undefined) {
    throw new ErrorDeGuarda(
      'Se instaló k6 pero no responde a `k6 version`. Revisa que sea el binario de este sistema.',
    );
  }
  return { ruta: destino, version: instalada };
}

async function principal() {
  try {
    cargarEnv();
    comprobarNodeEnv(process.env);
    const { version } = await instalarK6();
    console.log(`k6 ${version} instalado en ${CARPETA_DE_K6}${path.sep}.`);
  } catch (error) {
    const { mensaje, codigo } = mensajeYCodigo(error);
    console.error(mensaje);
    process.exitCode = codigo;
  }
}

if (esPuntoDeEntrada(import.meta.url)) {
  await principal();
}
