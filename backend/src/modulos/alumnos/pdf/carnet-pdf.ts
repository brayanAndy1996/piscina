import type { Carnet, CarnetDeEntrenador } from '@aquagestion/contratos';
import PDFDocument from 'pdfkit';
import {
  abrirRecursos,
  ANCHO_TARJETA_MM,
  type ColoresDelCarnet,
  dibujarDorso,
  dibujarFrente,
  dibujarLineaDeCorte,
  MARGEN_DE_CORTE_MM,
  PT_POR_MM,
  type Tarjeta,
} from './tarjeta';

/**
 * El PDF del carnet de una persona (spec 047a, criterios 15 a 24; 008a, criterios 11 y 12; HU-13): una hoja A4 con el frente y el dorso de la tarjeta de 54 × 86 mm, cada uno con su línea de corte, y la
 * instrucción arriba. Sin logo no hay dorso y la hoja lleva solo el frente, centrado. Los datos son los del día de la descarga; el QR sigue sirviendo aunque cambien. La tarjeta se dibuja en `tarjeta.ts`.
 *
 * Los metadatos del documento son solo el título: sin nombres, DNI ni token. Se arma en memoria, sin cola (una página, DT-9).
 */

/** Lo que el servicio entrega al generador del carnet del alumno. `contenidoQr` es `AQ1:` + el token guardado, o `null` si el alumno no tiene QR (criterio 10 de 008a). */
export interface DatosPdfCarnet {
  readonly carnet: Carnet;
  readonly contenidoQr: string | null;
  /** El instante de la descarga (la fecha de creación del documento). */
  readonly generadoEn: Date;
  /** Los bytes del logo de la academia (PNG, spec 022 criterio 31), o ausente/`null` si no tiene o no se pudo leer: el PDF sale sin dorso. No forma parte del `Carnet`. */
  readonly logo?: Buffer | null;
  /** El color del encabezado y del dorso: el de los encabezados de la academia (048, criterio 17). Por omisión, el de siempre. */
  readonly colores?: ColoresDelCarnet;
}

/** Lo que el servicio entrega al generador del carnet del entrenador (047a): lo mismo, con `contenidoQr` `AQE1:` + el token. */
export interface DatosPdfCarnetEntrenador extends Omit<DatosPdfCarnet, 'carnet'> {
  readonly carnet: CarnetDeEntrenador;
}

/** El generador que el módulo provee con `GENERADOR_PDF_CARNET` y que las pruebas reemplazan. */
export interface GeneradorPdfCarnet {
  generar(datos: DatosPdfCarnet): Promise<Buffer>;
}

export const GENERADOR_PDF_CARNET = Symbol('GENERADOR_PDF_CARNET');

/** La hoja: la instrucción a 20 mm del borde, las líneas de corte desde 28 y 6 mm entre las dos. */
const Y_INSTRUCCION_MM = 20;
const Y_CORTE_MM = 28;
const SEPARACION_CORTES_MM = 6;
const ANCHO_A4_MM = 210;

const INSTRUCCION_CON_DORSO = 'Recorta por la línea punteada, pega el frente y el dorso, y plastifica.';
const INSTRUCCION_SIN_DORSO = 'Recorta por la línea punteada y plastifica.';

interface DatosDeLaHoja {
  readonly tarjeta: Tarjeta;
  readonly generadoEn: Date;
  readonly logo?: Buffer | null | undefined;
  readonly colores?: ColoresDelCarnet | undefined;
}

/** Arma la hoja en memoria. Rechaza si no se puede dibujar (el servicio responde 500 y no cambia nada). */
async function generarHoja(datos: DatosDeLaHoja): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: 'Carnet', CreationDate: datos.generadoEn } });
  const partes: Buffer[] = [];
  const terminado = new Promise<Buffer>((resolver, rechazar) => {
    doc.on('data', (parte: Buffer) => partes.push(parte));
    doc.on('end', () => resolver(Buffer.concat(partes)));
    doc.on('error', rechazar);
  });

  try {
    const recursos = abrirRecursos(doc, datos.logo, datos.colores);
    const { logo } = recursos;
    const anchoCorte = ANCHO_TARJETA_MM + 2 * MARGEN_DE_CORTE_MM;
    const anchoConjunto = logo ? 2 * anchoCorte + SEPARACION_CORTES_MM : anchoCorte;
    const xFrente = ((ANCHO_A4_MM - anchoConjunto) / 2 + MARGEN_DE_CORTE_MM) * PT_POR_MM;
    const yTarjeta = (Y_CORTE_MM + MARGEN_DE_CORTE_MM) * PT_POR_MM;

    const instruccion = logo ? INSTRUCCION_CON_DORSO : INSTRUCCION_SIN_DORSO;
    doc.font('Helvetica').fontSize(9).fillColor('#4a5d73');
    doc.text(instruccion, (doc.page.width - doc.widthOfString(instruccion)) / 2, Y_INSTRUCCION_MM * PT_POR_MM - 3.2, {
      lineBreak: false,
    });

    dibujarLineaDeCorte(doc, xFrente, yTarjeta);
    await dibujarFrente(doc, xFrente, yTarjeta, datos.tarjeta, recursos);
    if (logo) {
      const xDorso = xFrente + (anchoCorte + SEPARACION_CORTES_MM) * PT_POR_MM;
      dibujarLineaDeCorte(doc, xDorso, yTarjeta);
      dibujarDorso(doc, xDorso, yTarjeta, datos.tarjeta.carnet.academia.nombre, { ...recursos, logo });
    }
    doc.end();
  } catch (error) {
    // El documento queda sin terminar y se descarta; no se deja ninguna promesa colgada.
    terminado.catch(() => undefined);
    throw error;
  }
  return terminado;
}

/** Arma el PDF del carnet de un alumno. */
export function generarPdfCarnet(datos: DatosPdfCarnet): Promise<Buffer> {
  const { carnet, contenidoQr, generadoEn, logo, colores } = datos;
  return generarHoja({ tarjeta: { tipo: 'ALUMNO', carnet, contenidoQr }, generadoEn, logo, colores });
}

/** Arma el PDF del carnet de un entrenador: la misma hoja. */
export function generarPdfCarnetEntrenador(datos: DatosPdfCarnetEntrenador): Promise<Buffer> {
  const { carnet, contenidoQr, generadoEn, logo, colores } = datos;
  return generarHoja({ tarjeta: { tipo: 'ENTRENADOR', carnet, contenidoQr }, generadoEn, logo, colores });
}
