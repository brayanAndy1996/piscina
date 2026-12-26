import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import type { TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * La lectura de cobros que usa el reporte R13 «Excepciones del administrador» (spec 034b, criterio 27; 039b, DT-4): de cada cobro cuyo monto se ajustó, la persona, el plan, el primer mes y el
 * monto calculado. El ajuste es del cobro entero: sale una fila por cada vez que se hizo, no una por mes. Sin bloquear, sin DNI, ficha médica ni apoderado; cada tabla lleva
 * `academia_id = tx.academiaId` (y la RLS lo repite).
 */

export interface CobroAjustado {
  readonly id: string;
  /** El primer mes del cobro, `AAAA-MM`. */
  readonly mes: string;
  /** El monto calculado del cobro (antes de cualquier ajuste), como texto con dos decimales. */
  readonly montoCalculado: string;
  readonly plan: { readonly nombre: string };
  readonly alumno: { readonly nombres: string; readonly apellidos: string };
}

interface FilaDeCobroAjustado {
  id: string;
  anio: number;
  mes: number;
  monto_calculado: string;
  plan_nombre: string;
  alumno_nombres: string;
  alumno_apellidos: string;
}

/** Los cobros de `ids` de la academia de `tx`, por id; los ids que no son UUID, no existen o son de otra academia no están en el mapa. */
export async function leerCobrosAjustados(
  tx: TransaccionAcademia,
  ids: readonly string[],
): Promise<Map<string, CobroAjustado>> {
  const validos = [...new Set(ids.filter((id) => PATRON_UUID.test(id)).map((id) => id.toLowerCase()))];
  const mapa = new Map<string, CobroAjustado>();
  if (validos.length === 0) return mapa;
  const filas = await tx.cliente.$queryRaw<FilaDeCobroAjustado[]>`
    SELECT c.id::text AS id, c.anio::int AS anio, c.mes::int AS mes, c.monto_calculado::text AS monto_calculado, p.nombre AS plan_nombre,
           a.nombres AS alumno_nombres, a.apellidos AS alumno_apellidos
      FROM cobros c
      JOIN planes p ON p.academia_id = c.academia_id AND p.id = c.plan_id
      JOIN alumnos a ON a.academia_id = c.academia_id AND a.id = c.alumno_id
     WHERE c.academia_id = ${tx.academiaId}::uuid AND c.id = ANY(${validos}::uuid[])`;
  for (const fila of filas) {
    mapa.set(fila.id, {
      id: fila.id,
      mes: `${String(fila.anio).padStart(4, '0')}-${String(fila.mes).padStart(2, '0')}`,
      montoCalculado: fila.monto_calculado,
      plan: { nombre: fila.plan_nombre },
      alumno: { nombres: fila.alumno_nombres, apellidos: fila.alumno_apellidos },
    });
  }
  return mapa;
}
