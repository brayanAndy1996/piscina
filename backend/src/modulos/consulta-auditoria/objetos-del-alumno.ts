import type { TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * Los objetos registrados sobre un alumno (spec 036, criterio 10; DT-3): sus datos y su cuenta de ingreso; sus solicitudes, cobros, pagos e ingresos de caja; su
 * horario, extras y recuperaciones; sus asistencias; sus clases particulares; sus evaluaciones, comentarios, fotos y consentimientos. Los cambios de una clase, un plan
 * o un cierre no son de nadie. La auditoría no tiene columna de alumno: se resuelve al leer, sin tocar registros viejos.
 *
 * Cada rama entra por un índice. `pagos` no tiene uno por alumno, así que se llega desde sus cobros y sus clases particulares, y el ingreso de caja, desde el pago.
 * Las listas intermedias van como arreglo (`= ANY (ARRAY(…))`) de una CTE materializada: el planificador no tiene que adivinar cuántas filas son.
 */
export interface ObjetoDelAlumno {
  readonly entidad: string;
  readonly id: string;
}

export function leerObjetosDelAlumno(tx: TransaccionAcademia, alumnoId: string): Promise<ObjetoDelAlumno[]> {
  const academia = tx.academiaId;
  return tx.cliente.$queryRaw<ObjetoDelAlumno[]>`
    WITH cobros_suyos AS MATERIALIZED (
      SELECT id FROM cobros WHERE academia_id = ${academia}::uuid AND alumno_id = ${alumnoId}::uuid
    ), particulares_suyas AS MATERIALIZED (
      SELECT id FROM clases_particulares WHERE academia_id = ${academia}::uuid AND alumno_id = ${alumnoId}::uuid
    ), pagos_suyos AS MATERIALIZED (
      SELECT id FROM pagos WHERE academia_id = ${academia}::uuid AND cobro_id = ANY (ARRAY(SELECT c.id FROM cobros_suyos c))
      UNION ALL
      SELECT id FROM pagos
       WHERE academia_id = ${academia}::uuid AND clase_particular_id = ANY (ARRAY(SELECT c.id FROM particulares_suyas c))
    )
    SELECT 'alumno' AS entidad, id::text AS id FROM alumnos WHERE academia_id = ${academia}::uuid AND id = ${alumnoId}::uuid
    UNION ALL SELECT 'usuario', usuario_id::text FROM alumnos
      WHERE academia_id = ${academia}::uuid AND id = ${alumnoId}::uuid AND usuario_id IS NOT NULL
    UNION ALL SELECT 'solicitud_inscripcion', id::text FROM solicitudes_inscripcion
      WHERE academia_id = ${academia}::uuid AND alumno_id = ${alumnoId}::uuid
    UNION ALL SELECT 'cobro', id::text FROM cobros_suyos
    UNION ALL SELECT 'matricula', id::text FROM matriculas WHERE academia_id = ${academia}::uuid AND alumno_id = ${alumnoId}::uuid
    UNION ALL SELECT 'pago', id::text FROM pagos_suyos
    UNION ALL SELECT 'movimiento_caja', id::text FROM movimientos_caja
      WHERE academia_id = ${academia}::uuid AND pago_id = ANY (ARRAY(SELECT p.id FROM pagos_suyos p))
    UNION ALL SELECT 'asistencia', id::text FROM asistencias
      WHERE academia_id = ${academia}::uuid AND alumno_id = ${alumnoId}::uuid
        AND tipo <> ALL (ARRAY['PARTICULAR'::tipo_asistencia, 'RECUPERACION'::tipo_asistencia])
    UNION ALL SELECT 'asistencia', id::text FROM asistencias
      WHERE academia_id = ${academia}::uuid AND alumno_id = ${alumnoId}::uuid AND tipo = 'RECUPERACION'::tipo_asistencia
    UNION ALL SELECT 'asistencia', id::text FROM asistencias
      WHERE academia_id = ${academia}::uuid AND clase_particular_id = ANY (ARRAY(SELECT c.id FROM particulares_suyas c))
    UNION ALL SELECT 'clase_particular', id::text FROM particulares_suyas
    UNION ALL SELECT 'clase_recuperable', id::text FROM clases_recuperables
      WHERE academia_id = ${academia}::uuid AND alumno_id = ${alumnoId}::uuid
    UNION ALL SELECT 'solicitud_cambio_nivel', id::text FROM solicitudes_cambio_nivel
      WHERE academia_id = ${academia}::uuid AND alumno_id = ${alumnoId}::uuid
    UNION ALL SELECT 'propuesta_evaluacion', id::text FROM propuestas_evaluacion
      WHERE academia_id = ${academia}::uuid AND alumno_id = ${alumnoId}::uuid
    UNION ALL SELECT 'comentario_alumno', id::text FROM comentarios_alumno
      WHERE academia_id = ${academia}::uuid AND alumno_id = ${alumnoId}::uuid
    UNION ALL SELECT 'multimedia', id::text FROM multimedia WHERE academia_id = ${academia}::uuid AND alumno_id = ${alumnoId}::uuid
    UNION ALL SELECT 'consentimientos', id::text FROM consentimientos
      WHERE academia_id = ${academia}::uuid AND alumno_id = ${alumnoId}::uuid`;
}
