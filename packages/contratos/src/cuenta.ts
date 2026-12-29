import { z } from 'zod';
import { fechaSchema } from './horario';

/**
 * La cuenta del alumno y la falta de pago (spec 043a; D-43 punto 20; criterios 1, 12 y 18). El estado se calcula en cada petición con el reloj de la aplicación y en America/Lima. La web no cuenta
 * días: usa `diasParaBloqueo`. Las respuestas no llevan ids, montos ni quién.
 */

/** Los estados de una cuenta (criterio 1), en el orden en que se decide el aviso. `SIN_AVISO` no muestra nada y `BLOQUEADA` solo deja ver la pantalla de cuenta bloqueada. */
export const ESTADOS_DE_CUENTA = ['SIN_AVISO', 'EN_REVISION', 'RENUEVA', 'POR_BLOQUEAR', 'BLOQUEADA'] as const;
export const estadoDeCuentaSchema = z.enum(ESTADOS_DE_CUENTA);
export type EstadoDeCuenta = z.infer<typeof estadoDeCuentaSchema>;

/** Los días que faltan para el bloqueo: solo con `POR_BLOQUEAR` (3, 2 o 1); en los demás estados, `null`. */
const diasParaBloqueoSchema = z.number().int().min(1).max(3).nullable();

/** `GET /api/mi-cuenta` (criterio 18): la cuenta del `ALUMNO` de la sesión. `pagoRecibido` es `true` si está bloqueada y recepción ya la puede reactivar. */
export const miCuentaSchema = z.strictObject({
  /** Hoy en Lima, `AAAA-MM-DD`. */
  hoy: fechaSchema,
  estado: estadoDeCuentaSchema,
  diasParaBloqueo: diasParaBloqueoSchema,
  /** El «pagado hasta» de la 039 (criterio 46), o `null` si no tiene ningún mes pagado que lo dé. */
  pagadoHasta: fechaSchema.nullable(),
  pagoRecibido: z.boolean(),
  /** El contacto de la academia (`telefono` y el WhatsApp de los comprobantes de la configuración), o `null` si no están configurados. */
  contacto: z.strictObject({ telefono: z.string().nullable(), whatsapp: z.string().nullable() }),
});
export type MiCuenta = z.infer<typeof miCuentaSchema>;

/** `GET /api/alumnos/{id}/cuenta` (criterio 18): la cuenta del alumno para recepción. */
export const cuentaDelAlumnoSchema = z.strictObject({
  hoy: fechaSchema,
  estado: estadoDeCuentaSchema,
  diasParaBloqueo: diasParaBloqueoSchema,
  pagadoHasta: fechaSchema.nullable(),
  proximoInicio: fechaSchema.nullable(),
  /** El día en que se bloqueará si no paga, o `null` si ya está bloqueada o no hay fecha (sin meses pagados ni liberados, o `INACTIVO`). */
  bloqueaEl: fechaSchema.nullable(),
  /** El día desde el que está bloqueada, o `null` si no lo está. */
  bloqueadaDesde: fechaSchema.nullable(),
  /** `true` si está bloqueada y hay un pago confirmado después del bloqueo: se puede pulsar «Reactivar cuenta». */
  puedeReactivar: z.boolean(),
  /** 043b (criterio 37): el permiso del mes en curso para asistir sin pagar, sin retirar y con el mes sin pagar. Sin él, la clave no aparece. */
  permiso: z.strictObject({ tope: z.number().int().min(1), usadas: z.number().int().min(0) }).optional(),
  /** 043b: cuántas asistencias sin pago del mes en curso todavía no se descontaron (las que descontará el pago). Sin ninguna, o con el mes pagado, la clave no aparece. */
  asistenciasSinPago: z.number().int().min(1).optional(),
});
export type CuentaDelAlumno = z.infer<typeof cuentaDelAlumnoSchema>;

/** `POST /api/alumnos/{id}/cuenta/reactivacion` (criterio 12): `false` si la cuenta no estaba bloqueada (no se escribe ni se audita). */
export const reactivacionDeCuentaSchema = z.strictObject({ reactivada: z.boolean() });
export type ReactivacionDeCuenta = z.infer<typeof reactivacionDeCuentaSchema>;

/** Por qué no se puede reactivar: `detalles.motivo` del 409 `REACTIVACION_SIN_PAGO`. */
export const MOTIVOS_SIN_REACTIVACION = ['SIN_PAGO', 'PAGO_EN_REVISION'] as const;
export type MotivoSinReactivacion = (typeof MOTIVOS_SIN_REACTIVACION)[number];
