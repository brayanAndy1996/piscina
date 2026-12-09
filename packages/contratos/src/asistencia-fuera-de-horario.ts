import { z } from 'zod';
import { fechaSchema, nivelNatacionSchema } from './horario';
import { textoVisibleSchema } from './texto';

/**
 * Asistencia autorizada en otro horario (spec 020; HU-38, RN-30, D-07, D-16). La secretaria o el administrador deja entrar a un alumno a una clase
 * en curso que no es la suya, siempre que tenga cupo ese día (`AUTORIZAR_ASISTENCIA_OTRO_HORARIO`). La academia sale siempre de la sesión.
 */

const horaSchema = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'La hora debe tener el formato HH:MM.');

/**
 * Los códigos 409 propios de la autorización, con sus `detalles` (criterio 4, pasos f y g; DT-5). No están en `CODIGOS_RECHAZO_ASISTENCIA`: son del diálogo
 * de la web y no de la tarjeta del escaneo.
 */
export const CODIGOS_AUTORIZACION = ['EN_SU_HORARIO', 'CLASE_NO_EN_CURSO'] as const;
export type CodigoAutorizacion = (typeof CODIGOS_AUTORIZACION)[number];
export const codigoAutorizacionSchema = z.enum(CODIGOS_AUTORIZACION);

/** `detalles.motivo` de `CLASE_NO_EN_CURSO`, en el orden en que se decide (criterio 4, paso g). */
export const MOTIVOS_CLASE_NO_EN_CURSO = ['CLASE_INACTIVA', 'OTRO_DIA', 'NO_EMPIEZA', 'YA_TERMINO'] as const;
export type MotivoClaseNoEnCurso = (typeof MOTIVOS_CLASE_NO_EN_CURSO)[number];
export const motivoClaseNoEnCursoSchema = z.enum(MOTIVOS_CLASE_NO_EN_CURSO);

const claseIdSchema = z.uuid('La clase no es válida.');
const motivoSchema = textoVisibleSchema({ sujeto: 'El motivo', min: 3, max: 200 });
const claveSchema = z.uuid('La clave del intento no es válida.');

/**
 * `POST /api/asistencias/fuera-de-horario` (criterio 2): una unión estricta de dos formas. Por QR (`contenido`, hasta 200 caracteres, tal cual lo leyó la
 * lectora) o manual (`alumnoId`, un texto cualquiera: uno que no es UUID responde el 404 `NO_ENCONTRADO` y no un 400). El método de la asistencia sale
 * de la forma; el cliente no lo declara (DT-8). El motivo, de 3 a 200 caracteres visibles, va a la auditoría.
 */
export const autorizarAsistenciaSchema = z.union([
  z.strictObject({
    contenido: z.string().max(200, 'El contenido del QR es demasiado largo.'),
    claseId: claseIdSchema,
    motivo: motivoSchema,
    claveIdempotencia: claveSchema,
  }),
  z.strictObject({
    alumnoId: z.string(),
    claseId: claseIdSchema,
    motivo: motivoSchema,
    claveIdempotencia: claveSchema,
  }),
]);
export type AutorizarAsistencia = z.infer<typeof autorizarAsistenciaSchema>;

/** `GET /api/asistencias/fuera-de-horario/clases?alumnoId=` (criterio 20): estricta; `alumnoId` es un texto cualquiera (un id que no es UUID da 404). */
export const consultaClasesParaAutorizarSchema = z.strictObject({ alumnoId: z.string() });
export type ConsultaClasesParaAutorizar = z.infer<typeof consultaClasesParaAutorizarSchema>;

/** Una clase en curso en la que se puede autorizar (criterio 20). `cuposLibres` es 0 si no tiene cupo; `nivelDistinto`, si su nivel no es el del alumno. */
export const claseParaAutorizarSchema = z.strictObject({
  id: z.uuid(),
  nivel: nivelNatacionSchema,
  horaInicio: horaSchema,
  horaFin: horaSchema,
  entrenador: z.strictObject({ nombres: z.string().min(1), apellidos: z.string().min(1) }),
  cuposLibres: z.number().int().min(0),
  nivelDistinto: z.boolean(),
});
export type ClaseParaAutorizar = z.infer<typeof claseParaAutorizarSchema>;

/**
 * Respuesta de la consulta (criterio 20): el día de hoy en Lima, el nivel del alumno, su clase normal pendiente de hoy (la que ya no podría marcar si se
 * autoriza) y las clases en curso ordenadas por hora de inicio, nivel e id.
 */
export const clasesParaAutorizarSchema = z.strictObject({
  hoy: fechaSchema,
  alumno: z.strictObject({ nivel: nivelNatacionSchema }),
  claseNormalPendiente: z.strictObject({ horaInicio: horaSchema, horaFin: horaSchema }).nullable(),
  clases: z.array(claseParaAutorizarSchema),
});
export type ClasesParaAutorizar = z.infer<typeof clasesParaAutorizarSchema>;
