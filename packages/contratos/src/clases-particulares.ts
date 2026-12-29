import { z } from 'zod';
import { metodoPagoSchema } from './caja';
import { montoDeLecturaSchema } from './dinero';
import { esFechaReal, fechaSchema, nivelNatacionSchema } from './horario';
import { estadoLlegadaSchema } from './asistencia';
import { estadoPagoSchema, pagoSchema } from './pagos';
import { buscarAlumnosSchema } from './carnet';
import { textoVisibleSchema } from './texto';
import { cuerpoVacioSchema } from './usuarios';

/**
 * Clases particulares (spec 016a; HU-23, HU-24, RN-13, D-03, D-23): el administrador programa y autoriza una clase de una persona con un entrenador, y recepción cobra solo las
 * autorizadas. Los esquemas de entrada son estrictos: la academia, el estado, quién la crea y un código de descuento no se aceptan del cliente. Los montos viajan como texto:
 * el precio son soles enteros al escribir (`"50"`) y texto con dos decimales al leer (`"50.00"`).
 */

/** Sección 8.8: `CREADA → AUTORIZADA → PAGADA → REALIZADA`, o `CANCELADA`. «En verificación» no es un estado: es una `AUTORIZADA` con un pago pendiente. */
export const ESTADOS_CLASE_PARTICULAR = ['CREADA', 'AUTORIZADA', 'PAGADA', 'REALIZADA', 'CANCELADA'] as const;
export type EstadoClaseParticular = (typeof ESTADOS_CLASE_PARTICULAR)[number];
export const estadoClaseParticularSchema = z.enum(ESTADOS_CLASE_PARTICULAR);

/** Cuántas clases trae la lista del administrador (criterio 16) y la de «por cobrar» (criterio 17) como mucho. */
export const TOPE_DE_LA_LISTA_DE_CLASES_PARTICULARES = 500;
export const TOPE_DE_CLASES_POR_COBRAR = 200;
/** Cuántas clases pagadas trae «por registrar» (criterio 35, 016b) como mucho. */
export const TOPE_DE_CLASES_POR_REGISTRAR = 200;
/** Cuántos días abarca como mucho el rango de la lista (DT-17) y hasta cuántos días adelante se programa una clase. */
export const DIAS_MAXIMOS_DEL_RANGO = 366;
export const DIAS_MAXIMOS_ADELANTE = 366;

/** Horario permitido (DR-4, RN-09): empieza de 06:00 a 20:30 en pasos de 15 minutos y dura de 30 a 120 en pasos de 15; termina como mucho a las 21:00 (P3). */
export const DURACION_MINIMA = 30;
export const DURACION_MAXIMA = 120;
export const PASO_EN_MINUTOS = 15;
export const DURACION_POR_OMISION = 60;
const INICIO_MINIMO = 6 * 60;
const FIN_MAXIMO = 21 * 60;

/** Los minutos desde la medianoche de `HH:MM`; `null` si no tiene esa forma exacta. */
function minutosDe(hora: string): number | null {
  const partes = /^([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(hora);
  return partes ? Number(partes[1]) * 60 + Number(partes[2]) : null;
}

/** `HH:MM` de unos minutos desde la medianoche. */
function textoDeMinutos(minutos: number): string {
  return `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
}

/** La hora en que termina una clase: `horaInicio` más su duración (`"19:00"` y 60 dan `"20:00"`). Función pura; lanza `RangeError` si la hora no es `HH:MM`. */
export function horaFinDeClaseParticular(horaInicio: string, duracionMinutos: number): string {
  const inicio = minutosDe(horaInicio);
  if (inicio === null) throw new RangeError('La hora debe tener el formato HH:MM.');
  return textoDeMinutos(inicio + duracionMinutos);
}

/** `true` si la hora y la duración cumplen el horario permitido (criterio 1 y DR-4): una función pura que usan la API y la web. */
export function esHorarioDeClaseParticularPermitido(horaInicio: string, duracionMinutos: number): boolean {
  const inicio = minutosDe(horaInicio);
  if (inicio === null) return false;
  return (
    inicio % PASO_EN_MINUTOS === 0 &&
    inicio >= INICIO_MINIMO &&
    Number.isInteger(duracionMinutos) &&
    duracionMinutos >= DURACION_MINIMA &&
    duracionMinutos <= DURACION_MAXIMA &&
    duracionMinutos % PASO_EN_MINUTOS === 0 &&
    inicio + duracionMinutos <= FIN_MAXIMO
  );
}

/** El precio que se escribe: soles enteros de `"1"` a `"99999"`, sin ceros a la izquierda ni céntimos (DR-3, D-03). */
export const precioClaseParticularSchema = z
  .string('El precio debe ser un texto, por ejemplo "50".')
  .regex(/^[1-9][0-9]{0,4}$/, 'El precio debe ser un número entero de soles, de 1 a 99999.');

/** La hora de inicio: `HH:MM` exacto, de 06:00 a 20:30 en pasos de 15 minutos. */
export const horaInicioClaseParticularSchema = z.string('La hora debe ser un texto HH:MM.').refine(
  (hora) => {
    const inicio = minutosDe(hora);
    return (
      inicio !== null &&
      inicio % PASO_EN_MINUTOS === 0 &&
      inicio >= INICIO_MINIMO &&
      inicio <= FIN_MAXIMO - DURACION_MINIMA
    );
  },
  { message: 'La hora debe ser de 06:00 a 20:30, en pasos de 15 minutos, con el formato HH:MM.' },
);

/** La duración: de 30 a 120 minutos en pasos de 15. */
export const duracionClaseParticularSchema = z
  .number('La duración debe ser un número de minutos.')
  .int('La duración debe ser un número entero de minutos.')
  .min(DURACION_MINIMA, `La duración debe ser de ${DURACION_MINIMA} a ${DURACION_MAXIMA} minutos.`)
  .max(DURACION_MAXIMA, `La duración debe ser de ${DURACION_MINIMA} a ${DURACION_MAXIMA} minutos.`)
  .refine((minutos) => minutos % PASO_EN_MINUTOS === 0, { message: 'La duración debe ir en pasos de 15 minutos.' });

/** La hora y la duración juntas: la clase termina a las 21:00 como tarde (RN-09, P3). El error va en `duracionMinutos`. */
export const horarioClaseParticularSchema = z
  .strictObject({ horaInicio: horaInicioClaseParticularSchema, duracionMinutos: duracionClaseParticularSchema })
  .superRefine((horario, contexto) => {
    if (!esHorarioDeClaseParticularPermitido(horario.horaInicio, horario.duracionMinutos)) {
      contexto.addIssue({
        code: 'custom',
        path: ['duracionMinutos'],
        message: 'La clase debe terminar a las 21:00 como tarde.',
      });
    }
  });

/** `true` si la fecha `AAAA-MM-DD` es un domingo (sin depender de la zona horaria). */
const esDomingo = (fecha: string): boolean => new Date(`${fecha}T00:00:00Z`).getUTCDay() === 0;

/** La fecha de una clase particular: una fecha real que no sea domingo (P3). Un valor que no es una fecha solo lleva el error de `fechaSchema`. */
export const fechaDeClaseParticularSchema = fechaSchema.refine(
  (fecha) => !esFechaReal(fecha) || !esDomingo(fecha),
  'No hay clases particulares en domingo.',
);

/** El motivo de una reprogramación o una cancelación: de 3 a 200 caracteres visibles. */
const motivoSchema = textoVisibleSchema({ sujeto: 'El motivo', min: 3, max: 200 });

/** Agrega el error de «termina después de las 21:00» cuando el cuerpo trae la hora y la duración. */
function exigirQueTermineAntesDeLas21(
  datos: { horaInicio?: string | undefined; duracionMinutos?: number | undefined },
  contexto: z.RefinementCtx,
): void {
  if (datos.horaInicio === undefined || datos.duracionMinutos === undefined) return;
  if (!esHorarioDeClaseParticularPermitido(datos.horaInicio, datos.duracionMinutos)) {
    contexto.addIssue({
      code: 'custom',
      path: ['duracionMinutos'],
      message: 'La clase debe terminar a las 21:00 como tarde.',
    });
  }
}

/**
 * `POST /api/clases-particulares` (criterio 8): la clave del intento, la persona, el entrenador, el horario y el precio. Estricto. `autorizar: true` deja la clase autorizada de una
 * vez (DR-6); por omisión, `false`. La duración, por omisión, 60 minutos.
 */
export const crearClaseParticularSchema = z
  .strictObject({
    claveIdempotencia: z.uuid('La clave de la clase no es válida.'),
    alumnoId: z.uuid('La persona no es válida.'),
    entrenadorId: z.uuid('El entrenador no es válido.'),
    fecha: fechaDeClaseParticularSchema,
    horaInicio: horaInicioClaseParticularSchema,
    duracionMinutos: duracionClaseParticularSchema.default(DURACION_POR_OMISION),
    precio: precioClaseParticularSchema,
    autorizar: z.boolean('Autorizar debe ser verdadero o falso.').default(false),
  })
  .superRefine(exigirQueTermineAntesDeLas21);
export type CrearClaseParticular = z.infer<typeof crearClaseParticularSchema>;

/** `PATCH /api/clases-particulares/{id}` (criterio 11): los campos del alta salvo la clave y `autorizar`, todos opcionales. Estricto. */
export const actualizarClaseParticularSchema = z
  .strictObject({
    alumnoId: z.uuid('La persona no es válida.').optional(),
    entrenadorId: z.uuid('El entrenador no es válido.').optional(),
    fecha: fechaDeClaseParticularSchema.optional(),
    horaInicio: horaInicioClaseParticularSchema.optional(),
    duracionMinutos: duracionClaseParticularSchema.optional(),
    precio: precioClaseParticularSchema.optional(),
  })
  .superRefine(exigirQueTermineAntesDeLas21);
export type ActualizarClaseParticular = z.infer<typeof actualizarClaseParticularSchema>;

/** `POST /api/clases-particulares/{id}/reprogramacion` (criterio 13): el horario y el entrenador nuevos y el motivo. Sin precio ni persona. Estricto. */
export const reprogramarClaseParticularSchema = z
  .strictObject({
    fecha: fechaDeClaseParticularSchema,
    horaInicio: horaInicioClaseParticularSchema,
    duracionMinutos: duracionClaseParticularSchema,
    entrenadorId: z.uuid('El entrenador no es válido.'),
    motivo: motivoSchema,
  })
  .superRefine(exigirQueTermineAntesDeLas21);
export type ReprogramarClaseParticular = z.infer<typeof reprogramarClaseParticularSchema>;

/** `POST /api/clases-particulares/{id}/cancelacion` (criterio 14): el motivo. Estricto. */
export const cancelarClaseParticularSchema = z.strictObject({ motivo: motivoSchema });
export type CancelarClaseParticular = z.infer<typeof cancelarClaseParticularSchema>;

/** `POST /api/clases-particulares/{id}/autorizacion` (criterio 12): el cuerpo es `{}` estricto. */
export const autorizarClaseParticularSchema = cuerpoVacioSchema;

/** `POST /api/clases-particulares/personas` (criterio 7): un DNI de 8 dígitos o parte del nombre, como la búsqueda de alumnos de la 008. */
export const buscarPersonasParaClaseSchema = buscarAlumnosSchema;
export type BuscarPersonasParaClase = z.infer<typeof buscarPersonasParaClaseSchema>;

/** Una persona de la búsqueda (criterio 7): sin foto, ficha médica, apoderado ni contacto. */
export const personaParaClaseSchema = z.strictObject({
  id: z.uuid(),
  nombres: z.string(),
  apellidos: z.string(),
  dni: z.string(),
  estado: z.enum(['CLIENTE', 'ALUMNO_ACTIVO', 'ALUMNO_VENCIDO']),
  nivel: nivelNatacionSchema,
});
export type PersonaParaClase = z.infer<typeof personaParaClaseSchema>;

/** La respuesta de la búsqueda: como mucho 20 personas y `hayMas` si había más. */
export const respuestaPersonasParaClaseSchema = z.strictObject({
  personas: z.array(personaParaClaseSchema).max(20),
  hayMas: z.boolean(),
});
export type RespuestaPersonasParaClase = z.infer<typeof respuestaPersonasParaClaseSchema>;

/** El último pago de la clase (definiciones): el abierto si hay; si no, el rechazado más reciente. */
export const ultimoPagoDeClaseParticularSchema = z.strictObject({
  id: z.uuid(),
  estado: estadoPagoSchema,
  metodo: metodoPagoSchema,
  monto: montoDeLecturaSchema,
  numeroTicket: z.number().int().nullable(),
  motivoRechazo: z.string().nullable(),
});
export type UltimoPagoDeClaseParticular = z.infer<typeof ultimoPagoDeClaseParticularSchema>;

/** Una clase particular tal como la devuelve la API (criterio 37). Nunca lleva el DNI de la persona. */
export const claseParticularSchema = z.strictObject({
  id: z.uuid(),
  alumno: z.strictObject({
    id: z.uuid(),
    nombres: z.string(),
    apellidos: z.string(),
    estado: z.enum(['CLIENTE', 'ALUMNO_ACTIVO', 'ALUMNO_VENCIDO', 'INACTIVO']),
  }),
  entrenador: z.strictObject({ id: z.uuid(), nombres: z.string(), apellidos: z.string() }),
  fecha: fechaSchema,
  horaInicio: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
  horaFin: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
  duracionMinutos: z.number().int(),
  /** Texto con dos decimales. */
  precio: montoDeLecturaSchema,
  estado: estadoClaseParticularSchema,
  ultimoPago: ultimoPagoDeClaseParticularSchema.nullable(),
  creadaEn: z.iso.datetime(),
  autorizadaEn: z.iso.datetime().nullable(),
  cancelacion: z.strictObject({ en: z.iso.datetime(), motivo: z.string() }).nullable(),
});
export type ClaseParticular = z.infer<typeof claseParticularSchema>;

/** La respuesta de crear, editar, autorizar, reprogramar y cancelar. */
export const respuestaClaseParticularSchema = z.strictObject({ claseParticular: claseParticularSchema });
export type RespuestaClaseParticular = z.infer<typeof respuestaClaseParticularSchema>;

/**
 * Los parámetros de `GET /api/clases-particulares` (criterio 16): el rango de fechas y, opcionalmente, un estado. Estricto: un parámetro que la API no define es un 400. Que
 * `desde` no pase de `hasta` y que el rango no pase de 366 días lo decide el servicio.
 */
export const consultaClasesParticularesSchema = z.strictObject({
  desde: fechaSchema.optional(),
  hasta: fechaSchema.optional(),
  estado: estadoClaseParticularSchema.optional(),
});
export type ConsultaClasesParticulares = z.infer<typeof consultaClasesParticularesSchema>;

/** `GET /api/clases-particulares` (criterio 16): las clases con fecha en el rango, como mucho 500. */
export const respuestaClasesParticularesSchema = z.strictObject({
  desde: fechaSchema,
  hasta: fechaSchema,
  clasesParticulares: z.array(claseParticularSchema).max(TOPE_DE_LA_LISTA_DE_CLASES_PARTICULARES),
  hayMas: z.boolean(),
});
export type RespuestaClasesParticulares = z.infer<typeof respuestaClasesParticularesSchema>;

/** `GET /api/clases-particulares/por-cobrar` (criterio 17): las autorizadas, como mucho 200. */
export const respuestaClasesPorCobrarSchema = z.strictObject({
  clasesParticulares: z.array(claseParticularSchema).max(TOPE_DE_CLASES_POR_COBRAR),
  hayMas: z.boolean(),
});
export type RespuestaClasesPorCobrar = z.infer<typeof respuestaClasesPorCobrarSchema>;

/** La respuesta del cobro en efectivo y del comprobante (criterios 19 y 21): el pago y la clase como quedó. */
export const respuestaCobroClaseParticularSchema = z.strictObject({
  pago: pagoSchema,
  claseParticular: claseParticularSchema,
});
export type RespuestaCobroClaseParticular = z.infer<typeof respuestaCobroClaseParticularSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// 016b: la sesión realizada y el panel del entrenador
// ---------------------------------------------------------------------------------------------------------------------

/**
 * `POST /api/clases-particulares/{id}/asistencia` (016b, criterio 30; D-11, D-16): la clave del intento y, solo si la clase ya terminó (registro posterior), la hora de llegada
 * `HH:MM` de Lima y el motivo de 3 a 200 caracteres visibles. Durante la clase no se mandan (la API responde 400); que la hora esté dentro de la clase y que el motivo exista
 * cuando hace falta lo decide el servicio con el reloj de la API. Estricto: la persona, la clase, quién registra, el estado de llegada y el tipo salen de la API.
 */
export const registrarAsistenciaParticularSchema = z.strictObject({
  claveIdempotencia: z.uuid('La clave del intento no es válida.'),
  horaLlegada: z
    .string('La hora de llegada debe ser un texto HH:MM.')
    .regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'La hora debe tener el formato HH:MM.')
    .optional(),
  motivo: textoVisibleSchema({ sujeto: 'El motivo', min: 3, max: 200 }).optional(),
});
export type RegistrarAsistenciaParticular = z.infer<typeof registrarAsistenciaParticularSchema>;

/** La asistencia registrada tal como la responde la API (criterio 30): la fecha de la clase, la hora de llegada de Lima, el estado de llegada y si fue un registro posterior. */
export const asistenciaDeClaseParticularSchema = z.strictObject({
  fecha: fechaSchema,
  horaLlegada: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
  estadoLlegada: estadoLlegadaSchema,
  registroPosterior: z.boolean(),
});
export type AsistenciaDeClaseParticular = z.infer<typeof asistenciaDeClaseParticularSchema>;

/** La respuesta de registrar la asistencia (201, o 200 en el reintento con la misma clave): la clase como quedó (`REALIZADA`) y su asistencia. */
export const respuestaAsistenciaParticularSchema = z.strictObject({
  claseParticular: claseParticularSchema,
  asistencia: asistenciaDeClaseParticularSchema,
});
export type RespuestaAsistenciaParticular = z.infer<typeof respuestaAsistenciaParticularSchema>;

/** `GET /api/clases-particulares/por-registrar` (criterio 35): las `PAGADA` de hoy y de días anteriores, como mucho 200. */
export const respuestaClasesPorRegistrarSchema = z.strictObject({
  clasesParticulares: z.array(claseParticularSchema).max(TOPE_DE_CLASES_POR_REGISTRAR),
  hayMas: z.boolean(),
});
export type RespuestaClasesPorRegistrar = z.infer<typeof respuestaClasesPorRegistrarSchema>;

/** La persona de una clase particular del entrenador (criterio 36): solo para reconocerla, con el aviso médico como booleano (DR-10, RN-21). Sin DNI, contacto ni ficha. */
export const alumnoDeMiClaseParticularSchema = z.strictObject({
  nombres: z.string(),
  apellidos: z.string(),
  edad: z.number().int().min(0),
  nivel: nivelNatacionSchema,
  avisoMedico: z.boolean(),
});
export type AlumnoDeMiClaseParticular = z.infer<typeof alumnoDeMiClaseParticularSchema>;

/** Una clase particular del entrenador: sin precio, pago ni identificadores de la persona. */
export const miClaseParticularSchema = z.strictObject({
  id: z.uuid(),
  fecha: fechaSchema,
  horaInicio: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
  horaFin: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
  estado: z.enum(['AUTORIZADA', 'PAGADA', 'REALIZADA']),
  alumno: alumnoDeMiClaseParticularSchema,
});
export type MiClaseParticular = z.infer<typeof miClaseParticularSchema>;

/** `GET /api/mi-horario/clases-particulares` (criterio 36): `hoy` sale del reloj de la API en America/Lima; las clases del entrenador de la sesión desde hoy, ordenadas. */
export const misClasesParticularesSchema = z.strictObject({
  hoy: fechaSchema,
  clasesParticulares: z.array(miClaseParticularSchema),
});
export type MisClasesParticulares = z.infer<typeof misClasesParticularesSchema>;
