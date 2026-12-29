import type { ServerResponse } from 'node:http';
import { pipeline, Readable } from 'node:stream';
import { errorDeAborto } from '../../caja';

/** Cuánto puede tardar el almacén en dar una imagen (044, criterio 13). */
export const PLAZO_DE_LECTURA_MS = 15_000;
/**
 * Cada cuánto se mira si el cliente recibió algo mientras se le envía un archivo (044, criterio 13). Node renueva el plazo una vez si la cola bajó desde la mirada
 * anterior: el corte llega entre 15 y 30 s después de dejar de recibir.
 */
export const PLAZO_DE_ENVIO_MS = 15_000;

/** El almacén no respondió a tiempo. */
export class LecturaSinRespuesta extends Error {
  override readonly name = 'LecturaSinRespuesta';
  constructor() {
    super('El almacén de archivos no respondió a tiempo.');
  }
}

/**
 * El resultado de `trabajo`, o un `AbortError` en cuanto la señal se activa, o `LecturaSinRespuesta` al pasar el plazo. El trabajo no se puede cancelar: si termina después,
 * su resultado (o su error) se descarta.
 */
export function conPlazo<T>(trabajo: Promise<T>, senal: AbortSignal, plazoMs: number): Promise<T> {
  return new Promise<T>((resolver, rechazar) => {
    const alAbortar = (): void => terminar(() => rechazar(errorDeAborto()));
    const temporizador = setTimeout(() => terminar(() => rechazar(new LecturaSinRespuesta())), plazoMs);
    const terminar = (accion: () => void): void => {
      clearTimeout(temporizador);
      senal.removeEventListener('abort', alAbortar);
      accion();
    };
    senal.addEventListener('abort', alAbortar, { once: true });
    trabajo.then(
      (valor) => terminar(() => resolver(valor)),
      (error: unknown) => terminar(() => rechazar(error instanceof Error ? error : new Error('Error desconocido'))),
    );
    if (senal.aborted) alAbortar();
  });
}

/** El tamaño de cada trozo del envío. */
const TROZO_DE_ENVIO = 256 * 1024;

function* enTrozos(contenido: Buffer): Generator<Buffer> {
  for (let inicio = 0; inicio < contenido.length; inicio += TROZO_DE_ENVIO) {
    yield contenido.subarray(inicio, inicio + TROZO_DE_ENVIO);
  }
}

/**
 * Envía el archivo y corta la conexión si, durante el envío, pasa el plazo sin que el cliente reciba nada: el archivo vive en memoria y sin esto quedaría retenido mientras la
 * conexión siga abierta. Un cliente lento que avanza no se corta. Va en trozos, cada uno cuando el anterior salió: Windows acepta de una vez un envío de cualquier tamaño y,
 * con el archivo entero, no se vería si el cliente recibe. No espera a que termine; al terminar, Node vuelve a poner su propio plazo de la conexión.
 */
export function enviarConPlazo(respuesta: ServerResponse, contenido: Buffer, plazoMs: number): void {
  respuesta.setTimeout(plazoMs, () => {
    if (!respuesta.writableFinished) respuesta.destroy();
  });
  // Un corte del cliente o del plazo solo termina el envío: las cabeceras ya salieron y no hay a quién responder.
  pipeline(Readable.from(enTrozos(contenido)), respuesta, () => undefined);
}
