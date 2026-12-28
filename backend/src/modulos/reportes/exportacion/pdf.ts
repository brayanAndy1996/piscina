import { formatearSoles } from '@aquagestion/contratos';
import PDFDocument from 'pdfkit';
import { errorDeAborto, esErrorDeAborto, textoParaPdf, Tramos } from '../../caja';
import type { CeldaDeReporte, ColumnaDeReporte, DocumentoDeReporte, TablaDeReporte } from './documento';
import { fechaCorta, mesEnPalabras } from './formato';

/**
 * El generador de PDF de los reportes (spec 033, criterios 35, 36 y 39; DT-4): es la generalización del PDF del cierre de caja (006b). A4 horizontal, Helvetica, el mismo
 * encabezado del Excel, cada tabla con sus títulos de columna (que se repiten al empezar cada página), los montos con `formatearSoles` sobre el texto (sin `number`), la fila
 * «Total» en negrita y el pie «Página N de M».
 *
 * No detiene la API (criterio 39): el documento se dibuja por tramos de unos 5 ms y entre un tramo y otro cede el bucle de eventos (`Tramos`, la misma ayuda del PDF del
 * cierre), así las demás peticiones avanzan mientras se arma un reporte de 5 000 filas. Se puede abandonar con una señal (`AbortError`). Se arma en memoria y nunca se
 * escribe en disco. Los textos que salen de los datos pasan por `textoParaPdf`: la fuente estándar solo muestra Latin-1 y un nombre con emojis o saltos de línea no rompe el
 * documento. `Title` es «{título} {desde} {hasta}», sin textos de usuarios, y `CreationDate` es el instante de la lectura.
 */

const MARGEN = 40;
const FUENTE = 'Helvetica';
const FUENTE_NEGRITA = 'Helvetica-Bold';
const FUENTE_CURSIVA = 'Helvetica-Oblique';
const RELLENO_DE_CELDA = 2;
const ALTO_DEL_PIE = 22;

type Documento = InstanceType<typeof PDFDocument>;

export interface OpcionesDelPdfDeReporte {
  /** Sin comprimir los flujos (para que una prueba lea el texto del archivo). Por omisión se comprimen. */
  readonly comprimir?: boolean;
}

/** El tamaño de letra de una tabla según cuántas columnas tiene: con 19 columnas (R3) cada una es angosta. */
const tamanoDeLetra = (columnas: number): number => (columnas <= 8 ? 8 : columnas <= 13 ? 7 : 6);

/** Un monto con su signo: `-S/ 4.50`; `formatearSoles` solo conoce los montos sin signo. */
function textoDeMonto(monto: string): string {
  return monto.startsWith('-') ? `-${formatearSoles(monto.slice(1))}` : formatearSoles(monto);
}

/** Las columnas de cifras: se alinean a la derecha y su valor en la fila «Total» se escribe con su tipo (y no como el texto de una etiqueta). */
const TIPOS_DE_CIFRA: ReadonlySet<string> = new Set(['monto', 'montoConSigno', 'entero', 'decimal', 'porcentaje']);

function textoDeCelda(valor: CeldaDeReporte, columna: ColumnaDeReporte, esTotal: boolean): string {
  if (valor === null) return '';
  const texto = String(valor);
  if (esTotal && !TIPOS_DE_CIFRA.has(columna.tipo)) return textoParaPdf(texto);
  switch (columna.tipo) {
    case 'monto':
    case 'montoConSigno':
      return textoDeMonto(texto);
    case 'fecha':
      return fechaCorta(texto);
    case 'fechaHora': {
      const [fecha = '', hora = ''] = texto.split(' ');
      return `${fechaCorta(fecha)} ${hora}`.trim();
    }
    case 'mes':
      return textoParaPdf(mesEnPalabras(texto));
    case 'entero':
    case 'decimal':
      return texto;
    case 'porcentaje':
      return `${texto} %`;
    // El único reporte con columnas de imágenes (044) se descarga solo en Excel.
    case 'imagen':
    case 'texto':
      return textoParaPdf(texto);
  }
}

const alineacionDe = (columna: ColumnaDeReporte): 'left' | 'right' =>
  TIPOS_DE_CIFRA.has(columna.tipo) ? 'right' : 'left';

/** Una línea (o párrafo) a todo el ancho, debajo de lo último escrito. */
function linea(doc: Documento, texto: string, fuente: string = FUENTE, tamano = 10): void {
  doc
    .font(fuente)
    .fontSize(tamano)
    .text(textoParaPdf(texto), MARGEN, doc.y, { width: doc.page.width - 2 * MARGEN });
}

/** Los anchos de las columnas en puntos: proporcionales a su `ancho` y de suma igual al ancho útil de la página. */
function anchosDe(doc: Documento, columnas: readonly ColumnaDeReporte[]): number[] {
  const util = doc.page.width - 2 * MARGEN;
  const suma = columnas.reduce((total, columna) => total + columna.ancho, 0);
  return columnas.map((columna) => (columna.ancho / suma) * util);
}

/** El alto de una fila: el de su celda más alta más el relleno de arriba y de abajo. Deja la fuente indicada activa. */
function altoDeFila(
  doc: Documento,
  celdas: readonly string[],
  anchos: readonly number[],
  fuente: string,
  tamano: number,
): number {
  doc.font(fuente).fontSize(tamano);
  const masAlta = Math.max(
    ...anchos.map((ancho, indice) => doc.heightOfString(celdas[indice] ?? '', { width: ancho - 2 * RELLENO_DE_CELDA })),
  );
  return masAlta + 2 * RELLENO_DE_CELDA;
}

function escribirFila(
  doc: Documento,
  celdas: readonly string[],
  columnas: readonly ColumnaDeReporte[],
  anchos: readonly number[],
  y: number,
  fuente: string,
  tamano: number,
): void {
  doc.font(fuente).fontSize(tamano);
  let x = MARGEN;
  anchos.forEach((ancho, indice) => {
    const columna = columnas[indice];
    doc.text(celdas[indice] ?? '', x + RELLENO_DE_CELDA, y + RELLENO_DE_CELDA, {
      width: ancho - 2 * RELLENO_DE_CELDA,
      align: columna === undefined ? 'left' : alineacionDe(columna),
    });
    x += ancho;
  });
}

/** Los títulos de la tabla con su raya; devuelve cuánto bajó. */
function escribirTitulos(
  doc: Documento,
  columnas: readonly ColumnaDeReporte[],
  anchos: readonly number[],
  y: number,
  tamano: number,
): number {
  const titulos = columnas.map((columna) => textoParaPdf(columna.titulo));
  const alto = altoDeFila(doc, titulos, anchos, FUENTE_NEGRITA, tamano);
  escribirFila(doc, titulos, columnas, anchos, y, FUENTE_NEGRITA, tamano);
  doc
    .moveTo(MARGEN, y + alto)
    .lineTo(doc.page.width - MARGEN, y + alto)
    .lineWidth(0.5)
    .stroke();
  return alto;
}

/** La tabla; cuando una fila no cabe en la página, sigue en la siguiente con sus títulos. Cede el bucle entre filas (criterio 39). */
async function escribirTabla(doc: Documento, tabla: TablaDeReporte, tramos: Tramos): Promise<void> {
  if (tabla.titulo !== null) {
    if (doc.y > doc.page.height - doc.page.margins.bottom - 80) doc.addPage();
    linea(doc, tabla.titulo, FUENTE_NEGRITA, 10);
    doc.moveDown(0.2);
  }
  if (tabla.filas.length === 0) {
    linea(doc, tabla.vacia, FUENTE_CURSIVA, 9);
    doc.moveDown(0.6);
    return;
  }
  const { columnas } = tabla;
  const anchos = anchosDe(doc, columnas);
  const tamano = tamanoDeLetra(columnas.length);
  const limite = (): number => doc.page.height - doc.page.margins.bottom - ALTO_DEL_PIE;
  let y = doc.y;
  if (y + 40 > limite()) {
    doc.addPage();
    y = doc.page.margins.top;
  }
  y += escribirTitulos(doc, columnas, anchos, y, tamano);
  const filas: { celdas: string[]; esTotal: boolean }[] = tabla.filas.map((fila) => ({
    celdas: columnas.map((columna, indice) => textoDeCelda(fila[indice] ?? null, columna, false)),
    esTotal: false,
  }));
  if (tabla.total !== null) {
    const total = tabla.total;
    filas.push({
      celdas: columnas.map((columna, indice) => textoDeCelda(total[indice] ?? null, columna, true)),
      esTotal: true,
    });
  }
  for (const fila of filas) {
    const fuente = fila.esTotal ? FUENTE_NEGRITA : FUENTE;
    const alto = altoDeFila(doc, fila.celdas, anchos, fuente, tamano);
    if (y + alto > limite()) {
      doc.addPage();
      y = doc.page.margins.top;
      y += escribirTitulos(doc, columnas, anchos, y, tamano);
    }
    escribirFila(doc, fila.celdas, columnas, anchos, y, fuente, tamano);
    y += alto;
    await tramos.cederSiToca();
  }
  doc.x = MARGEN;
  doc.y = y + 10;
}

async function dibujar(doc: Documento, datos: DocumentoDeReporte, tramos: Tramos): Promise<void> {
  linea(doc, datos.academia, FUENTE_NEGRITA, 14);
  linea(doc, datos.titulo, FUENTE_NEGRITA, 12);
  linea(doc, datos.periodo, FUENTE, 10);
  for (const filtro of datos.filtros) linea(doc, `${filtro.etiqueta}: ${filtro.valor}`, FUENTE, 10);
  if (datos.alcance !== null) linea(doc, datos.alcance, FUENTE, 10);
  linea(doc, datos.generado, FUENTE_CURSIVA, 9);
  if (datos.aviso !== undefined) linea(doc, datos.aviso, FUENTE_NEGRITA, 9);
  doc.moveDown(0.8);
  let primera = true;
  for (const hoja of datos.hojas) {
    if (datos.hojas.length > 1) {
      if (!primera && doc.y > doc.page.height - doc.page.margins.bottom - 100) doc.addPage();
      linea(doc, hoja.nombre, FUENTE_NEGRITA, 11);
      doc.moveDown(0.3);
    }
    primera = false;
    for (const tabla of hoja.tablas) await escribirTabla(doc, tabla, tramos);
    tramos.comprobarSenal();
  }
}

/** «Página N de M» en el pie de cada página (con `bufferPages`, al final, cuando ya se sabe cuántas son). */
function escribirPies(doc: Documento): void {
  const { start, count } = doc.bufferedPageRange();
  for (let indice = 0; indice < count; indice += 1) {
    doc.switchToPage(start + indice);
    // Sin margen inferior: escribir debajo del límite de la página agregaría otra.
    const margenOriginal = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc
      .font(FUENTE)
      .fontSize(8)
      .text(`Página ${indice + 1} de ${count}`, MARGEN, doc.page.height - 30, {
        width: doc.page.width - 2 * MARGEN,
        align: 'center',
        lineBreak: false,
      });
    doc.page.margins.bottom = margenOriginal;
  }
}

/**
 * Arma el PDF del reporte y lo devuelve completo en un `Buffer`; no toca la base ni el disco. Con `senal` (criterio 37): si ya está activa al empezar, o se activa mientras
 * se arma, rechaza con un `AbortError` sin terminar el documento. Nunca lanza de forma síncrona.
 */
export function generarPdfDeReporte(
  datos: DocumentoDeReporte,
  senal?: AbortSignal,
  opciones: OpcionesDelPdfDeReporte = {},
): Promise<Buffer> {
  return new Promise<Buffer>((resolver, rechazarConCualquierCosa) => {
    const rechazar = (error: unknown) => {
      if (error instanceof Error) rechazarConCualquierCosa(error);
      else if (esErrorDeAborto(error)) rechazarConCualquierCosa(errorDeAborto());
      else rechazarConCualquierCosa(new Error('No se pudo armar el PDF del reporte.', { cause: error }));
    };
    try {
      if (senal?.aborted) throw errorDeAborto();
      const doc = new PDFDocument({
        size: 'A4',
        layout: 'landscape',
        margin: MARGEN,
        bufferPages: true,
        compress: opciones.comprimir ?? true,
        info: { Title: datos.tituloDelArchivo, CreationDate: new Date(datos.instante) },
      });
      const partes: Buffer[] = [];
      doc.on('data', (parte: Buffer) => partes.push(parte));
      doc.on('end', () => resolver(Buffer.concat(partes)));
      doc.on('error', rechazar);
      const tramos = new Tramos(senal);
      dibujar(doc, datos, tramos)
        .then(() => {
          tramos.comprobarSenal();
          escribirPies(doc);
          doc.end();
        })
        .catch(rechazar);
    } catch (error) {
      rechazar(error);
    }
  });
}
