// Pruebas de las imágenes de prueba de la carga (spec 026, criterio 39 y DR-8): los tamaños de los tres perfiles, que sean deterministas, que pesen
// menos de 5 MB y que la API las acepte (`recodificarImagen`, la función que usan la foto, el comprobante y la multimedia).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import { FOTO_PIXELES_MAXIMOS } from '@aquagestion/contratos';
import { recodificarImagen } from '../src/comun/http/recodificar-imagen';
import {
  escribirImagenes,
  generarImagen,
  PERFILES_DE_IMAGEN,
  pixelesCrudos,
  TAMANO_MAXIMO_BYTES,
  type PerfilDeImagen,
} from './imagenes';

const carpetas: string[] = [];
afterAll(() => {
  for (const carpeta of carpetas) fs.rmSync(carpeta, { recursive: true, force: true });
});

function perfil(nombre: string): PerfilDeImagen {
  const encontrado = PERFILES_DE_IMAGEN.find((p) => p.nombre === nombre);
  if (!encontrado) throw new Error(`Falta el perfil ${nombre}`);
  return encontrado;
}

describe('perfiles de imagen (DR-8)', () => {
  it('son tres: foto de celular de 12 MP, peor caso de casi 40 MP y captura de Yape de 1080 x 2400', () => {
    expect(PERFILES_DE_IMAGEN.map((p) => p.nombre)).toEqual(['foto-celular', 'foto-peor-caso', 'captura-yape']);
    expect(perfil('foto-celular')).toMatchObject({ ancho: 4000, alto: 3000, tipo: 'image/jpeg' });
    expect(perfil('foto-peor-caso')).toMatchObject({ ancho: 7900, alto: 5000, tipo: 'image/jpeg' });
    expect(perfil('captura-yape')).toMatchObject({ ancho: 1080, alto: 2400, tipo: 'image/png' });
  });

  it('el peor caso queda dentro de los 40 MP y de los 8000 píxeles de lado que acepta la API', () => {
    const p = perfil('foto-peor-caso');
    expect(p.ancho * p.alto).toBeLessThanOrEqual(FOTO_PIXELES_MAXIMOS);
    expect(p.ancho * p.alto).toBeGreaterThan(39_000_000);
    expect(Math.max(p.ancho, p.alto)).toBeLessThanOrEqual(8000);
  });
});

describe('imágenes generadas', () => {
  it('los píxeles crudos son deterministas: la misma semilla da los mismos bytes y otra semilla, otros', () => {
    const chica: PerfilDeImagen = { ...perfil('foto-celular'), ancho: 120, alto: 100 };
    expect(pixelesCrudos(chica, 7).equals(pixelesCrudos(chica, 7))).toBe(true);
    expect(pixelesCrudos(chica, 7).equals(pixelesCrudos(chica, 8))).toBe(false);
  });

  it('la captura de Yape pesa de 0,5 a 2 MB, es PNG, y la API la acepta', { timeout: 60_000 }, async () => {
    const buffer = await generarImagen(perfil('captura-yape'));
    expect(buffer.length).toBeGreaterThan(0.5 * 1024 * 1024);
    expect(buffer.length).toBeLessThan(2 * 1024 * 1024);
    const meta = await sharp(buffer).metadata();
    expect(meta).toMatchObject({ format: 'png', width: 1080, height: 2400 });
    const guardada = await recodificarImagen(buffer, 'image/png', 2000);
    expect(guardada.length).toBeGreaterThan(0);
    // Determinista también al codificar.
    expect((await generarImagen(perfil('captura-yape'))).equals(buffer)).toBe(true);
  });

  it('la foto de celular pesa de 2,5 a 5 MB, es JPEG de 12 MP, y la API la acepta', { timeout: 60_000 }, async () => {
    const buffer = await generarImagen(perfil('foto-celular'));
    expect(buffer.length).toBeGreaterThan(2.5 * 1024 * 1024);
    expect(buffer.length).toBeLessThan(TAMANO_MAXIMO_BYTES);
    const meta = await sharp(buffer).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', width: 4000, height: 3000 });
    expect((await recodificarImagen(buffer, 'image/jpeg', 800)).length).toBeGreaterThan(0);
  });

  it('el peor caso de casi 40 MP pesa menos de 5 MB y la API lo acepta', { timeout: 120_000 }, async () => {
    const buffer = await generarImagen(perfil('foto-peor-caso'));
    expect(buffer.length).toBeLessThan(TAMANO_MAXIMO_BYTES);
    expect(buffer.length).toBeGreaterThan(2 * 1024 * 1024);
    const meta = await sharp(buffer).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', width: 7900, height: 5000 });
    expect((await recodificarImagen(buffer, 'image/jpeg', 2000)).length).toBeGreaterThan(0);
  });
});

describe('escribirImagenes', () => {
  it('escribe las tres imágenes con su índice y las reutiliza la segunda vez', { timeout: 120_000 }, async () => {
    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'aqua-imagenes-'));
    carpetas.push(carpeta);
    const mensajes: string[] = [];
    const primera = await escribirImagenes({ carpeta, registrar: (t) => mensajes.push(t) });
    expect(primera.imagenes.map((i) => i.archivo)).toEqual([
      'foto-celular.jpg',
      'foto-peor-caso.jpg',
      'captura-yape.png',
    ]);
    for (const imagen of primera.imagenes) {
      const ruta = path.join(carpeta, imagen.archivo);
      expect(fs.statSync(ruta).size).toBe(imagen.bytes);
      expect(imagen.bytes).toBeLessThan(TAMANO_MAXIMO_BYTES);
    }
    expect(fs.existsSync(path.join(carpeta, 'imagenes.json'))).toBe(true);
    const antes = fs.statSync(path.join(carpeta, 'foto-celular.jpg')).mtimeMs;
    const segunda = await escribirImagenes({ carpeta, registrar: (t) => mensajes.push(t) });
    expect(segunda.imagenes).toEqual(primera.imagenes);
    expect(fs.statSync(path.join(carpeta, 'foto-celular.jpg')).mtimeMs).toBe(antes);
  });
});
