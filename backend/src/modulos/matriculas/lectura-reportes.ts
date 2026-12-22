import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import type { TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * La lectura de matrículas que usa el reporte R13 «Excepciones del administrador» (spec 034b, criterio 27): de cada matrícula cuyo monto se ajustó, la persona, el plan, el mes y el
 * monto calculado. Sin bloquear, sin DNI, ficha médica ni apoderado; cada tabla lleva `academia_id = tx.academiaId` (y la RLS lo repite).
 */

export interface MatriculaAjustada {
  readonly id: string;
  /** `AAAA-MM`. */
  readonly mes: string;
  /** El monto calculado de la matrícula (antes de cualquier ajuste), como texto con dos decimales. */
  readonly montoCalculado: string;
  readonly plan: { readonly nombre: string };
  readonly alumno: { readonly nombres: string; readonly apellidos: string };
}

interface FilaDeMatriculaAjustada {
  id: string;
  anio: number;
  mes: number;
  monto_calculado: string;
  plan_nombre: string;
  alumno_nombres: string;
  alumno_apellidos: string;
}

/** Las matrículas de `ids` de la academia de `tx`, por id; los ids que no son UUID, no existen o son de otra academia no están en el mapa. */
export async function leerMatriculasAjustadas(
  tx: TransaccionAcademia,
  ids: readonly string[],
): Promise<Map<string, MatriculaAjustada>> {
  const validos = [...new Set(ids.filter((id) => PATRON_UUID.test(id)).map((id) => id.toLowerCase()))];
  const mapa = new Map<string, MatriculaAjustada>();
  if (validos.length === 0) return mapa;
  const filas = await tx.cliente.$queryRaw<FilaDeMatriculaAjustada[]>`
    SELECT m.id::text AS id, m.anio::int AS anio, m.mes::int AS mes, m.monto_calculado::text AS monto_calculado, p.nombre AS plan_nombre,
           a.nombres AS alumno_nombres, a.apellidos AS alumno_apellidos
      FROM matriculas m
      JOIN planes p ON p.academia_id = m.academia_id AND p.id = m.plan_id
      JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
     WHERE m.academia_id = ${tx.academiaId}::uuid AND m.id = ANY(${validos}::uuid[])`;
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
