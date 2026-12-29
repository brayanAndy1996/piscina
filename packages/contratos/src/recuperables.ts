import { z } from 'zod';
import { fechaSchema, nivelNatacionSchema } from './horario';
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

// ---------------------------------------------------------------------------------------------------------------------------------
// 018b · Agenda de recuperación (HU-36, RN-24, D-14, D-23): la secretaria agenda una de las clases recuperables en otra clase del mismo nivel con cupo, y la API decide todo lo demás.
// ---------------------------------------------------------------------------------------------------------------------------------

/** Lo que se guarda de una recuperación agendada (criterio 19): `AGENDADA → CANCELADA` y nada más. */
export const ESTADOS_RECUPERACION_AGENDADA = ['AGENDADA', 'CANCELADA'] as const;
export type EstadoRecuperacionAgendada = (typeof ESTADOS_RECUPERACION_AGENDADA)[number];
export const estadoRecuperacionAgendadaSchema = z.enum(ESTADOS_RECUPERACION_AGENDADA);

/** Lo que se ve de una agendada (criterio 24): `PENDIENTE` (aún no pasa), `ASISTIDA`, `FALTA` (su clase terminó sin asistencia) o `CANCELADA`. Se calcula al leer. */
export const ESTADOS_VISIBLES_AGENDADA = ['PENDIENTE', 'ASISTIDA', 'FALTA', 'CANCELADA'] as const;
export type EstadoVisibleAgendada = (typeof ESTADOS_VISIBLES_AGENDADA)[number];
export const estadoVisibleAgendadaSchema = z.enum(ESTADOS_VISIBLES_AGENDADA);

const horaSchema = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'La hora debe tener el formato HH:MM.');
const personaSchema = z.strictObject({ nombres: z.string(), apellidos: z.string() });

/**
 * `POST /api/clases-recuperables/{id}/recuperaciones` (criterio 25): la clase, la fecha y la clave del intento. Estricto: la academia, el alumno (sale de la habilitación), el estado y quién agenda no se aceptan
 * del cliente. Que la clase exista y sea de la academia, que la fecha sea de su día de la semana y que haya cupo lo decide la API.
 */
export const agendarRecuperacionSchema = z.strictObject({
  claseId: z.uuid('La clase no es válida.'),
  fecha: fechaSchema,
  claveIdempotencia: z.uuid('La clave de la agenda no es válida.'),
});
export type AgendarRecuperacion = z.infer<typeof agendarRecuperacionSchema>;

/** `POST /api/recuperaciones-agendadas/{id}/cancelacion` (criterio 26): el motivo, de 3 a 200 caracteres visibles. Estricto; no lleva clave (cancelar dos veces responde lo mismo). */
export const cancelarRecuperacionSchema = z.strictObject({ motivo: motivoSchema });
export type CancelarRecuperacion = z.infer<typeof cancelarRecuperacionSchema>;

/** Una recuperación agendada tal como la ven recepción y la respuesta de agendar y cancelar (criterios 24 a 26). Sin la academia, el alumno, la clave, el motivo de la cancelación ni quién agendó. */
export const recuperacionAgendadaSchema = z.strictObject({
  id: z.uuid(),
  fecha: fechaSchema,
  horaInicio: horaSchema,
  horaFin: horaSchema,
  nivel: nivelNatacionSchema,
  estadoVisible: estadoVisibleAgendadaSchema,
});
export type RecuperacionAgendada = z.infer<typeof recuperacionAgendadaSchema>;

/** La respuesta de agendar (201, o 200 en el reintento con la misma clave) y de cancelar. */
export const respuestaRecuperacionAgendadaSchema = z.strictObject({ recuperacionAgendada: recuperacionAgendadaSchema });
export type RespuestaRecuperacionAgendada = z.infer<typeof respuestaRecuperacionAgendadaSchema>;

/** Una clase de la oferta de un día (criterio 24): sin el DNI ni más datos del entrenador que su nombre. `cuposRestantes` nunca es negativo. */
export const claseDeLaOfertaDeRecuperacionSchema = z.strictObject({
  id: z.uuid(),
  horaInicio: horaSchema,
  horaFin: horaSchema,
  cuposRestantes: contadorSchema,
  entrenador: personaSchema,
});
export type ClaseDeLaOfertaDeRecuperacion = z.infer<typeof claseDeLaOfertaDeRecuperacionSchema>;

/** `GET /api/clases-recuperables/{id}/oferta?fecha=AAAA-MM-DD` (criterio 24): las clases en que se puede agendar ese día (vacía si no se puede). */
export const ofertaDeRecuperacionSchema = z.strictObject({
  fecha: fechaSchema,
  clases: z.array(claseDeLaOfertaDeRecuperacionSchema),
});
export type OfertaDeRecuperacion = z.infer<typeof ofertaDeRecuperacionSchema>;

/** `GET /api/clases-recuperables/{id}` (criterio 24): la habilitación (criterio 11) con sus agendadas, por fecha y hora. */
export const detalleClaseRecuperableSchema = z.strictObject({
  claseRecuperable: claseRecuperableSchema.extend({ agendadas: z.array(recuperacionAgendadaSchema) }),
});
export type DetalleClaseRecuperable = z.infer<typeof detalleClaseRecuperableSchema>;

/** Una recuperación en el panel del alumno y del apoderado (criterio 36): sin id, sin el motivo de la cancelación y sin quién agendó. `claseExtra` solo en una clase extra de su plan (045a). */
export const miRecuperacionSchema = z.strictObject({
  fecha: fechaSchema,
  horaInicio: horaSchema,
  horaFin: horaSchema,
  nivel: nivelNatacionSchema,
  entrenador: personaSchema,
  estadoVisible: estadoVisibleAgendadaSchema,
  claseExtra: z.literal(true).optional(),
});
export type MiRecuperacion = z.infer<typeof miRecuperacionSchema>;

/** `GET /api/mi-panel/recuperaciones-agendadas` (criterio 36): hoy de Lima y las agendadas del alumno de la sesión. */
export const misRecuperacionesSchema = z.strictObject({
  hoy: fechaSchema,
  recuperaciones: z.array(miRecuperacionSchema),
});
export type MisRecuperaciones = z.infer<typeof misRecuperacionesSchema>;

/** Una recuperación en las clases del entrenador (criterio 37): la fecha, su clase y el nombre de quien recupera; sin ids, DNI, ficha médica ni apoderado. */
export const recuperacionDelEntrenadorSchema = z.strictObject({
  fecha: fechaSchema,
  clase: z.strictObject({ horaInicio: horaSchema, horaFin: horaSchema, nivel: nivelNatacionSchema }),
  alumno: personaSchema,
});
export type RecuperacionDelEntrenador = z.infer<typeof recuperacionDelEntrenadorSchema>;

/** `GET /api/mi-horario/recuperaciones` (criterio 37): hoy de Lima y las recuperaciones agendadas desde hoy en las clases del entrenador. */
export const recuperacionesDelEntrenadorSchema = z.strictObject({
  hoy: fechaSchema,
  recuperaciones: z.array(recuperacionDelEntrenadorSchema),
});
export type RecuperacionesDelEntrenador = z.infer<typeof recuperacionesDelEntrenadorSchema>;

// ---------------------------------------------------------------------------------------------------------------------------------
// 045a · Clases extra (D-43 punto 15): clases del mes en curso, fuera de su horario, para completar el plan. La API decide todo; la web no calcula cuántas faltan.
// ---------------------------------------------------------------------------------------------------------------------------------

/** Cuántas clases se pueden asignar y quitar como mucho en un solo pedido (la suma de las dos listas). */
export const MAXIMO_DE_CAMBIOS_DE_CLASES_EXTRA = 50;

/**
 * `POST /api/alumnos/{id}/clases-extra` (criterios 5, 10 y 21): las clases que se asignan (cada una con su clave de idempotencia) y los ids de las extras que se quitan; de 1 a 50 en total, todo o nada. Estricto.
 */
export const cambiarClasesExtraSchema = z
  .strictObject({
    asignar: z.array(
      z.strictObject({
        claseId: z.uuid('La clase no es válida.'),
        fecha: fechaSchema,
        claveIdempotencia: z.uuid('La clave de la clase extra no es válida.'),
      }),
    ),
    quitar: z.array(z.uuid('La clase extra no es válida.')),
  })
  .superRefine((datos, contexto) => {
    const total = datos.asignar.length + datos.quitar.length;
    if (total < 1 || total > MAXIMO_DE_CAMBIOS_DE_CLASES_EXTRA) {
      contexto.addIssue({
        code: 'custom',
        path: ['asignar'],
        message: `Asigna o quita de 1 a ${MAXIMO_DE_CAMBIOS_DE_CLASES_EXTRA} clases a la vez.`,
      });
    }
    const claves = datos.asignar.map((pedida) => pedida.claveIdempotencia.toLowerCase());
    if (new Set(claves).size !== claves.length) {
      contexto.addIssue({ code: 'custom', path: ['asignar'], message: 'Cada clase lleva su propia clave.' });
    }
  });
export type CambiarClasesExtra = z.infer<typeof cambiarClasesExtraSchema>;

/**
 * El mes en curso del alumno (criterio 4): las clases de su plan, las que usó, las que le quedan, cuántas de sus sesiones por venir son de su horario (con las recuperaciones de cierre), cuántas son extras,
 * cuántas faltan programar y el último día en que se pueden programar.
 */
export const mesDeClasesExtraSchema = z.strictObject({
  clasesTotales: contadorSchema,
  clasesUsadas: contadorSchema,
  restantes: contadorSchema,
  enSuHorario: contadorSchema,
  extras: contadorSchema,
  porAsignar: contadorSchema,
  hasta: fechaSchema,
});
export type MesDeClasesExtra = z.infer<typeof mesDeClasesExtraSchema>;

/**
 * `GET /api/alumnos/{id}/clases-extra` y la respuesta del `POST`: hoy de Lima, el mes (`null` sin mensualidad vigente) y las extras de esa mensualidad (de todos los estados), por fecha y hora.
 */
export const clasesExtraDelAlumnoSchema = z.strictObject({
  hoy: fechaSchema,
  mes: mesDeClasesExtraSchema.nullable(),
  clasesExtra: z.array(recuperacionAgendadaSchema),
});
export type ClasesExtraDelAlumno = z.infer<typeof clasesExtraDelAlumnoSchema>;

/** `GET /api/alumnos/{id}/clases-extra/oferta`: las clases que se pueden asignar de hoy a `hasta`, con su cupo por fecha; los días sin ninguna no aparecen. */
export const ofertaDeClasesExtraSchema = z.strictObject({
  hoy: fechaSchema,
  hasta: fechaSchema,
  dias: z.array(z.strictObject({ fecha: fechaSchema, clases: z.array(claseDeLaOfertaDeRecuperacionSchema) })),
});
export type OfertaDeClasesExtra = z.infer<typeof ofertaDeClasesExtraSchema>;

// ---------------------------------------------------------------------------------------------------------------------------------
// 045b · Avisos en pantalla (criterios 31 y 32; P-4, D-08, D-37): «Clases por completar» de recepción y el aviso del alumno. No se envía ningún mensaje.
// ---------------------------------------------------------------------------------------------------------------------------------

/** Como mucho estos alumnos en cada lista de «Clases por completar»; `hayMas` avisa si había más. */
export const MAXIMO_DE_ALUMNOS_POR_COMPLETAR = 200;

const alumnoDeLaListaDeClases = {
  alumnoId: z.uuid(),
  nombres: z.string(),
  apellidos: z.string(),
  nivel: nivelNatacionSchema,
} as const;

/** Un alumno al que le faltan clases por programar este mes (F mayor que 0, criterio 4). Sin DNI, teléfonos ni montos. */
export const alumnoPorCompletarSchema = z.strictObject({
  ...alumnoDeLaListaDeClases,
  restantes: contadorSchema,
  enSuHorario: contadorSchema,
  extras: contadorSchema,
  porAsignar: z.number().int().min(1),
});
export type AlumnoPorCompletar = z.infer<typeof alumnoPorCompletarSchema>;

/** Un alumno con clases no usadas del mes anterior, ya cerrado y sin pase vigente. */
export const alumnoDelMesPasadoSchema = z.strictObject({
  ...alumnoDeLaListaDeClases,
  noUsadas: z.number().int().min(1),
});
export type AlumnoDelMesPasado = z.infer<typeof alumnoDelMesPasadoSchema>;

/**
 * `GET /api/clases-por-completar` (criterio 31): hoy de Lima, M (`AAAA-MM`) y dos listas, de más a menos: `esteMes` (por `porAsignar`) y `mesPasado` (por `noUsadas`), cada una con como mucho
 * `MAXIMO_DE_ALUMNOS_POR_COMPLETAR` alumnos y `hayMas`. Un `INACTIVO` no sale en ninguna.
 */
export const clasesPorCompletarSchema = z.strictObject({
  hoy: fechaSchema,
  mes: mesSchema,
  esteMes: z.strictObject({
    alumnos: z.array(alumnoPorCompletarSchema).max(MAXIMO_DE_ALUMNOS_POR_COMPLETAR),
    hayMas: z.boolean(),
  }),
  mesPasado: z.strictObject({
    alumnos: z.array(alumnoDelMesPasadoSchema).max(MAXIMO_DE_ALUMNOS_POR_COMPLETAR),
    hayMas: z.boolean(),
  }),
});
export type ClasesPorCompletar = z.infer<typeof clasesPorCompletarSchema>;

/**
 * `GET /api/mi-panel/clases-por-programar` (criterio 32): las clases del mes en curso que el alumno de la sesión aún no programó (F) y hasta qué día se pueden usar. Sin mensualidad del mes, `porProgramar`
 * es 0 y `hasta`, el último día del mes.
 */
export const misClasesPorProgramarSchema = z.strictObject({
  hoy: fechaSchema,
  hasta: fechaSchema,
  porProgramar: contadorSchema,
});
export type MisClasesPorProgramar = z.infer<typeof misClasesPorProgramarSchema>;
