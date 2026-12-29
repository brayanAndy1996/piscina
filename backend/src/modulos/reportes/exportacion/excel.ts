import ExcelJS from 'exceljs';
import { errorDeAborto } from '../../caja';
import type {
  CeldaDeReporte,
  ColumnaDeReporte,
  DocumentoDeReporte,
  ImagenDeReporte,
  TablaDeReporte,
  TipoDeColumna,
} from './documento';
import { mesEnPalabras } from './formato';

/**
 * El generador de Excel de los reportes (spec 033, criterios 33 y 35; DT-5, DT-8, DT-9): convierte un `DocumentoDeReporte` en un `.xlsx` en memoria con `exceljs`
 * (`writeBuffer`: nunca se escribe en disco). Solo **escribe** libros: ningún código de producción lee un `.xlsx` de afuera (DT-5 b).
 *
 * - Montos: celdas numéricas con formato `"S/ "#,##0.00` (el texto de dos decimales se convierte en número una sola vez, aquí; es exacto con dos decimales).
 * - Fechas: celdas de fecha con `dd/mm/yyyy` armadas en UTC desde el día de Lima del documento (no dependen de la zona del servidor); fecha y hora, con `dd/mm/yyyy hh:mm`.
 * - Meses: texto («Enero de 2026»). Totales: valores ya calculados con `Decimal`, no fórmulas (DT-8).
 * - Textos: siempre celdas de texto, nunca fórmulas: `exceljs` solo crea una fórmula con un objeto `{ formula }`, y un nombre que empieza con `=`, `+`, `-` o `@` se escribe
 *   como cadena y se ve tal cual. Se quitan los caracteres que XML no admite.
 * - Propiedades del libro: `AquaGestión` y nada más (el título no lleva textos de usuarios).
 * - Imágenes (044): cada una anclada en la esquina superior izquierda de su celda, encajada en la celda sin deformarse (se puede agrandar en Excel: se guarda a su tamaño) y
 *   con el alto de la fila ajustado. `exceljs` las nombra `image1.jpeg`…, sin claves ni ids.
 */

export const FORMATO_DE_SOLES = '"S/ "#,##0.00';
export const FORMATO_DE_FECHA = 'dd/mm/yyyy';
export const FORMATO_DE_FECHA_Y_HORA = 'dd/mm/yyyy hh:mm';
/** Un porcentaje con un decimal (034): el número es el porcentaje mismo («45.0» se escribe 45.0 y se ve «45.0%»), no una fracción. */
export const FORMATO_DE_PORCENTAJE = '0.0"%"';
export const FORMATO_DE_DECIMAL = '0.0';
const PRODUCTO = 'AquaGestión';
/** El alto máximo, en píxeles, con el que se ve una imagen en su celda (044). */
const ALTO_MAXIMO_DE_IMAGEN = 200;
/** Cuántos píxeles mide, más o menos, un carácter del ancho de una columna de Excel. */
const PIXELES_POR_CARACTER = 7;
/** Excel mide el alto de las filas en puntos: 0,75 por píxel. */
const PUNTOS_POR_PIXEL = 0.75;
/** Las opciones del zip de un libro con imágenes: `exceljs` las pasa tal cual a `jszip`, aunque sus tipos no las declaren. */
const SIN_COMPRIMIR = { zip: { compression: 'STORE' } } as unknown as Partial<ExcelJS.XlsxWriteOptions>;
const MAXIMO_DEL_NOMBRE_DE_HOJA = 31;

// eslint-disable-next-line no-control-regex
const CARACTERES_INVALIDOS_EN_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
const limpiar = (texto: string): string => texto.replace(CARACTERES_INVALIDOS_EN_XML, '');

/** Un día `AAAA-MM-DD` (y, si hay, `HH:MM`) como el instante UTC de esa hora de pared: Excel guarda las fechas sin zona. */
function instanteDeLaFecha(texto: string): Date {
  const [fecha = '', hora = '00:00'] = texto.split(' ');
  const [anio = 0, mes = 1, dia = 1] = fecha.split('-').map(Number);
  const [horas = 0, minutos = 0] = hora.split(':').map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia, horas, minutos));
}

function escribirCelda(celda: ExcelJS.Cell, valor: CeldaDeReporte, tipo: TipoDeColumna): void {
  if (valor === null) return;
  switch (tipo) {
    case 'monto':
    case 'montoConSigno':
      celda.value = Number(valor);
      celda.numFmt = FORMATO_DE_SOLES;
      return;
    case 'entero':
      celda.value = Number(valor);
      celda.numFmt = '0';
      return;
    case 'porcentaje':
      celda.value = Number(valor);
      celda.numFmt = FORMATO_DE_PORCENTAJE;
      return;
    case 'decimal':
      celda.value = Number(valor);
      celda.numFmt = FORMATO_DE_DECIMAL;
      return;
    case 'fecha':
      celda.value = instanteDeLaFecha(String(valor));
      celda.numFmt = FORMATO_DE_FECHA;
      return;
    case 'fechaHora':
      celda.value = instanteDeLaFecha(String(valor));
      celda.numFmt = FORMATO_DE_FECHA_Y_HORA;
      return;
    case 'mes':
      celda.value = limpiar(mesEnPalabras(String(valor)));
      return;
    case 'texto':
    case 'imagen':
      // En una columna de imágenes, lo que llega aquí es el texto que la reemplaza.
      celda.value = limpiar(String(valor));
  }
}

/** Pone la imagen en su celda y devuelve el alto, en píxeles, con el que se ve. */
function escribirImagen(
  libro: ExcelJS.Workbook,
  hoja: ExcelJS.Worksheet,
  imagen: ImagenDeReporte,
  columna: ColumnaDeReporte,
  celda: { fila: number; indice: number },
): number {
  const escala = Math.min(
    1,
    (columna.ancho * PIXELES_POR_CARACTER) / imagen.ancho,
    ALTO_MAXIMO_DE_IMAGEN / imagen.alto,
  );
  const ancho = Math.max(1, Math.round(imagen.ancho * escala));
  const alto = Math.max(1, Math.round(imagen.alto * escala));
  // El tipo `Buffer` de `exceljs` es suyo: en la práctica acepta el de Node.
  const id = libro.addImage({ buffer: imagen.contenido as unknown as ExcelJS.Buffer, extension: 'jpeg' });
  hoja.addImage(id, {
    tl: { col: celda.indice, row: celda.fila - 1 },
    ext: { width: ancho, height: alto },
    editAs: 'oneCell',
  });
  return alto;
}

/** La celda de la fila «Total»: una etiqueta («Total») es texto y lo demás se escribe con el tipo de su columna. */
const tipoDeLaCeldaDeTotal = (valor: CeldaDeReporte, tipo: TipoDeColumna): TipoDeColumna =>
  typeof valor === 'string' && !/^-?\d+(\.\d+)?$/.test(valor) ? 'texto' : tipo;

/** Escribe una tabla desde `fila` y devuelve la fila siguiente (una de separación incluida) y la fila de los títulos de columna. */
function escribirTabla(
  libro: ExcelJS.Workbook,
  hoja: ExcelJS.Worksheet,
  tabla: TablaDeReporte,
  fila: number,
  imagenes: readonly ImagenDeReporte[],
): { siguiente: number; titulos: number } {
  let actual = fila;
  if (tabla.titulo !== null) {
    const celda = hoja.getCell(actual, 1);
    celda.value = limpiar(tabla.titulo);
    celda.font = { bold: true, size: 12 };
    actual += 1;
  }
  const titulos = actual;
  tabla.columnas.forEach((columna, indice) => {
    const celda = hoja.getCell(actual, indice + 1);
    celda.value = limpiar(columna.titulo);
    celda.font = { bold: true };
    celda.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } };
    celda.alignment = { wrapText: true, vertical: 'middle' };
    const ancho = hoja.getColumn(indice + 1).width ?? 0;
    if (columna.ancho > ancho) hoja.getColumn(indice + 1).width = columna.ancho;
  });
  actual += 1;
  const conImagenes = tabla.columnas.some((columna) => columna.tipo === 'imagen');
  for (const celdas of tabla.filas) {
    let altoDeImagenes = 0;
    tabla.columnas.forEach((columna, indice) => {
      const valor = celdas[indice] ?? null;
      const celda = hoja.getCell(actual, indice + 1);
      if (columna.tipo === 'imagen' && typeof valor === 'number') {
        const imagen = imagenes[valor];
        if (imagen !== undefined) {
          const alto = escribirImagen(libro, hoja, imagen, columna, { fila: actual, indice });
          altoDeImagenes = Math.max(altoDeImagenes, alto);
        }
      } else {
        escribirCelda(celda, valor, columna.tipo);
      }
      if (conImagenes) celda.alignment = { wrapText: true, vertical: 'top' };
    });
    if (altoDeImagenes > 0) hoja.getRow(actual).height = Math.ceil(altoDeImagenes * PUNTOS_POR_PIXEL) + 3;
    actual += 1;
  }
  if (tabla.filas.length === 0) {
    hoja.getCell(actual, 1).value = limpiar(tabla.vacia);
    hoja.getCell(actual, 1).font = { italic: true };
    actual += 1;
  }
  if (tabla.total !== null) {
    tabla.columnas.forEach((columna, indice) => {
      const valor = tabla.total?.[indice] ?? null;
      const celda = hoja.getCell(actual, indice + 1);
      escribirCelda(celda, valor, tipoDeLaCeldaDeTotal(valor, columna.tipo));
      celda.font = { bold: true };
    });
    actual += 1;
  }
  return { siguiente: actual + 1, titulos };
}

/** Arma el libro en memoria; con la señal activa, rechaza con un `AbortError` antes de escribirlo. Nunca lanza de forma síncrona. */
export async function generarExcelDeReporte(documento: DocumentoDeReporte, senal?: AbortSignal): Promise<Buffer> {
  if (senal?.aborted) throw errorDeAborto();
  const libro = new ExcelJS.Workbook();
  libro.creator = PRODUCTO;
  libro.lastModifiedBy = PRODUCTO;
  libro.company = PRODUCTO;
  libro.title = limpiar(documento.tituloDelArchivo);
  const creado = new Date(documento.instante);
  libro.created = creado;
  libro.modified = creado;

  for (const datos of documento.hojas) {
    const hoja = libro.addWorksheet(limpiar(datos.nombre).slice(0, MAXIMO_DEL_NOMBRE_DE_HOJA));
    let fila = 1;
    const escribirEncabezado = (texto: string, estilo: Partial<ExcelJS.Font> = {}) => {
      const celda = hoja.getCell(fila, 1);
      celda.value = limpiar(texto);
      celda.font = estilo;
      fila += 1;
    };
    escribirEncabezado(documento.academia, { bold: true, size: 14 });
    escribirEncabezado(documento.titulo, { bold: true, size: 12 });
    escribirEncabezado(documento.periodo);
    for (const filtro of documento.filtros) escribirEncabezado(`${filtro.etiqueta}: ${filtro.valor}`);
    if (documento.alcance !== null) escribirEncabezado(documento.alcance);
    escribirEncabezado(documento.generado, { italic: true });
    if (documento.aviso !== undefined) escribirEncabezado(documento.aviso, { bold: true });
    fila += 1;

    let primerosTitulos: number | null = null;
    for (const tabla of datos.tablas) {
      const { siguiente, titulos } = escribirTabla(libro, hoja, tabla, fila, documento.imagenes ?? []);
      if (primerosTitulos === null) primerosTitulos = titulos;
      fila = siguiente;
    }
    // Con una sola tabla, sus títulos quedan fijos al desplazar; con varias (el resumen), no: fijarlos taparía el resto de la hoja.
    if (datos.tablas.length === 1 && primerosTitulos !== null) {
      hoja.views = [{ state: 'frozen', xSplit: 0, ySplit: primerosTitulos }];
    }
  }
  if (senal?.aborted) throw errorDeAborto();
  // Con imágenes, el zip no comprime: los JPEG no se achican, y comprimirlos en JavaScript cuesta segundos y cientos de MB (044, criterio 17).
  const conImagenes = (documento.imagenes?.length ?? 0) > 0;
  return Buffer.from(await libro.xlsx.writeBuffer(conImagenes ? SIN_COMPRIMIR : undefined));
}
