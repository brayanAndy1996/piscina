import { z } from 'zod';
import { FOTO_TAMANO_MAXIMO, FOTO_TIPOS } from './fotos';

/**
 * Apariencia por academia (spec 048, D-44.6 y D-44.7): los colores y las imágenes de fondo que elige el Superadmin, la regla de
 * contraste que la API y la web comparten y los tonos que salen solos. Las constantes son las de `frontend/src/estilos.css`. La coma flotante es correcta aquí:
 * no son montos.
 */

/** Los colores de una academia sin nada elegido: el aqua profundo en los botones y en los encabezados. */
export const COLOR_POR_DEFECTO = Object.freeze({ botones: '#0b7a7e', encabezados: '#0b7a7e' });
/** El fondo liso de la 021: no cambia. */
export const COLOR_FONDO = '#eef2f6';
/** Contraste mínimo de WCAG 2.1 para el texto normal: se compara sin redondear. */
export const CONTRASTE_MINIMO = 4.5;

export const MENSAJE_COLOR_NO_SE_LEE = 'Con este color el texto no se lee. Elige uno más oscuro.';

const BLANCO = '#ffffff';
const FORMATO_COLOR = /^#[0-9a-fA-F]{6}$/;

function canales(color: string): [number, number, number] {
  return [1, 3, 5].map((inicio) => Number.parseInt(color.slice(inicio, inicio + 2), 16)) as [number, number, number];
}

function luminancia(color: string): number {
  const [rojo, verde, azul] = canales(color).map((canal) => {
    const s = canal / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * rojo + 0.7152 * verde + 0.0722 * azul;
}

/** El contraste de WCAG 2.1 entre dos colores `#rrggbb`, sin redondear (de 1 a 21). El orden no importa. */
export function contraste(a: string, b: string): number {
  const primera = luminancia(a);
  const segunda = luminancia(b);
  return (Math.max(primera, segunda) + 0.05) / (Math.min(primera, segunda) + 0.05);
}

/** El color de los botones se usa como relleno con texto blanco y como color de enlace sobre el fondo liso: debe leerse en los dos. */
export function colorDeBotonesLegible(color: string): boolean {
  return contraste(color, BLANCO) >= CONTRASTE_MINIMO && contraste(color, COLOR_FONDO) >= CONTRASTE_MINIMO;
}

/** El color de los encabezados solo lleva texto blanco encima. */
export function colorDeEncabezadosLegible(color: string): boolean {
  return contraste(color, BLANCO) >= CONTRASTE_MINIMO;
}

/** Cada canal por `factor`/100, redondeado. */
function oscurecer(color: string, factor: number): string {
  return `#${canales(color)
    .map((canal) =>
      Math.round(canal * factor)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** El color con el cursor encima: cada canal por 0,714 (con el de hoy da el `#08575a` de hoy). No se guarda ni viaja. */
export function tonoDeHover(color: string): string {
  return oscurecer(color, 0.714);
}

/**
 * El tono más parecido a `color` que cumple `legible`: el mismo si ya cumple; si no, cada canal por 0,99, 0,98… hasta el primero
 * que pasa. Termina en el negro, que siempre se lee.
 */
export function tonoLegibleMasCercano(color: string, legible: (color: string) => boolean): string {
  for (let centesimas = 100; centesimas > 0; centesimas -= 1) {
    const tono = oscurecer(color, centesimas / 100);
    if (legible(tono)) return tono;
  }
  return '#000000';
}

/** Un color escrito como `#` y seis hexadecimales; sale en minúsculas. No recorta: un espacio de más no es un color. */
export const colorSchema = z
  .string()
  .regex(FORMATO_COLOR, { message: 'Escribe el color como # y seis dígitos, por ejemplo #0b7a7e.', abort: true })
  .toLowerCase();

const colorQueSeLee = (legible: (color: string) => boolean) =>
  colorSchema.refine(legible, MENSAJE_COLOR_NO_SE_LEE).nullable();

/** `PUT /api/plataforma/academias/{id}/apariencia/colores`: los dos colores, cada uno elegido o `null` («por defecto»). */
export const coloresDeAcademiaSchema = z.strictObject({
  colorBotones: colorQueSeLee(colorDeBotonesLegible),
  colorEncabezados: colorQueSeLee(colorDeEncabezadosLegible),
});
export type ColoresDeAcademia = z.infer<typeof coloresDeAcademiaSchema>;

/** Las formas de la imagen de fondo (048b): `escritorio` es la horizontal y `celular`, la vertical. */
export const FORMAS_DE_FONDO = ['escritorio', 'celular'] as const;
export type FormaDeFondo = (typeof FORMAS_DE_FONDO)[number];

/** Tipos de medio que acepta la subida de un fondo: JPEG o PNG (el mismo lector binario de las demás subidas). */
export const FONDO_TIPOS = FOTO_TIPOS;
export type FondoTipo = (typeof FONDO_TIPOS)[number];

/** 5 MB: 5 242 880 bytes exactos pasan; un byte más es 413 `CARGA_EXCESIVA`. */
export const FONDO_TAMANO_MAXIMO = FOTO_TAMANO_MAXIMO;

/** Lado mayor del JPEG que se guarda, en píxeles (sin agrandar una imagen más chica). */
export const FONDO_LADO_GUARDADO = 1920;

/** Las medidas que la web sugiere para cada forma (criterio 39). No son obligatorias. */
export const FONDO_MEDIDAS_SUGERIDAS = Object.freeze({
  escritorio: Object.freeze({ ancho: 1920, alto: 1080 }),
  celular: Object.freeze({ ancho: 1080, alto: 1920 }),
});

/** Con el lado mayor por debajo de esto, la web avisa que la imagen puede verse borrosa (P-5): no impide guardarla. */
export const FONDO_LADO_RECOMENDADO = 1280;

/** La imagen de fondo vigente de una forma, tal como se guardó: sin id de la academia, clave ni bytes. */
export const fondoDeAcademiaSchema = z.strictObject({
  ancho: z.number().int().min(1).max(FONDO_LADO_GUARDADO),
  alto: z.number().int().min(1).max(FONDO_LADO_GUARDADO),
  version: z.uuid(),
  actualizadoEn: z.iso.datetime(),
});
export type FondoDeAcademia = z.infer<typeof fondoDeAcademiaSchema>;

/**
 * Respuesta de `GET` y `PUT` de la apariencia en la plataforma (colores y fondos): cada color y cada fondo, o `null`. Solo valida
 * el formato: si mañana cambia la regla de contraste, una academia ya guardada no deja de funcionar.
 */
export const respuestaAparienciaSchema = z.strictObject({
  colorBotones: colorSchema.nullable(),
  colorEncabezados: colorSchema.nullable(),
  fondos: z.strictObject({
    escritorio: fondoDeAcademiaSchema.nullable(),
    celular: fondoDeAcademiaSchema.nullable(),
  }),
});
export type RespuestaApariencia = z.infer<typeof respuestaAparienciaSchema>;

/** Lo elegido por una academia: solo los colores que tiene (los de la sesión, y parte de los de la página pública). */
export const coloresElegidosSchema = z.strictObject({
  colorBotones: colorSchema.optional(),
  colorEncabezados: colorSchema.optional(),
});
export type ColoresElegidos = z.infer<typeof coloresElegidosSchema>;

/**
 * Las imágenes de fondo que existen, cada una con su versión, para armar su dirección (`…/fondo/{forma}?v={version}`). Sin clave,
 * tamaño ni fecha; una forma sin imagen no aparece.
 */
export const fondosElegidosSchema = z.strictObject({
  escritorio: z.uuid().optional(),
  celular: z.uuid().optional(),
});
export type FondosElegidos = z.infer<typeof fondosElegidosSchema>;

/** Lo que la página pública sabe de la apariencia de una academia: los colores elegidos y, si hay alguna, las imágenes. */
export const aparienciaPublicaSchema = z.strictObject({
  ...coloresElegidosSchema.shape,
  fondos: fondosElegidosSchema.optional(),
});
export type AparienciaPublica = z.infer<typeof aparienciaPublicaSchema>;
