import { z } from 'zod';
import { FOTO_LADO_MAXIMO, FOTO_LADO_MINIMO, FOTO_PIXELES_MAXIMOS, FOTO_TAMANO_MAXIMO, FOTO_TIPOS } from './fotos';

/**
 * El logo de la academia (spec 022a, criterios 6, 11 y 13; DT-5). Las constantes las usan la API (que decide) y la web (que avisa antes de
 * subir): una sola fuente. Los cuatro primeros límites valen lo mismo que los de la foto porque el lector binario es el mismo.
 */

/** Tipos de medio que acepta la subida: JPEG o PNG (sin SVG, GIF ni WebP: DT-4). */
export const LOGO_TIPOS = FOTO_TIPOS;
export type LogoTipo = (typeof LOGO_TIPOS)[number];

/** 5 MB: 5 242 880 bytes exactos pasan; un byte más es 413 `CARGA_EXCESIVA`. */
export const LOGO_TAMANO_MAXIMO = FOTO_TAMANO_MAXIMO;

/** Lado menor y mayor admitidos, en píxeles, tal como vienen en el archivo (antes de aplicar la orientación). Incluyen el borde. */
export const LOGO_LADO_MINIMO = FOTO_LADO_MINIMO;
export const LOGO_LADO_MAXIMO = FOTO_LADO_MAXIMO;

/** Megapíxeles máximos de la imagen subida (40 000 000 de píxeles). */
export const LOGO_PIXELES_MAXIMOS = FOTO_PIXELES_MAXIMOS;

/** Lado mayor del logo que se guarda, en píxeles (sin agrandar una imagen más chica). */
export const LOGO_LADO_GUARDADO = 512;

/** El logo vigente de una academia, tal como se guardó: sin id de la academia, clave, versión ni bytes. */
export const logoAcademiaSchema = z.strictObject({
  ancho: z.number().int().min(1).max(LOGO_LADO_GUARDADO),
  alto: z.number().int().min(1).max(LOGO_LADO_GUARDADO),
  actualizadoEn: z.iso.datetime(),
});
export type LogoAcademia = z.infer<typeof logoAcademiaSchema>;

/** Respuesta de `GET`, `PUT` `/api/configuracion/logo`: `logo` es `null` en una academia sin logo (`PUT` siempre trae uno). */
export const respuestaLogoSchema = z.strictObject({ logo: logoAcademiaSchema.nullable() });
export type RespuestaLogo = z.infer<typeof respuestaLogoSchema>;
