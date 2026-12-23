import { z } from 'zod';
import { estadoConCarnetSchema } from './carnet';
import { diaDelCalendarioSchema, diaSemanaSchema, fechaSchema, nivelNatacionSchema } from './horario';
import { GRADOS_COLEGIO, mesSchema, PARENTESCOS, TIPOS_SANGRE } from './inscripcion';
import { contarVisibles } from './texto';

/**
 * El panel del entrenador y la ficha del alumno (spec 012; HU-18, HU-20, RN-18, RN-21, DR-1, DR-6). Solo lectura. Todos los esquemas son estrictos: si el servicio armara una
 * clave de más (el DNI, la fecha de nacimiento, un teléfono o un correo del alumno, el DNI del apoderado, un pago, un token…), falla en lugar de filtrarla (RNF-05, Ley 29733).
 */

const contadorSchema = z.number().int().min(0);
const horaSchema = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'La hora debe tener el formato HH:MM.');

/** `true` si el texto tiene al menos un carácter visible (no cuentan los espacios ni los caracteres invisibles de `texto.ts`). */
export function tieneTextoVisible(texto: string | null | undefined): boolean {
  return typeof texto === 'string' && contarVisibles(texto) >= 1;
}

/**
 * El «aviso médico» de la lista de la clase (criterio 13; RN-21, DR-1): `true` si la ficha médica tiene `alergias`, `enfermedades` o `medicamentos` con al menos un carácter
 * visible; `false` sin ficha, con los tres en `null`, vacíos o solo con espacios o caracteres invisibles, y con solo el tipo de sangre, el seguro o el contacto de emergencia.
 */
export function tieneAvisoMedico(
  ficha: { alergias?: string | null; enfermedades?: string | null; medicamentos?: string | null } | null | undefined,
): boolean {
  if (ficha === null || ficha === undefined) return false;
  return (
    tieneTextoVisible(ficha.alergias) || tieneTextoVisible(ficha.enfermedades) || tieneTextoVisible(ficha.medicamentos)
  );
}

/** Un alumno en la lista de una clase del entrenador (criterio 11): solo para reconocerlo, con el aviso médico como booleano (DT-11). */
export const alumnoDeMiClaseSchema = z.strictObject({
  id: z.uuid(),
  nombres: z.string(),
  apellidos: z.string(),
  edad: contadorSchema,
  nivel: nivelNatacionSchema,
  avisoMedico: z.boolean(),
});
export type AlumnoDeMiClase = z.infer<typeof alumnoDeMiClaseSchema>;

/** Una clase del entrenador con sus alumnos de este mes (criterio 10). `inscritos` es el largo de `alumnos`. */
export const claseDeMiHorarioSchema = z.strictObject({
  id: z.uuid(),
  nivel: nivelNatacionSchema,
  diaSemana: diaSemanaSchema,
  horaInicio: horaSchema,
  horaFin: horaSchema,
  inscritos: contadorSchema,
  alumnos: z.array(alumnoDeMiClaseSchema),
});
export type ClaseDeMiHorario = z.infer<typeof claseDeMiHorarioSchema>;

/** `GET /api/mi-horario` (criterio 10). `hoy`, `diaSemanaHoy` y `mes` salen del reloj de la API en America/Lima. */
export const miHorarioSchema = z.strictObject({
  hoy: fechaSchema,
  /** De 1 (lunes) a 7 (domingo). */
  diaSemanaHoy: diaDelCalendarioSchema,
  /** El mes en curso (M), `AAAA-MM`. */
  mes: mesSchema,
  clases: z.array(claseDeMiHorarioSchema),
});
export type MiHorario = z.infer<typeof miHorarioSchema>;

/** Los estados de un alumno en la asistencia de hoy de una clase (025b, criterio 33). */
export const ESTADOS_ASISTENCIA_DE_HOY = ['PUNTUAL', 'TARDE', 'FALTA', 'SIN_REGISTRO'] as const;
export const estadoAsistenciaDeHoySchema = z.enum(ESTADOS_ASISTENCIA_DE_HOY);
export type EstadoAsistenciaDeHoy = z.infer<typeof estadoAsistenciaDeHoySchema>;

/** Un alumno en la asistencia de hoy de una clase: solo su id, el estado y la hora de llegada (`HH:MM` de Lima, no nula si y solo si es `PUNTUAL` o `TARDE`). */
export const alumnoDeLaAsistenciaDeHoySchema = z
  .strictObject({
    alumnoId: z.uuid(),
    estado: estadoAsistenciaDeHoySchema,
    horaLlegada: horaSchema.nullable(),
  })
  .superRefine((alumno, contexto) => {
    const conAsistencia = alumno.estado === 'PUNTUAL' || alumno.estado === 'TARDE';
    if (conAsistencia !== (alumno.horaLlegada !== null)) {
      contexto.addIssue({
        code: 'custom',
        path: ['horaLlegada'],
        message: 'La hora de llegada va solo con una asistencia (PUNTUAL o TARDE).',
      });
    }
  });
export type AlumnoDeLaAsistenciaDeHoy = z.infer<typeof alumnoDeLaAsistenciaDeHoySchema>;

/**
 * `GET /api/mi-horario/asistencia-de-hoy` (025b, criterio 33; P16): por cada clase del entrenador que es hoy, sus alumnos (los mismos de `GET /api/mi-horario`) con su asistencia
 * de hoy. Sin nombres, DNI, edad, método, motivo ni quién registró: los nombres ya llegan por `miHorarioSchema`.
 */
export const asistenciaDeHoySchema = z.strictObject({
  hoy: fechaSchema,
  /** De 1 (lunes) a 7 (domingo). */
  diaSemanaHoy: diaDelCalendarioSchema,
  clases: z.array(z.strictObject({ claseId: z.uuid(), alumnos: z.array(alumnoDeLaAsistenciaDeHoySchema) })),
});
export type AsistenciaDeHoy = z.infer<typeof asistenciaDeHoySchema>;

/** La ficha médica tal como la ven el entrenador y recepción (RN-21): los textos opcionales en `null` si no hay. Sin los textos validados de la inscripción: solo se muestran. */
export const fichaMedicaVisibleSchema = z.strictObject({
  /** `null` si no se indicó (lote 037, cambio 4); `NO_SABE` si la persona respondió que no lo sabe. */
  tipoSangre: z.enum(TIPOS_SANGRE).nullable(),
  alergias: z.string().nullable(),
  enfermedades: z.string().nullable(),
  medicamentos: z.string().nullable(),
  seguro: z.string().nullable(),
  /** `null` si la inscripción no trajo contacto de emergencia (opcional desde el lote 029). */
  contactoEmergencia: z.strictObject({ nombre: z.string(), telefono: z.string() }).nullable(),
});
export type FichaMedicaVisible = z.infer<typeof fichaMedicaVisibleSchema>;

/** `GET /api/mis-alumnos/{id}` (criterio 14; DR-1): sin DNI, fecha de nacimiento, contacto, dirección ni colegio del alumno; del apoderado, solo lo necesario para una emergencia. */
export const fichaDelEntrenadorSchema = z.strictObject({
  hoy: fechaSchema,
  /** `[M, M−1]`, del más nuevo al más viejo. */
  mesesDeAsistencia: z.tuple([mesSchema, mesSchema]),
  alumno: z.strictObject({
    id: z.uuid(),
    nombres: z.string(),
    apellidos: z.string(),
    edad: contadorSchema,
    esMenor: z.boolean(),
    nivel: nivelNatacionSchema,
    /** `data:image/jpeg;base64,…` o `null` si no tiene o no se pudo leer. */
    foto: z.string().nullable(),
  }),
  fichaMedica: fichaMedicaVisibleSchema.nullable(),
  apoderado: z
    .strictObject({
      nombres: z.string(),
      apellidos: z.string(),
      parentesco: z.enum(PARENTESCOS),
      telefono: z.string(),
    })
    .nullable(),
  /** Las clases del entrenador que el alumno tiene en su matrícula de M, por día y hora. */
  clases: z.array(
    z.strictObject({
      id: z.uuid(),
      nivel: nivelNatacionSchema,
      diaSemana: diaSemanaSchema,
      horaInicio: horaSchema,
      horaFin: horaSchema,
    }),
  ),
});
export type FichaDelEntrenador = z.infer<typeof fichaDelEntrenadorSchema>;

/** `GET /api/alumnos/{id}/ficha` (criterio 21; DR-6): la ficha completa para el administrador y la secretaria. Sin consentimientos, QR, foto, seguimiento, pagos ni montos. */
export const fichaDelPersonalSchema = z.strictObject({
  alumno: z.strictObject({
    id: z.uuid(),
    dni: z.string(),
    nombres: z.string(),
    apellidos: z.string(),
    fechaNacimiento: fechaSchema,
    edad: contadorSchema,
    esMenor: z.boolean(),
    telefono: z.string(),
    correo: z.string().nullable(),
    direccion: z.string().nullable(),
    gradoColegio: z.enum(GRADOS_COLEGIO).nullable(),
    nivel: nivelNatacionSchema,
    estado: estadoConCarnetSchema,
  }),
  fichaMedica: fichaMedicaVisibleSchema.nullable(),
  apoderado: z
    .strictObject({
      nombres: z.string(),
      apellidos: z.string(),
      dni: z.string(),
      parentesco: z.enum(PARENTESCOS),
      telefono: z.string(),
      correo: z.string().nullable(),
    })
    .nullable(),
});
export type FichaDelPersonal = z.infer<typeof fichaDelPersonalSchema>;
