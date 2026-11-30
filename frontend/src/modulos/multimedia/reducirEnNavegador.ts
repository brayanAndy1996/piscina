import { FOTO_TAMANO_MAXIMO } from '@aquagestion/contratos';

/**
 * Achica una foto en el navegador antes de subirla (spec 014a, criterio 28; DT-11). Las fotos de los celulares actuales pasan de 5 MB o de 4 000 píxeles;
 * la API sigue recibiendo hasta 5 MB y 8 000 píxeles por lado, así que la web achica lo que pase de 5 MB o de 4 000 píxeles de lado mayor y sube
 * el resultado como JPEG. Lo que ya cabe se sube tal cual: la API la vuelve a codificar y le quita los metadatos (criterio 9), así que aquí no se toca.
 * No usa el reloj ni nada de la sesión.
 */

/** El lado mayor, en píxeles, desde el cual la web achica la foto. */
export const LADO_MAXIMO_SIN_ACHICAR = 4000;

/** Los intentos al achicar, del más fiel al más liviano: el lado mayor y la calidad del JPEG. Se prueba el siguiente solo si el anterior aún pesa más de 5 MB. */
const INTENTOS: readonly { lado: number; calidad: number }[] = [
  { lado: 2400, calidad: 0.85 },
  { lado: 1800, calidad: 0.75 },
  { lado: 1600, calidad: 0.6 },
];

export interface Dimensiones {
  ancho: number;
  alto: number;
}

/** Una imagen decodificada por el navegador, lista para dibujarse en un lienzo. `liberar` devuelve la memoria. */
export interface ImagenDecodificada extends Dimensiones {
  fuente: CanvasImageSource;
  liberar: () => void;
}

/** Lo que cambia entre el navegador real y las pruebas: decodificar la imagen y volver a codificarla a JPEG. */
export interface MotorDeImagen {
  /** Decodifica el archivo (con la orientación EXIF aplicada), o responde `null` si el navegador no puede. */
  decodificar: (archivo: Blob) => Promise<ImagenDecodificada | null>;
  /** Dibuja la imagen a `ancho` por `alto` sobre fondo blanco (la transparencia de un PNG no se vuelve negra) y la codifica como JPEG. */
  codificar: (imagen: ImagenDecodificada, ancho: number, alto: number, calidad: number) => Promise<Blob | null>;
}

/** No se pudo achicar la foto lo suficiente: la web no manda nada y lo dice. */
export class FotoNoSeAchica extends Error {}

/** Dice si la foto hay que achicarla: pesa más de 5 MB o su lado mayor pasa de 4 000 píxeles. */
export function hayQueAchicar(bytes: number, dimensiones: Dimensiones | null): boolean {
  if (bytes > FOTO_TAMANO_MAXIMO) return true;
  return dimensiones !== null && Math.max(dimensiones.ancho, dimensiones.alto) > LADO_MAXIMO_SIN_ACHICAR;
}

/** Las dimensiones con el lado mayor en `lado` píxeles, sin agrandar y sin pasar de 1 píxel en el lado menor. */
export function escalarA(dimensiones: Dimensiones, lado: number): Dimensiones {
  const mayor = Math.max(dimensiones.ancho, dimensiones.alto);
  if (mayor <= lado) return { ancho: dimensiones.ancho, alto: dimensiones.alto };
  const factor = lado / mayor;
  return {
    ancho: Math.max(1, Math.round(dimensiones.ancho * factor)),
    alto: Math.max(1, Math.round(dimensiones.alto * factor)),
  };
}

/** El motor del navegador: `createImageBitmap` para decodificar (aplica la orientación EXIF) y un lienzo para volver a codificar. */
export const motorDelNavegador: MotorDeImagen = {
  async decodificar(archivo) {
    if (typeof createImageBitmap !== 'function') return null;
    try {
      const imagen = await createImageBitmap(archivo);
      return { ancho: imagen.width, alto: imagen.height, fuente: imagen, liberar: () => imagen.close() };
    } catch {
      return null;
    }
  },
  async codificar(imagen, ancho, alto, calidad) {
    const lienzo = document.createElement('canvas');
    lienzo.width = ancho;
    lienzo.height = alto;
    const contexto = lienzo.getContext('2d');
    if (!contexto) return null;
    contexto.fillStyle = '#ffffff';
    contexto.fillRect(0, 0, ancho, alto);
    contexto.drawImage(imagen.fuente, 0, 0, ancho, alto);
    return new Promise<Blob | null>((resolver) => lienzo.toBlob(resolver, 'image/jpeg', calidad));
  },
};

/**
 * Deja la foto lista para subir: la misma si ya cabe en 5 MB y 4 000 píxeles, o un JPEG más chico. Si el navegador no la puede decodificar y pesa menos
 * de 5 MB, se sube tal cual y la API decide si es una imagen válida. Si no se puede dejar en 5 MB, lanza `FotoNoSeAchica`.
 */
export async function prepararFoto(archivo: File, motor: MotorDeImagen = motorDelNavegador): Promise<Blob> {
  const imagen = await motor.decodificar(archivo);
  if (!imagen) {
    if (archivo.size > FOTO_TAMANO_MAXIMO)
      throw new FotoNoSeAchica('El navegador no pudo leer la foto para achicarla.');
    return archivo;
  }
  try {
    if (!hayQueAchicar(archivo.size, imagen)) return archivo;
    for (const { lado, calidad } of INTENTOS) {
      const { ancho, alto } = escalarA(imagen, lado);
      const resultado = await motor.codificar(imagen, ancho, alto, calidad);
      if (resultado && resultado.size <= FOTO_TAMANO_MAXIMO) return resultado;
    }
    throw new FotoNoSeAchica('La foto sigue pesando más de lo permitido después de achicarla.');
  } finally {
    imagen.liberar();
  }
}
