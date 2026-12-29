import { z } from 'zod';
import {
  asistenciaDelMesSchema,
  estadoLlegadaSchema,
  mesDeAsistenciaSchema,
  metodoAsistenciaSchema,
} from './asistencia';
import {
  cifrasDeEntrenadorSchema,
  claseDeRegistroDeEntrenadorSchema,
  resultadoDeSesionDeEntrenadorSchema,
} from './asistencia-entrenadores';
import { diaDeCalendario, fechaDeDiaDeCalendario, metodoPagoSchema } from './caja';
import { estadoCierreSchema, motivoCierreSchema } from './cierres';
import { estadoClaseParticularSchema } from './clases-particulares';
import { montoDeLecturaSchema } from './dinero';
import { diaDelCalendarioSchema, diaSemanaSchema, fechaSchema, nivelNatacionSchema } from './horario';
import { estadoMensualidadSchema } from './mensualidades';
import { estadoPagoSchema } from './pagos';
import { estadoVisibleAgendadaSchema, estadoVisibleRecuperableSchema } from './recuperables';
import {
  fechaDeReporteSchema,
  mensajeDelRangoDeMeses,
  mensajeDelRangoDeReporte,
  mesDeReporteSchema,
  personaDeReporteSchema,
  sumarMesesAUnaFecha,
  ultimoDiaDelPeriodo,
} from './reportes';

/**
 * Reportes de asistencia y operación (spec 034, entrega 034a: R4 «Asistencia general», R5 «Asistencia por alumno», R7 «Mensualidades» y las opciones de filtro; entrega 034b: R10 «Clases
 * particulares», R11 «Ocupación por hora», R13 «Excepciones del administrador» y R15 «Cierres y recuperaciones»; y R6 «Asistencia de entrenadores», spec 035b). Los
 * esquemas son estrictos en todos los niveles: una consulta con un parámetro de más (también `academiaId`), repetido o con forma inválida es un 400 (criterio 4), y una
 * respuesta solo lleva lo que dice la sección «Contrato» (criterio 9): de una persona, nombres y apellidos; nunca el DNI, datos de contacto, médicos ni del apoderado.
 * Los porcentajes y los promedios viajan como texto con un decimal (`"45.0"`): se calculan con `Decimal` en la API, nunca con coma flotante.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Comunes
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Los ocho reportes de asistencia y operación, en el orden de la tabla del criterio 1 (la 034a trae los tres primeros; la 034b, los cuatro siguientes; la 035b, R6 «Asistencia de entrenadores», al final).
 */
export const NOMBRES_DE_REPORTE_DE_ASISTENCIA = [
  'ASISTENCIA_GENERAL',
  'ASISTENCIA_ALUMNO',
  'MENSUALIDADES',
  'CLASES_PARTICULARES',
  'OCUPACION_AFORO',
  'EXCEPCIONES',
  'CIERRES_RECUPERACIONES',
  'ASISTENCIA_ENTRENADORES',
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

/** La clase de una sesión de R4: `id` es `null` en la sesión de un horario sin clase con entrenador (038a, criterio 12). */
export const claseDeSesionDeReporteSchema = claseDeReporteSchema.extend({ id: z.uuid().nullable() });
export type ClaseDeSesionDeReporte = z.infer<typeof claseDeSesionDeReporteSchema>;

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
  clase: claseDeSesionDeReporteSchema,
  /** Las horas de la sesión: las de la recuperación de cierre o, si es normal, las de la clase. */
  horaInicio: horaSchema,
  horaFin: horaSchema,
  /** `null` en una sesión sin clase (038a, criterio 12): no entra en `porClase`. */
  entrenador: personaDeReporteSchema.nullable(),
  ...CIFRAS_DE_ASISTENCIA,
});
export type SesionDeReporte = z.infer<typeof sesionDeReporteSchema>;

export const asistenciaPorClaseSchema = z.strictObject({
  clase: claseDeReporteSchema,
  entrenador: personaDeReporteSchema,
  sesiones: cantidadSchema,
  ...CIFRAS_DE_ASISTENCIA,
  promedioPorSesion: decimalDeUnDigitoSchema,
});
export type AsistenciaPorClase = z.infer<typeof asistenciaPorClaseSchema>;

/** Un día y hora con sesiones en el rango (038b, criterio 36): `cupo` es el de ahora (`null` = cerrada) y `porcentajeOcupacion` = asistentes × 100 ÷ (cupo × fechas). */
export const asistenciaPorHoraSchema = z.strictObject({
  /** El de la fecha de las sesiones: admite el domingo para que un registro antiguo con esa fecha salga y no rompa el reporte. */
  diaSemana: diaDelCalendarioSchema,
  horaInicio: horaSchema,
  /** Cuántos días distintos hubo. */
  fechas: cantidadSchema,
  cupo: cantidadSchema.nullable(),
  asistentes: cantidadSchema,
  promedioPorFecha: decimalDeUnDigitoSchema,
  porcentajeOcupacion: decimalDeUnDigitoSchema.nullable(),
});
export type AsistenciaPorHora = z.infer<typeof asistenciaPorHoraSchema>;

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
  /** `null` con un filtro de clase, nivel o entrenador y en el alcance `SUS_CLASES` (criterio 36): mediría una parte contra el cupo de todos. */
  porHora: z.array(asistenciaPorHoraSchema).nullable(),
  totales: z.strictObject({
    sesiones: cantidadSchema,
    ...CIFRAS_DE_ASISTENCIA,
    promedioPorSesion: decimalDeUnDigitoSchema,
    /** La de las horas abiertas de `porHora` (sus asistentes sobre cupo × días); `null` sin `porHora` o sin ninguna hora abierta. */
    porcentajeOcupacion: decimalDeUnDigitoSchema.nullable(),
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

// ---------------------------------------------------------------------------------------------------------------------
// 034b · El periodo con futuro acotado (R10 y R15, criterio 11 d)
// ---------------------------------------------------------------------------------------------------------------------

export const MENSAJE_FECHA_MUY_FUTURA_DE_REPORTE = 'La fecha no puede ser posterior a dentro de 12 meses.';

/** El último día del mes de `hoy` (`AAAA-MM-DD`). */
export function ultimoDiaDelMesDeHoy(hoy: string): string {
  return fechaDeDiaDeCalendario(diaDeCalendario(sumarMesesAUnaFecha(`${hoy.slice(0, 7)}-01`, 1)) - 1);
}

/**
 * El rango de R10 y R15 (criterio 11 d): sin `hasta`, el último día del mes de hoy; sin `desde`, el día 1 del mes de `hasta`. Como `rangoDeReporte`, pero con el futuro
 * permitido: las clases particulares y los cierres se programan por adelantado. No valida nada: `errorDelRangoConFuturo` lo hace.
 */
export function rangoConFuturo(
  filtro: { readonly desde?: string | undefined; readonly hasta?: string | undefined },
  hoy: string,
): { desde: string; hasta: string } {
  const hasta = filtro.hasta ?? ultimoDiaDelMesDeHoy(hoy);
  return { desde: filtro.desde ?? `${hasta.slice(0, 7)}-01`, hasta };
}

/** El primer error del rango de R10 y R15: `hasta` posterior a hoy + 12 meses − 1 día (en `hasta`), o el del rango de 12 meses (en `desde`). `null` si vale. */
export function errorDelRangoConFuturo(
  rango: { readonly desde: string; readonly hasta: string },
  hoy: string,
): { campo: 'desde' | 'hasta'; mensaje: string } | null {
  if (rango.hasta > ultimoDiaDelPeriodo(hoy)) return { campo: 'hasta', mensaje: MENSAJE_FECHA_MUY_FUTURA_DE_REPORTE };
  const mensaje = mensajeDelRangoDeReporte(rango.desde, rango.hasta);
  return mensaje === null ? null : { campo: 'desde', mensaje };
}

// ---------------------------------------------------------------------------------------------------------------------
// 034b · Las consultas (estrictas)
// ---------------------------------------------------------------------------------------------------------------------

/** `GET /api/reportes/clases-particulares` (R10, criterios 11 d y 23): el rango (con futuro acotado), el entrenador y el estado de la clase. */
export const consultaClasesParticularesDeReporteSchema = z
  .strictObject({
    desde: fechaDeReporteSchema.optional(),
    hasta: fechaDeReporteSchema.optional(),
    entrenadorId: z.uuid('El entrenador no es válido.').optional(),
    estado: estadoClaseParticularSchema.optional(),
  })
  .superRefine(comprobarElRangoDeDias);
export type ConsultaClasesParticularesDeReporte = z.infer<typeof consultaClasesParticularesDeReporteSchema>;

/**
 * `GET /api/reportes/ocupacion-aforo` (R11 «Ocupación por hora», criterios 11 c y 25; 038b, criterio 37): sin periodo (siempre es el mes de hoy) y los filtros de día y hora (los de clase, nivel y entrenador ya no existen). `mes`, `desde` y `hasta` se declaran para que un valor
 * suyo sea un 400 que los nombra («R11 no tiene periodo»), y no el error anónimo de un parámetro de más.
 */
const MENSAJE_SIN_PERIODO = 'La ocupación por hora no tiene periodo: siempre es la del mes de hoy.';
/** El día de filtro llega como texto en la dirección: de `1` (lunes) a `6` (sábado). */
const diaDeFiltroSchema = z
  .string('El día debe ser un número de 1 a 6.')
  .regex(/^[1-6]$/, 'El día debe ser un número de 1 (lunes) a 6 (sábado).')
  .transform((texto) => Number(texto) as 1 | 2 | 3 | 4 | 5 | 6);
export const consultaOcupacionDeAforoSchema = z.strictObject({
  diaSemana: diaDeFiltroSchema.optional(),
  horaInicio: horaDeFiltroSchema.optional(),
  mes: z.never(MENSAJE_SIN_PERIODO).optional(),
  desde: z.never(MENSAJE_SIN_PERIODO).optional(),
  hasta: z.never(MENSAJE_SIN_PERIODO).optional(),
});
export type ConsultaOcupacionDeAforo = z.infer<typeof consultaOcupacionDeAforoSchema>;

/** Los cuatro tipos de excepción de R13 (criterio 27). */
export const TIPOS_DE_EXCEPCION = ['RECUPERABLE', 'RECUPERACION', 'FUERA_HORARIO', 'AJUSTE_MONTO'] as const;
export const tipoDeExcepcionSchema = z.enum(TIPOS_DE_EXCEPCION);
export type TipoDeExcepcion = z.infer<typeof tipoDeExcepcionSchema>;

/** `GET /api/reportes/excepciones` (R13, criterios 11 y 27): el rango de días hasta hoy y el tipo. */
export const consultaExcepcionesSchema = z
  .strictObject({
    desde: fechaDeReporteSchema.optional(),
    hasta: fechaDeReporteSchema.optional(),
    tipo: tipoDeExcepcionSchema.optional(),
  })
  .superRefine(comprobarElRangoDeDias);
export type ConsultaExcepciones = z.infer<typeof consultaExcepcionesSchema>;

/** `GET /api/reportes/cierres-recuperaciones` (R15, criterios 11 d y 29): el rango, con futuro acotado. */
export const consultaCierresYRecuperacionesSchema = z
  .strictObject({
    desde: fechaDeReporteSchema.optional(),
    hasta: fechaDeReporteSchema.optional(),
  })
  .superRefine(comprobarElRangoDeDias);
export type ConsultaCierresYRecuperaciones = z.infer<typeof consultaCierresYRecuperacionesSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// R10 · Clases particulares
// ---------------------------------------------------------------------------------------------------------------------

/** El último pago de la clase, como en la 016: solo su método, su estado y su monto (nunca el número de operación ni el comprobante). */
export const pagoDeClaseParticularDeReporteSchema = z.strictObject({
  metodo: metodoPagoSchema,
  estado: estadoPagoSchema,
  monto: montoDeLecturaSchema,
});

export const claseParticularDeReporteSchema = z.strictObject({
  fecha: fechaSchema,
  horaInicio: horaSchema,
  horaFin: horaSchema,
  duracionMinutos: cantidadSchema,
  alumno: personaDeReporteSchema,
  entrenador: personaDeReporteSchema,
  estado: estadoClaseParticularSchema,
  precio: montoDeLecturaSchema,
  pago: pagoDeClaseParticularDeReporteSchema.nullable(),
});
export type ClaseParticularDeReporte = z.infer<typeof claseParticularDeReporteSchema>;

/**
 * Las cifras de R10 (criterio 23). `generadas` son todas las del rango (también las canceladas); `autorizadas`, las que llegaron a autorizarse (`AUTORIZADA`, `PAGADA` y
 * `REALIZADA`, el embudo generadas → autorizadas → cobradas → realizadas); `cobradas`, las `PAGADA` o `REALIZADA`; `realizadas`, las `REALIZADA`; `canceladas`, las `CANCELADA`;
 * `montoCobrado`, la suma de los pagos confirmados de las cobradas (con `Decimal`).
 */
const CIFRAS_DE_CLASES_PARTICULARES = {
  generadas: cantidadSchema,
  autorizadas: cantidadSchema,
  cobradas: cantidadSchema,
  realizadas: cantidadSchema,
  canceladas: cantidadSchema,
  montoCobrado: montoDeLecturaSchema,
} as const;

export const clasesParticularesPorEntrenadorSchema = z.strictObject({
  entrenador: personaDeReporteSchema,
  ...CIFRAS_DE_CLASES_PARTICULARES,
});
export type ClasesParticularesPorEntrenador = z.infer<typeof clasesParticularesPorEntrenadorSchema>;

export const totalesDeClasesParticularesSchema = z.strictObject(CIFRAS_DE_CLASES_PARTICULARES);
export type TotalesDeClasesParticulares = z.infer<typeof totalesDeClasesParticularesSchema>;

const filtrosDeClasesParticularesSchema = z.strictObject({
  entrenadorId: z.uuid().optional(),
  estado: estadoClaseParticularSchema.optional(),
});
export type FiltrosDeClasesParticulares = z.infer<typeof filtrosDeClasesParticularesSchema>;

export const respuestaClasesParticularesDeReporteSchema = z.strictObject({
  ...cabeceraDe('CLASES_PARTICULARES', filtrosDeClasesParticularesSchema),
  clases: z.array(claseParticularDeReporteSchema),
  porEntrenador: z.array(clasesParticularesPorEntrenadorSchema),
  totales: totalesDeClasesParticularesSchema,
});
export type RespuestaClasesParticularesDeReporte = z.infer<typeof respuestaClasesParticularesDeReporteSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// R11 · Ocupación por hora
// ---------------------------------------------------------------------------------------------------------------------

/** Un día y una hora del mes de hoy (criterio 37): `ocupados` = `pagados` + `reservados` + `extras`; `cupo` `null` si está cerrada (solo sale con gente); `libres` nunca baja de 0. */
export const ocupacionPorHoraDeReporteSchema = z.strictObject({
  diaSemana: diaSemanaSchema,
  horaInicio: horaSchema,
  horaFin: horaSchema,
  cupo: cantidadSchema.nullable(),
  pagados: cantidadSchema,
  reservados: cantidadSchema,
  extras: cantidadSchema,
  ocupados: cantidadSchema,
  libres: cantidadSchema,
  porcentajeOcupacion: decimalDeUnDigitoSchema.nullable(),
});
export type OcupacionPorHoraDeReporte = z.infer<typeof ocupacionPorHoraDeReporteSchema>;

const filtrosDeOcupacionSchema = z.strictObject({
  diaSemana: diaSemanaSchema.optional(),
  horaInicio: horaSchema.optional(),
});
export type FiltrosDeOcupacion = z.infer<typeof filtrosDeOcupacionSchema>;

export const respuestaOcupacionDeAforoSchema = z.strictObject({
  ...cabeceraDe('OCUPACION_AFORO', filtrosDeOcupacionSchema, mesTextoSchema),
  horas: z.array(ocupacionPorHoraDeReporteSchema),
  totales: z.strictObject({
    horas: cantidadSchema,
    /** La suma de los cupos de las horas abiertas de las filas. */
    cupo: cantidadSchema,
    ocupados: cantidadSchema,
    libres: cantidadSchema,
    /** Los ocupados de las horas abiertas sobre `cupo`; `null` si no hay ninguna abierta. */
    porcentajeOcupacion: decimalDeUnDigitoSchema.nullable(),
  }),
});
export type RespuestaOcupacionDeAforo = z.infer<typeof respuestaOcupacionDeAforoSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// R13 · Excepciones del administrador
// ---------------------------------------------------------------------------------------------------------------------

const baseDeExcepcion = {
  fecha: fechaSchema,
  hora: horaSchema,
  alumno: personaDeReporteSchema,
  /** Quien la hizo: el administrador o la secretaria. */
  registradoPor: personaDeReporteSchema,
  /** El motivo escrito al hacerla, o `null` si ese tipo no lo guarda (la recuperación agendada). */
  motivo: z.string().nullable(),
} as const;

/** Una excepción con su `detalle` según el tipo (criterio 27). */
export const excepcionDeReporteSchema = z.discriminatedUnion('tipo', [
  z.strictObject({
    ...baseDeExcepcion,
    tipo: z.literal('RECUPERABLE'),
    detalle: z.strictObject({
      mesOrigen: mesTextoSchema,
      cantidad: cantidadSchema,
      usadas: cantidadSchema,
      fechaLimite: fechaSchema,
      estado: estadoVisibleRecuperableSchema,
    }),
  }),
  z.strictObject({
    ...baseDeExcepcion,
    tipo: z.literal('RECUPERACION'),
    detalle: z.strictObject({ clase: claseDeReporteSchema, fecha: fechaSchema, estado: estadoVisibleAgendadaSchema }),
  }),
  z.strictObject({
    ...baseDeExcepcion,
    tipo: z.literal('FUERA_HORARIO'),
    detalle: z.strictObject({ clase: claseDeReporteSchema, horaLlegada: horaSchema }),
  }),
  z.strictObject({
    ...baseDeExcepcion,
    tipo: z.literal('AJUSTE_MONTO'),
    detalle: z.strictObject({
      mes: mesTextoSchema,
      plan: z.strictObject({ nombre: z.string() }),
      montoCalculado: montoDeLecturaSchema,
      /** El ajuste previo de la misma matrícula, o `null` si es el primero. */
      montoAnterior: montoDeLecturaSchema.nullable(),
      montoAjustado: montoDeLecturaSchema,
    }),
  }),
]);
export type ExcepcionDeReporte = z.infer<typeof excepcionDeReporteSchema>;

const filtrosDeExcepcionesSchema = z.strictObject({ tipo: tipoDeExcepcionSchema.optional() });
export type FiltrosDeExcepciones = z.infer<typeof filtrosDeExcepcionesSchema>;

export const respuestaExcepcionesSchema = z.strictObject({
  ...cabeceraDe('EXCEPCIONES', filtrosDeExcepcionesSchema),
  excepciones: z.array(excepcionDeReporteSchema),
  totales: z.strictObject({
    RECUPERABLE: cantidadSchema,
    RECUPERACION: cantidadSchema,
    FUERA_HORARIO: cantidadSchema,
    AJUSTE_MONTO: cantidadSchema,
  }),
});
export type RespuestaExcepciones = z.infer<typeof respuestaExcepcionesSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// R15 · Cierres y recuperaciones
// ---------------------------------------------------------------------------------------------------------------------

/** Una clase afectada por un cierre vigente: cuántos alumnos afecta (solo la cantidad, sin nombres) y su recuperación, si la tiene. */
export const claseAfectadaDeReporteSchema = z.strictObject({
  clase: claseDeReporteSchema,
  entrenador: personaDeReporteSchema,
  alumnosAfectados: cantidadSchema,
  recuperacion: z.strictObject({ fecha: fechaSchema, horaInicio: horaSchema, horaFin: horaSchema }).nullable(),
});
export type ClaseAfectadaDeReporte = z.infer<typeof claseAfectadaDeReporteSchema>;

export const cierreDeReporteDeAsistenciaSchema = z.strictObject({
  fecha: fechaSchema,
  todoElDia: z.boolean(),
  horaInicio: horaSchema.nullable(),
  horaFin: horaSchema.nullable(),
  motivo: motivoCierreSchema,
  detalle: z.string().nullable(),
  estado: estadoCierreSchema,
  anulacion: z.strictObject({ en: z.iso.datetime(), motivo: z.string() }).nullable(),
  /** Las clases afectadas de un cierre vigente; un cierre anulado sale con la lista vacía. */
  clases: z.array(claseAfectadaDeReporteSchema),
});
export type CierreDeReporteDeAsistencia = z.infer<typeof cierreDeReporteDeAsistenciaSchema>;

export const respuestaCierresYRecuperacionesSchema = z.strictObject({
  ...cabeceraDe('CIERRES_RECUPERACIONES', z.strictObject({})),
  cierres: z.array(cierreDeReporteDeAsistenciaSchema),
  totales: z.strictObject({
    cierres: cantidadSchema,
    anulados: cantidadSchema,
    clasesAfectadas: cantidadSchema,
    conRecuperacion: cantidadSchema,
    sinRecuperacion: cantidadSchema,
  }),
});
export type RespuestaCierresYRecuperaciones = z.infer<typeof respuestaCierresYRecuperacionesSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// 035b · R6 · Asistencia de entrenadores
// ---------------------------------------------------------------------------------------------------------------------

/** `GET /api/reportes/asistencia-entrenadores` (R6, criterios 23 a 25): el rango de días (como R4: hasta hoy y 12 meses; por omisión, el mes) y el entrenador. */
export const consultaAsistenciaEntrenadoresSchema = z
  .strictObject({
    desde: fechaDeReporteSchema.optional(),
    hasta: fechaDeReporteSchema.optional(),
    entrenadorId: z.uuid('El entrenador no es válido.').optional(),
  })
  .superRefine(comprobarElRangoDeDias);
export type ConsultaAsistenciaEntrenadores = z.infer<typeof consultaAsistenciaEntrenadoresSchema>;

const filtrosDeAsistenciaEntrenadoresSchema = z.strictObject({ entrenadorId: z.uuid().optional() });
export type FiltrosDeAsistenciaEntrenadores = z.infer<typeof filtrosDeAsistenciaEntrenadoresSchema>;

/** Las cifras de un entrenador en el periodo; de la persona, solo nombres y apellidos (criterio 24). */
export const asistenciaPorEntrenadorSchema = cifrasDeEntrenadorSchema.extend({ entrenador: personaDeReporteSchema });
export type AsistenciaPorEntrenador = z.infer<typeof asistenciaPorEntrenadorSchema>;

/**
 * Un registro de R6: una sesión ya terminada y no cerrada de un entrenador. En una `FALTA`, la llegada, la puntualidad y el método son `null`, y `reemplazadoPor` dice quién la cubrió (o `null`); en un
 * `REEMPLAZO`, la puntualidad es `null` (P-5). Sin motivos, DNI, QR, alumnos ni montos.
 */
export const registroDeAsistenciaDeEntrenadorSchema = z.strictObject({
  fecha: fechaSchema,
  clase: claseDeRegistroDeEntrenadorSchema,
  horaInicio: horaSchema,
  horaFin: horaSchema,
  entrenador: personaDeReporteSchema,
  resultado: resultadoDeSesionDeEntrenadorSchema,
  horaLlegada: horaSchema.nullable(),
  estadoLlegada: estadoLlegadaSchema.nullable(),
  metodo: metodoAsistenciaSchema.nullable(),
  reemplazadoPor: personaDeReporteSchema.nullable(),
});
export type RegistroDeAsistenciaDeEntrenador = z.infer<typeof registroDeAsistenciaDeEntrenadorSchema>;

export const respuestaAsistenciaEntrenadoresSchema = z.strictObject({
  ...cabeceraDe('ASISTENCIA_ENTRENADORES', filtrosDeAsistenciaEntrenadoresSchema),
  porEntrenador: z.array(asistenciaPorEntrenadorSchema),
  registros: z.array(registroDeAsistenciaDeEntrenadorSchema),
  totales: cifrasDeEntrenadorSchema,
});
export type RespuestaAsistenciaEntrenadores = z.infer<typeof respuestaAsistenciaEntrenadoresSchema>;
