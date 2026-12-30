import { randomBytes } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { type Carnet, type CarnetDeEntrenador, contenidoQr, contenidoQrEntrenador } from '@aquagestion/contratos';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { generarPdfCarnet, generarPdfCarnetEntrenador } from './carnet-pdf';

// Spec 047a, criterios 17 a 24 (pruebas obligatorias, no protegidas, del dibujo) y 008a, criterios 11 y 12: la hoja A4 con el frente y el dorso de 54 × 86 mm, sus líneas de corte, lo que lleva cada
// cara, el QR de al menos 25 mm, los textos que no caben y el color como dato. El dibujo se comprueba leyendo las operaciones del PDF, sin comparar imágenes.

const token = randomBytes(32).toString('base64url');
const GENERADO_EN = new Date('2026-11-25T15:00:00.000Z');
const MM = 72 / 25.4;
const ALTO_A4 = 841.89;

const carnet = (cambios: Partial<Carnet> = {}): Carnet => ({
  academia: { nombre: 'Academia de Prueba' },
  alumno: {
    id: '5f9b3c1e-6d3a-4a52-9d57-0c1a3b2e4f10',
    nombres: 'Valeria',
    apellidos: 'Mendoza Salas',
    dni: '47811902',
    nivel: 'BASICO',
    estado: 'ALUMNO_ACTIVO',
  },
  foto: null,
  matricula: {
    plan: 'Plan 3 por semana',
    clases: [
      { diaSemana: 2, horaInicio: '18:00', horaFin: '19:00' },
      { diaSemana: 4, horaInicio: '18:00', horaFin: '19:00' },
    ],
    desde: '2026-11-01',
    hasta: '2026-11-30',
    vigenteHoy: true,
  },
  qr: { contenido: contenidoQr(token), generadoEn: '2026-11-11T15:00:00.000Z' },
  ...cambios,
});

const carnetDelEntrenador = (cambios: Partial<CarnetDeEntrenador> = {}): CarnetDeEntrenador => ({
  academia: { nombre: 'Academia de Prueba' },
  entrenador: { id: '5f9b3c1e-6d3a-4a52-9d57-0c1a3b2e4f11', nombres: 'Mario', apellidos: 'Quispe', dni: '40112233' },
  foto: null,
  qr: { contenido: contenidoQrEntrenador(token), generadoEn: '2026-11-11T15:00:00.000Z' },
  ...cambios,
});

const datos = (cambios: Partial<Carnet> = {}, contenido: string | null = contenidoQr(token)) => ({
  carnet: carnet(cambios),
  contenidoQr: contenido,
  generadoEn: GENERADO_EN,
});

const logoPng = (ancho: number, alto: number): Promise<Buffer> =>
  sharp({ create: { width: ancho, height: alto, channels: 3, background: { r: 10, g: 80, b: 200 } } })
    .png()
    .toBuffer();

/** Los flujos del PDF descomprimidos (los que no se pueden descomprimir, tal cual), como texto latin1. */
function flujos(pdf: Buffer): string {
  const texto = pdf.toString('latin1');
  const partes: string[] = [];
  let desde = 0;
  for (;;) {
    const marca = texto.indexOf('stream', desde);
    if (marca === -1) break;
    desde = marca + 6;
    if (texto.startsWith('end', marca - 3)) continue;
    let inicio = marca + 6;
    if (texto.startsWith('\r\n', inicio)) inicio += 2;
    else if (texto.startsWith('\n', inicio)) inicio += 1;
    const fin = texto.indexOf('endstream', inicio);
    if (fin === -1) break;
    desde = fin + 9;
    try {
      partes.push(inflateSync(pdf.subarray(inicio, fin)).toString('latin1'));
    } catch {
      partes.push(pdf.subarray(inicio, fin).toString('latin1'));
    }
  }
  return partes.join('\n');
}

interface Escrito {
  readonly texto: string;
  readonly x: number;
  /** La línea base, desde el borde superior de la hoja. */
  readonly y: number;
  readonly tamano: number;
  readonly fuente: string;
}

/** Cada operador de texto del PDF con su posición, su tamaño y su fuente. */
function escritos(pdf: Buffer): Escrito[] {
  const crudo = pdf.toString('latin1');
  const fuentes = new Map<string, string>();
  for (const [, nombre, objeto] of crudo.matchAll(/\/(F\d+) (\d+) 0 R/g)) {
    const base = new RegExp(`\\n${objeto} 0 obj\\n[\\s\\S]*?/BaseFont /([A-Za-z-]+)`).exec(crudo)?.[1];
    if (nombre && base) fuentes.set(nombre, base);
  }
  const patron = /BT\s+1 0 0 1 ([\d.]+) ([\d.]+) Tm\s+\/(F\d+) ([\d.]+) Tf\s+\[([^\]]*)\]\s*TJ/g;
  return [...flujos(pdf).matchAll(patron)].map((coincidencia) => ({
    x: Number(coincidencia[1]),
    y: ALTO_A4 - Number(coincidencia[2]),
    fuente: fuentes.get(coincidencia[3] ?? '') ?? 'Helvetica',
    tamano: Number(coincidencia[4]),
    texto: [...(coincidencia[5] ?? '').matchAll(/<([0-9a-fA-F]*)>/g)]
      .map((parte) => Buffer.from(parte[1] ?? '', 'hex').toString('latin1'))
      .join(''),
  }));
}

const texto = (pdf: Buffer): string =>
  escritos(pdf)
    .map((escrito) => escrito.texto)
    .join('\n');

function anchoDeEscrito(escrito: Escrito): number {
  const doc = new PDFDocument();
  doc.font(escrito.fuente).fontSize(escrito.tamano);
  return doc.widthOfString(escrito.texto);
}

/** Los rectángulos (`re`) del PDF, en puntos desde la esquina superior izquierda de la hoja. */
const rectangulos = (pdf: Buffer): { x: number; y: number; ancho: number; alto: number }[] =>
  [...flujos(pdf).matchAll(/([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re\b/g)].map((m) => ({
    x: Number(m[1]),
    y: Number(m[2]),
    ancho: Number(m[3]),
    alto: Number(m[4]),
  }));

/** Las líneas de corte: los rectángulos de 58 × 90 mm. */
const cortes = (pdf: Buffer) =>
  rectangulos(pdf).filter((r) => Math.abs(r.ancho - 58 * MM) < 1 && Math.abs(r.alto - 90 * MM) < 1);

/** Los tamaños (en mm) a los que se dibuja cada imagen. */
const imagenesDibujadas = (pdf: Buffer): { ancho: number; alto: number }[] =>
  [...flujos(pdf).matchAll(/([\d.]+) 0 0 -([\d.]+) [\d.]+ [\d.]+ cm\s+\/I\d+ Do/g)].map((m) => ({
    ancho: Number(m[1]) / MM,
    alto: Number(m[2]) / MM,
  }));

const paginas = (pdf: Buffer): number => (pdf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
const imagenes = (pdf: Buffer): number => (pdf.toString('latin1').match(/\/Subtype\s*\/Image/g) ?? []).length;

describe('la hoja (criterio 17)', () => {
  it('es una sola página A4 con la instrucción a 20 mm, sin «Datos al» y sin el token como texto', async () => {
    const pdf = await generarPdfCarnet(datos());

    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.toString('latin1').trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pdf.toString('latin1')).toMatch(/\/MediaBox \[0 0 595\.28 841\.89\]/);
    expect(paginas(pdf)).toBe(1);
    const todo = `${pdf.toString('latin1')}\n${flujos(pdf)}`;
    expect(todo).not.toContain(token);
    expect(todo).not.toContain('AQ1:');
    expect(texto(pdf)).not.toContain('Datos al');
    const [instruccion] = escritos(pdf);
    expect(instruccion?.y).toBeGreaterThan(18 * MM);
    expect(instruccion?.y).toBeLessThan(23 * MM);
  });

  it('con logo: frente y dorso centrados como conjunto, con líneas de corte de 58 × 90 mm a 28 mm y 6 mm entre ellas', async () => {
    const pdf = await generarPdfCarnet({ ...datos(), logo: await logoPng(200, 200) });
    const [frente, dorso] = cortes(pdf);

    expect(cortes(pdf)).toHaveLength(2);
    expect((frente?.x ?? 0) / MM).toBeCloseTo(44, 0);
    expect((frente?.y ?? 0) / MM).toBeCloseTo(28, 0);
    expect(((dorso?.x ?? 0) - (frente?.x ?? 0)) / MM - 58).toBeCloseTo(6, 0);
    expect((595.28 - ((dorso?.x ?? 0) + (dorso?.ancho ?? 0))) / MM).toBeCloseTo(44, 0);
    expect(texto(pdf)).toContain('Recorta por la línea punteada, pega el frente y el dorso, y plastifica.');
  });

  it('sin logo: solo el frente, centrado, sin «pega el frente y el dorso»', async () => {
    const pdf = await generarPdfCarnet(datos());

    expect(cortes(pdf)).toHaveLength(1);
    expect((cortes(pdf)[0]?.x ?? 0) / MM).toBeCloseTo(76, 0);
    expect(texto(pdf)).toContain('Recorta por la línea punteada y plastifica.');
    expect(texto(pdf)).not.toContain('dorso');
  });

  it('los metadatos son solo el título: sin nombres, DNI ni token', async () => {
    const pdf = (await generarPdfCarnet(datos())).toString('latin1');
    const referencia = /\/Title (\d+) 0 R/.exec(pdf)?.[1];

    expect(referencia).toBeDefined();
    expect(pdf).toMatch(new RegExp(`\\n${referencia} 0 obj\\n\\(Carnet\\)\\nendobj`));
    expect(pdf).not.toMatch(/\/Author|\/Subject|\/Keywords/);
  });
});

describe('el frente del alumno (criterio 18)', () => {
  it('lleva el título, la academia, el nombre, el DNI, el nivel, el estado, el plan, el horario, la vigencia sin «vigente hoy» y los textos del QR', async () => {
    const escrito = texto(await generarPdfCarnet(datos()));

    for (const esperado of [
      'CARNET DE ALUMNO',
      'Academia de Prueba',
      'Valeria',
      'Mendoza Salas',
      '47811902',
      'Nivel Básico',
      'Activo',
      'Plan 3 por semana',
      'Mar y Jue · 18:00 a 19:00',
      'Del 01/11/2026 al 30/11/2026',
      'Muestra este QR en la entrada de la piscina.',
      'QR generado el 11/11/2026 10:00',
      'Foto pendiente',
    ]) {
      expect(escrito).toContain(esperado);
    }
    expect(escrito).not.toContain('vigente');
  });

  it.each([
    ['ALUMNO_VENCIDO', 'Vencido'],
    ['INACTIVO', 'Inactivo'],
  ] as const)('el estado %s sale como «%s»', async (estado, palabra) => {
    const pdf = await generarPdfCarnet(datos({ alumno: { ...carnet().alumno, estado } }));

    expect(texto(pdf)).toContain(palabra);
  });

  it('sin matrícula dice «Sin matrícula registrada.»', async () => {
    const pdf = await generarPdfCarnet(datos({ matricula: null }));

    expect(texto(pdf)).toContain('Sin matrícula registrada.');
    expect(texto(pdf)).not.toContain('Vigencia');
  });

  it('con foto la dibuja llenando el recuadro y sin «Foto pendiente»; con una que no se puede dibujar, «Foto pendiente»', async () => {
    const foto = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#aa3311' } })
      .jpeg()
      .toBuffer();
    const con = await generarPdfCarnet(datos({ foto: `data:image/jpeg;base64,${foto.toString('base64')}` }));
    const rota = await generarPdfCarnet(datos({ foto: 'data:image/jpeg;base64,AAAA' }));

    expect(texto(con)).not.toContain('Foto pendiente');
    // Cubre el recuadro de 15 × 18 mm (de 4:3, la altura manda y el ancho se recorta).
    expect(imagenesDibujadas(con).some((i) => Math.abs(i.alto - 18) < 0.2 && i.ancho > 23)).toBe(true);
    expect(texto(rota)).toContain('Foto pendiente');
  });
});

describe('el frente del entrenador (criterio 19)', () => {
  it('lleva su título, nombre, DNI, «Entrenador», academia y QR, sin nivel, estado, plan, horario ni vigencia', async () => {
    const pdf = await generarPdfCarnetEntrenador({
      carnet: carnetDelEntrenador(),
      contenidoQr: contenidoQrEntrenador(token),
      generadoEn: GENERADO_EN,
    });
    const escrito = texto(pdf);

    for (const esperado of ['CARNET DE ENTRENADOR', 'Academia de Prueba', 'Mario Quispe', '40112233', 'Entrenador']) {
      expect(escrito).toContain(esperado);
    }
    for (const ajeno of ['Nivel', 'Activo', 'Plan', 'Horario', 'Vigencia', 'Sin matrícula']) {
      expect(escrito).not.toContain(ajeno);
    }
    expect(`${pdf.toString('latin1')}\n${flujos(pdf)}`).not.toContain('AQE1:');
    expect(paginas(pdf)).toBe(1);
  });
});

describe('el dorso, el logo y el símbolo (criterios 20, 23 y 24)', () => {
  it('con logo, el nombre de la academia sale en las dos caras y el logo, una sola vez en el archivo', async () => {
    const sin = await generarPdfCarnet(datos());
    const con = await generarPdfCarnet({ ...datos(), logo: await logoPng(300, 100) });

    expect(
      texto(con)
        .split('\n')
        .filter((linea) => linea === 'Academia de Prueba'),
    ).toHaveLength(2);
    // Sin logo: el símbolo de Mybra Tech (con su máscara) y el QR; con logo, el logo (opaco) y el QR.
    expect(imagenes(sin)).toBe(4);
    expect(imagenes(con)).toBe(3);
    // El logo se dibuja en las dos caras (dentro de su cuadro) y el QR, una vez.
    expect(imagenesDibujadas(con)).toHaveLength(3);
  });

  it.each([
    [200, 200],
    [300, 100],
    [40, 500],
  ])('un logo de %i × %i va entero y sin deformarse', async (ancho, alto) => {
    const pdf = await generarPdfCarnet({ ...datos(), logo: await logoPng(ancho, alto) });
    const delLogo = imagenesDibujadas(pdf).filter((i) => Math.abs(i.ancho - 25.2) > 0.2);

    expect(delLogo).toHaveLength(2);
    for (const dibujo of delLogo) expect(dibujo.ancho / dibujo.alto).toBeCloseTo(ancho / alto, 1);
  });

  it('con bytes que no son una imagen (o vacíos) sale como sin logo, sin romper el documento', async () => {
    for (const logo of [Buffer.from('esto no es un png'), Buffer.alloc(0), null]) {
      const pdf = await generarPdfCarnet({ ...datos(), logo });
      expect(cortes(pdf)).toHaveLength(1);
      expect(imagenes(pdf)).toBe(4);
    }
  });

  it('el color del encabezado y del dorso es un dato; por omisión, el de la pantalla', async () => {
    const logo = await logoPng(100, 100);
    /** Los colores de relleno del PDF como `rrggbb`. */
    const rellenos = (pdf: string): string[] =>
      [...pdf.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) scn/g)].map((m) =>
        [m[1], m[2], m[3]]
          .map((canal) =>
            Math.round(Number(canal) * 255)
              .toString(16)
              .padStart(2, '0'),
          )
          .join(''),
      );
    const porOmision = flujos(await generarPdfCarnet({ ...datos(), logo }));
    const otro = flujos(
      await generarPdfCarnet({ ...datos(), logo, colores: { encabezado: '#80000a', dorso: '#80000a' } }),
    );

    expect(rellenos(porOmision).filter((c) => c === '0b7a7e').length).toBeGreaterThanOrEqual(2);
    expect(rellenos(otro).filter((c) => c === '80000a').length).toBeGreaterThanOrEqual(2);
    expect(rellenos(otro)).not.toContain('0b7a7e');
  });
});

describe('el QR (criterio 21)', () => {
  it('mide al menos 25 × 25 mm con su margen', async () => {
    const pdf = await generarPdfCarnet(datos());

    expect(imagenesDibujadas(pdf).some((i) => i.ancho >= 25 && i.alto >= 25)).toBe(true);
  });

  it('sin QR no dibuja su imagen y escribe el aviso', async () => {
    const pdf = await generarPdfCarnet({ ...datos({ qr: null }, null), logo: await logoPng(100, 100) });

    expect(imagenes(pdf)).toBe(1);
    expect(texto(pdf).replace(/\n/g, ' ')).toContain('QR sin generar: pide en recepción que lo generen');
    expect(texto(pdf)).not.toContain('QR generado');
  });
});

describe('textos que no caben (criterio 22)', () => {
  const largo = 'María Fernanda del Rosario Villanueva Echeverría de la Cruz Huamán Quispe Mamani';
  const dias = ([1, 2, 3, 4, 5] as const).map((diaSemana) => ({
    diaSemana,
    horaInicio: `${String(diaSemana + 6).padStart(2, '0')}:00`,
    horaFin: `${String(diaSemana + 7).padStart(2, '0')}:00`,
  }));

  it('un nombre de 80 caracteres, un plan y una academia largos y un horario de cinco días se acortan dentro de la tarjeta, en una sola página', async () => {
    const pdf = await generarPdfCarnet({
      ...datos({
        academia: { nombre: 'Academia de Natación Los Delfines del Pacífico Sur de Lima Metropolitana '.repeat(3) },
        alumno: { ...carnet().alumno, nombres: largo, apellidos: largo, nivel: 'INTERMEDIO', estado: 'INACTIVO' },
        matricula: {
          plan: 'Plan intensivo de cinco veces por semana con preparación para competencias '.repeat(2),
          clases: dias,
          desde: '2026-11-01',
          hasta: '2026-11-30',
          vigenteHoy: false,
        },
      }),
      logo: await logoPng(100, 100),
    });

    expect(paginas(pdf)).toBe(1);
    expect(texto(pdf)).toContain('...');
    const [frente, dorso] = cortes(pdf);
    for (const escrito of escritos(pdf).slice(1)) {
      const carta = escrito.x < (dorso?.x ?? 0) ? frente : dorso;
      const izquierda = (carta?.x ?? 0) + 2 * MM;
      expect(escrito.x, escrito.texto).toBeGreaterThanOrEqual(izquierda);
      expect(escrito.x + anchoDeEscrito(escrito), escrito.texto).toBeLessThanOrEqual(izquierda + 54 * MM);
      expect(escrito.y, escrito.texto).toBeLessThanOrEqual((carta?.y ?? 0) + 88 * MM);
      // Las letras de la tarjeta, de 5 a 9 puntos.
      expect(escrito.tamano, escrito.texto).toBeGreaterThanOrEqual(5);
      expect(escrito.tamano, escrito.texto).toBeLessThanOrEqual(9);
    }
    // Nada llega al QR (que empieza a 49,2 mm de la tarjeta).
    const antesDelQr = escritos(pdf)
      .slice(1)
      .filter((escrito) => escrito.x < (dorso?.x ?? 0))
      .map((escrito) => (escrito.y - (frente?.y ?? 0)) / MM - 2);
    expect(antesDelQr.filter((y) => y > 47 && y < 79)).toEqual([]);
  });

  it('con emojis y comillas curvas tampoco se rompe', async () => {
    const raro = 'María ❤️ “José” '.repeat(30);
    const pdf = await generarPdfCarnet(
      datos({ alumno: { ...carnet().alumno, nombres: raro, apellidos: raro }, academia: { nombre: raro } }),
    );

    expect(paginas(pdf)).toBe(1);
    expect(texto(pdf)).toContain('...');
  });
});
