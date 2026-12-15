// k6 para las pruebas de carga (spec 026, DR-1, DT-12, criterio 29): qué archivo se descarga según el sistema, la suma de comprobación, la
// descompresión con JavaScript puro, dónde buscar el binario y qué versión tiene. Todo lo que no toca la red ni el disco es puro y tiene
// pruebas unitarias. No instala nada por su cuenta: eso lo hace `carga:instalar-k6`.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { unzipSync } from 'fflate';
import { raizProyecto } from '../../lib/entorno.mjs';

/** La versión de k6 con la que se probó el arnés (la última 1.x al hacer la 026a; DT-12). `carga:instalar-k6` descarga esta. */
export const VERSION_DE_K6 = '1.8.3';

/** La menor versión de k6 con la que corre el arnés: se acepta cualquier mayor. */
export const VERSION_MINIMA_DE_K6 = '1.0.0';

/** Dónde se publican las versiones de k6 (Grafana). */
export const URL_DE_VERSIONES = 'https://github.com/grafana/k6/releases/download';

/** Carpeta, relativa a la raíz del repositorio, donde `carga:instalar-k6` deja el binario (git la ignora). */
export const CARPETA_DE_K6 = path.join('.herramientas', 'k6');

const SISTEMAS = { linux: 'linux', darwin: 'macos', win32: 'windows' };
const ARQUITECTURAS = { x64: 'amd64', arm64: 'arm64' };

/**
 * El archivo de k6 que corresponde al sistema y la arquitectura (criterio 29): Linux, `.tar.gz`; Mac y Windows, `.zip`.
 * Lanza un error que dice qué combinación no se admite si no hay binario publicado.
 * @param {{ plataforma?: string, arquitectura?: string, version?: string }} [opciones]
 */
export function archivoDeK6({
  plataforma = process.platform,
  arquitectura = process.arch,
  version = VERSION_DE_K6,
} = {}) {
  const sistema = SISTEMAS[plataforma];
  const cpu = ARQUITECTURAS[arquitectura];
  if (!sistema || !cpu) {
    throw new Error(
      `No hay un k6 publicado para este equipo (sistema ${plataforma}, arquitectura ${arquitectura}). Instálalo a mano desde https://grafana.com/docs/k6/latest/set-up/install-k6/.`,
    );
  }
  const base = `k6-v${version}-${sistema}-${cpu}`;
  const formato = sistema === 'linux' ? 'tar.gz' : 'zip';
  return {
    nombre: `${base}.${formato}`,
    formato,
    carpetaInterna: base,
    ejecutable: sistema === 'windows' ? 'k6.exe' : 'k6',
    url: `${URL_DE_VERSIONES}/v${version}/${base}.${formato}`,
    urlDeSumas: `${URL_DE_VERSIONES}/v${version}/k6-v${version}-checksums.txt`,
  };
}

/**
 * Lee el archivo de sumas de una versión (`<sha256>  <archivo>` por línea) y devuelve la suma de `nombre`, o `undefined` si no está.
 * @param {string} texto
 * @param {string} nombre
 */
export function sumaDeArchivo(texto, nombre) {
  for (const linea of texto.split(/\r?\n/)) {
    const coincidencia = /^([0-9a-fA-F]{64})\s+\*?(\S+)\s*$/.exec(linea.trim());
    if (coincidencia && coincidencia[2] === nombre) return coincidencia[1]?.toLowerCase();
  }
  return undefined;
}

/** La suma SHA-256 de unos bytes, en hexadecimal. */
export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/** ¿Los bytes tienen la suma esperada? La comparación no distingue mayúsculas ni espacios de los extremos. */
export function sumaCoincide(bytes, esperada) {
  return typeof esperada === 'string' && sha256(bytes) === esperada.trim().toLowerCase();
}

/**
 * La versión de la salida de `k6 version` (`k6 v1.8.3 (commit/…, go1.26, linux/amd64)`); `undefined` si no se reconoce.
 * @param {string} salida
 */
export function versionDeLaSalida(salida) {
  const coincidencia = /\bk6(?:\.exe)?\s+v?(\d+\.\d+\.\d+)/i.exec(salida);
  return coincidencia?.[1];
}

function partesDeVersion(version) {
  return version.split('.').map((parte) => Number.parseInt(parte, 10));
}

/** ¿`version` es igual o mayor que `minima`? Compara mayor, menor y parche como números. */
export function versionEsSuficiente(version, minima = VERSION_MINIMA_DE_K6) {
  const [a1 = 0, a2 = 0, a3 = 0] = partesDeVersion(version);
  const [b1 = 0, b2 = 0, b3 = 0] = partesDeVersion(minima);
  if (a1 !== b1) return a1 > b1;
  if (a2 !== b2) return a2 > b2;
  return a3 >= b3;
}

/**
 * Cómo instalar k6 en este sistema (criterio 29): lo que muestra `carga:correr` cuando falta o es muy viejo.
 * @param {string} [plataforma]
 */
export function mensajeDeInstalacion(plataforma = process.platform) {
  const propio =
    plataforma === 'win32'
      ? 'En Windows: winget install k6 --source winget  (o: choco install k6)'
      : plataforma === 'darwin'
        ? 'En Mac: brew install k6'
        : 'En Linux: el paquete oficial de k6 (https://grafana.com/docs/k6/latest/set-up/install-k6/) o el binario';
  return `${propio}\nEn cualquier sistema: npm run carga:instalar-k6  (lo deja en ${CARPETA_DE_K6}, que git ignora)`;
}

/**
 * Extrae un archivo de un `.tar.gz` (formato ustar o GNU) y devuelve sus bytes, o `undefined` si no está. Lee solo lo necesario: el binario
 * de k6 es un archivo normal y no hay enlaces. Un nombre con `..` o absoluto nunca se escribe en ningún lado: aquí solo se compara.
 * @param {Uint8Array} bytesGz
 * @param {(nombre: string) => boolean} esElBuscado
 */
export function extraerDeTarGz(bytesGz, esElBuscado) {
  const tar = gunzipSync(bytesGz);
  let posicion = 0;
  let nombreLargo;
  while (posicion + 512 <= tar.length) {
    const cabecera = tar.subarray(posicion, posicion + 512);
    if (cabecera.every((byte) => byte === 0)) break;
    const texto = (desde, hasta) => {
      const parte = cabecera.subarray(desde, hasta);
      const fin = parte.indexOf(0);
      return Buffer.from(fin === -1 ? parte : parte.subarray(0, fin)).toString('utf8');
    };
    const tamano = Number.parseInt(texto(124, 136).trim() || '0', 8);
    const tipo = texto(156, 157);
    const prefijo = texto(345, 500);
    const nombre = nombreLargo ?? (prefijo ? `${prefijo}/${texto(0, 100)}` : texto(0, 100));
    nombreLargo = undefined;
    const inicio = posicion + 512;
    const fin = inicio + tamano;
    if (tipo === 'L') {
      nombreLargo = Buffer.from(tar.subarray(inicio, fin)).toString('utf8').replace(/\0+$/, '');
    } else if ((tipo === '0' || tipo === '' || tipo === '\0') && esElBuscado(nombre)) {
      return Buffer.from(tar.subarray(inicio, fin));
    }
    posicion = inicio + Math.ceil(tamano / 512) * 512;
  }
  return undefined;
}

/**
 * Extrae un archivo de un `.zip` y devuelve sus bytes, o `undefined` si no está.
 * @param {Uint8Array} bytesZip
 * @param {(nombre: string) => boolean} esElBuscado
 */
export function extraerDeZip(bytesZip, esElBuscado) {
  const contenido = unzipSync(bytesZip, { filter: (archivo) => esElBuscado(archivo.name) });
  const [nombre] = Object.keys(contenido);
  return nombre === undefined ? undefined : Buffer.from(contenido[nombre] ?? new Uint8Array());
}

/**
 * Extrae el ejecutable de k6 del archivo descargado, con JavaScript puro (sin `tar` ni `unzip` del sistema).
 * @param {Uint8Array} bytes
 * @param {ReturnType<typeof archivoDeK6>} archivo
 */
export function extraerEjecutable(bytes, archivo) {
  const esElBuscado = (nombre) => nombre.replaceAll('\\', '/') === `${archivo.carpetaInterna}/${archivo.ejecutable}`;
  const encontrado = archivo.formato === 'zip' ? extraerDeZip(bytes, esElBuscado) : extraerDeTarGz(bytes, esElBuscado);
  if (encontrado === undefined || encontrado.length === 0) {
    throw new Error(`El archivo descargado no trae ${archivo.ejecutable}.`);
  }
  return encontrado;
}

/** La ruta del binario que deja `carga:instalar-k6`. */
export function rutaDeK6Instalado({ raiz = raizProyecto, plataforma = process.platform } = {}) {
  return path.join(raiz, CARPETA_DE_K6, plataforma === 'win32' ? 'k6.exe' : 'k6');
}

/**
 * Pregunta la versión a un ejecutable. Sin shell: `k6` se busca en el `PATH` y una ruta se ejecuta tal cual.
 * @returns {string | undefined}
 */
export function versionDelEjecutable(ejecutable) {
  const resultado = spawnSync(ejecutable, ['version'], { encoding: 'utf8', timeout: 15_000, windowsHide: true });
  if (resultado.error || resultado.status !== 0) return undefined;
  return versionDeLaSalida(`${resultado.stdout ?? ''}`);
}

/**
 * Busca k6: primero el que dejó `carga:instalar-k6` en `.herramientas/k6/` y después el del `PATH` (criterio 29). Devuelve el que sirve
 * (`{ ejecutable, version, origen }`) o, si ninguno sirve, `{ problema }` con lo que se encontró y cómo instalarlo. Nunca instala nada.
 */
export function encontrarK6({
  raiz = raizProyecto,
  plataforma = process.platform,
  minima = VERSION_MINIMA_DE_K6,
  preguntarVersion = versionDelEjecutable,
  existe = fs.existsSync,
} = {}) {
  const propio = rutaDeK6Instalado({ raiz, plataforma });
  const candidatos = [];
  if (existe(propio)) candidatos.push({ ejecutable: propio, origen: CARPETA_DE_K6 });
  candidatos.push({ ejecutable: 'k6', origen: 'PATH' });
  const viejos = [];
  for (const candidato of candidatos) {
    const version = preguntarVersion(candidato.ejecutable);
    if (version === undefined) continue;
    if (versionEsSuficiente(version, minima)) return { ...candidato, version };
    viejos.push(`${version} (${candidato.origen})`);
  }
  const hallado =
    viejos.length > 0
      ? `Se encontró k6 ${viejos.join(' y ')}, menor que la mínima ${minima}.`
      : 'No se encontró k6 en el PATH ni en .herramientas/k6/.';
  return { problema: `${hallado} Instálalo:\n${mensajeDeInstalacion(plataforma)}` };
}
