import { z } from 'zod';

/**
 * Apariencia por academia (spec 048, D-44.6): los colores que elige el Superadmin, la regla de contraste que la API y la web
 * comparten y los tonos que salen solos. Las constantes son las de `frontend/src/estilos.css`. La coma flotante es correcta aquí:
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

/** Cada canal por `centesimas`/100, redondeado. */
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

/**
 * Respuesta de `GET` y `PUT` de la apariencia en la plataforma: cada color o `null`. Solo valida el formato: si mañana cambia la
 * regla de contraste, una academia ya guardada no deja de funcionar.
 */
export const respuestaAparienciaSchema = z.strictObject({
  colorBotones: colorSchema.nullable(),
  colorEncabezados: colorSchema.nullable(),
});
export type RespuestaApariencia = z.infer<typeof respuestaAparienciaSchema>;

/** Lo elegido por una academia: solo los colores que tiene (los de la sesión, y parte de los de la página pública). */
export const coloresElegidosSchema = z.strictObject({
  colorBotones: colorSchema.optional(),
  colorEncabezados: colorSchema.optional(),
});
export type ColoresElegidos = z.infer<typeof coloresElegidosSchema>;

/** Lo que la página pública sabe de la apariencia de una academia. La 048b suma los fondos. */
export const aparienciaPublicaSchema = z.strictObject({
  ...coloresElegidosSchema.shape,
});
export type AparienciaPublica = z.infer<typeof aparienciaPublicaSchema>;
