import { z } from 'zod';
import { asistenciaDelMesSchema, mesDeAsistenciaSchema } from './asistencia';
import { diaSemanaSchema, fechaSchema, nivelNatacionSchema } from './horario';
import { estadoMensualidadSchema } from './mensualidades';
import {
  fechaDeReporteSchema,
  mensajeDelRangoDeMeses,
  mensajeDelRangoDeReporte,
  mesDeReporteSchema,
  personaDeReporteSchema,
} from './reportes';

/**
 * Reportes de asistencia y mensualidades (spec 034, entrega 034a: R4 «Asistencia general», R5 «Asistencia por alumno», R7 «Mensualidades», y las opciones de filtro). Los
 * esquemas son estrictos en todos los niveles: una consulta con un parámetro de más (también `academiaId`), repetido o con forma inválida es un 400 (criterio 4), y una
 * respuesta solo lleva lo que dice la sección «Contrato» (criterio 9): de una persona, nombres y apellidos; nunca el DNI, datos de contacto, médicos ni del apoderado.
 * Los porcentajes y los promedios viajan como texto con un decimal (`"45.0"`): se calculan con `Decimal` en la API, nunca con coma flotante.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Comunes
// ---------------------------------------------------------------------------------------------------------------------

/** Los siete reportes de asistencia y operación, en el orden de la tabla del criterio 1 (la 034a trae los tres primeros; la 034b, los cuatro últimos). */
export const NOMBRES_DE_REPORTE_DE_ASISTENCIA = [
  'ASISTENCIA_GENERAL',
  'ASISTENCIA_ALUMNO',
  'MENSUALIDADES',
  'CLASES_PARTICULARES',
  'OCUPACION_AFORO',
  'EXCEPCIONES',
  'CIERRES_RECUPERACIONES',
] as const;
export const nombreDeReporteDeAsistenciaSchema = z.enum(NOMBRES_DE_REPORTE_DE_ASISTENCIA);
export type NombreDeReporteDeAsistencia = z.infer<typeof nombreDeReporteDeAsistenciaSchema>;

/** El alcance con el que se lee un reporte de asistencia (criterio 1): `TODO` (administrador y secretaria) o `SUS_CLASES` (el entrenador, solo en R4). */
export const ALCANCES_DE_REPORTE_DE_ASISTENCIA = ['TODO', 'SUS_CLASES'] as const;
export const alcanceDeReporteDeAsistenciaSchema = z.enum(ALCANCES_DE_REPORTE_DE_ASISTENCIA);
export type AlcanceDeReporteDeAsistencia = z.infer<typeof alcanceDeReporteDeAsistenciaSchema>;

const horaSchema = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'La hora debe tener el formato HH:MM.');
const cantidadSchema = z.number('Debe ser un número.').int().nonnegative();
/** Un porcentaje o un promedio: texto con un decimal («45.0»). */
const decimalDeUnDigitoSchema = z.string().regex(/^[0-9]+\.[0-9]$/, 'Debe ser un número con un decimal.');

/** `{ id, nivel, diaSemana, horaInicio, horaFin }`: una clase en un reporte, sin nada más (la hora es la de la clase, en Lima). */
export const claseDeReporteSchema = z.strictObject({
  id: z.uuid(),
  nivel: nivelNatacionSchema,
  diaSemana: diaSemanaSchema,
  horaInicio: horaSchema,
  horaFin: horaSchema,
});
export type ClaseDeReporte = z.infer<typeof claseDeReporteSchema>;

/** La cabecera común de la respuesta (como la de la 033, con el alcance `TODO` o `SUS_CLASES`). */
const cabeceraDe = <
  R extends NombreDeReporteDeAsistencia,
  F extends z.ZodType,
  P extends z.ZodType = typeof fechaSchema,
>(
  reporte: R,
  filtros: F,
  periodo: P = fechaSchema as unknown as P,
) => ({
  reporte: z.literal(reporte),
  /** El periodo aplicado: días `AAAA-MM-DD`; en R5 y R7, meses `AAAA-MM`. */
  desde: periodo,
  hasta: periodo,
  /** El «ahora» de la lectura, ISO 8601. */
  generadoEn: z.iso.datetime(),
  alcance: alcanceDeReporteDeAsistenciaSchema,
  /** Los filtros aplicados que existen en la academia, o `null` si no hay ninguno. */
  filtros: filtros.nullable(),
});

// ---------------------------------------------------------------------------------------------------------------------
// Las consultas (estrictas)
// ---------------------------------------------------------------------------------------------------------------------

type ConPeriodo = { desde?: string | undefined; hasta?: string | undefined };

/** Si los dos extremos vienen y son fechas válidas, comprueba el rango de días (error en `desde`). Con uno solo, el otro sale del valor por omisión y lo comprueba la API con el reloj. */
function comprobarElRangoDeDias(filtro: ConPeriodo, contexto: z.core.$RefinementCtx): void {
  if (!fechaSchema.safeParse(filtro.desde).success || !fechaSchema.safeParse(filtro.hasta).success) return;
  const mensaje = mensajeDelRangoDeReporte(filtro.desde as string, filtro.hasta as string);
  if (mensaje !== null) contexto.addIssue({ code: 'custom', path: ['desde'], message: mensaje });
}

/** Lo mismo para el rango de meses de R5. */
function comprobarElRangoDeMeses(filtro: ConPeriodo, contexto: z.core.$RefinementCtx): void {
  if (!mesDeReporteSchema.safeParse(filtro.desde).success || !mesDeReporteSchema.safeParse(filtro.hasta).success)
    return;
  const mensaje = mensajeDelRangoDeMeses(filtro.desde as string, filtro.hasta as string);
  if (mensaje !== null) contexto.addIssue({ code: 'custom', path: ['desde'], message: mensaje });
}

/** Una hora `HH:MM` de filtro (la hora de inicio de las clases). */
export const horaDeFiltroSchema = z
  .string('La hora debe ser un texto HH:MM.')
  .regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'La hora debe tener el formato HH:MM.');

/** `GET /api/reportes/asistencia-general` (R4, criterios 4, 11 y 15): el rango de días y los filtros de la clase. */
export const consultaAsistenciaGeneralSchema = z
  .strictObject({
    desde: fechaDeReporteSchema.optional(),
    hasta: fechaDeReporteSchema.optional(),
    claseId: z.uuid('La clase no es válida.').optional(),
    nivel: nivelNatacionSchema.optional(),
    horaInicio: horaDeFiltroSchema.optional(),
    entrenadorId: z.uuid('El entrenador no es válido.').optional(),
  })
  .superRefine(comprobarElRangoDeDias);
export type ConsultaAsistenciaGeneral = z.infer<typeof consultaAsistenciaGeneralSchema>;

/**
 * `GET /api/reportes/asistencia-alumno` (R5, criterios 8 y 11 a): el alumno y el rango de meses `AAAA-MM`. `alumnoId` es un texto cualquiera: uno que no es UUID responde el mismo
 * 404 que uno que no existe (criterio 8), nunca un 400.
 */
export const consultaAsistenciaAlumnoSchema = z
  .strictObject({
    alumnoId: z.string('El alumno debe ser un texto.'),
    desde: mesDeReporteSchema.optional(),
    hasta: mesDeReporteSchema.optional(),
  })
  .superRefine(comprobarElRangoDeMeses);
export type ConsultaAsistenciaAlumno = z.infer<typeof consultaAsistenciaAlumnoSchema>;

/** `GET /api/reportes/mensualidades` (R7, criterios 11 b y 21): un solo mes y los filtros del listado de la 010b. */
export const consultaMensualidadesSchema = z.strictObject({
  mes: mesDeReporteSchema.optional(),
  estado: estadoMensualidadSchema.optional(),
  planId: z.uuid('El plan no es válido.').optional(),
  nivel: nivelNatacionSchema.optional(),
  claseId: z.uuid('La clase no es válida.').optional(),
});
export type ConsultaMensualidades = z.infer<typeof consultaMensualidadesSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// R4 · Asistencia general
// ---------------------------------------------------------------------------------------------------------------------

/** Los dos tipos de sesión (criterio 15): una clase normal o la recuperación de un cierre (017b). */
export const TIPOS_DE_SESION = ['NORMAL', 'RECUPERACION_CIERRE'] as const;
export const tipoDeSesionSchema = z.enum(TIPOS_DE_SESION);
export type TipoDeSesion = z.infer<typeof tipoDeSesionSchema>;

const CIFRAS_DE_ASISTENCIA = {
  asistentes: cantidadSchema,
  puntuales: cantidadSchema,
  tardes: cantidadSchema,
  deOtroHorario: cantidadSchema,
  recuperando: cantidadSchema,
  faltas: cantidadSchema,
} as const;

/** Una sesión: un par (clase, fecha) con al menos una asistencia de clase o una falta. Sin nombres de alumnos (P3). */
export const sesionDeReporteSchema = z.strictObject({
  fecha: fechaSchema,
  tipo: tipoDeSesionSchema,
  clase: claseDeReporteSchema,
  /** Las horas de la sesión: las de la recuperación de cierre o, si es normal, las de la clase. */
  horaInicio: horaSchema,
  horaFin: horaSchema,
  entrenador: personaDeReporteSchema,
  aforo: cantidadSchema,
  ...CIFRAS_DE_ASISTENCIA,
  porcentajeOcupacion: decimalDeUnDigitoSchema,
});
export type SesionDeReporte = z.infer<typeof sesionDeReporteSchema>;

export const asistenciaPorClaseSchema = z.strictObject({
  clase: claseDeReporteSchema,
  entrenador: personaDeReporteSchema,
  aforo: cantidadSchema,
  sesiones: cantidadSchema,
  ...CIFRAS_DE_ASISTENCIA,
  promedioPorSesion: decimalDeUnDigitoSchema,
  porcentajeOcupacion: decimalDeUnDigitoSchema,
});
export type AsistenciaPorClase = z.infer<typeof asistenciaPorClaseSchema>;

const filtrosDeAsistenciaGeneralSchema = z.strictObject({
  claseId: z.uuid().optional(),
  nivel: nivelNatacionSchema.optional(),
  horaInicio: horaSchema.optional(),
  entrenadorId: z.uuid().optional(),
});
export type FiltrosDeAsistenciaGeneral = z.infer<typeof filtrosDeAsistenciaGeneralSchema>;

export const respuestaAsistenciaGeneralSchema = z.strictObject({
  ...cabeceraDe('ASISTENCIA_GENERAL', filtrosDeAsistenciaGeneralSchema),
  sesiones: z.array(sesionDeReporteSchema),
  porClase: z.array(asistenciaPorClaseSchema),
  totales: z.strictObject({
    sesiones: cantidadSchema,
    ...CIFRAS_DE_ASISTENCIA,
    promedioPorSesion: decimalDeUnDigitoSchema,
    porcentajeOcupacion: decimalDeUnDigitoSchema,
  }),
});
export type RespuestaAsistenciaGeneral = z.infer<typeof respuestaAsistenciaGeneralSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// R5 · Asistencia por alumno
// ---------------------------------------------------------------------------------------------------------------------

const TOTALES_DE_ALUMNO = {
  asistencias: cantidadSchema,
  puntuales: cantidadSchema,
  tardes: cantidadSchema,
  faltas: cantidadSchema,
  qr: cantidadSchema,
  manuales: cantidadSchema,
} as const;
export const totalesDeAsistenciaDeAlumnoSchema = z.strictObject(TOTALES_DE_ALUMNO);
export type TotalesDeAsistenciaDeAlumno = z.infer<typeof totalesDeAsistenciaDeAlumnoSchema>;

/** Un mes de R5: la matrícula del mes y los registros son los de la consulta del mes de la 009b (criterio 20). */
export const mesDeAsistenciaDeAlumnoSchema = z.strictObject({
  mes: mesDeAsistenciaSchema,
  matricula: asistenciaDelMesSchema.shape.matricula,
  registros: asistenciaDelMesSchema.shape.registros,
  totales: totalesDeAsistenciaDeAlumnoSchema,
});
export type MesDeAsistenciaDeAlumno = z.infer<typeof mesDeAsistenciaDeAlumnoSchema>;

export const respuestaAsistenciaAlumnoSchema = z.strictObject({
  // R5 no tiene filtros: el alumno es el sujeto del reporte (DT-18).
  ...cabeceraDe('ASISTENCIA_ALUMNO', z.strictObject({}), z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/)),
  alumno: z.strictObject({
    nombres: z.string(),
    apellidos: z.string(),
    nivel: nivelNatacionSchema,
    estado: z.enum(['ALUMNO_ACTIVO', 'ALUMNO_VENCIDO', 'INACTIVO']),
  }),
  meses: z.array(mesDeAsistenciaDeAlumnoSchema),
  totales: totalesDeAsistenciaDeAlumnoSchema,
});
export type RespuestaAsistenciaAlumno = z.infer<typeof respuestaAsistenciaAlumnoSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// R7 · Mensualidades
// ---------------------------------------------------------------------------------------------------------------------

const mesTextoSchema = z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/);

/** Un alumno de R7: sin DNI, datos médicos, apoderado ni montos (criterio 9, P7). `alumnoId` va solo en el JSON, para enlazar a la ficha. */
export const alumnoConMensualidadSchema = z.strictObject({
  alumnoId: z.uuid(),
  nombres: z.string(),
  apellidos: z.string(),
  nivel: nivelNatacionSchema,
  estado: estadoMensualidadSchema,
  /** La mensualidad del mes pedido está pagada (D-42 punto 3). */
  mesPagado: z.boolean(),
  mensualidad: z.strictObject({
    mes: mesTextoSchema,
    plan: z.strictObject({ nombre: z.string() }),
    clases: z.array(z.strictObject({ diaSemana: diaSemanaSchema, horaInicio: horaSchema, horaFin: horaSchema })),
    clasesUsadas: cantidadSchema,
    clasesTotales: cantidadSchema,
  }),
  siguiente: z.strictObject({ mes: mesTextoSchema, estado: z.enum(['PAGADA', 'EN_VERIFICACION']) }).nullable(),
});
export type AlumnoConMensualidad = z.infer<typeof alumnoConMensualidadSchema>;

const filtrosDeMensualidadesSchema = z.strictObject({
  estado: estadoMensualidadSchema.optional(),
  planId: z.uuid().optional(),
  nivel: nivelNatacionSchema.optional(),
  claseId: z.uuid().optional(),
});
export type FiltrosDeMensualidades = z.infer<typeof filtrosDeMensualidadesSchema>;

export const respuestaMensualidadesSchema = z.strictObject({
  ...cabeceraDe('MENSUALIDADES', filtrosDeMensualidadesSchema, mesTextoSchema),
  alumnos: z.array(alumnoConMensualidadSchema),
  totales: z.strictObject({
    AL_DIA: cantidadSchema,
    POR_VENCER: cantidadSchema,
    VENCIDO: cantidadSchema,
    PENDIENTE_VERIFICACION: cantidadSchema,
    conMesPagado: cantidadSchema,
  }),
});
export type RespuestaMensualidades = z.infer<typeof respuestaMensualidadesSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// Opciones
// ---------------------------------------------------------------------------------------------------------------------

/** `GET /api/reportes/opciones-asistencia` no recibe ningún parámetro (criterio 34): cualquiera, también repetido o vacío, es un 400. */
export const consultaOpcionesDeAsistenciaSchema = z.strictObject({});
export type ConsultaOpcionesDeAsistencia = z.infer<typeof consultaOpcionesDeAsistenciaSchema>;

/** Lo que cada alcance puede elegir en los filtros (criterio 34). Sin DNI ni alumnos. */
export const respuestaOpcionesDeAsistenciaSchema = z.strictObject({
  reportes: z.array(nombreDeReporteDeAsistenciaSchema),
  clases: z.array(
    z.strictObject({
      ...claseDeReporteSchema.shape,
      activa: z.boolean(),
      entrenador: personaDeReporteSchema,
    }),
  ),
  entrenadores: z.array(z.strictObject({ id: z.uuid(), nombres: z.string(), apellidos: z.string() })),
  planes: z.array(z.strictObject({ id: z.uuid(), nombre: z.string(), activo: z.boolean() })),
});
export type RespuestaOpcionesDeAsistencia = z.infer<typeof respuestaOpcionesDeAsistenciaSchema>;
