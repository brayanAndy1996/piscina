// spec: 047-carnets (pruebas protegidas)
import { inflateSync } from 'node:zlib';
import { OPCIONES_QR } from '@aquagestion/contratos';
import QRCode from 'qrcode';

/**
 * Lee dónde cae cada cosa en un PDF de `pdfkit` (criterios 34, 38, 39 y 40): por cada página, en su orden, los textos, las imágenes y los trazos
 * punteados, en milímetros desde la esquina superior izquierda de la hoja. Sigue las matrices (`cm`, `Tm`) de los flujos de contenido; no depende de
 * cómo se dibuje cada pieza.
 */

const PT_POR_MM = 72 / 25.4;

export interface Texto {
  texto: string;
  x: number;
  y: number;
}

export interface Imagen {
  /** El objeto del PDF. */
  objeto: string;
  /** El centro y el tamaño con que se dibuja, en milímetros. */
  x: number;
  y: number;
  ancho: number;
  alto: number;
}

export interface Trazo {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Pagina {
  ancho: number;
  alto: number;
  textos: Texto[];
  imagenes: Imagen[];
  punteados: Trazo[];
}

export interface Objeto {
  diccionario: string;
  flujo: Buffer | null;
}

export function objetosDelPdf(pdf: Buffer): Map<string, Objeto> {
  const texto = pdf.toString('latin1');
  const objetos = new Map<string, Objeto>();
  const patron = /(?:^|[\r\n])(\d+) 0 obj\b/g;
  for (let m = patron.exec(texto); m !== null; m = patron.exec(texto)) {
    const inicio = m.index + m[0].length;
    const fin = texto.indexOf('endobj', inicio);
    const marca = texto.indexOf('stream', inicio);
    if (marca === -1 || marca > fin) {
      objetos.set(m[1] as string, { diccionario: texto.slice(inicio, fin), flujo: null });
      continue;
    }
    let desde = marca + 'stream'.length;
    if (texto.startsWith('\r\n', desde)) desde += 2;
    else if (texto.startsWith('\n', desde)) desde += 1;
    let hasta = texto.indexOf('endstream', desde);
    const diccionario = texto.slice(inicio, marca);
    const largo = /\/Length\s+(\d+)(?!\s+0\s+R)/.exec(diccionario)?.[1];
    if (largo !== undefined && desde + Number(largo) <= hasta + 2) hasta = desde + Number(largo);
    objetos.set(m[1] as string, { diccionario, flujo: pdf.subarray(desde, hasta) });
    patron.lastIndex = hasta;
  }
  return objetos;
}

const contenidoDe = (objeto: Objeto): Buffer => {
  const flujo = objeto.flujo ?? Buffer.alloc(0);
  return /\/FlateDecode/.test(objeto.diccionario) ? inflateSync(flujo) : flujo;
};

type Matriz = [number, number, number, number, number, number];
const IDENTIDAD: Matriz = [1, 0, 0, 1, 0, 0];
const multiplicar = (a: Matriz, b: Matriz): Matriz => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
];
const aplicar = (m: Matriz, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

type Ficha = number | { nombre: string } | { cadena: string } | { lista: Ficha[] } | { operador: string };

const winAnsi = new TextDecoder('windows-1252');

function fichas(contenido: string): Ficha[] {
  const raiz: Ficha[] = [];
  const pila: Ficha[][] = [raiz];
  const meter = (ficha: Ficha) => pila[pila.length - 1]?.push(ficha);
  const patron =
    /\s+|%[^\r\n]*|<<|>>|<([0-9a-fA-F\s]*)>|\(((?:\\[\s\S]|[^\\()])*)\)|\[|\]|\/([^\s<>[\]()/%]*)|([+-]?(?:\d+\.?\d*|\.\d+))(?![^\s<>[\]()/%])|([^\s<>[\]()/%]+)/g;
  for (let m = patron.exec(contenido); m !== null; m = patron.exec(contenido)) {
    if (m[1] !== undefined) {
      const hex = m[1].replace(/\s+/g, '');
      meter({ cadena: winAnsi.decode(Buffer.from(hex.length % 2 ? `${hex}0` : hex, 'hex')) });
    } else if (m[2] !== undefined) {
      meter({ cadena: m[2].replace(/\\([()\\])/g, '$1') });
    } else if (m[0] === '[') {
      const lista: Ficha[] = [];
      meter({ lista });
      pila.push(lista);
    } else if (m[0] === ']') {
      pila.pop();
    } else if (m[3] !== undefined) meter({ nombre: m[3] });
    else if (m[4] !== undefined) meter(Number(m[4]));
    else if (m[5] !== undefined) meter({ operador: m[5] });
  }
  return raiz;
}

function leerPagina(contenido: string, xobjetos: Map<string, string>, anchoPt: number, altoPt: number): Pagina {
  const pagina: Pagina = {
    ancho: anchoPt / PT_POR_MM,
    alto: altoPt / PT_POR_MM,
    textos: [],
    imagenes: [],
    punteados: [],
  };
  const enMm = ([x, y]: [number, number]): [number, number] => [x / PT_POR_MM, (altoPt - y) / PT_POR_MM];

  let ctm: Matriz = IDENTIDAD;
  let punteado = false;
  const estados: { ctm: Matriz; punteado: boolean }[] = [];
  let matrizDeTexto: Matriz = IDENTIDAD;
  let trayecto: Trazo[] = [];
  let actual: [number, number] = [0, 0];
  let comienzo: [number, number] = [0, 0];
  let operandos: Ficha[] = [];
  const numeros = (n: number): number[] => operandos.slice(-n).map((f) => (typeof f === 'number' ? f : 0));
  const punto = (x: number, y: number): [number, number] => enMm(aplicar(ctm, x, y));
  const linea = (a: [number, number], b: [number, number]) => trayecto.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
  const escribir = (texto: string) => {
    const [x, y] = enMm(aplicar(multiplicar(matrizDeTexto, ctm), 0, 0));
    pagina.textos.push({ texto, x, y });
  };

  for (const ficha of fichas(contenido)) {
    if (typeof ficha === 'number' || !('operador' in ficha)) {
      operandos.push(ficha);
      continue;
    }
    switch (ficha.operador) {
      case 'q':
        estados.push({ ctm, punteado });
        break;
      case 'Q':
        ({ ctm, punteado } = estados.pop() ?? { ctm: IDENTIDAD, punteado: false });
        break;
      case 'cm':
        ctm = multiplicar(numeros(6) as Matriz, ctm);
        break;
      case 'd': {
        const patron = operandos.at(-2);
        punteado = typeof patron === 'object' && 'lista' in patron && patron.lista.length > 0;
        break;
      }
      case 'm': {
        const [x = 0, y = 0] = numeros(2);
        actual = comienzo = punto(x, y);
        break;
      }
      case 'l': {
        const [x = 0, y = 0] = numeros(2);
        const destino = punto(x, y);
        linea(actual, destino);
        actual = destino;
        break;
      }
      case 'c':
      case 'v':
      case 'y': {
        const [x = 0, y = 0] = numeros(2);
        actual = punto(x, y);
        break;
      }
      case 'h':
        linea(actual, comienzo);
        actual = comienzo;
        break;
      case 're': {
        const [x = 0, y = 0, w = 0, h = 0] = numeros(4);
        const [a, b, c, d] = [punto(x, y), punto(x + w, y), punto(x + w, y + h), punto(x, y + h)];
        linea(a, b);
        linea(b, c);
        linea(c, d);
        linea(d, a);
        break;
      }
      case 'S':
      case 's':
      case 'B':
      case 'B*':
      case 'b':
      case 'b*':
        if (punteado) pagina.punteados.push(...trayecto);
        trayecto = [];
        break;
      case 'f':
      case 'F':
      case 'f*':
      case 'n':
        trayecto = [];
        break;
      case 'BT':
        matrizDeTexto = IDENTIDAD;
        break;
      case 'Tm':
        matrizDeTexto = numeros(6) as Matriz;
        break;
      case 'Td':
      case 'TD': {
        const [x = 0, y = 0] = numeros(2);
        matrizDeTexto = multiplicar([1, 0, 0, 1, x, y], matrizDeTexto);
        break;
      }
      case 'Tj': {
        const cadena = operandos.at(-1);
        if (typeof cadena === 'object' && 'cadena' in cadena) escribir(cadena.cadena);
        break;
      }
      case 'TJ': {
        const arreglo = operandos.at(-1);
        if (typeof arreglo === 'object' && 'lista' in arreglo) {
          escribir(arreglo.lista.map((f) => (typeof f === 'object' && 'cadena' in f ? f.cadena : '')).join(''));
        }
        break;
      }
      case 'Do': {
        const nombre = operandos.at(-1);
        const objeto = typeof nombre === 'object' && 'nombre' in nombre ? xobjetos.get(nombre.nombre) : undefined;
        if (objeto !== undefined) {
          const esquinas = [punto(0, 0), punto(1, 0), punto(1, 1), punto(0, 1)];
          const xs = esquinas.map(([x]) => x);
          const ys = esquinas.map(([, y]) => y);
          const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
          pagina.imagenes.push({
            objeto,
            x: (minX + maxX) / 2,
            y: (minY + maxY) / 2,
            ancho: maxX - minX,
            alto: maxY - minY,
          });
        }
        break;
      }
      default:
        break;
    }
    operandos = [];
  }
  return pagina;
}

export interface PdfLeido {
  paginas: Pagina[];
  objetos: Map<string, Objeto>;
}

export function leerGeometria(pdf: Buffer): PdfLeido {
  const objetos = objetosDelPdf(pdf);
  const arbol = [...objetos.values()].find((o) => /\/Type\s*\/Pages\b/.test(o.diccionario));
  const hijos = /\/Kids\s*\[([^\]]*)\]/.exec(arbol?.diccionario ?? '')?.[1] ?? '';
  const referencias = [...hijos.matchAll(/(\d+)\s+0\s+R/g)].map((m) => m[1] as string);
  const paginas = referencias.map((id) => {
    const diccionario = objetos.get(id)?.diccionario ?? '';
    const caja = /\/MediaBox\s*\[\s*[\d.]+\s+[\d.]+\s+([\d.]+)\s+([\d.]+)/.exec(diccionario);
    const recursosRef = /\/Resources\s+(\d+)\s+0\s+R/.exec(diccionario)?.[1];
    const recursos = recursosRef ? (objetos.get(recursosRef)?.diccionario ?? '') : diccionario;
    const xobjetosRef = /\/XObject\s+(\d+)\s+0\s+R/.exec(recursos)?.[1];
    const xobjetosTexto = xobjetosRef ? (objetos.get(xobjetosRef)?.diccionario ?? '') : recursos;
    const xobjetos = new Map(
      [...xobjetosTexto.matchAll(/\/(I\w*)\s+(\d+)\s+0\s+R/g)].map((m) => [m[1] as string, m[2] as string]),
    );
    const contenidos = /\/Contents\s*(\[[^\]]*\]|\d+\s+0\s+R)/.exec(diccionario)?.[1] ?? '';
    const contenido = [...contenidos.matchAll(/(\d+)\s+0\s+R/g)]
      .map((m) => contenidoDe(objetos.get(m[1] as string) as Objeto).toString('latin1'))
      .join('\n');
    return leerPagina(contenido, xobjetos, Number(caja?.[1]), Number(caja?.[2]));
  });
  return { paginas, objetos };
}

/** Los bytes de una imagen JPEG del PDF (la foto), o `null` si la imagen no es JPEG. */
export function jpegDeImagen(objetos: Map<string, Objeto>, imagen: Imagen): Buffer | null {
  const objeto = objetos.get(imagen.objeto);
  return objeto?.flujo && /\/DCTDecode/.test(objeto.diccionario) ? objeto.flujo : null;
}

/** El primer canal de cada píxel de una imagen sin comprimir con JPEG, o `null` si no se puede leer así. */
function pixeles(
  objetos: Map<string, Objeto>,
  id: string,
): { ancho: number; alto: number; pixel: (x: number, y: number) => number } | null {
  const objeto = objetos.get(id);
  if (!objeto?.flujo) return null;
  const { diccionario } = objeto;
  const numero = (nombre: string, en = diccionario) => Number(new RegExp(`/${nombre}\\s+(\\d+)`).exec(en)?.[1]);
  const ancho = numero('Width');
  const alto = numero('Height');
  const bits = numero('BitsPerComponent');
  const canales = /\/DeviceRGB/.test(diccionario) ? 3 : /\/DeviceGray/.test(diccionario) ? 1 : 0;
  if (canales === 0 || /\/DCTDecode|\/Indexed/.test(diccionario) || (bits !== 8 && bits !== 1)) return null;
  const referencia = /\/DecodeParms\s+(\d+)\s+0\s+R/.exec(diccionario)?.[1];
  const parametros = referencia ? (objetos.get(referencia)?.diccionario ?? '') : diccionario;
  let datos = contenidoDe(objeto);
  const porFila = Math.ceil((ancho * canales * bits) / 8);
  if (numero('Predictor', parametros) >= 10) {
    // Filtros de PNG: un byte de filtro por fila.
    const salto = Math.max(1, (canales * bits) / 8);
    const claro = Buffer.alloc(porFila * alto);
    for (let y = 0; y < alto; y++) {
      const filtro = datos[y * (porFila + 1)] as number;
      for (let x = 0; x < porFila; x++) {
        const a = x >= salto ? (claro[y * porFila + x - salto] as number) : 0;
        const b = y > 0 ? (claro[(y - 1) * porFila + x] as number) : 0;
        const c = x >= salto && y > 0 ? (claro[(y - 1) * porFila + x - salto] as number) : 0;
        const p = a + b - c;
        const paeth =
          Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
            ? a
            : Math.abs(p - b) <= Math.abs(p - c)
              ? b
              : c;
        const suma = [0, a, b, (a + b) >> 1, paeth][filtro] as number;
        claro[y * porFila + x] = ((datos[y * (porFila + 1) + 1 + x] as number) + suma) & 0xff;
      }
    }
    datos = claro;
  }
  const pixel = (x: number, y: number): number => {
    if (bits === 8) return datos[y * porFila + x * canales] as number;
    return ((datos[y * porFila + (x >> 3)] as number) >> (7 - (x & 7))) & 1 ? 255 : 0;
  };
  return { ancho, alto, pixel };
}

/** `true` si esa imagen es el QR de `contenido` con `OPCIONES_QR`, negro sobre blanco. */
export function esElQr(objetos: Map<string, Objeto>, imagen: Imagen, contenido: string): boolean {
  const leida = pixeles(objetos, imagen.objeto);
  if (!leida) return false;
  const { ancho, alto, pixel } = leida;
  const { modules } = QRCode.create(contenido, { errorCorrectionLevel: OPCIONES_QR.errorCorrectionLevel });
  const margen = OPCIONES_QR.margin;
  const lado = modules.size + 2 * margen;
  if (ancho !== alto || ancho < lado) return false;
  const centro = (i: number) => Math.floor(((i + 0.5) * ancho) / lado);
  for (let fila = 0; fila < lado; fila++) {
    for (let columna = 0; columna < lado; columna++) {
      const dentro = [fila - margen, columna - margen].every((i) => i >= 0 && i < modules.size);
      const oscuro = dentro && modules.data[(fila - margen) * modules.size + (columna - margen)] === 1;
      if (pixel(centro(columna), centro(fila)) < 128 !== oscuro) return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------------------------------------------------
// La rejilla del lote (criterio 39; plan «Hojas»): 3 × 3 rectángulos de corte de 58 × 90 mm, pegados y centrados en A4
// ---------------------------------------------------------------------------------------------------------------------

export const CORTE = { ancho: 58, alto: 90 } as const;
export const ORIGEN = { x: (210 - 3 * CORTE.ancho) / 2, y: (297 - 3 * CORTE.alto) / 2 } as const;

export interface Celda {
  fila: number;
  columna: number;
}

export function celdaDe({ x, y }: { x: number; y: number }): Celda | null {
  const columna = Math.floor((x - ORIGEN.x) / CORTE.ancho);
  const fila = Math.floor((y - ORIGEN.y) / CORTE.alto);
  return columna >= 0 && columna <= 2 && fila >= 0 && fila <= 2 ? { fila, columna } : null;
}

export const nombreDeCelda = ({ fila, columna }: Celda): string => `${fila},${columna}`;

const enLaCelda = (cosa: { x: number; y: number }, celda: Celda): boolean => {
  const suya = celdaDe(cosa);
  return suya !== null && suya.fila === celda.fila && suya.columna === celda.columna;
};

export const textoDeCelda = (pagina: Pagina, celda: Celda): string =>
  pagina.textos
    .filter((t) => enLaCelda(t, celda))
    .map((t) => t.texto)
    .join(' ');

export const imagenesDeCelda = (pagina: Pagina, celda: Celda): Imagen[] =>
  pagina.imagenes.filter((i) => enLaCelda(i, celda));

export const textoDePagina = (pagina: Pagina): string =>
  pagina.textos
    .map((t) => t.texto)
    .join(' ')
    .replace(/\s+/g, ' ');

/** `true` si los trazos punteados cubren el segmento (vertical u horizontal), con 0,5 mm de tolerancia. */
function cubierto(punteados: readonly Trazo[], vertical: boolean, fijo: number, desde: number, hasta: number): boolean {
  const tramos = punteados
    .filter((t) =>
      vertical
        ? Math.abs(t.x1 - fijo) < 0.5 && Math.abs(t.x2 - fijo) < 0.5
        : Math.abs(t.y1 - fijo) < 0.5 && Math.abs(t.y2 - fijo) < 0.5,
    )
    .map((t) => (vertical ? [t.y1, t.y2] : [t.x1, t.x2]).sort((a, b) => a - b) as [number, number])
    .sort((a, b) => a[0] - b[0]);
  let cursor = desde + 0.5;
  for (const [a, b] of tramos) {
    if (a <= cursor + 0.5 && b > cursor) cursor = b;
  }
  return cursor >= hasta - 0.5;
}

/** Los lados de la celda que no tienen línea de corte punteada (debe ser `[]`). */
export function ladosSinCorte(pagina: Pagina, { fila, columna }: Celda): string[] {
  const izquierda = ORIGEN.x + columna * CORTE.ancho;
  const arriba = ORIGEN.y + fila * CORTE.alto;
  const derecha = izquierda + CORTE.ancho;
  const abajo = arriba + CORTE.alto;
  const lados: [string, boolean][] = [
    ['izquierdo', cubierto(pagina.punteados, true, izquierda, arriba, abajo)],
    ['derecho', cubierto(pagina.punteados, true, derecha, arriba, abajo)],
    ['superior', cubierto(pagina.punteados, false, arriba, izquierda, derecha)],
    ['inferior', cubierto(pagina.punteados, false, abajo, izquierda, derecha)],
  ];
  return lados.filter(([, hay]) => !hay).map(([lado]) => `${nombreDeCelda({ fila, columna })} ${lado}`);
}
