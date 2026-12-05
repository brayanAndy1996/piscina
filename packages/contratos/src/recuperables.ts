import { z } from 'zod';
import { fechaSchema } from './horario';
import { mesSchema } from './inscripcion';
import { textoVisibleSchema } from './texto';

/**
 * Clases recuperables (spec 018a; HU-35, RN-23, D-14, D-23): el administrador convierte, en casos excepcionales, las clases que un alumno pagó y no usó en su último mes en clases recuperables con una fecha
 * límite y un motivo, y la API decide todo lo demás. Los esquemas de entrada son estrictos: la academia, el alumno (va en la dirección), el estado, quién autoriza y cuándo no se aceptan del cliente.
 * Los meses son `AAAA-MM`, las fechas `AAAA-MM-DD` (de Lima, sin hora ni zona) y los instantes, ISO (DT-21 del plan).
 */

/** `VIGENTE → ANULADA` y nada más (DT-2): lo que se guarda. */
export const ESTADOS_CLASE_RECUPERABLE = ['VIGENTE', 'ANULADA'] as const;
export type EstadoClaseRecuperable = (typeof ESTADOS_CLASE_RECUPERABLE)[number];
export const estadoClaseRecuperableSchema = z.enum(ESTADOS_CLASE_RECUPERABLE);

/** El estado que se ve (criterio 10): `VENCIDA` y `AGOTADA` se calculan al leer con hoy de Lima, sin guardarse. */
export const ESTADOS_VISIBLES_RECUPERABLE = ['VIGENTE', 'AGOTADA', 'VENCIDA', 'ANULADA'] as const;
export type EstadoVisibleRecuperable = (typeof ESTADOS_VISIBLES_RECUPERABLE)[number];
export const estadoVisibleRecuperableSchema = z.enum(ESTADOS_VISIBLES_RECUPERABLE);

/** Cuántas clases se habilitan como mucho en una habilitación (criterio 1). */
export const CANTIDAD_MAXIMA_DE_RECUPERABLES = 50;

/** El motivo de una habilitación o de una anulación: de 3 a 200 caracteres visibles. Lo ven el alumno y el apoderado. */
const motivoSchema = textoVisibleSchema({ sujeto: 'El motivo', min: 3, max: 200 });

/**
 * `POST /api/alumnos/{id}/clases-recuperables` (criterio 5): la clave del intento, cuántas clases (de 1 a 50), la fecha límite y el motivo. Estricto. Que la cantidad no pase de las no usadas y que la fecha
 * esté dentro de lo permitido lo decide la API.
 */
export const habilitarRecuperablesSchema = z.strictObject({
  claveIdempotencia: z.uuid('La clave de la habilitación no es válida.'),
  cantidad: z
    .number('La cantidad debe ser un número.')
    .int('La cantidad debe ser un número entero.')
    .min(1, 'Habilita al menos una clase.')
    .max(CANTIDAD_MAXIMA_DE_RECUPERABLES, `Habilita como máximo ${CANTIDAD_MAXIMA_DE_RECUPERABLES} clases.`),
  fechaLimite: fechaSchema,
  motivo: motivoSchema,
});
export type HabilitarRecuperables = z.infer<typeof habilitarRecuperablesSchema>;

/** `POST /api/clases-recuperables/{id}/anulacion` (criterio 8): el motivo. Estricto; no lleva clave (anular dos veces responde lo mismo). */
export const anularRecuperablesSchema = z.strictObject({ motivo: motivoSchema });
export type AnularRecuperables = z.infer<typeof anularRecuperablesSchema>;

const contadorSchema = z.number().int().min(0);

/** Los campos de una habilitación que ve cualquiera de sus lectores (recepción, alumno y apoderado). */
const camposPropios = {
  mesOrigen: mesSchema,
  cantidad: z.number().int().min(1),
  usadas: contadorSchema,
  disponibles: contadorSchema,
  fechaLimite: fechaSchema,
  motivo: z.string(),
  estadoVisible: estadoVisibleRecuperableSchema,
};

/**
 * Una habilitación tal como la ve recepción (criterios 5, 8 y 11): `anulacion` es `{ en, motivo }` o `null`; `autorizadoPor` solo lleva el nombre. Nunca lleva la academia, el alumno, la matrícula de origen,
 * el DNI ni la clave.
 */
export const claseRecuperableSchema = z.strictObject({
  id: z.uuid(),
  ...camposPropios,
  autorizadoEn: z.iso.datetime(),
  autorizadoPor: z.strictObject({ nombres: z.string(), apellidos: z.string() }),
  anulacion: z.strictObject({ en: z.iso.datetime(), motivo: z.string() }).nullable(),
});
export type ClaseRecuperable = z.infer<typeof claseRecuperableSchema>;

/** La respuesta de habilitar (201, o 200 en el reintento con la misma clave) y de anular. */
export const respuestaClaseRecuperableSchema = z.strictObject({ claseRecuperable: claseRecuperableSchema });
export type RespuestaClaseRecuperable = z.infer<typeof respuestaClaseRecuperableSchema>;

/** La matrícula del mes anterior de la ficha (criterio 11): de dónde salen las no usadas y si hoy se podría habilitar. */
export const mesAnteriorDeRecuperablesSchema = z.strictObject({
  mes: mesSchema,
  clasesTotales: contadorSchema,
  clasesUsadas: contadorSchema,
  noUsadas: contadorSchema,
  estado: z.enum(['VIGENTE', 'FINALIZADA']),
  habilitable: z.boolean(),
});
export type MesAnteriorDeRecuperables = z.infer<typeof mesAnteriorDeRecuperablesSchema>;

/** `GET /api/alumnos/{id}/clases-recuperables` (criterio 11): hoy de Lima, el mes anterior (o `null`) y las habilitaciones de los últimos 12 meses, de la más nueva a la más vieja. */
export const recuperablesDelAlumnoSchema = z.strictObject({
  hoy: fechaSchema,
  mesAnterior: mesAnteriorDeRecuperablesSchema.nullable(),
  claseRecuperables: z.array(claseRecuperableSchema),
});
export type RecuperablesDelAlumno = z.infer<typeof recuperablesDelAlumnoSchema>;

/** Una habilitación en el panel del alumno y del apoderado (criterio 13): sin id, sin quién autorizó y sin anulación. */
export const miClaseRecuperableSchema = z.strictObject(camposPropios);
export type MiClaseRecuperable = z.infer<typeof miClaseRecuperableSchema>;

/** `GET /api/mi-panel/clases-recuperables` (criterio 13): hoy de Lima y las habilitaciones del alumno de la sesión. */
export const misRecuperablesSchema = z.strictObject({
  hoy: fechaSchema,
  claseRecuperables: z.array(miClaseRecuperableSchema),
});
export type MisRecuperables = z.infer<typeof misRecuperablesSchema>;

/** Lo que el escaneo agrega al resultado y al rechazo cuando el alumno tiene recuperables (criterio 12): la suma de sus disponibles y la fecha límite más próxima. */
export const recuperablesDelEscaneoSchema = z.strictObject({
  disponibles: contadorSchema,
  vencenEl: fechaSchema,
});
export type RecuperablesDelEscaneo = z.infer<typeof recuperablesDelEscaneoSchema>;
