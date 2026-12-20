import { aDecimal } from '../../comun/dinero';
import { type Decimal, type TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * Los ingresos de las cajas por método (spec 032, DT-3; HU-27, D-39): la suma de los movimientos `INGRESO` de todas las cajas de `tx.academiaId` cuya `fecha`
 * (la de Lima de su apertura) está entre `desde` y `hasta`, ambas `AAAA-MM-DD` e incluidas, abiertas o cerradas, de cualquier persona. Es la misma cuenta de
 * `ingresos` del resumen del día (030b), sin alcance por rol: el que la llama decide quién puede verla. Los egresos no se restan. Sin Nest, sin bloqueos y
 * sin auditoría: corre en la transacción de quien llama. Los montos salen como texto y se suman en la base como `numeric`; nunca pasan por `number`.
 */
export interface IngresosPorMetodo {
  readonly efectivo: Decimal;
  readonly yape: Decimal;
  readonly transferencia: Decimal;
}

interface FilaDeIngresos {
  metodo: string;
  monto: string;
}

export async function sumarIngresosPorMetodo(
  tx: TransaccionAcademia,
  desde: string,
  hasta: string,
): Promise<IngresosPorMetodo> {
  const filas = await tx.cliente.$queryRaw<FilaDeIngresos[]>`
    SELECT m.metodo::text AS metodo, coalesce(sum(m.monto), 0)::text AS monto
      FROM cajas c
      JOIN movimientos_caja m ON m.academia_id = c.academia_id AND m.caja_id = c.id
     WHERE c.academia_id = ${tx.academiaId}::uuid AND m.academia_id = ${tx.academiaId}::uuid
       AND c.fecha >= ${desde}::date AND c.fecha <= ${hasta}::date
       AND m.tipo = 'INGRESO'::tipo_movimiento_caja
     GROUP BY m.metodo`;
  const porMetodo = new Map(filas.map((fila) => [fila.metodo, fila.monto]));
  const de = (metodo: string): Decimal => aDecimal(porMetodo.get(metodo) ?? '0');
  return { efectivo: de('EFECTIVO'), yape: de('YAPE'), transferencia: de('TRANSFERENCIA') };
}
