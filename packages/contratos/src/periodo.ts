import { z } from 'zod';

/** Un mes, `AAAA-MM`. */
export const mesSchema = z
  .string('El mes debe ser un texto AAAA-MM.')
  .regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/, 'El mes debe tener el formato AAAA-MM.');

/**
 * Los meses de un cobro (spec 039, criterio 18; DT-10): `cantidad` meses seguidos, de `desde` a `hasta` (`AAAA-MM`, los dos incluidos). Con un mes, `desde` y `hasta` son
 * iguales. Lo que es de un cobro trae `periodo`; lo que es de un mes concreto (el listado de mensualidades, el horario) sigue con `mes`.
 */
export const periodoSchema = z.strictObject({
  desde: mesSchema,
  hasta: mesSchema,
  cantidad: z.number().int().min(1).max(12),
});
export type Periodo = z.infer<typeof periodoSchema>;

/** El periodo de `cantidad` meses seguidos que empieza en `desde` (`AAAA-MM`); cruza el año cuando hace falta. */
export function periodoDeMeses(desde: string, cantidad = 1): Periodo {
  const [anio = 0, mes = 1] = desde.split('-').map(Number);
  const indice = anio * 12 + (mes - 1) + (cantidad - 1);
  const hasta = `${String(Math.floor(indice / 12)).padStart(4, '0')}-${String((indice % 12) + 1).padStart(2, '0')}`;
  return { desde, hasta, cantidad };
}
