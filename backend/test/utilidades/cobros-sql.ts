// spec: 039-cobro (pruebas protegidas)
import { randomUUID } from 'node:crypto';

/**
 * SQL de siembra desde la 039b (spec 039-cobro, criterios 15 a 17): el dinero está en `cobros` y el mes, en `matriculas`, así que cada
 * matrícula sembrada lleva su cobro de un mes en la misma sentencia (un cobro sin sus matrículas no puede confirmarse en la base).
 * No importa nada: lo usan las demás utilidades sin ciclos.
 */

/** Las columnas que las utilidades anteriores escribían en `matriculas` y ahora son del cobro. */
export const COLUMNAS_DEL_COBRO = [
  'solicitud_id',
  'precio_plan',
  'monto_calculado',
  'monto_ajustado',
  'motivo_ajuste',
  'ajustado_por',
  'ajustado_en',
] as const;

export const esColumnaDelCobro = (columna: string): boolean =>
  (COLUMNAS_DEL_COBRO as readonly string[]).includes(columna);

/** El `cobro_id` de una matrícula, como subconsulta (`academia` y `matricula` son marcas `$n` o expresiones SQL). */
export const sqlCobroDeMatricula = (academia: string, matricula: string): string =>
  `(SELECT cobro_id FROM matriculas WHERE academia_id = ${academia}::uuid AND id = ${matricula}::uuid)`;

/** Las matrículas de una solicitud: la condición que antes era `solicitud_id = $n`. */
export const sqlCobrosDeSolicitud = (academia: string, solicitud: string): string =>
  `(SELECT id FROM cobros WHERE academia_id = ${academia}::uuid AND solicitud_id = ${solicitud}::uuid)`;

/**
 * Para insertar muchas matrículas, cada una con su cobro de un mes. `origen` es un `SELECT` con las columnas `id`, `academia_id`, `alumno_id`,
 * `plan_id`, `solicitud_id`, `anio`, `mes`, `fecha_inicio`, `fecha_fin`, `clases_totales`, `clases_usadas`, `precio_plan`, `monto_calculado`,
 * `estado`, `reserva_vence_en`, `creado_en` y `actualizado_en`. Devuelve las expresiones `WITH` (sin la palabra `WITH`) y el `INSERT` de
 * las matrículas (con `RETURNING id`), que va como sentencia principal o como otra expresión `WITH`.
 */
export function sqlMatriculasConCobro(origen: string): { ctes: string; insertar: string } {
  return {
    ctes: `filas_con_cobro AS MATERIALIZED (SELECT f.*, gen_random_uuid() AS cobro_id FROM (${origen}) AS f),
      cobros_nuevos AS (
        INSERT INTO cobros (id, academia_id, alumno_id, plan_id, solicitud_id, anio, mes, meses, precio_plan, monto_calculado, creado_en,
                            actualizado_en)
        SELECT cobro_id, academia_id, alumno_id, plan_id, solicitud_id, anio, mes, 1, precio_plan, monto_calculado, creado_en, actualizado_en
          FROM filas_con_cobro
        RETURNING id)`,
    insertar: `INSERT INTO matriculas (id, academia_id, alumno_id, plan_id, cobro_id, anio, mes, fecha_inicio, fecha_fin, clases_totales,
                              clases_usadas, estado, reserva_vence_en, creado_en, actualizado_en)
      SELECT id, academia_id, alumno_id, plan_id, cobro_id, anio, mes, fecha_inicio, fecha_fin, clases_totales, clases_usadas, estado,
             reserva_vence_en, creado_en, actualizado_en
        FROM filas_con_cobro
      RETURNING id`,
  };
}

/**
 * El `INSERT` de una fila de `pagos` (con cualquier valor, también inválido). La columna `matricula_id` de las utilidades anteriores se
 * traduce al `cobro_id` de esa matrícula; un id que no es de ninguna matrícula visible viaja tal cual, para que falle la llave (23503).
 */
export function sqlInsertarPagoConCobro(
  columnas: Readonly<Record<string, unknown>>,
  tipoDe: (columna: string) => string,
): { sql: string; valores: unknown[] } {
  const nombres = Object.keys(columnas);
  const marcas = nombres.map((nombre, i) =>
    nombre === 'matricula_id'
      ? `coalesce((SELECT cobro_id FROM matriculas WHERE id = $${i + 1}::uuid), $${i + 1}::uuid)`
      : `$${i + 1}::${tipoDe(nombre)}`,
  );
  const destino = nombres.map((nombre) => (nombre === 'matricula_id' ? 'cobro_id' : nombre));
  return {
    sql: `INSERT INTO pagos (${destino.join(', ')}) VALUES (${marcas.join(', ')})`,
    valores: Object.values(columnas),
  };
}

/**
 * La «matrícula» de un pago para las lecturas de las pruebas: la del primer mes de su cobro (`null` en el pago de una clase particular).
 * `pago` es el alias o nombre de la tabla `pagos` en la consulta.
 */
export const sqlPrimeraMatriculaDelPago = (pago: string): string =>
  `(SELECT mp.id FROM matriculas mp WHERE mp.academia_id = ${pago}.academia_id AND mp.cobro_id = ${pago}.cobro_id
      ORDER BY mp.anio, mp.mes LIMIT 1)`;

/** Columnas que el cobro comparte con su matrícula. */
const COMPARTIDAS = ['academia_id', 'alumno_id', 'plan_id', 'anio', 'mes', 'creado_en', 'actualizado_en'];

/**
 * El `INSERT` de una matrícula y su cobro de un mes, a partir de las columnas que antes tenía la matrícula (con cualquier valor, también
 * inválido). Con `cobro_id` entre las columnas, inserta solo la matrícula. `tipoDe` da el tipo de PostgreSQL de cada columna.
 */
export function sqlInsertarMatriculaConCobro(
  columnas: Readonly<Record<string, unknown>>,
  tipoDe: (columna: string) => string,
): { sql: string; valores: unknown[] } {
  const nombres = Object.keys(columnas);
  const marca = (columna: string) => `$${nombres.indexOf(columna) + 1}::${tipoDe(columna)}`;
  const valores = Object.values(columnas);
  if (nombres.includes('cobro_id')) {
    return {
      sql: `INSERT INTO matriculas (${nombres.join(', ')}) VALUES (${nombres.map(marca).join(', ')})`,
      valores,
    };
  }
  const delCobro = nombres.filter((c) => COMPARTIDAS.includes(c) || esColumnaDelCobro(c));
  const deLaMatricula = nombres.filter((c) => !esColumnaDelCobro(c));
  const cobroId = randomUUID();
  const marcaCobro = `$${valores.length + 1}::uuid`;
  return {
    sql: `WITH cobro_nuevo AS (
            INSERT INTO cobros (id, meses, ${delCobro.join(', ')}) VALUES (${marcaCobro}, 1, ${delCobro.map(marca).join(', ')}) RETURNING id)
          INSERT INTO matriculas (cobro_id, ${deLaMatricula.join(', ')})
          SELECT cobro_nuevo.id, ${deLaMatricula.map(marca).join(', ')} FROM cobro_nuevo`,
    valores: [...valores, cobroId],
  };
}
