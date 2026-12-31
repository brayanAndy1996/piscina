import {
  type Carnet,
  type CarnetDeEntrenador,
  COLOR_POR_DEFECTO,
  type EstadoConCarnet,
  NOMBRE_NIVEL,
  OPCIONES_QR,
  resumenDeHorario,
} from '@aquagestion/contratos';
import QRCode from 'qrcode';
import { fechaCortaEnLima, horaEnLima } from '../../../comun/fechas';
import { textoParaPdf } from '../../caja/pdf/texto-pdf';
import { SIMBOLO_MYBRA_TECH } from './simbolo-mybra-tech';

/**
 * El dibujo de una cara del carnet impreso (spec 047a, criterios 17 a 24; D-44 punto 4), en una posición de la página: el frente (alumno o entrenador) y el dorso. Es el único lugar donde se dibuja la
 * tarjeta (DT-4): la usan la hoja individual y el lote. Sigue la imagen aprobada (`specs/047-carnets/carnet-aprobado.webp`); las medidas, en milímetros desde la esquina de la tarjeta, van juntas aquí.
 *
 * El dibujo es puro: recibe textos y bytes. Todo texto que sale de los datos pasa por `textoParaPdf` y se escribe con una línea por operador (acortada con «...» dentro de su lugar), de modo que nada se
 * sale de la tarjeta ni crea otra página. El QR se dibuja con `qrcode` y las mismas opciones que la web (`OPCIONES_QR`): el token solo va dentro de la imagen, nunca como texto. La letra es Helvetica
 * (DT-13): la de la pantalla dejaría sin efecto las pruebas que buscan el DNI, el nombre y el token en el texto del PDF.
 */

/** Puntos por milímetro (72 / 25,4). */
export const PT_POR_MM = 72 / 25.4;
const mm = (valor: number): number => valor * PT_POR_MM;

/** La tarjeta mide 54 × 86 mm y la línea de corte la rodea a 2 mm (58 × 90). */
export const ANCHO_TARJETA_MM = 54;
export const ALTO_TARJETA_MM = 86;
export const MARGEN_DE_CORTE_MM = 2;

const RADIO_TARJETA_MM = 3;
const ALTO_ENCABEZADO_MM = 12;
const LADO_CUADRO_MM = 7.5;
const SEPARACION_CUADRO_MM = 2.3;
/** Foto o silueta: 15 × 18 a 3 del borde. */
const FOTO = { x: 3, ancho: 15, alto: 18 } as const;
const CENTRO_DE_IDENTIDAD_ALUMNO = 23.8;
const Y_SEPARADOR = 47;
const CUADRO_QR = { lado: 29, y: 49.2, imagen: 25.2 } as const;
const LADO_CUADRO_DORSO_MM = 26;

const FUENTE = 'Helvetica';
const FUENTE_NEGRITA = 'Helvetica-Bold';

/** Los colores de la pantalla (`estilos.css`). Solo el del encabezado y el del dorso son datos del generador (criterio 24). */
const BLANCO = '#ffffff';
const NOCHE = '#0f2a43';
const PIZARRA = '#4a5d73';
const FONDO_TARJETA = '#f7fbfc';
const BORDE_SUAVE = '#dce3ec';
const LINEA_PUNTEADA = '#75869c';
const HUECO_DE_FOTO = '#e7ecf2';
const SILUETA = '#b7c3d1';
const PASTILLAS: Readonly<Record<EstadoConCarnet, { texto: string; fondo: string; letra: string }>> = {
  ALUMNO_ACTIVO: { texto: 'Activo', fondo: '#dff5e9', letra: '#146b3a' },
  ALUMNO_VENCIDO: { texto: 'Vencido', fondo: '#fff1d6', letra: '#8a4b00' },
  INACTIVO: { texto: 'Inactivo', fondo: HUECO_DE_FOTO, letra: PIZARRA },
};

const MENSAJE_SIN_QR = 'QR sin generar: pide en recepción que lo generen';

/** El color del encabezado y del dorso (047a, criterio 24): un dato aparte del carnet. */
export interface ColoresDelCarnet {
  readonly encabezado: string;
  readonly dorso: string;
}

/** El frente y el dorso van con el color de los encabezados de la academia (048, criterio 17); sin elegirlo, el de por defecto. El texto sobre él es blanco: la API solo guarda colores con los que se lee. */
export function coloresDelCarnet(colorEncabezados: string | undefined): ColoresDelCarnet {
  const color = colorEncabezados ?? COLOR_POR_DEFECTO.encabezados;
  return { encabezado: color, dorso: color };
}

export const COLORES_POR_DEFECTO: ColoresDelCarnet = coloresDelCarnet(undefined);

/** Lo que va en el frente: el carnet de la pantalla y el contenido del QR (`AQ1:` o `AQE1:` y el token), o `null` sin QR. */
export type Tarjeta =
  | { readonly tipo: 'ALUMNO'; readonly carnet: Carnet; readonly contenidoQr: string | null }
  | { readonly tipo: 'ENTRENADOR'; readonly carnet: CarnetDeEntrenador; readonly contenidoQr: string | null };

/** Una imagen abierta por pdfkit: se abre una vez por documento y se dibuja en varios sitios con un solo objeto. */
export type ImagenAbierta = { readonly width: number; readonly height: number };

/** `openImage` existe en pdfkit, pero no en sus tipos. */
interface DocumentoConImagenes {
  openImage(src: Buffer): ImagenAbierta;
}

export interface RecursosDeTarjeta {
  /** El logo de la academia, o `null` sin logo o si no se puede dibujar: entonces no hay dorso y el frente lleva el símbolo de Mybra Tech. */
  readonly logo: ImagenAbierta | null;
  readonly simbolo: ImagenAbierta | null;
  readonly colores: ColoresDelCarnet;
}

function abrirImagen(doc: PDFKit.PDFDocument, bytes: Buffer | null | undefined): ImagenAbierta | null {
  if (!bytes || bytes.length === 0) return null;
  try {
    return (doc as unknown as DocumentoConImagenes).openImage(bytes);
  } catch {
    return null;
  }
}

export function abrirRecursos(
  doc: PDFKit.PDFDocument,
  logo: Buffer | null | undefined,
  colores: ColoresDelCarnet = COLORES_POR_DEFECTO,
): RecursosDeTarjeta {
  const abierto = abrirImagen(doc, logo);
  return { logo: abierto, simbolo: abierto ? null : abrirImagen(doc, SIMBOLO_MYBRA_TECH), colores };
}

/** Dibuja una imagen ya abierta, entera y centrada en el cuadro. */
function imagenEnCuadro(
  doc: PDFKit.PDFDocument,
  imagen: ImagenAbierta,
  x: number,
  y: number,
  ancho: number,
  alto: number,
): void {
  doc.image(imagen as unknown as Buffer, x, y, { fit: [ancho, alto], align: 'center', valign: 'center' });
}

// ---------------------------------------------------------------------------------------------------------------------
// El texto
// ---------------------------------------------------------------------------------------------------------------------

interface Estilo {
  readonly fuente: string;
  readonly tamano: number;
  readonly color: string;
}

function anchoDe(doc: PDFKit.PDFDocument, texto: string, estilo: Estilo): number {
  doc.font(estilo.fuente).fontSize(estilo.tamano);
  return doc.widthOfString(texto);
}

/** Acorta con «...» lo que no cabe en el ancho (en puntos). */
function acortar(doc: PDFKit.PDFDocument, texto: string, ancho: number, estilo: Estilo): string {
  if (anchoDe(doc, texto, estilo) <= ancho) return texto;
  let corte = texto.length;
  while (corte > 0 && anchoDe(doc, `${texto.slice(0, corte).trimEnd()}...`, estilo) > ancho) corte -= 1;
  return `${texto.slice(0, corte).trimEnd()}...`;
}

/** Parte el texto por palabras en `maxLineas` líneas como mucho; la última lleva todo lo que sobra, acortado. */
function envolver(doc: PDFKit.PDFDocument, texto: string, ancho: number, maxLineas: number, estilo: Estilo): string[] {
  const palabras = texto.split(' ').filter((palabra) => palabra !== '');
  const lineas: string[] = [];
  while (palabras.length > 0 && lineas.length < maxLineas - 1) {
    let linea = palabras.shift() ?? '';
    while (palabras.length > 0 && anchoDe(doc, `${linea} ${palabras[0]}`, estilo) <= ancho) {
      linea = `${linea} ${palabras.shift()}`;
    }
    lineas.push(acortar(doc, linea, ancho, estilo));
  }
  if (palabras.length > 0) lineas.push(acortar(doc, palabras.join(' '), ancho, estilo));
  return lineas;
}

/** Una línea ya medida, con su centro vertical en `yCentro` (puntos) y su borde izquierdo en `x`. */
function escribir(doc: PDFKit.PDFDocument, texto: string, x: number, yCentro: number, estilo: Estilo): void {
  doc.font(estilo.fuente).fontSize(estilo.tamano).fillColor(estilo.color);
  // En Helvetica las mayúsculas ocupan de 0 a 0,718 del tamaño bajo el borde superior de la línea: su centro está a 0,36.
  doc.text(texto, x, yCentro - estilo.tamano * 0.36, { lineBreak: false });
}

function escribirCentrado(
  doc: PDFKit.PDFDocument,
  texto: string,
  xCentro: number,
  yCentro: number,
  estilo: Estilo,
): void {
  escribir(doc, texto, xCentro - anchoDe(doc, texto, estilo) / 2, yCentro, estilo);
}

// ---------------------------------------------------------------------------------------------------------------------
// Las piezas
// ---------------------------------------------------------------------------------------------------------------------

function caja(doc: PDFKit.PDFDocument, x: number, y: number, ancho: number, alto: number, radio: number): void {
  doc.roundedRect(x, y, ancho, alto, radio);
}

/** La línea de corte punteada, a 2 mm de la tarjeta, sin redondear. */
export function dibujarLineaDeCorte(doc: PDFKit.PDFDocument, x: number, y: number): void {
  const margen = mm(MARGEN_DE_CORTE_MM);
  doc
    .save()
    .lineWidth(0.7)
    .strokeColor(LINEA_PUNTEADA)
    .dash(2.4, { space: 1.6 })
    .rect(x - margen, y - margen, mm(ANCHO_TARJETA_MM) + 2 * margen, mm(ALTO_TARJETA_MM) + 2 * margen)
    .stroke()
    .restore();
}

function encabezado(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  titulo: string,
  academia: string,
  recursos: RecursosDeTarjeta,
): void {
  // El color del encabezado, recortado a las esquinas de la tarjeta; un cuarto de punto más afuera para que tape el borde claro.
  const fuera = 0.25;
  doc.save();
  caja(
    doc,
    x - fuera,
    y - fuera,
    mm(ANCHO_TARJETA_MM) + 2 * fuera,
    mm(ALTO_TARJETA_MM) + 2 * fuera,
    mm(RADIO_TARJETA_MM) + fuera,
  );
  doc.clip();
  doc
    .rect(x - fuera, y - fuera, mm(ANCHO_TARJETA_MM) + 2 * fuera, mm(ALTO_ENCABEZADO_MM) + fuera)
    .fill(recursos.colores.encabezado);
  doc.restore();

  const estiloTitulo: Estilo = { fuente: FUENTE_NEGRITA, tamano: 5.7, color: BLANCO };
  const estiloAcademia: Estilo = { fuente: FUENTE_NEGRITA, tamano: 8.6, color: BLANCO };
  const anchoMaximo = mm(ANCHO_TARJETA_MM - LADO_CUADRO_MM - SEPARACION_CUADRO_MM - 4);
  const lineas = envolver(doc, textoParaPdf(academia), anchoMaximo, 2, estiloAcademia);
  const anchoTexto = Math.max(
    anchoDe(doc, titulo, estiloTitulo),
    ...lineas.map((linea) => anchoDe(doc, linea, estiloAcademia)),
  );
  const anchoGrupo = mm(LADO_CUADRO_MM + SEPARACION_CUADRO_MM) + anchoTexto;
  const xGrupo = x + (mm(ANCHO_TARJETA_MM) - anchoGrupo) / 2;

  // El logo (o el símbolo de Mybra Tech) en su cuadro blanco.
  const xCuadro = xGrupo;
  const yCuadro = y + mm((ALTO_ENCABEZADO_MM - LADO_CUADRO_MM) / 2);
  caja(doc, xCuadro, yCuadro, mm(LADO_CUADRO_MM), mm(LADO_CUADRO_MM), mm(1.3));
  doc.fill(BLANCO);
  const imagen = recursos.logo ?? recursos.simbolo;
  if (imagen) {
    const relleno = mm(0.6);
    const lado = mm(LADO_CUADRO_MM) - 2 * relleno;
    try {
      imagenEnCuadro(doc, imagen, xCuadro + relleno, yCuadro + relleno, lado, lado);
    } catch {
      // Una imagen que no se puede dibujar deja el cuadro en blanco.
    }
  }

  const xCentro = xGrupo + mm(LADO_CUADRO_MM + SEPARACION_CUADRO_MM) + anchoTexto / 2;
  const centros = lineas.length > 1 ? [2.9, 5.9, 8.9] : [4.4, 7.3];
  escribirCentrado(doc, titulo, xCentro, y + mm(centros[0] ?? 0), estiloTitulo);
  lineas.forEach((linea, indice) => {
    escribirCentrado(doc, linea, xCentro, y + mm(centros[indice + 1] ?? 0), estiloAcademia);
  });
}

/** La foto en su recuadro redondeado, llenándolo sin deformarse; sin foto, la silueta gris con «Foto pendiente» (D-24, D-44 punto 9). */
function foto(doc: PDFKit.PDFDocument, data: string | null, x: number, y: number): void {
  const ancho = mm(FOTO.ancho);
  const alto = mm(FOTO.alto);
  let dibujada = false;
  doc.save();
  caja(doc, x, y, ancho, alto, mm(1.3));
  doc.clip();
  doc.rect(x, y, ancho, alto).fill(HUECO_DE_FOTO);
  if (data !== null) {
    try {
      const bytes = Buffer.from(data.slice(data.indexOf(',') + 1), 'base64');
      doc.image(bytes, x, y, { cover: [ancho, alto], align: 'center', valign: 'center' });
      dibujada = true;
    } catch {
      // Una imagen que no se puede dibujar se muestra como «Foto pendiente».
    }
  }
  if (!dibujada) {
    doc.circle(x + ancho / 2, y + alto * 0.39, ancho * 0.23).fill(SILUETA);
    doc.ellipse(x + ancho / 2, y + alto, ancho * 0.39, alto * 0.34).fill(SILUETA);
  }
  doc.restore();
  doc.save().lineWidth(0.5).strokeColor(BORDE_SUAVE);
  caja(doc, x, y, ancho, alto, mm(1.3));
  doc.stroke().restore();
  if (!dibujada) {
    escribirCentrado(doc, 'Foto pendiente', x + ancho / 2, y + alto - mm(2.4), {
      fuente: FUENTE_NEGRITA,
      tamano: 5.2,
      color: PIZARRA,
    });
  }
}

/** La última línea de la identidad: «Nivel …» con su pastilla (alumno) o «Entrenador». */
interface Detalle {
  readonly texto: string;
  readonly pastilla?: { texto: string; fondo: string; letra: string };
}

interface Identidad {
  readonly foto: string | null;
  readonly nombres: string;
  readonly apellidos: string;
  readonly dni: string;
  readonly detalle: Detalle;
  /** El centro vertical de la foto y del texto, en mm desde el borde de la tarjeta. */
  readonly centro: number;
}

/** El nombre en una línea si cabe; si no, los nombres y los apellidos aparte, con tres líneas como mucho. */
function lineasDelNombre(
  doc: PDFKit.PDFDocument,
  nombres: string,
  apellidos: string,
  ancho: number,
  estilo: Estilo,
): string[] {
  const entero = `${nombres} ${apellidos}`;
  if (anchoDe(doc, entero, estilo) <= ancho) return [entero];
  const deApellidos = envolver(doc, apellidos, ancho, 2, estilo);
  return [...envolver(doc, nombres, ancho, 3 - deApellidos.length, estilo), ...deApellidos];
}

function identidad(doc: PDFKit.PDFDocument, x: number, y: number, datos: Identidad): void {
  foto(doc, datos.foto, x + mm(FOTO.x), y + mm(datos.centro - FOTO.alto / 2));

  const xTexto = x + mm(20.5);
  const ancho = mm(ANCHO_TARJETA_MM - 20.5 - 1.5);
  const estiloNombre: Estilo = { fuente: FUENTE_NEGRITA, tamano: 9, color: NOCHE };
  const estiloGris: Estilo = { fuente: FUENTE, tamano: 7, color: PIZARRA };
  const estiloDni: Estilo = { fuente: FUENTE_NEGRITA, tamano: 7.8, color: NOCHE };
  const nombre = lineasDelNombre(doc, textoParaPdf(datos.nombres), textoParaPdf(datos.apellidos), ancho, estiloNombre);

  const { pastilla } = datos.detalle;
  const estiloPastilla: Estilo = { fuente: FUENTE_NEGRITA, tamano: 5.5, color: pastilla?.letra ?? NOCHE };
  const anchoDetalle = anchoDe(doc, datos.detalle.texto, estiloGris);
  const anchoPastilla = pastilla ? anchoDe(doc, pastilla.texto, estiloPastilla) + mm(3.4) : 0;
  // La pastilla baja a su propia línea si no cabe junto al texto.
  const pastillaAparte = pastilla !== undefined && anchoDetalle + mm(1.3) + anchoPastilla > ancho;

  const paso = 3.7;
  const lineas = nombre.length + 2 + (pastillaAparte ? 1 : 0);
  let centro = y + mm(datos.centro - (lineas * paso) / 2 + paso / 2);
  for (const linea of nombre) {
    escribir(doc, linea, xTexto, centro, estiloNombre);
    centro += mm(paso);
  }
  escribir(doc, 'DNI', xTexto, centro, estiloGris);
  const xDni = xTexto + anchoDe(doc, 'DNI ', estiloGris);
  escribir(doc, acortar(doc, textoParaPdf(datos.dni), xTexto + ancho - xDni, estiloDni), xDni, centro, estiloDni);
  centro += mm(paso);
  escribir(doc, datos.detalle.texto, xTexto, centro, estiloGris);
  if (pastilla) {
    let xPastilla = xTexto + anchoDetalle + mm(1.3);
    if (pastillaAparte) {
      xPastilla = xTexto;
      centro += mm(paso);
    }
    caja(doc, xPastilla, centro - mm(1.4), anchoPastilla, mm(2.8), mm(1.4));
    doc.fill(pastilla.fondo);
    escribirCentrado(doc, pastilla.texto, xPastilla + anchoPastilla / 2, centro, estiloPastilla);
  }
}

/** «Plan», «Horario» y «Vigencia» en dos columnas (solo el alumno). El horario puede ocupar dos líneas. */
function datosDeLaMatricula(doc: PDFKit.PDFDocument, x: number, y: number, matricula: Carnet['matricula']): void {
  const xEtiqueta = x + mm(3);
  const xValor = x + mm(14);
  const ancho = mm(ANCHO_TARJETA_MM - 14 - 2.5);
  const etiqueta: Estilo = { fuente: FUENTE_NEGRITA, tamano: 6.2, color: PIZARRA };
  const valor: Estilo = { fuente: FUENTE, tamano: 6.3, color: NOCHE };

  if (!matricula) {
    escribirCentrado(doc, 'Sin matrícula registrada.', x + mm(ANCHO_TARJETA_MM / 2), y + mm(40.1), {
      fuente: FUENTE,
      tamano: 6.5,
      color: PIZARRA,
    });
    return;
  }

  const horario = envolver(doc, textoParaPdf(resumenDeHorario(matricula.clases)), ancho, 2, valor);
  const fechaCorta = (fecha: string): string => fecha.split('-').reverse().join('/');
  // Con el horario en dos líneas, el bloque empieza un poco más arriba para no tocar el separador.
  const yPlan = horario.length > 1 ? 35.9 : 36.8;
  const yHorario = yPlan + 3.2;
  const yVigencia = yHorario + 3.3 + (horario.length - 1) * 2.5;

  const fila = (nombre: string, lineas: readonly string[], centro: number): void => {
    escribir(doc, nombre, xEtiqueta, y + mm(centro), etiqueta);
    lineas.forEach((linea, indice) => escribir(doc, linea, xValor, y + mm(centro + indice * 2.5), valor));
  };
  fila('Plan', [acortar(doc, textoParaPdf(matricula.plan), ancho, valor)], yPlan);
  fila('Horario', horario, yHorario);
  fila('Vigencia', [`Del ${fechaCorta(matricula.desde)} al ${fechaCorta(matricula.hasta)}`], yVigencia);
}

/** El QR en un cuadro blanco con borde y sus dos textos; sin QR, el aviso dentro del cuadro. */
async function seccionDelQr(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  contenido: string | null,
  generadoEn: string | null,
): Promise<void> {
  const centroX = x + mm(ANCHO_TARJETA_MM / 2);
  const lado = mm(CUADRO_QR.lado);
  const xCuadro = centroX - lado / 2;
  const yCuadro = y + mm(CUADRO_QR.y);
  doc.save().lineWidth(0.5).strokeColor(BORDE_SUAVE).fillColor(BLANCO);
  caja(doc, xCuadro, yCuadro, lado, lado, mm(1.6));
  doc.fillAndStroke().restore();

  if (contenido === null) {
    const estilo: Estilo = { fuente: FUENTE_NEGRITA, tamano: 6.5, color: PIZARRA };
    const lineas = envolver(doc, MENSAJE_SIN_QR, lado - mm(4), 4, estilo);
    const inicio = yCuadro + lado / 2 - mm(((lineas.length - 1) * 3) / 2);
    lineas.forEach((linea, indice) => escribirCentrado(doc, linea, centroX, inicio + mm(indice * 3), estilo));
    return;
  }

  // Un número entero de píxeles por módulo: los bordes salen nítidos al imprimir.
  const imagen = await QRCode.toBuffer(contenido, { ...OPCIONES_QR, type: 'png', scale: 10 });
  const ladoImagen = mm(CUADRO_QR.imagen);
  doc.image(imagen, centroX - ladoImagen / 2, yCuadro + (lado - ladoImagen) / 2, {
    width: ladoImagen,
    height: ladoImagen,
  });

  const gris: Estilo = { fuente: FUENTE, tamano: 5.6, color: PIZARRA };
  escribirCentrado(doc, 'Muestra este QR en la entrada de la piscina.', centroX, y + mm(80.9), gris);
  if (generadoEn !== null) {
    const instante = new Date(generadoEn);
    const texto = `QR generado el ${fechaCortaEnLima(instante)} ${horaEnLima(instante)}`;
    escribirCentrado(doc, texto, centroX, y + mm(83.2), { ...gris, tamano: 5.3 });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Las dos caras
// ---------------------------------------------------------------------------------------------------------------------

/** El frente de la tarjeta con su esquina superior izquierda en (`x`, `y`), en puntos. */
export async function dibujarFrente(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  tarjeta: Tarjeta,
  recursos: RecursosDeTarjeta,
): Promise<void> {
  doc.save().lineWidth(0.5).strokeColor(BORDE_SUAVE).fillColor(FONDO_TARJETA);
  caja(doc, x, y, mm(ANCHO_TARJETA_MM), mm(ALTO_TARJETA_MM), mm(RADIO_TARJETA_MM));
  doc.fillAndStroke().restore();

  const titulo = tarjeta.tipo === 'ALUMNO' ? 'CARNET DE ALUMNO' : 'CARNET DE ENTRENADOR';
  encabezado(doc, x, y, titulo, tarjeta.carnet.academia.nombre, recursos);

  if (tarjeta.tipo === 'ALUMNO') {
    const { alumno } = tarjeta.carnet;
    identidad(doc, x, y, {
      foto: tarjeta.carnet.foto,
      nombres: alumno.nombres,
      apellidos: alumno.apellidos,
      dni: alumno.dni,
      detalle: { texto: `Nivel ${NOMBRE_NIVEL[alumno.nivel]}`, pastilla: PASTILLAS[alumno.estado] },
      centro: CENTRO_DE_IDENTIDAD_ALUMNO,
    });
    datosDeLaMatricula(doc, x, y, tarjeta.carnet.matricula);
  } else {
    const { entrenador } = tarjeta.carnet;
    identidad(doc, x, y, {
      foto: tarjeta.carnet.foto,
      nombres: entrenador.nombres,
      apellidos: entrenador.apellidos,
      dni: entrenador.dni,
      detalle: { texto: 'Entrenador' },
      // Sin plan ni horario, la identidad queda centrada entre el encabezado y el separador.
      centro: (ALTO_ENCABEZADO_MM + Y_SEPARADOR) / 2,
    });
  }

  doc
    .save()
    .lineWidth(1)
    .strokeColor(LINEA_PUNTEADA)
    .dash(2.6, { space: 1.7 })
    .moveTo(x + mm(3), y + mm(Y_SEPARADOR))
    .lineTo(x + mm(ANCHO_TARJETA_MM - 3), y + mm(Y_SEPARADOR))
    .stroke()
    .restore();

  await seccionDelQr(doc, x, y, tarjeta.contenidoQr, tarjeta.carnet.qr?.generadoEn ?? null);
}

/** El dorso: toda la cara del color del encabezado, el logo en un cuadro blanco y debajo el nombre de la academia. Igual para todos y sin datos de nadie. */
export function dibujarDorso(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  academia: string,
  recursos: RecursosDeTarjeta & { readonly logo: ImagenAbierta },
): void {
  caja(doc, x, y, mm(ANCHO_TARJETA_MM), mm(ALTO_TARJETA_MM), mm(RADIO_TARJETA_MM));
  doc.fill(recursos.colores.dorso);

  const centroX = x + mm(ANCHO_TARJETA_MM / 2);
  const lado = mm(LADO_CUADRO_DORSO_MM);
  const yCuadro = y + mm(ALTO_TARJETA_MM / 2 - 3.4) - lado / 2;
  caja(doc, centroX - lado / 2, yCuadro, lado, lado, mm(3.2));
  doc.fill(BLANCO);
  const relleno = mm(2.5);
  try {
    imagenEnCuadro(
      doc,
      recursos.logo,
      centroX - lado / 2 + relleno,
      yCuadro + relleno,
      lado - 2 * relleno,
      lado - 2 * relleno,
    );
  } catch {
    // Una imagen que no se puede dibujar deja el cuadro en blanco.
  }

  const estilo: Estilo = { fuente: FUENTE_NEGRITA, tamano: 8.5, color: BLANCO };
  const lineas = envolver(doc, textoParaPdf(academia), mm(ANCHO_TARJETA_MM - 8), 2, estilo);
  lineas.forEach((linea, indice) =>
    escribirCentrado(doc, linea, centroX, yCuadro + lado + mm(5 + indice * 3.6), estilo),
  );
}
