import { z } from 'zod';
import { alertaSchema, estadoLlegadaSchema, metodoAsistenciaSchema, type Alerta } from './asistencia';
import { PATRON_TOKEN_QR } from './carnet';
import { fechaSchema, nivelNatacionSchema } from './horario';
import { textoVisibleSchema } from './texto';

/**
 * Asistencia de los entrenadores (spec 035a; HU-16, HU-17, RN-22, D-42 puntos 4 y 5). La registra la recepción (`ADMIN` y `SECRETARIA`, `REGISTRAR_ASISTENCIA`) con el QR propio del entrenador o a mano.
 * La academia sale siempre de la sesión: ningún cuerpo la lleva y los esquemas son estrictos.
 */

/** Prefijo del contenido del QR de un entrenador (DT-2): distinto del de los alumnos (`AQ1:`). */
export const PREFIJO_QR_ENTRENADOR = 'AQE1:';

/** El texto que se dibuja en el QR de un entrenador: `AQE1:` y el token (43 caracteres base64url). */
export function contenidoQrEntrenador(token: string): string {
  return `${PREFIJO_QR_ENTRENADOR}${token}`;
}

/** El token de un contenido de QR de entrenador, o `null` si no tiene exactamente la forma `AQE1:` más 43 caracteres. */
export function tokenDelContenidoQrEntrenador(texto: string): string | null {
  if (typeof texto !== 'string' || !texto.startsWith(PREFIJO_QR_ENTRENADOR)) return null;
  const token = texto.slice(PREFIJO_QR_ENTRENADOR.length);
  return token.length === 43 && PATRON_TOKEN_QR.test(token) ? token : null;
}

/** Lo que se responde a un motivo con el código de un QR (criterio 3): no repite el contenido. */
export const MENSAJE_MOTIVO_CON_QR =
  'El motivo no puede llevar el código de un QR. Escribe con tus palabras lo que pasó.';

/** ¿Trae el texto el prefijo del QR de un entrenador, en cualquier parte y con cualquier mayúscula? La lectora puede escribirlo en el campo que tenga el foco. */
export function contienePrefijoQrEntrenador(texto: string): boolean {
  return texto.toUpperCase().includes(PREFIJO_QR_ENTRENADOR);
}

export const TIPOS_ASISTENCIA_ENTRENADOR = ['TITULAR', 'REEMPLAZO'] as const;
export const tipoAsistenciaEntrenadorSchema = z.enum(TIPOS_ASISTENCIA_ENTRENADOR);
export type TipoAsistenciaEntrenador = z.infer<typeof tipoAsistenciaEntrenadorSchema>;

/**
 * Los códigos de un rechazo 409 (criterios 10 y 13) y su color. `ASISTENCIA_YA_REGISTRADA`, `CLASE_REEMPLAZADA` y `SIN_CLASE_AHORA` son del escáner; los demás, del registro a mano (y `ENTRENADOR_INACTIVO` y `CLASE_CERRADA`, de los dos;
 * `FECHA_NO_PERMITIDA`, también de la anulación). `CLAVE_YA_USADA` no está aquí: es un conflicto de la clave, sin alerta ni `detalles`.
 */
export const CODIGOS_RECHAZO_ENTRENADOR = {
  ENTRENADOR_INACTIVO: 'ROJA',
  ASISTENCIA_YA_REGISTRADA: 'AMARILLA',
  CLASE_REEMPLAZADA: 'AMARILLA',
  CLASE_CERRADA: 'AMARILLA',
  SIN_CLASE_AHORA: 'AMARILLA',
  FECHA_NO_PERMITIDA: 'AMARILLA',
  SIN_CLASE_ESE_DIA: 'AMARILLA',
  CLASE_NO_INICIADA: 'AMARILLA',
  TITULAR_DISTINTO: 'AMARILLA',
  CLASE_YA_REGISTRADA: 'AMARILLA',
  ENTRENADOR_OCUPADO: 'AMARILLA',
  HORA_FUERA_DE_LA_CLASE: 'AMARILLA',
} as const satisfies Record<string, Alerta>;
export type CodigoRechazoEntrenador = keyof typeof CODIGOS_RECHAZO_ENTRENADOR;

const horaSchema = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'La hora debe tener el formato HH:MM.');
const claveSchema = z.uuid('La clave del intento no es válida.');
// El motivo se guarda y va a la auditoría: el token de un QR no puede quedar ahí (criterio 3).
const motivoSchema = textoVisibleSchema({ sujeto: 'El motivo', min: 3, max: 200 }).refine(
  (texto) => !contienePrefijoQrEntrenador(texto),
  { message: MENSAJE_MOTIVO_CON_QR },
);

/** `POST /api/asistencias-entrenadores/qr`: lo que leyó la lectora o la cámara, tal cual, y la clave del intento. */
export const registrarAsistenciaEntrenadorQrSchema = z.strictObject({
  contenido: z.string().max(200, 'El contenido del QR es demasiado largo.'),
  claveIdempotencia: claveSchema,
});
export type RegistrarAsistenciaEntrenadorQr = z.infer<typeof registrarAsistenciaEntrenadorQrSchema>;

/**
 * `POST /api/asistencias-entrenadores/manual` (criterio 13). Sin `horaLlegada`, llegó en este momento (solo con la clase sin terminar). `entrenadorId` y `claseId` son texto: uno que no es UUID responde el mismo 404 que uno inexistente.
 */
export const registrarAsistenciaEntrenadorManualSchema = z.strictObject({
  entrenadorId: z.string(),
  claseId: z.string(),
  fecha: fechaSchema,
  horaLlegada: horaSchema.optional(),
  reemplazo: z.boolean(),
  motivo: motivoSchema,
  claveIdempotencia: claveSchema,
});
export type RegistrarAsistenciaEntrenadorManual = z.infer<typeof registrarAsistenciaEntrenadorManualSchema>;

/** `POST /api/asistencias-entrenadores/{id}/anulacion` (criterio 19). */
export const anularAsistenciaEntrenadorSchema = z.strictObject({ motivo: motivoSchema });
export type AnularAsistenciaEntrenador = z.infer<typeof anularAsistenciaEntrenadorSchema>;

/** `POST /api/asistencias-entrenadores/entrenadores/{id}/qr` (criterio 5). */
export const regenerarQrEntrenadorSchema = z.strictObject({ motivo: motivoSchema, claveIdempotencia: claveSchema });
export type RegenerarQrEntrenador = z.infer<typeof regenerarQrEntrenadorSchema>;

export const qrEntrenadorRegeneradoSchema = z.strictObject({ generadoEn: z.iso.datetime() });
export type QrEntrenadorRegenerado = z.infer<typeof qrEntrenadorRegeneradoSchema>;

/** `GET /api/mi-horario/qr` (criterio 4): el entrenador de la sesión; `qr: null` si todavía no tiene. */
export const miQrDeEntrenadorSchema = z.strictObject({
  entrenador: z.strictObject({ nombres: z.string().min(1), apellidos: z.string().min(1) }),
  qr: z
    .strictObject({
      contenido: z.string().refine((texto) => tokenDelContenidoQrEntrenador(texto) !== null, {
        message: 'El contenido del QR no es válido.',
      }),
      generadoEn: z.iso.datetime(),
    })
    .nullable(),
});
export type MiQrDeEntrenador = z.infer<typeof miQrDeEntrenadorSchema>;

/** Un entrenador en las respuestas de recepción: solo su id y su nombre (sin DNI ni QR). */
export const entrenadorDeAsistenciaSchema = z.strictObject({
  id: z.uuid(),
  nombres: z.string().min(1),
  apellidos: z.string().min(1),
});
export type EntrenadorDeAsistencia = z.infer<typeof entrenadorDeAsistenciaSchema>;

/** La clase de una sesión, con las horas de esa fecha (en una recuperación de cierre, las de la recuperación). */
export const claseDeAsistenciaEntrenadorSchema = z.strictObject({
  id: z.uuid(),
  nivel: nivelNatacionSchema,
  horaInicio: horaSchema,
  horaFin: horaSchema,
});
export type ClaseDeAsistenciaEntrenador = z.infer<typeof claseDeAsistenciaEntrenadorSchema>;

/** Una asistencia de entrenador. `estadoLlegada` es `null` en un reemplazo (P-5). */
export const asistenciaDeEntrenadorSchema = z.strictObject({
  id: z.uuid(),
  fecha: fechaSchema,
  horaLlegada: horaSchema,
  tipo: tipoAsistenciaEntrenadorSchema,
  estadoLlegada: estadoLlegadaSchema.nullable(),
  metodo: metodoAsistenciaSchema,
});
export type AsistenciaDeEntrenador = z.infer<typeof asistenciaDeEntrenadorSchema>;

/**
 * `201` (o `200` con `repetida: true`) de las dos rutas de marcado. `continuaHasta`: la hora de fin de la última clase que cubre esta marca (la suya y las seguidas del bloque); es informativa.
 */
export const resultadoAsistenciaEntrenadorSchema = z.strictObject({
  entrenador: entrenadorDeAsistenciaSchema,
  asistencia: asistenciaDeEntrenadorSchema,
  clase: claseDeAsistenciaEntrenadorSchema,
  continuaHasta: horaSchema.nullable(),
  repetida: z.boolean(),
});
export type ResultadoAsistenciaEntrenador = z.infer<typeof resultadoAsistenciaEntrenadorSchema>;

/**
 * Los `detalles` de un 409: el color y lo que la pantalla muestra, con `null` en lo que no aplica. `asistencia` es la marca que ya existe; `proxima`, la próxima clase y desde cuándo se puede marcar.
 */
export const rechazoAsistenciaEntrenadorSchema = z.strictObject({
  alerta: alertaSchema,
  entrenador: entrenadorDeAsistenciaSchema.nullable(),
  clase: claseDeAsistenciaEntrenadorSchema.nullable(),
  asistencia: asistenciaDeEntrenadorSchema.nullable(),
  reemplazadoPor: entrenadorDeAsistenciaSchema.nullable(),
  proxima: z.strictObject({ horaInicio: horaSchema, horaFin: horaSchema, desde: horaSchema }).nullable(),
});
export type RechazoAsistenciaEntrenador = z.infer<typeof rechazoAsistenciaEntrenadorSchema>;

/** `200` de la anulación: la asistencia anulada y cuándo se anuló. */
export const asistenciaEntrenadorAnuladaSchema = z.strictObject({
  asistencia: asistenciaDeEntrenadorSchema,
  anuladaEn: z.iso.datetime(),
});
export type AsistenciaEntrenadorAnulada = z.infer<typeof asistenciaEntrenadorAnuladaSchema>;

/**
 * El estado de una sesión en el día (criterio 21). `PROGRAMADA`: aún no empieza. `SIN_MARCAR`: en curso (o terminada y todavía sin falta registrada). `REGISTRADA`: asistió el titular. `SEGUIDA`: la cubre la marca de una clase anterior y
 * todavía no se guardó. `REEMPLAZADA`: la cubrió otro. `FALTA`: falta registrada. `SIN_ALUMNOS`: ese día no le toca ningún alumno (no habrá falta). `CERRADA`: la piscina está cerrada a esa hora.
 */
export const ESTADOS_SESION_ENTRENADOR = [
  'PROGRAMADA',
  'SIN_MARCAR',
  'REGISTRADA',
  'SEGUIDA',
  'REEMPLAZADA',
  'FALTA',
  'SIN_ALUMNOS',
  'CERRADA',
] as const;
export const estadoSesionEntrenadorSchema = z.enum(ESTADOS_SESION_ENTRENADOR);
export type EstadoSesionEntrenador = z.infer<typeof estadoSesionEntrenadorSchema>;

/** `GET /api/asistencias-entrenadores?fecha=` (hoy si falta; de M−1 a hoy). Un parámetro de más se ignora. */
export const consultaDiaDeEntrenadoresSchema = z.object({ fecha: fechaSchema.optional() });
export type ConsultaDiaDeEntrenadores = z.infer<typeof consultaDiaDeEntrenadoresSchema>;

export const sesionDelDiaDeEntrenadoresSchema = z.strictObject({
  clase: claseDeAsistenciaEntrenadorSchema,
  titular: entrenadorDeAsistenciaSchema,
  estado: estadoSesionEntrenadorSchema,
  /** La asistencia válida de la sesión (del titular o de quien lo reemplazó), o `null`. */
  asistencia: asistenciaDeEntrenadorSchema.extend({ entrenador: entrenadorDeAsistenciaSchema }).nullable(),
});
export type SesionDelDiaDeEntrenadores = z.infer<typeof sesionDelDiaDeEntrenadoresSchema>;

/** Las sesiones por hora y nivel, y los entrenadores activos (para elegir al registrar a mano o cambiar un QR). Sin DNI, QR ni datos de alumnos. */
export const diaDeEntrenadoresSchema = z.strictObject({
  fecha: fechaSchema,
  sesiones: z.array(sesionDelDiaDeEntrenadoresSchema),
  entrenadores: z.array(entrenadorDeAsistenciaSchema),
});
export type DiaDeEntrenadores = z.infer<typeof diaDeEntrenadoresSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// 035b · Consultar: lo que R6 y «Mi asistencia» leen de lo registrado (criterios 25 y 28)
// ---------------------------------------------------------------------------------------------------------------------

/** El resultado de un registro: `DICTADA` (como titular), `REEMPLAZO` (cubrió a otro) o `FALTA`. */
export const RESULTADOS_DE_SESION_DE_ENTRENADOR = ['DICTADA', 'REEMPLAZO', 'FALTA'] as const;
export const resultadoDeSesionDeEntrenadorSchema = z.enum(RESULTADOS_DE_SESION_DE_ENTRENADOR);
export type ResultadoDeSesionDeEntrenador = z.infer<typeof resultadoDeSesionDeEntrenadorSchema>;

const cantidadSchema = z.number('Debe ser un número.').int().nonnegative();

/**
 * Las cifras de un entrenador (criterio 25). `tardanzas`: las dictadas como titular a las que llegó tarde. `faltasReemplazadas`: cuántas de sus faltas cubrió otro. `particulares`: sus clases particulares
 * realizadas (P-3), que no son registros. Sin montos (D-02).
 */
export const cifrasDeEntrenadorSchema = z.strictObject({
  dictadas: cantidadSchema,
  reemplazos: cantidadSchema,
  tardanzas: cantidadSchema,
  faltas: cantidadSchema,
  faltasReemplazadas: cantidadSchema,
  particulares: cantidadSchema,
});
export type CifrasDeEntrenador = z.infer<typeof cifrasDeEntrenadorSchema>;

/** La clase de un registro: su id y su nivel. Las horas van en el registro (son las de esa fecha). */
export const claseDeRegistroDeEntrenadorSchema = z.strictObject({ id: z.uuid(), nivel: nivelNatacionSchema });
export type ClaseDeRegistroDeEntrenador = z.infer<typeof claseDeRegistroDeEntrenadorSchema>;

/**
 * `GET /api/mi-horario/mi-asistencia?mes=AAAA-MM` (criterio 28): el mes en curso de Lima (sin `mes`) o el anterior. Un parámetro de más (también `entrenadorId`) se ignora: el entrenador sale de la sesión.
 */
export const consultaMiAsistenciaSchema = z.object({
  mes: z
    .string('El mes debe ser un texto AAAA-MM.')
    .regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/, 'El mes debe tener el formato AAAA-MM.')
    .optional(),
});
export type ConsultaMiAsistencia = z.infer<typeof consultaMiAsistenciaSchema>;

/** Un registro propio: sin quién lo reemplazó (solo si alguien lo hizo), sin motivos ni método. En una falta, la llegada y la puntualidad son `null`; en un reemplazo, la puntualidad (P-5). */
export const registroDeMiAsistenciaSchema = z.strictObject({
  fecha: fechaSchema,
  clase: claseDeRegistroDeEntrenadorSchema,
  horaInicio: horaSchema,
  horaFin: horaSchema,
  resultado: resultadoDeSesionDeEntrenadorSchema,
  horaLlegada: horaSchema.nullable(),
  estadoLlegada: estadoLlegadaSchema.nullable(),
  reemplazada: z.boolean(),
});
export type RegistroDeMiAsistencia = z.infer<typeof registroDeMiAsistenciaSchema>;

/** «Mi asistencia»: los registros propios del mes y sus totales, las mismas cifras de R6 (con las particulares). */
export const miAsistenciaDeEntrenadorSchema = z.strictObject({
  mes: z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/),
  registros: z.array(registroDeMiAsistenciaSchema),
  totales: cifrasDeEntrenadorSchema,
});
export type MiAsistenciaDeEntrenador = z.infer<typeof miAsistenciaDeEntrenadorSchema>;
