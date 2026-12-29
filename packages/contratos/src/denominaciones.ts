import { z } from 'zod';

/**
 * Monedas y billetes con los que se cuenta el efectivo al cerrar la caja (spec 040, D-43). Es la única lista: la usan el
 * esquema, la suma, el diálogo, el PDF y las columnas de la consulta. Ninguna otra denominación existe.
 */

export const DENOMINACIONES = [
  { clave: 'moneda010', centimos: 10, tipo: 'MONEDA' },
  { clave: 'moneda020', centimos: 20, tipo: 'MONEDA' },
  { clave: 'moneda050', centimos: 50, tipo: 'MONEDA' },
  { clave: 'moneda1', centimos: 100, tipo: 'MONEDA' },
  { clave: 'moneda2', centimos: 200, tipo: 'MONEDA' },
  { clave: 'moneda5', centimos: 500, tipo: 'MONEDA' },
  { clave: 'billete10', centimos: 1_000, tipo: 'BILLETE' },
  { clave: 'billete20', centimos: 2_000, tipo: 'BILLETE' },
  { clave: 'billete50', centimos: 5_000, tipo: 'BILLETE' },
  { clave: 'billete100', centimos: 10_000, tipo: 'BILLETE' },
  { clave: 'billete200', centimos: 20_000, tipo: 'BILLETE' },
] as const;

export type Denominacion = (typeof DENOMINACIONES)[number];
export type ClaveDenominacion = Denominacion['clave'];
export type TipoDenominacion = Denominacion['tipo'];

/** Cuántas monedas o billetes de una denominación se pueden declarar. */
export const CANTIDAD_MAXIMA_POR_DENOMINACION = 9_999;

const MENSAJE_CANTIDAD = `Escribe cuántas hay: un número entero de 0 a ${CANTIDAD_MAXIMA_POR_DENOMINACION}.`;

const cantidadSchema = z
  .number(MENSAJE_CANTIDAD)
  .int(MENSAJE_CANTIDAD)
  .min(0, MENSAJE_CANTIDAD)
  .max(CANTIDAD_MAXIMA_POR_DENOMINACION, MENSAJE_CANTIDAD)
  // `-0` cuenta como 0.
  .overwrite((cantidad) => cantidad + 0);

/** El desglose del efectivo contado: las once cantidades, ni una más ni una menos. */
export const desgloseSchema = z.strictObject({
  moneda010: cantidadSchema,
  moneda020: cantidadSchema,
  moneda050: cantidadSchema,
  moneda1: cantidadSchema,
  moneda2: cantidadSchema,
  moneda5: cantidadSchema,
  billete10: cantidadSchema,
  billete20: cantidadSchema,
  billete50: cantidadSchema,
  billete100: cantidadSchema,
  billete200: cantidadSchema,
});
export type Desglose = z.infer<typeof desgloseSchema>;

/**
 * El efectivo contado: la suma del desglose, con dos decimales (`"126.50"`), en céntimos enteros (`bigint`) y sin coma flotante.
 * Con una cantidad que no es un entero de 0 a 9 999, o con una clave de menos o de más, lanza `RangeError`.
 */
export function sumarDesglose(desglose: Desglose): string {
  const resultado = desgloseSchema.safeParse(desglose);
  if (!resultado.success) throw new RangeError('El desglose del efectivo no es válido.');
  const centimos = DENOMINACIONES.reduce(
    (total, { clave, centimos: valor }) => total + BigInt(resultado.data[clave]) * BigInt(valor),
    0n,
  );
  return `${centimos / 100n}.${(centimos % 100n).toString().padStart(2, '0')}`;
}
