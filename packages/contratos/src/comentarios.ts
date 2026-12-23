import { z } from 'zod';
import { textoVisibleSchema } from './texto';

/**
 * Los comentarios de los entrenadores sobre un alumno (spec 041a, criterios 19 a 21, 26 a 28; D-43, P7). Un comentario nace `PENDIENTE` y solo se ve fuera de su autor cuando la
 * secretaria o el administrador lo confirma. Todos los esquemas son estrictos: una clave de más falla en lugar de filtrarse (Ley 29733).
 */

export const COMENTARIO_MINIMO = 3;
export const COMENTARIO_MAXIMO = 1000;
/** Como mucho 10 pendientes de un entrenador sobre un alumno (criterio 19). */
export const COMENTARIOS_PENDIENTES_MAXIMOS = 10;
/** Lo más que trae una lista de comentarios (criterio 26). */
export const TOPE_DE_COMENTARIOS = 200;

/** `ANULADA` solo desde `CONFIRMADA` (P-3). */
export const ESTADOS_DE_COMENTARIO = ['PENDIENTE', 'CONFIRMADA', 'RECHAZADA', 'ANULADA'] as const;
export const estadoDeComentarioSchema = z.enum(ESTADOS_DE_COMENTARIO);
export type EstadoDeComentario = z.infer<typeof estadoDeComentarioSchema>;

/** `POST /api/mis-alumnos/{id}/comentarios` (criterio 19): en una línea, como las observaciones (D-32). La clave hace que un reintento no duplique. */
export const escribirComentarioSchema = z.strictObject({
  texto: textoVisibleSchema({
    sujeto: 'El comentario',
    min: COMENTARIO_MINIMO,
    max: COMENTARIO_MAXIMO,
    visibles: 1,
  }),
  claveIdempotencia: z.uuid('La clave de idempotencia debe ser un identificador válido.'),
});
export type EscribirComentario = z.infer<typeof escribirComentarioSchema>;

const entrenadorDelComentarioSchema = z.strictObject({ nombres: z.string(), apellidos: z.string() });

/** Un comentario como lo ve un entrenador (criterio 27): los confirmados de todos y los suyos en cualquier estado. Nunca dice quién resolvió. */
export const comentarioDelEntrenadorSchema = z.strictObject({
  id: z.uuid(),
  texto: z.string(),
  estado: estadoDeComentarioSchema,
  /** Solo en los suyos rechazados. */
  motivoRechazo: z.string().nullable(),
  /** Solo en los suyos anulados. */
  motivoAnulacion: z.string().nullable(),
  escritoEn: z.iso.datetime(),
  entrenador: entrenadorDelComentarioSchema,
  esMio: z.boolean(),
});
export type ComentarioDelEntrenador = z.infer<typeof comentarioDelEntrenadorSchema>;

/** La respuesta del `POST` (201 si se creó, 200 con el mismo si era un reintento). */
export const respuestaComentarioSchema = z.strictObject({ comentario: comentarioDelEntrenadorSchema });
export type RespuestaComentario = z.infer<typeof respuestaComentarioSchema>;

/** `GET /api/mis-alumnos/{id}/comentarios`: del más nuevo al más antiguo. */
export const comentariosDelEntrenadorSchema = z.strictObject({
  comentarios: z.array(comentarioDelEntrenadorSchema).max(TOPE_DE_COMENTARIOS),
  hayMas: z.boolean(),
});
export type ComentariosDelEntrenador = z.infer<typeof comentariosDelEntrenadorSchema>;

/** `GET /api/alumnos/{id}/comentarios` (criterio 28): los confirmados, con su id para anularlos. */
export const comentarioDelPersonalSchema = z.strictObject({
  id: z.uuid(),
  texto: z.string(),
  entrenador: entrenadorDelComentarioSchema,
  escritoEn: z.iso.datetime(),
});
export type ComentarioDelPersonal = z.infer<typeof comentarioDelPersonalSchema>;

export const comentariosDelPersonalSchema = z.strictObject({
  comentarios: z.array(comentarioDelPersonalSchema).max(TOPE_DE_COMENTARIOS),
  hayMas: z.boolean(),
});
export type ComentariosDelPersonal = z.infer<typeof comentariosDelPersonalSchema>;

/** `GET /api/mi-panel/comentarios` (criterio 26): solo lo confirmado, sin ids, estado, motivo ni quién confirmó. */
export const comentarioDelPanelSchema = z.strictObject({
  texto: z.string(),
  entrenador: entrenadorDelComentarioSchema,
  escritoEn: z.iso.datetime(),
});
export type ComentarioDelPanel = z.infer<typeof comentarioDelPanelSchema>;

export const comentariosDelPanelSchema = z.strictObject({
  comentarios: z.array(comentarioDelPanelSchema).max(TOPE_DE_COMENTARIOS),
  hayMas: z.boolean(),
});
export type ComentariosDelPanel = z.infer<typeof comentariosDelPanelSchema>;
