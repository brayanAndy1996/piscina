// Las imágenes de prueba de la carga (spec 026, criterio 39 y DR-8). Se generan con `sharp`, de forma determinista (la misma semilla da los mismos
// bytes con la misma versión de `sharp`) y en una carpeta que git ignora (`resultados-carga/imagenes/`): no se versionan. Son tres:
//  - `foto-celular.jpg`: una foto de celular de 4000 × 3000 (12 MP) en JPEG de unos 3,5 MB;
//  - `foto-peor-caso.jpg`: el peor caso de 7900 × 5000 (39,5 MP, casi el tope de 40 MP de la API) en JPEG de menos de 5 MB;
//  - `captura-yape.png`: una captura de pantalla de 1080 × 2400 en PNG de alrededor de 1 MB.
// Todas pesan menos de 5 MB y la API las acepta (`recodificarImagen`). El contenido es ruido con semilla sobre un degradado: no hay ninguna
// persona ni dato real en ellas.
// Uso: tsx backend/carga/imagenes.ts [--carpeta ruta] [--semilla N] [--forzar]
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { mulberry32 } from './generador';

export const SEMILLA_DE_IMAGENES = 2026;
export const TAMANO_MAXIMO_BYTES = 5 * 1024 * 1024;

export type NombreDeImagen = 'foto-celular' | 'foto-peor-caso' | 'captura-yape';

export interface PerfilDeImagen {
  readonly nombre: NombreDeImagen;
  readonly archivo: string;
  readonly tipo: 'image/jpeg' | 'image/png';
  readonly ancho: number;
  readonly alto: number;
  /** La amplitud del ruido (0 a 255) que fija el peso del archivo. */
  readonly ruido: number;
  /** La calidad del JPEG (ignorada en PNG). */
  readonly calidad: number;
  /** Cuántos megapíxeles dice el perfil (para el informe y las pruebas). */
  readonly megapixeles: number;
}

/** Los tres perfiles de DR-8. */
export const PERFILES_DE_IMAGEN: readonly PerfilDeImagen[] = [
  {
    nombre: 'foto-celular',
    archivo: 'foto-celular.jpg',
    tipo: 'image/jpeg',
    ancho: 4000,
    alto: 3000,
    ruido: 40,
    calidad: 85,
    megapixeles: 12,
  },
  {
    nombre: 'foto-peor-caso',
    archivo: 'foto-peor-caso.jpg',
    tipo: 'image/jpeg',
    ancho: 7900,
    alto: 5000,
    ruido: 30,
    calidad: 70,
    megapixeles: 39.5,
  },
  {
    nombre: 'captura-yape',
    archivo: 'captura-yape.png',
    tipo: 'image/png',
    ancho: 1080,
    alto: 2400,
    ruido: 1,
    calidad: 100,
    megapixeles: 2.6,
  },
];

export interface ImagenGenerada {
  readonly nombre: NombreDeImagen;
  readonly archivo: string;
  readonly tipo: 'image/jpeg' | 'image/png';
  readonly ancho: number;
  readonly alto: number;
  readonly bytes: number;
}

/** El píxel crudo (RGB) de una imagen del perfil, fila por fila: un degradado suave con bloques y ruido con semilla. Puro y determinista. */
export function pixelesCrudos(perfil: PerfilDeImagen, semilla: number): Buffer {
  const { ancho, alto, ruido } = perfil;
  const rng = mulberry32(semilla ^ (ancho * 31 + alto));
  const datos = Buffer.allocUnsafe(ancho * alto * 3);
  const esCaptura = perfil.tipo === 'image/png';
  let posicion = 0;
  for (let y = 0; y < alto; y += 1) {
    const base = Math.floor((y / alto) * 90);
    for (let x = 0; x < ancho; x += 1) {
      const gx = Math.floor((x / ancho) * 90);
      // Las capturas son zonas planas (barras y botones) con ruido leve; las fotos, un degradado con ruido más fuerte.
      const bloque = esCaptura
        ? (Math.floor(y / 120) % 2 === 0 ? 40 : 0) + (Math.floor(x / 270) % 2 === 0 ? 20 : 0)
        : 0;
      const n = Math.floor((rng() - 0.5) * ruido);
      datos[posicion] = Math.max(0, Math.min(255, 70 + gx + bloque + n));
      datos[posicion + 1] = Math.max(0, Math.min(255, 60 + base + bloque + n));
      datos[posicion + 2] = Math.max(0, Math.min(255, 110 + ((gx + base) >> 1) + bloque + n));
      posicion += 3;
    }
  }
  return datos;
}

/** Codifica una imagen del perfil. */
export async function generarImagen(perfil: PerfilDeImagen, semilla = SEMILLA_DE_IMAGENES): Promise<Buffer> {
  const crudo = pixelesCrudos(perfil, semilla);
  const imagen = sharp(crudo, { raw: { width: perfil.ancho, height: perfil.alto, channels: 3 } });
  if (perfil.tipo === 'image/png') return imagen.png({ compressionLevel: 6 }).toBuffer();
  return imagen.jpeg({ quality: perfil.calidad, mozjpeg: false, chromaSubsampling: '4:2:0' }).toBuffer();
}

export interface ResultadoDeImagenes {
  readonly carpeta: string;
  readonly imagenes: readonly ImagenGenerada[];
}

/** Escribe las tres imágenes y `imagenes.json` en `carpeta`. Si ya están y no se pide `forzar`, las reutiliza. */
export async function escribirImagenes(opciones: {
  readonly carpeta: string;
  readonly semilla?: number;
  readonly forzar?: boolean;
  readonly registrar?: (texto: string) => void;
}): Promise<ResultadoDeImagenes> {
  const registrar = opciones.registrar ?? ((texto: string) => console.log(texto));
  const semilla = opciones.semilla ?? SEMILLA_DE_IMAGENES;
  fs.mkdirSync(opciones.carpeta, { recursive: true });
  const indice = path.join(opciones.carpeta, 'imagenes.json');
  if (!opciones.forzar && fs.existsSync(indice)) {
    try {
      const anterior = JSON.parse(fs.readFileSync(indice, 'utf8')) as { semilla: number; imagenes: ImagenGenerada[] };
      const completas =
        anterior.semilla === semilla &&
        PERFILES_DE_IMAGEN.every((perfil) => {
          const dato = anterior.imagenes.find((i) => i.nombre === perfil.nombre);
          return dato !== undefined && fs.existsSync(path.join(opciones.carpeta, perfil.archivo));
        });
      if (completas) return { carpeta: opciones.carpeta, imagenes: anterior.imagenes };
    } catch {
      // Un índice roto se regenera.
    }
  }
  const imagenes: ImagenGenerada[] = [];
  for (const perfil of PERFILES_DE_IMAGEN) {
    const inicio = performance.now();
    const buffer = await generarImagen(perfil, semilla);
    if (buffer.length >= TAMANO_MAXIMO_BYTES) {
      throw new Error(`La imagen ${perfil.nombre} pesa ${buffer.length} bytes y el tope de la API es de 5 MB.`);
    }
    fs.writeFileSync(path.join(opciones.carpeta, perfil.archivo), buffer);
    imagenes.push({
      nombre: perfil.nombre,
      archivo: perfil.archivo,
      tipo: perfil.tipo,
      ancho: perfil.ancho,
      alto: perfil.alto,
      bytes: buffer.length,
    });
    registrar(
      `  ${perfil.nombre}: ${perfil.ancho}x${perfil.alto}, ${(buffer.length / 1024 / 1024).toFixed(2)} MB (${((performance.now() - inicio) / 1000).toFixed(1)} s)`,
    );
  }
  fs.writeFileSync(indice, JSON.stringify({ version: 1, semilla, imagenes }, null, 1));
  return { carpeta: opciones.carpeta, imagenes };
}

export async function principal(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    options: { carpeta: { type: 'string' }, semilla: { type: 'string' }, forzar: { type: 'boolean', default: false } },
    strict: true,
  });
  try {
    const carpeta = path.resolve(values.carpeta ?? path.join('resultados-carga', 'imagenes'));
    await escribirImagenes({
      carpeta,
      forzar: values.forzar,
      ...(values.semilla === undefined ? {} : { semilla: Number(values.semilla) }),
    });
    return 0;
  } catch (error) {
    console.error(
      'No se pudieron generar las imágenes de prueba:',
      error instanceof Error ? error.message : String(error),
    );
    return 1;
  }
}

if (require.main === module) {
  principal(process.argv.slice(2)).then(
    (codigo) => {
      process.exitCode = codigo;
    },
    (error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    },
  );
}
