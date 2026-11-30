import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { medirJpeg, recodificarImagen, reducirJpeg } from './recodificar-imagen';

// Spec 014, criterio 9 y DT-13: la miniatura sale de la foto ya recodificada, sin agrandar y sin metadatos.

const jpegDe = (ancho: number, alto: number) =>
  sharp({ create: { width: ancho, height: alto, channels: 3, background: '#336699' } })
    .jpeg()
    .toBuffer();

describe('reducirJpeg y medirJpeg', () => {
  it('3000 × 2000 → foto de 1600 × 1067 y miniatura de 400 × 267', async () => {
    const foto = await recodificarImagen(await jpegDe(3000, 2000), 'image/jpeg', 1600);
    expect(await medirJpeg(foto)).toEqual({ ancho: 1600, alto: 1067 });

    const miniatura = await reducirJpeg(foto, 400);

    expect(await medirJpeg(miniatura)).toEqual({ ancho: 400, alto: 267 });
    const metadatos = await sharp(miniatura).metadata();
    expect(metadatos.format).toBe('jpeg');
    expect(metadatos.exif).toBeUndefined();
    expect(metadatos.icc).toBeUndefined();
  });

  it('300 × 200 no se agranda', async () => {
    const miniatura = await reducirJpeg(await jpegDe(300, 200), 400);
    expect(await medirJpeg(miniatura)).toEqual({ ancho: 300, alto: 200 });
  });

  it('un cuerpo que no es una imagen es un error interno (no un 400 de la persona)', async () => {
    await expect(reducirJpeg(Buffer.from('no es una imagen'), 400)).rejects.toThrow();
    await expect(medirJpeg(Buffer.from('no es una imagen'))).rejects.toThrow();
  });
});
