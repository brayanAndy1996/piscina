import type { NivelNatacion } from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import type { MesDeCalendario } from '../mensualidades/dominio/ventana';

/**
 * Las lecturas de «Clases por completar» (spec 045b, criterio 31). Filtran por la academia de `tx` (y la RLS lo repite en la base), no bloquean ni escriben y no leen DNI, teléfonos ni montos. Un alumno
 * `INACTIVO` (o un cliente) no sale. Ordenan de más a menos y, si empatan, por apellidos, nombres e id. Cada tabla se lee en su propio paso (`MATERIALIZED`) y por la lista de ids de la anterior: con una academia
 * que las estadísticas todavía no conocen, PostgreSQL cruza todas las filas entre sí.
 */

export interface FilaDeAlumnoDeLaLista {
  readonly alumnoId: string;
  readonly nombres: string;
  readonly apellidos: string;
  readonly nivel: NivelNatacion;
}

/** Los alumnos de `conFaltas` que se muestran, de más a menos clases por programar, como mucho `limite`. */
export async function ordenarPorAsignar(
  tx: TransaccionAcademia,
  conFaltas: readonly { alumnoId: string; porAsignar: number }[],
  limite: number,
): Promise<FilaDeAlumnoDeLaLista[]> {
  if (conFaltas.length === 0) return [];
  const ids = conFaltas.map((d) => d.alumnoId);
  const faltan = conFaltas.map((d) => d.porAsignar);
  return tx.cliente.$queryRaw<FilaDeAlumnoDeLaLista[]>`
    WITH faltan AS MATERIALIZED (
      SELECT f.alumno_id, f.por_asignar FROM unnest(${ids}::uuid[], ${faltan}::int[]) AS f(alumno_id, por_asignar)
    ), personas AS MATERIALIZED (
      SELECT a.id, a.nombres, a.apellidos, a.nivel
        FROM alumnos a
       WHERE a.academia_id = ${tx.academiaId}::uuid AND a.id = ANY(${ids}::uuid[])
         AND a.estado NOT IN ('INACTIVO'::estado_alumno, 'CLIENTE'::estado_alumno)
    )
    SELECT p.id::text AS "alumnoId", p.nombres, p.apellidos, p.nivel::text AS nivel
      FROM faltan f
      JOIN personas p ON p.id = f.alumno_id
     ORDER BY f.por_asignar DESC, p.apellidos, p.nombres, p.id
     LIMIT ${limite}::int`;
}

/**
 * Los alumnos con clases no usadas en su matrícula `FINALIZADA` del mes `mes` (M−1, ya cerrado) y sin un pase `VIGENTE` de ella (también si ya venció: un pase por mes de origen), de más a menos, como mucho
 * `limite`. La matrícula de origen es la misma que la de la ficha al pasar clases: si hubiera más de una, la más reciente.
 */
export async function leerAlumnosDelMesPasado(
  tx: TransaccionAcademia,
  mes: MesDeCalendario,
  limite: number,
): Promise<(FilaDeAlumnoDeLaLista & { noUsadas: number })[]> {
  return tx.cliente.$queryRaw<(FilaDeAlumnoDeLaLista & { noUsadas: number })[]>`
    WITH origen AS MATERIALIZED (
      SELECT DISTINCT ON (m.alumno_id) m.id, m.alumno_id, (m.clases_totales - m.clases_usadas)::int AS no_usadas
        FROM matriculas m
       WHERE m.academia_id = ${tx.academiaId}::uuid AND m.anio = ${mes.anio}::smallint AND m.mes = ${mes.mes}::smallint
         AND m.estado = 'FINALIZADA'::estado_matricula
       ORDER BY m.alumno_id, m.creado_en DESC, m.id
    ), pasadas AS MATERIALIZED (
      SELECT h.matricula_origen_id AS id
        FROM clases_recuperables h
       WHERE h.academia_id = ${tx.academiaId}::uuid AND h.estado = 'VIGENTE'::estado_clase_recuperable
         AND h.matricula_origen_id = ANY (ARRAY(SELECT o.id FROM origen o))
    ), pendientes AS MATERIALIZED (
      SELECT o.alumno_id, o.no_usadas
        FROM origen o
        LEFT JOIN pasadas x ON x.id = o.id
       WHERE o.no_usadas > 0 AND x.id IS NULL
    ), personas AS MATERIALIZED (
      SELECT a.id, a.nombres, a.apellidos, a.nivel
        FROM alumnos a
       WHERE a.academia_id = ${tx.academiaId}::uuid AND a.id = ANY (ARRAY(SELECT n.alumno_id FROM pendientes n))
         AND a.estado NOT IN ('INACTIVO'::estado_alumno, 'CLIENTE'::estado_alumno)
    )
    SELECT p.id::text AS "alumnoId", p.nombres, p.apellidos, p.nivel::text AS nivel, n.no_usadas AS "noUsadas"
      FROM pendientes n
      JOIN personas p ON p.id = n.alumno_id
     ORDER BY n.no_usadas DESC, p.apellidos, p.nombres, p.id
     LIMIT ${limite}::int`;
}
