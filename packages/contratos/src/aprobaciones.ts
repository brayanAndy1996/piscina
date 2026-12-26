import { z } from 'zod';
import { CAMPOS_DE_LA_EVALUACION, evaluacionSchema, MOTIVO_RECHAZO_MAXIMO } from './evaluaciones';
import { nivelNatacionSchema } from './horario';
import { mesSchema } from './inscripcion';
import { MULTIMEDIA_LADO_GUARDADO } from './multimedia';
import { textoVisibleSchema } from './texto';
import { cuerpoVacioSchema } from './usuarios';

/**
 * La bandeja única de aprobaciones de recepción, sus resoluciones y «Mis propuestas» del entrenador (spec 041a, criterios 14, 20 a 25 y 29; D-43, P6 y P7). Todos los esquemas son
 * estrictos: sin DNI, ficha médica ni contactos (Ley 29733).
 */

/** Los tipos de la bandeja (la 041b suma `FOTO`). */
export const TIPOS_DE_APROBACION = ['NIVEL', 'EVALUACION', 'COMENTARIO', 'FOTO'] as const;
export const tipoDeAprobacionSchema = z.enum(TIPOS_DE_APROBACION, {
  error: 'El tipo debe ser NIVEL, EVALUACION, COMENTARIO o FOTO.',
});
export type TipoDeAprobacion = z.infer<typeof tipoDeAprobacionSchema>;

/** Lo más que trae la bandeja (criterio 22). */
export const TOPE_DE_APROBACIONES = 200;

/** `?tipo=` de `GET /api/aprobaciones`: opcional; otro valor o repetido es un 400 (la API lo valida con el valor crudo). */
export const consultaDeAprobacionesSchema = z.object({ tipo: tipoDeAprobacionSchema.optional() });
export type ConsultaDeAprobaciones = z.infer<typeof consultaDeAprobacionesSchema>;

const alumnoDeLaAprobacionSchema = z.strictObject({
  id: z.uuid(),
  nombres: z.string(),
  apellidos: z.string(),
  nivel: nivelNatacionSchema,
});

const entrenadorDeLaAprobacionSchema = z.strictObject({ nombres: z.string(), apellidos: z.string() });

const camposDeUnaPendiente = {
  id: z.uuid(),
  creadaEn: z.iso.datetime(),
  alumno: alumnoDeLaAprobacionSchema,
  entrenador: entrenadorDeLaAprobacionSchema,
};

/** El contenido de una evaluación en la bandeja: el mes y los nueve campos, sin `actualizadaEn`. */
export const contenidoDeEvaluacionSchema = evaluacionSchema.pick({
  mes: true,
  ...(Object.fromEntries(CAMPOS_DE_LA_EVALUACION.map((campo) => [campo, true])) as Record<
    (typeof CAMPOS_DE_LA_EVALUACION)[number],
    true
  >),
});
export type ContenidoDeEvaluacion = z.infer<typeof contenidoDeEvaluacionSchema>;

export const pendienteDeNivelSchema = z.strictObject({
  ...camposDeUnaPendiente,
  tipo: z.literal('NIVEL'),
  nivelActual: nivelNatacionSchema,
  nivelPropuesto: nivelNatacionSchema,
  motivo: z.string(),
});
export const pendienteDeEvaluacionSchema = z.strictObject({
  ...camposDeUnaPendiente,
  tipo: z.literal('EVALUACION'),
  evaluacion: contenidoDeEvaluacionSchema,
  /** La que hoy está confirmada de ese alumno, mes y entrenador: lo que ve la familia, o `null`. */
  confirmada: contenidoDeEvaluacionSchema.nullable(),
});
export const pendienteDeComentarioSchema = z.strictObject({
  ...camposDeUnaPendiente,
  tipo: z.literal('COMENTARIO'),
  texto: z.string(),
});
/** Una foto pendiente (041b, criterio 46): su mes (`AAAA-MM`) y tamaño. La imagen se pide a la ruta de siempre (`/api/multimedia/{id}/miniatura` y `/archivo`), con el `id` de la tarjeta. */
export const pendienteDeFotoSchema = z.strictObject({
  ...camposDeUnaPendiente,
  tipo: z.literal('FOTO'),
  foto: z.strictObject({
    mes: mesSchema,
    ancho: z.number().int().min(1).max(MULTIMEDIA_LADO_GUARDADO),
    alto: z.number().int().min(1).max(MULTIMEDIA_LADO_GUARDADO),
  }),
});

export const pendienteDeAprobacionSchema = z.discriminatedUnion('tipo', [
  pendienteDeNivelSchema,
  pendienteDeEvaluacionSchema,
  pendienteDeComentarioSchema,
  pendienteDeFotoSchema,
]);
export type PendienteDeAprobacion = z.infer<typeof pendienteDeAprobacionSchema>;

/** `GET /api/aprobaciones` (criterio 22): de la más antigua a la más nueva; `totales` cuenta todas las pendientes de cada tipo, también con filtro. */
export const bandejaDeAprobacionesSchema = z.strictObject({
  pendientes: z.array(pendienteDeAprobacionSchema).max(TOPE_DE_APROBACIONES),
  hayMas: z.boolean(),
  totales: z.strictObject({
    NIVEL: z.number().int().min(0),
    EVALUACION: z.number().int().min(0),
    COMENTARIO: z.number().int().min(0),
    FOTO: z.number().int().min(0),
  }),
});
export type BandejaDeAprobaciones = z.infer<typeof bandejaDeAprobacionesSchema>;

/** Confirmar: sin cuerpo o `{}`; nadie cambia el contenido al aprobar (criterio 24). */
export const aprobarPropuestaSchema = cuerpoVacioSchema;

/** Rechazar o anular: el motivo, de 3 a 200 caracteres con 3 visibles. */
export const motivoDeResolucionSchema = z.strictObject({
  motivo: textoVisibleSchema({ sujeto: 'El motivo', min: 3, max: MOTIVO_RECHAZO_MAXIMO }),
});
export type MotivoDeResolucion = z.infer<typeof motivoDeResolucionSchema>;

/** La respuesta de una resolución: la web vuelve a pedir la bandeja. Una foto aprobada queda `VISIBLE` (041b). */
export const resolucionDePropuestaSchema = z.strictObject({
  id: z.uuid(),
  estado: z.enum(['CONFIRMADA', 'RECHAZADA', 'ANULADA', 'VISIBLE']),
});
export type ResolucionDePropuesta = z.infer<typeof resolucionDePropuestaSchema>;

/** Lo más que trae «Mis propuestas» (criterio 29). */
export const TOPE_DE_MIS_PROPUESTAS = 100;
/** Cuántos días se siguen viendo las rechazadas. */
export const DIAS_DE_RECHAZADAS = 30;

/** Una propuesta del entrenador en «Mis propuestas» (criterio 29): lo pendiente y lo rechazado hace poco, de cualquier alumno visible. */
export const miPropuestaSchema = z.strictObject({
  id: z.uuid(),
  tipo: tipoDeAprobacionSchema,
  alumno: z.strictObject({ id: z.uuid(), nombres: z.string(), apellidos: z.string() }),
  estado: z.enum(['PENDIENTE', 'RECHAZADA']),
  motivoRechazo: z.string().nullable(),
  creadaEn: z.iso.datetime(),
  resueltaEn: z.iso.datetime().nullable(),
});
export type MiPropuesta = z.infer<typeof miPropuestaSchema>;

/** `GET /api/mis-propuestas`: de la más nueva a la más antigua. */
export const misPropuestasSchema = z.strictObject({
  propuestas: z.array(miPropuestaSchema).max(TOPE_DE_MIS_PROPUESTAS),
});
export type MisPropuestas = z.infer<typeof misPropuestasSchema>;
