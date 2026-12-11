import { z } from 'zod';

/**
 * Cuerpo de `GET /api/salud/correo` (spec 028): solo si la instalación manda correos. No dice qué proveedor es ni nada más; la web lo usa
 * para no prometer un correo que no sale.
 */
export const estadoCorreoSchema = z.strictObject({
  activo: z.boolean(),
});

export type EstadoCorreo = z.infer<typeof estadoCorreoSchema>;
