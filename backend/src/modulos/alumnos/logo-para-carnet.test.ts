import type { PinoLogger } from 'nestjs-pino';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import type { AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { leerLogoParaCarnet } from './logo-para-carnet';

const logoDePrueba = () =>
  sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 0.5 } } })
    .png()
    .toBuffer();

function leer(bytes: Buffer): Promise<Buffer | null> {
  const almacen = { leer: () => Promise.resolve(bytes) } as unknown as AlmacenArchivos;
  const registro = { warn: vi.fn() } as unknown as PinoLogger;
  return leerLogoParaCarnet(almacen, registro, 'academia', 'clave');
}

describe('leerLogoParaCarnet', () => {
  it('entrega un PNG correcto sin tocar sus bytes', async () => {
    const png = await logoDePrueba();
    expect((await leer(png))?.equals(png)).toBe(true);
  });

  it('un trozo con una longitud imposible es «sin logo»: `pdfkit` se quedaría en un bucle sin fin', async () => {
    const png = await logoDePrueba();
    const iend = png.length - 12;
    const trozo = Buffer.alloc(12);
    trozo.writeUInt32BE(0xfffffff4, 0);
    trozo.write('zzZz', 4, 'latin1');
    expect(await leer(Buffer.concat([png.subarray(0, iend), trozo, png.subarray(iend)]))).toBeNull();
  });

  it('un JPEG guardado como logo es «sin logo»', async () => {
    const jpeg = await sharp(await logoDePrueba())
      .jpeg()
      .toBuffer();
    expect(await leer(jpeg)).toBeNull();
  });
});
