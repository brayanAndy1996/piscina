import type { Multimedia } from '@aquagestion/contratos';
import { zipSync } from 'fflate';
import { esErrorDeApi, pedirArchivo } from '../../api/cliente';
import { formatearFechaHora } from '../../lib/fechas';
import { rutaDeFoto } from './api';

/**
 * «Descargar mis fotos» (lote 037, cambio 8; D-43): con la ruta de la foto propia de siempre y el ZIP armado en el navegador (DT-8). Los nombres
 * solo llevan la fecha y la hora de Lima: ni nombres, ni DNI, ni autor, ni ids.
 */

export const NOMBRE_DEL_ZIP = 'mis-fotos.zip';
/** Cuántas fotos se piden a la vez. */
export const DESCARGAS_A_LA_VEZ = 3;

/** `AAAA-MM-DD-HHMM` en hora de Lima. */
function marcaDeFoto(subidaEn: string): string {
  const [fecha = '', hora = ''] = formatearFechaHora(subidaEn).split(' ');
  const [dia, mes, anio] = fecha.split('/');
  return `${anio}-${mes}-${dia}-${hora.replace(':', '')}`;
}

export function nombreDeFoto(subidaEn: string): string {
  return `foto-${marcaDeFoto(subidaEn)}.jpg`;
}

/** La ruta de cada foto dentro del ZIP, `AAAA-MM/foto-….jpg`, en el orden de la lista; las repetidas llevan `-2`, `-3`… */
export function rutasEnElZip(fotos: readonly Multimedia[]): string[] {
  const usadas = new Set<string>();
  return fotos.map((foto) => {
    const base = `${foto.mes}/foto-${marcaDeFoto(foto.subidaEn)}`;
    let ruta = `${base}.jpg`;
    for (let numero = 2; usadas.has(ruta); numero += 1) ruta = `${base}-${numero}.jpg`;
    usadas.add(ruta);
    return ruta;
  });
}

/** Los bytes de una foto propia (la cookie de la sesión viaja sola). */
export function pedirFotoPropia(id: string, senal: AbortSignal): Promise<Blob> {
  return pedirArchivo(rutaDeFoto('propio', id, 'archivo'), 'image/jpeg', senal);
}

export interface ResultadoDelZip {
  /** `null` si no se pudo incluir ninguna foto. */
  zip: Blob | null;
  /** Las que respondieron 404: se borraron después de cargar la lista. */
  omitidas: number;
}

/**
 * Pide las fotos de la lista, de tres en tres, y arma el ZIP sin compresión (los JPEG ya lo están). Un 404 salta esa foto; cualquier otro
 * error corta y se propaga. Con la señal cancelada no se piden más.
 */
export async function armarZipDeFotos(
  fotos: readonly Multimedia[],
  senal: AbortSignal,
  alAvanzar: (terminadas: number) => void,
): Promise<ResultadoDelZip> {
  const rutas = rutasEnElZip(fotos);
  const contenidos = new Array<Uint8Array | null>(fotos.length).fill(null);
  let siguiente = 0;
  let terminadas = 0;
  let omitidas = 0;
  let cortado = false;

  const trabajar = async () => {
    while (siguiente < fotos.length && !senal.aborted && !cortado) {
      const posicion = siguiente;
      siguiente += 1;
      try {
        const contenido = await pedirFotoPropia(fotos[posicion]!.id, senal);
        contenidos[posicion] = new Uint8Array(await contenido.arrayBuffer());
      } catch (error) {
        if (!esErrorDeApi(error, 404)) {
          cortado = true;
          throw error;
        }
        omitidas += 1;
      }
      terminadas += 1;
      if (!senal.aborted && !cortado) alAvanzar(terminadas);
    }
  };
  await Promise.all(Array.from({ length: Math.min(DESCARGAS_A_LA_VEZ, fotos.length) }, trabajar));

  const archivos: Record<string, Uint8Array> = {};
  contenidos.forEach((contenido, posicion) => {
    if (contenido) archivos[rutas[posicion]!] = contenido;
  });
  if (Object.keys(archivos).length === 0 || senal.aborted) return { zip: null, omitidas };
  const bytes = zipSync(archivos, { level: 0 });
  return { zip: new Blob([bytes], { type: 'application/zip' }), omitidas };
}
