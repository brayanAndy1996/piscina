import type { DatosPdfCarnetEntrenador } from '../alumnos';

/** El generador que `CarnetsModule` provee con `GENERADOR_PDF_CARNET_ENTRENADOR` y que las pruebas reemplazan. Es propio para no cambiar la forma de `GENERADOR_PDF_CARNET` (047a, plan). */
export interface GeneradorPdfCarnetEntrenador {
  generar(datos: DatosPdfCarnetEntrenador): Promise<Buffer>;
}

export const GENERADOR_PDF_CARNET_ENTRENADOR = Symbol('GENERADOR_PDF_CARNET_ENTRENADOR');
