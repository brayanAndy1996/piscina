import { z } from 'zod';
import { datosDePagoSchema } from './configuracion';

/**
 * El QR de Yape de la academia (lote 037b, cambio 6; D-43, punto 12). Se sube con los mismos límites que el logo (`LOGO_TIPOS`, `LOGO_TAMANO_MAXIMO`,
 * `LOGO_LADO_MINIMO`, `LOGO_LADO_MAXIMO` y `LOGO_PIXELES_MAXIMOS`), porque el lector binario es el mismo; cambia lo que se guarda.
 */

/** Lado mayor del QR que se guarda, en píxeles (sin agrandar una imagen más chica): más que el del logo, para que siga siendo legible. */
export const QR_YAPE_LADO_GUARDADO = 1600;

/** El QR vigente de una academia, tal como se guardó: sin id de la academia, clave, versión, bytes ni huella. */
export const qrYapeSchema = z.strictObject({
  ancho: z.number().int().min(1).max(QR_YAPE_LADO_GUARDADO),
  alto: z.number().int().min(1).max(QR_YAPE_LADO_GUARDADO),
  actualizadoEn: z.iso.datetime(),
});
export type QrYape = z.infer<typeof qrYapeSchema>;

/** Respuesta de `GET` y `PUT /api/configuracion/qr-yape`: `qrYape` es `null` en una academia sin QR (`PUT` siempre trae uno). */
export const respuestaQrYapeSchema = z.strictObject({ qrYape: qrYapeSchema.nullable() });
export type RespuestaQrYape = z.infer<typeof respuestaQrYapeSchema>;

/**
 * Los datos de pago que ve quien consulta una solicitud que espera el pago (criterio 6.7): los de la configuración y `qrYape: true` solo si la academia tiene QR
 * (nunca `false` ni `null`). La imagen se pide aparte, con el token.
 */
export const datosDePagoPublicosSchema = z.strictObject({
  ...datosDePagoSchema.shape,
  qrYape: z.literal(true).optional(),
});
export type DatosDePagoPublicos = z.infer<typeof datosDePagoPublicosSchema>;
