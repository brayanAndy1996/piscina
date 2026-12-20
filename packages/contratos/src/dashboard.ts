import { z } from 'zod';
import { montoDeLecturaSchema } from './dinero';
import { diaSemanaSchema, fechaSchema, horaBloqueSchema, nivelNatacionSchema } from './horario';
import { mesSchema } from './inscripcion';

/**
 * Dashboard del administrador (spec 032; HU-32, D-42). `GET /api/dashboard` no recibe ningún parámetro: la academia sale de la sesión (criterio 3).
 * La respuesta solo lleva cifras agregadas y, por clase, su ocupación y los nombres de su entrenador: ningún dato personal de un alumno ni id de alumno, pago,
 * matrícula o caja (criterio 6, RNF-05, Ley 29733). Los montos viajan como texto con dos decimales (`"120.00"`) y se suman con `Decimal`. Todos los objetos son
 * estrictos.
 */

/** La consulta del dashboard: un objeto vacío estricto. Cualquier parámetro (`academiaId`, `fecha`, `mes`, uno inventado o repetido) es un 400. */
export const consultaDashboardSchema = z.strictObject({});
export type ConsultaDashboard = z.infer<typeof consultaDashboardSchema>;

/** Los ingresos de un periodo por método y el total de los tres. */
export const ingresosPorMetodoSchema = z.strictObject({
  efectivo: montoDeLecturaSchema,
  yape: montoDeLecturaSchema,
  transferencia: montoDeLecturaSchema,
  total: montoDeLecturaSchema,
});
export type IngresosPorMetodo = z.infer<typeof ingresosPorMetodoSchema>;

const cantidadSchema = z.number('Debe ser un número.').int().nonnegative();

/** Una clase del dashboard: su ocupación en el mes en curso y los nombres de su entrenador (sin id ni DNI). */
export const claseDelDashboardSchema = z.strictObject({
  id: z.uuid(),
  nivel: nivelNatacionSchema,
  diaSemana: diaSemanaSchema,
  horaInicio: horaBloqueSchema,
  /** Una hora después de `horaInicio` (`"20:00"` para la clase de las `"19:00"`), por eso no usa `horaBloqueSchema`. */
  horaFin: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'La hora debe tener el formato HH:MM.'),
  aforo: cantidadSchema,
  ocupados: cantidadSchema,
  libres: cantidadSchema,
  entrenador: z.strictObject({ nombres: z.string(), apellidos: z.string() }),
});
export type ClaseDelDashboard = z.infer<typeof claseDelDashboardSchema>;

export const respuestaDashboardSchema = z.strictObject({
  /** Hoy en Lima, `AAAA-MM-DD`. */
  hoy: fechaSchema,
  /** El mes en curso, `AAAA-MM`. */
  mes: mesSchema,
  /** El «ahora» de la lectura, ISO 8601. */
  generadoEn: z.iso.datetime(),
  ingresos: z.strictObject({ dia: ingresosPorMetodoSchema, mes: ingresosPorMetodoSchema }),
  alumnos: z.strictObject({
    activos: cantidadSchema,
    porVencer: cantidadSchema,
    /** El día en que empieza «por vencer» en el mes en curso, `AAAA-MM-DD`. */
    porVencerDesde: fechaSchema,
  }),
  pagosPorVerificar: z.strictObject({
    cantidad: cantidadSchema,
    monto: montoDeLecturaSchema,
    masAntiguoEn: z.iso.datetime().nullable(),
  }),
  ocupacion: z.strictObject({ clases: z.array(claseDelDashboardSchema) }),
});
export type RespuestaDashboard = z.infer<typeof respuestaDashboardSchema>;
