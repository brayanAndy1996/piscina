import type { ColoresDelCarnet, Tarjeta } from '../alumnos';

/** Lo que el servicio entrega al generador del archivo de «descargar todos» (spec 047b). */
export interface DatosPdfCarnets {
  /** Las tarjetas de la parte, en orden: alumnos y después entrenadores. */
  readonly tarjetas: readonly Tarjeta[];
  /** El instante de la descarga (la fecha de creación del documento). */
  readonly generadoEn: Date;
  /** Los bytes del logo de la academia, o `null` sin logo o si no se pudo leer: el archivo sale sin dorsos. */
  readonly logo?: Buffer | null;
  readonly colores?: ColoresDelCarnet;
}

/** El generador que `CarnetsModule` provee con `GENERADOR_PDF_CARNETS` y que las pruebas reemplazan. Con la señal activada, deja de armar y rechaza. */
export interface GeneradorPdfCarnets {
  generar(datos: DatosPdfCarnets, senal?: AbortSignal): Promise<Buffer>;
}

export const GENERADOR_PDF_CARNETS = Symbol('GENERADOR_PDF_CARNETS');
