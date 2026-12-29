// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import QRCode from 'qrcode';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AppQr,
  crearAppQr,
  type EscenarioQr,
  leerFilaQr,
  prepararEscenarioQr,
  subirQr,
} from '../../utilidades/escenario-qr-yape';
import { leerArchivoDeClave } from '../../utilidades/inscripciones-005b';

// Criterio 6.3 (crítico): un QR generado con `qrcode`, subido en PNG y en JPEG de calidad 90, a 600 px y a 3000 px, sale con lado mayor `min(original, 1600)`, y el centro de cada módulo, muestreado con `sharp`, tiene el color de la matriz de `QRCode.create` (oscuro por debajo de 128, claro por
// encima). Un PNG con transparencia sale con el fondo blanco.

// Un contenido largo, con la forma de un QR de pago, para que la matriz sea densa.
const CONTENIDO =
  '00020101021126580014pe.yape.prueba0136b7f3c2a1-9d4e-4c5b-8a21-5e6f7a8b9c0d5204599953036045802PE5919ACADEMIA DE PRUEBA6004LIMA6304ABCD';
const MARGEN = 4;
const CORRECCION = 'H';

/** Los módulos cuyo centro no tiene el color de la matriz (vacío: el QR se lee bien). */
async function modulosMalLeidos(png: Buffer): Promise<string[]> {
  const { modules } = QRCode.create(CONTENIDO, { errorCorrectionLevel: CORRECCION });
  const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
  const celdas = modules.size + MARGEN * 2;
  const centro = (indice: number, largo: number) => Math.floor(((indice + 0.5) * largo) / celdas);
  const malos: string[] = [];
  for (let fila = 0; fila < celdas; fila++) {
    for (let columna = 0; columna < celdas; columna++) {
      const f = fila - MARGEN;
      const c = columna - MARGEN;
      const oscuro = f >= 0 && c >= 0 && f < modules.size && c < modules.size && modules.get(f, c) !== 0;
      const valor = data[(centro(fila, info.height) * info.width + centro(columna, info.width)) * info.channels] ?? -1;
      if (oscuro ? valor >= 128 : valor <= 128) malos.push(`${fila},${columna}: ${valor}`);
    }
  }
  return malos;
}

const qrPng = (ancho: number, claro = '#ffffff'): Promise<Buffer> =>
  QRCode.toBuffer(CONTENIDO, {
    width: ancho,
    margin: MARGEN,
    errorCorrectionLevel: CORRECCION,
    color: { dark: '#000000ff', light: claro },
  });

describe('criterio 6.3: el QR guardado se puede leer', () => {
  let ctx: AppQr;
  let esc: EscenarioQr;

  beforeAll(async () => {
    ctx = await crearAppQr();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioQr(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function subirYLeer(cuerpo: Buffer, tipo: 'image/jpeg' | 'image/png'): Promise<Buffer> {
    const respuesta = await subirQr(ctx, esc.cookies.admin, cuerpo, { tipo, plazoMs: 25_000 });
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return leerArchivoDeClave(ctx.raiz, (await leerFilaQr(esc.e.A.id))?.clave as string);
  }

  it.each([
    ['PNG', 600],
    ['PNG', 3000],
    ['JPEG de calidad 90', 600],
    ['JPEG de calidad 90', 3000],
  ] as const)('criterio 6.3: un QR en %s de %i px sale legible módulo por módulo', async (formato, ancho) => {
    const png = await qrPng(ancho);
    const subido = formato === 'PNG' ? png : await sharp(png).jpeg({ quality: 90 }).toBuffer();
    // Controles de la propia prueba: el tamaño pedido y la lectura del original.
    expect((await sharp(subido).metadata()).width).toBe(ancho);
    expect(await modulosMalLeidos(subido)).toEqual([]);

    const guardado = await subirYLeer(subido, formato === 'PNG' ? 'image/png' : 'image/jpeg');

    const medidas = await sharp(guardado).metadata();
    expect(Math.max(medidas.width ?? 0, medidas.height ?? 0)).toBe(Math.min(ancho, 1600));
    expect(await modulosMalLeidos(guardado)).toEqual([]);
  });

  it('criterio 6.3: un QR con el fondo transparente sale con el fondo blanco y se lee', async () => {
    const subido = await qrPng(600, '#00000000');
    expect((await sharp(subido).metadata()).hasAlpha, 'control: lo subido tiene transparencia').toBe(true);

    const guardado = await subirYLeer(subido, 'image/png');

    const esquina = await sharp(guardado).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer();
    expect([...esquina.subarray(0, 3)]).toEqual([255, 255, 255]);
    expect(await modulosMalLeidos(guardado)).toEqual([]);
  });
});
