import { vi } from 'vitest';

/**
 * Las pruebas del logo (spec 022a): jsdom no carga imágenes, así que `Image` se reemplaza por una que solo anota la dirección pedida y deja
 * que la prueba decida si cargó o falló. Se llama en la prueba que lo necesita; `pruebas-preparacion.ts` quita el reemplazo al terminar.
 */
export class ImagenSimulada {
  static todas: ImagenSimulada[] = [];
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  src = '';
  constructor() {
    ImagenSimulada.todas.push(this);
  }
}

export function simularImagenes() {
  ImagenSimulada.todas = [];
  vi.stubGlobal('Image', ImagenSimulada);
  return {
    /** Todas las direcciones pedidas con un objeto `Image`, en orden. */
    pedidas: () => ImagenSimulada.todas.map((imagen) => imagen.src),
    /** La última pedida (con esa dirección, si se indica). */
    ultima: (direccion?: string) =>
      [...ImagenSimulada.todas].reverse().find((imagen) => direccion === undefined || imagen.src === direccion),
    /** Todas las pedidas con esa dirección cargan (la cabecera y la sección piden la misma imagen). Se llama dentro de `act`. */
    cargar: (direccion: string) => {
      for (const imagen of ImagenSimulada.todas) if (imagen.src === direccion) imagen.onload?.();
    },
    /** Todas las pedidas con esa dirección fallan (404, 403, 429 o red). Se llama dentro de `act`. */
    fallar: (direccion: string) => {
      for (const imagen of ImagenSimulada.todas) if (imagen.src === direccion) imagen.onerror?.();
    },
  };
}
