/**
 * El documento de un reporte (spec 033, DT-4): el modelo común que arman las funciones de documento de cada reporte (puras, sin Nest ni base de datos) y que leen los dos
 * generadores, el de Excel y el del PDF. Así el Excel y el PDF dicen lo mismo por construcción y se prueba el documento sin abrir archivos. Lo reutilizan los reportes de
 * la 034 y la 036: cada uno solo escribe su función de documento.
 *
 * Los montos viajan como **texto con dos decimales** (nunca `number`) hasta el generador; el de Excel los convierte en número al escribir la celda. Las fechas son
 * `AAAA-MM-DD` y las de fecha y hora, `AAAA-MM-DD HH:MM`, ya en America/Lima: ningún generador depende de la zona del servidor. Un documento nunca lleva ids internos, el
 * DNI ni datos de contacto (criterio 35), salvo «Inscripciones en línea» (044, D-43), que lleva el DNI del alumno, un celular y dos imágenes por fila.
 */

/**
 * Cómo se escribe cada columna: `monto` y `montoConSigno` (la diferencia y el neto) como moneda, `fecha` y `fechaHora` como fechas, `mes` (`AAAA-MM`) como «Enero de 2026»,
 * `porcentaje` (034: texto con un decimal, como número con el formato `0.0"%"`) y `decimal` (texto con un decimal, como número con el formato `0.0`). `imagen` (044): la celda
 * guarda la posición de la imagen en `DocumentoDeReporte.imagenes` o el texto que la reemplaza («Sin foto», «No disponible»); solo lo pinta el Excel.
 */
export type TipoDeColumna =
  'texto' | 'monto' | 'montoConSigno' | 'entero' | 'fecha' | 'fechaHora' | 'mes' | 'porcentaje' | 'decimal' | 'imagen';

export interface ColumnaDeReporte {
  readonly titulo: string;
  readonly tipo: TipoDeColumna;
  /** El ancho relativo de la columna (en caracteres): el Excel lo usa tal cual y el PDF lo reparte en proporción al ancho útil de la página. */
  readonly ancho: number;
}

/** Una celda: un texto (o el texto de un monto o de una fecha), un entero, o `null` si está vacía. */
export type CeldaDeReporte = string | number | null;

/** Una tabla: sus títulos de columna, sus filas, la fila «Total» (si la hay) y el texto que sale cuando no hay filas. */
export interface TablaDeReporte {
  readonly titulo: string | null;
  readonly columnas: readonly ColumnaDeReporte[];
  readonly filas: readonly (readonly CeldaDeReporte[])[];
  readonly total: readonly CeldaDeReporte[] | null;
  readonly vacia: string;
}

/** Una hoja del Excel (y un apartado del PDF) con una o más tablas. */
export interface HojaDeReporte {
  readonly nombre: string;
  readonly tablas: readonly TablaDeReporte[];
}

export interface FiltroEnPalabras {
  readonly etiqueta: string;
  readonly valor: string;
}

/** Una imagen de una celda: un JPEG ya reducido y sin metadatos, con sus medidas en píxeles (para conservar la proporción). */
export interface ImagenDeReporte {
  readonly contenido: Buffer;
  readonly ancho: number;
  readonly alto: number;
}

export interface DocumentoDeReporte {
  /** El título del reporte («Ingresos y finanzas»). */
  readonly titulo: string;
  /** El `Title` del PDF y el título del libro: «{título} {desde} {hasta}», sin textos escritos por usuarios (criterio 35). */
  readonly tituloDelArchivo: string;
  readonly academia: string;
  /** «Del 01/11/2026 al 11/11/2026». */
  readonly periodo: string;
  readonly filtros: readonly FiltroEnPalabras[];
  /** «Solo las cajas de {nombres} {apellidos}» si el alcance es `SU_CAJA`; si no, `null`. */
  readonly alcance: string | null;
  /** «Generado el 11/11/2026 a las 10:00 (hora de Lima) por {nombres} {apellidos}». */
  readonly generado: string;
  /** El instante de la lectura (ISO 8601): la fecha de creación del archivo. */
  readonly instante: string;
  readonly hojas: readonly HojaDeReporte[];
  /** Una línea de advertencia bajo el encabezado (044: el archivo lleva datos personales y fotos; R6, 035b: no calcula pagos). */
  readonly aviso?: string;
  /** Las imágenes de las columnas de tipo `imagen` (044). */
  readonly imagenes?: readonly ImagenDeReporte[];
}

/** Lo que necesita un generador: el documento y, opcional, la señal con la que se abandona la generación (`AbortError`). Devuelve el archivo completo, en memoria. */
export interface GeneradorDeReporte {
  generar(documento: DocumentoDeReporte, senal?: AbortSignal): Promise<Buffer>;
}

/** Los tokens de Nest de los dos generadores (DT-4): `overrideProvider(GENERADOR_EXCEL_REPORTE)` en las pruebas de integración. `Symbol.for` los hace únicos en el proceso. */
export const GENERADOR_EXCEL_REPORTE = Symbol.for('aquagestion.reportes.GENERADOR_EXCEL_REPORTE');
export const GENERADOR_PDF_REPORTE = Symbol.for('aquagestion.reportes.GENERADOR_PDF_REPORTE');
