import PDFDocument from 'pdfkit';
import {
  abrirRecursos,
  ALTO_TARJETA_MM,
  ANCHO_TARJETA_MM,
  dibujarDorso,
  dibujarFrente,
  MARGEN_DE_CORTE_MM,
  PT_POR_MM,
} from '../../alumnos';
import { errorDeAborto } from '../../caja';
import { COLUMNAS, FILAS, type Hoja, hojasDe, type Posicion } from '../dominio/hojas';
import type { DatosPdfCarnets } from '../generador-del-lote';

/**
 * El archivo de «descargar todos» (spec 047b, criterios 39 y 40; D-44 punto 9; DT-14): hojas A4 con 3 × 3 tarjetas a tamaño real, las mismas que las del PDF
 * individual (`tarjeta.ts`), y sus líneas de corte a 2 mm, que las vecinas comparten. Con logo, a cada hoja de frentes le sigue la de sus dorsos en espejo.
 *
 * Entre tarjeta y tarjeta cede el turno al bucle de eventos (armar 180 tarjetas no puede parar las demás peticiones) y mira la señal del cliente.
 */
const ANCHO_CORTE_MM = ANCHO_TARJETA_MM + 2 * MARGEN_DE_CORTE_MM;
const ALTO_CORTE_MM = ALTO_TARJETA_MM + 2 * MARGEN_DE_CORTE_MM;
const ANCHO_A4_MM = 210;
const ALTO_A4_MM = 297;
/** Las 3 × 3 líneas de corte, centradas en la hoja. */
const X_REJILLA_MM = (ANCHO_A4_MM - COLUMNAS * ANCHO_CORTE_MM) / 2;
const Y_REJILLA_MM = (ALTO_A4_MM - FILAS * ALTO_CORTE_MM) / 2;
/** El centro de la instrucción, en el margen superior. */
const Y_INSTRUCCION_MM = 7;

const INSTRUCCION_CON_DORSO = 'Imprime a doble cara, por el borde largo, en tamaño real (100 %)';
/** Sin dorsos, imprimir a doble cara pondría unos frentes detrás de otros. */
const INSTRUCCION_SIN_DORSO = 'Imprime a una sola cara, en tamaño real (100 %)';

const mm = (valor: number): number => valor * PT_POR_MM;

/** Las líneas de corte de las celdas ocupadas, cada lado una sola vez (dos trazos punteados superpuestos se verían continuos). El estilo, el del PDF individual. */
function dibujarCortes(doc: PDFKit.PDFDocument, posiciones: readonly Posicion[]): void {
  const lados = new Map<string, readonly [number, number, number, number]>();
  for (const { fila, columna } of posiciones) {
    const izquierda = X_REJILLA_MM + columna * ANCHO_CORTE_MM;
    const arriba = Y_REJILLA_MM + fila * ALTO_CORTE_MM;
    const derecha = izquierda + ANCHO_CORTE_MM;
    const abajo = arriba + ALTO_CORTE_MM;
    lados.set(`h${fila},${columna}`, [izquierda, arriba, derecha, arriba]);
    lados.set(`h${fila + 1},${columna}`, [izquierda, abajo, derecha, abajo]);
    lados.set(`v${fila},${columna}`, [izquierda, arriba, izquierda, abajo]);
    lados.set(`v${fila},${columna + 1}`, [derecha, arriba, derecha, abajo]);
  }
  doc.save().lineWidth(0.7).strokeColor('#75869c').dash(2.4, { space: 1.6 });
  for (const [x1, y1, x2, y2] of lados.values()) doc.moveTo(mm(x1), mm(y1)).lineTo(mm(x2), mm(y2));
  doc.stroke().restore();
}

/** La esquina superior izquierda de la tarjeta de esa celda, en puntos. */
function esquina({ fila, columna }: Posicion): [number, number] {
  return [
    mm(X_REJILLA_MM + columna * ANCHO_CORTE_MM + MARGEN_DE_CORTE_MM),
    mm(Y_REJILLA_MM + fila * ALTO_CORTE_MM + MARGEN_DE_CORTE_MM),
  ];
}

async function ceder(senal: AbortSignal | undefined): Promise<void> {
  await new Promise<void>((resolver) => setImmediate(resolver));
  if (senal?.aborted) throw errorDeAborto();
}

export async function generarPdfCarnets(datos: DatosPdfCarnets, senal?: AbortSignal): Promise<Buffer> {
  // Sin páginas automáticas: cada hoja se añade a mano.
  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    autoFirstPage: false,
    info: { Title: 'Carnets', CreationDate: datos.generadoEn },
  });
  const partes: Buffer[] = [];
  const terminado = new Promise<Buffer>((resolver, rechazar) => {
    doc.on('data', (parte: Buffer) => partes.push(parte));
    doc.on('end', () => resolver(Buffer.concat(partes)));
    doc.on('error', rechazar);
  });

  try {
    const recursos = abrirRecursos(doc, datos.logo, datos.colores);
    const { logo } = recursos;
    const hojas: Hoja[] = hojasDe(datos.tarjetas.length, logo !== null);
    for (const hoja of hojas) {
      doc.addPage();
      dibujarCortes(doc, hoja.posiciones);
      if (hoja.cara === 'FRENTE') {
        const instruccion = logo ? INSTRUCCION_CON_DORSO : INSTRUCCION_SIN_DORSO;
        doc.font('Helvetica').fontSize(9).fillColor('#4a5d73');
        doc.text(instruccion, (doc.page.width - doc.widthOfString(instruccion)) / 2, mm(Y_INSTRUCCION_MM) - 3.2, {
          lineBreak: false,
        });
      }
      for (const posicion of hoja.posiciones) {
        const tarjeta = datos.tarjetas[posicion.indice];
        if (!tarjeta) continue;
        const [x, y] = esquina(posicion);
        if (hoja.cara === 'FRENTE') await dibujarFrente(doc, x, y, tarjeta, recursos);
        else if (logo) dibujarDorso(doc, x, y, tarjeta.carnet.academia.nombre, { ...recursos, logo });
        await ceder(senal);
      }
    }
    doc.end();
  } catch (error) {
    // El documento queda sin terminar y se descarta; no se deja ninguna promesa colgada.
    terminado.catch(() => undefined);
    throw error;
  }
  return terminado;
}
