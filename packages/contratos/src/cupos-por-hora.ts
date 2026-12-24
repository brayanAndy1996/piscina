import { z } from 'zod';
import { diaSemanaSchema, horaBloqueSchema } from './horario';
import { mesSchema } from './periodo';

/**
 * Cupo por hora de la piscina (spec 038b, D-43 punto 9): un cupo por hora, igual de lunes a sábado, para todos los niveles y planes. Sin cupo escrito, la hora está
 * cerrada. Reemplaza al aforo por clase. Los cuerpos son estrictos: la academia sale de la sesión.
 */

/** El cupo de una hora (DT-7): de 1 a 500; cerrar es dejarlo vacío (`null`). */
export const CUPO_MINIMO = 1;
export const CUPO_MAXIMO = 500;

const MENSAJE_CUPO = `El cupo debe ser un número entero de ${CUPO_MINIMO} a ${CUPO_MAXIMO}.`;
const cupoSchema = z
  .number(MENSAJE_CUPO)
  .int(MENSAJE_CUPO)
  .min(CUPO_MINIMO, MENSAJE_CUPO)
  .max(CUPO_MAXIMO, MENSAJE_CUPO);

const cantidadSchema = z.number().int().min(0);
/** La hora en que termina un bloque (`"21:00"` para el de las `"20:00"`), por eso no usa `horaBloqueSchema`. */
const horaFinSchema = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'La hora debe tener el formato HH:MM.');

/** `PUT /api/configuracion/cupos-por-hora` (criterio 17): de 1 a 15 horas sin repetir; solo se escriben esas. `confirmarCupoMenor` confirma dejar menos cupo que inscritos. */
export const guardarCuposPorHoraSchema = z.strictObject({
  cupos: z
    .array(z.strictObject({ horaInicio: horaBloqueSchema, cupo: cupoSchema.nullable() }), 'Escribe los cupos.')
    .min(1, 'Envía al menos una hora.')
    .max(15, 'Envía como mucho 15 horas.')
    .refine((cupos) => new Set(cupos.map((fila) => fila.horaInicio)).size === cupos.length, {
      message: 'No repitas una hora.',
    }),
  confirmarCupoMenor: z.boolean('La confirmación debe ser verdadera o falsa.').optional(),
});
export type GuardarCuposPorHora = z.infer<typeof guardarCuposPorHoraSchema>;

/** Una de las 15 horas (criterio 17): el cupo (o `null` si está cerrada) y sus inscritos, la mayor ocupación de la hora entre los seis días y los meses desde el actual. */
export const cupoDeHoraSchema = z.strictObject({
  horaInicio: horaBloqueSchema,
  horaFin: horaFinSchema,
  cupo: cupoSchema.nullable(),
  inscritos: cantidadSchema,
});
export type CupoDeHora = z.infer<typeof cupoDeHoraSchema>;

/** La respuesta del `GET` y del `PUT` de cupos: las 15 horas en orden. */
export const cuposPorHoraSchema = z.strictObject({ cupos: z.array(cupoDeHoraSchema) });
export type CuposPorHora = z.infer<typeof cuposPorHoraSchema>;

/**
 * La ocupación de un día y una hora en el mes en curso (criterios 35 y 38), la misma en el dashboard y en `GET /api/clases/ocupacion`: `cupo` es `null` si la hora está
 * cerrada (solo sale si tiene gente) y `libres` nunca es negativo.
 */
export const ocupacionDeHoraSchema = z.strictObject({
  diaSemana: diaSemanaSchema,
  horaInicio: horaBloqueSchema,
  horaFin: horaFinSchema,
  cupo: cantidadSchema.nullable(),
  ocupados: cantidadSchema,
  libres: cantidadSchema,
});
export type OcupacionDeHora = z.infer<typeof ocupacionDeHoraSchema>;

/** `detalles` del 409 `CUPO_MENOR_QUE_INSCRITOS`: todas las horas del pedido que quedarían con menos cupo que inscritos. */
export const detallesCupoMenorSchema = z.strictObject({
  horas: z.array(z.strictObject({ horaInicio: horaBloqueSchema, inscritos: cantidadSchema })).min(1),
});
export type DetallesCupoMenor = z.infer<typeof detallesCupoMenorSchema>;

/** `detalles` del 409 `SIN_CUPO` (criterio 23): los días y horas sin lugar, en el orden en que se pidieron. */
export const detallesSinCupoSchema = z.strictObject({
  horas: z
    .array(
      z.strictObject({
        diaSemana: diaSemanaSchema,
        horaInicio: horaBloqueSchema,
        /** Los meses sin lugar (`AAAA-MM`, en orden): solo cuando lo que se paga tiene dos meses o más (039b, criterio 21). */
        meses: z.array(mesSchema).min(1).optional(),
      }),
    )
    .min(1),
});
export type DetallesSinCupo = z.infer<typeof detallesSinCupoSchema>;
