import { z } from 'zod';

/**
 * Límite de alumnos por academia (spec 049, D-44.10 y D-45): el Superadmin lo pone, el `ADMIN` y la `SECRETARIA` ven su consumo y
 * las inscripciones nuevas se cierran al llenarse. Ninguna respuesta pública lleva cifras (criterio 18).
 */

export const LIMITE_DE_ALUMNOS_MINIMO = 1;
export const LIMITE_DE_ALUMNOS_MAXIMO = 100_000;

/** El mensaje del 409 `INSCRIPCIONES_CERRADAS` para el público (criterio 18); la web lo muestra al abrir el formulario (criterio 22). */
export const MENSAJE_INSCRIPCIONES_CERRADAS = 'Por ahora no recibimos inscripciones nuevas.';
/** El mensaje del mismo 409 con sesión de recepción de la academia (criterio 18). */
export const MENSAJE_INSCRIPCIONES_CERRADAS_RECEPCION =
  'La academia llegó a su límite de alumnos. Pide la ampliación a Mybra Tech.';

const MENSAJE_LIMITE = `El límite debe ser un número entero de ${LIMITE_DE_ALUMNOS_MINIMO} a 100 000, o quedar vacío.`;

const limiteSchema = z
  .number(MENSAJE_LIMITE)
  .int(MENSAJE_LIMITE)
  .min(LIMITE_DE_ALUMNOS_MINIMO, MENSAJE_LIMITE)
  .max(LIMITE_DE_ALUMNOS_MAXIMO, MENSAJE_LIMITE);

/** `PUT /api/plataforma/academias/{id}/limite-alumnos`: `null` deja la academia sin límite. El campo es obligatorio. */
export const cambiarLimiteDeAlumnosSchema = z.strictObject({ limite: limiteSchema.nullable() });
export type CambiarLimiteDeAlumnos = z.infer<typeof cambiarLimiteDeAlumnosSchema>;

const activosSchema = z.number().int().min(0);

/** `GET` y `PUT` de la plataforma: el Superadmin recibe solo estos dos datos (D-29). */
export const respuestaLimiteDeAlumnosSchema = z.strictObject({
  limite: limiteSchema.nullable(),
  activos: activosSchema,
});
export type RespuestaLimiteDeAlumnos = z.infer<typeof respuestaLimiteDeAlumnosSchema>;

/** `COMPLETO`: no entran personas nuevas; `CERCA`: el consumo llega al 90 % del límite (criterio 19). */
export const AVISOS_DE_LIMITE = ['NINGUNO', 'CERCA', 'COMPLETO'] as const;
export type AvisoDeLimite = (typeof AVISOS_DE_LIMITE)[number];

/** `GET /api/limite-alumnos` (el personal de la academia). */
export const respuestaConsumoDeAlumnosSchema = z.strictObject({
  limite: limiteSchema.nullable(),
  activos: activosSchema,
  aviso: z.enum(AVISOS_DE_LIMITE),
});
export type RespuestaConsumoDeAlumnos = z.infer<typeof respuestaConsumoDeAlumnosSchema>;
