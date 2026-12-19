import type { EstadoRecomendacion, NivelNatacion } from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * Lecturas de las evaluaciones y de las recomendaciones (spec 013), sin Nest, con la `tx` de quien llama. Todas filtran la academia de la transacción (y la RLS vuelve a
 * filtrarla). Ninguna bloquea: quien bloquea (el alumno, la recomendación) lo hace antes, en su servicio.
 */

/** Una evaluación leída, con quién la hizo. El id y el del entrenador son internos: ninguna respuesta los lleva. */
export interface EvaluacionLeida {
  readonly id: string;
  readonly entrenadorId: string;
  readonly entrenadorNombres: string;
  readonly entrenadorApellidos: string;
  readonly anio: number;
  readonly mes: number;
  readonly crol: NivelNatacion | null;
  readonly espalda: NivelNatacion | null;
  readonly pecho: NivelNatacion | null;
  readonly mariposa: NivelNatacion | null;
  readonly resistencia: NivelNatacion | null;
  readonly respiracion: NivelNatacion | null;
  readonly tiempo25m: number | null;
  readonly tiempo50m: number | null;
  readonly observaciones: string | null;
  readonly actualizadaEn: Date;
}

interface FilaDeEvaluacion {
  id: string;
  entrenador_id: string;
  entrenador_nombres: string;
  entrenador_apellidos: string;
  anio: number;
  mes: number;
  crol: NivelNatacion | null;
  espalda: NivelNatacion | null;
  pecho: NivelNatacion | null;
  mariposa: NivelNatacion | null;
  resistencia: NivelNatacion | null;
  respiracion: NivelNatacion | null;
  tiempo25m: number | null;
  tiempo50m: number | null;
  observaciones: string | null;
  actualizada_en: Date;
}

function evaluacionLeida(fila: FilaDeEvaluacion): EvaluacionLeida {
  return {
    id: fila.id,
    entrenadorId: fila.entrenador_id,
    entrenadorNombres: fila.entrenador_nombres,
    entrenadorApellidos: fila.entrenador_apellidos,
    anio: fila.anio,
    mes: fila.mes,
    crol: fila.crol,
    espalda: fila.espalda,
    pecho: fila.pecho,
    mariposa: fila.mariposa,
    resistencia: fila.resistencia,
    respiracion: fila.respiracion,
    tiempo25m: fila.tiempo25m,
    tiempo50m: fila.tiempo50m,
    observaciones: fila.observaciones,
    actualizadaEn: fila.actualizada_en,
  };
}

/**
 * Todas las evaluaciones de un alumno, de cualquier entrenador y mes, con el nombre de quien las hizo: de la más reciente a la más antigua (mes descendente, `actualizado_en`
 * descendente e id; criterios 12, 21 y 24). Con el id de un alumno que no es de la academia no devuelve nada.
 */
export async function leerEvaluacionesDelAlumno(tx: TransaccionAcademia, alumnoId: string): Promise<EvaluacionLeida[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeEvaluacion[]>`
    SELECT e.id::text AS id, e.entrenador_id::text AS entrenador_id, u.nombres AS entrenador_nombres, u.apellidos AS entrenador_apellidos,
           e.anio::int AS anio, e.mes::int AS mes,
           e.nivel_crol::text AS crol, e.nivel_espalda::text AS espalda, e.nivel_pecho::text AS pecho, e.nivel_mariposa::text AS mariposa,
           e.resistencia::text AS resistencia, e.respiracion::text AS respiracion,
           e.tiempo_25m_cs AS tiempo25m, e.tiempo_50m_cs AS tiempo50m, e.observaciones, e.actualizado_en AS actualizada_en
      FROM evaluaciones e
      JOIN usuarios u ON u.academia_id = e.academia_id AND u.id = e.entrenador_id
     WHERE e.academia_id = ${tx.academiaId}::uuid AND e.alumno_id = ${alumnoId}::uuid
     ORDER BY e.anio DESC, e.mes DESC, e.actualizado_en DESC, e.id`;
  return filas.map(evaluacionLeida);
}

/** Una recomendación leída, con quién la hizo y, si la hay, quién la resolvió. Los ids de las personas son internos. */
export interface RecomendacionLeida {
  readonly id: string;
  readonly alumnoId: string;
  readonly entrenadorId: string;
  readonly entrenadorNombres: string;
  readonly entrenadorApellidos: string;
  readonly estado: EstadoRecomendacion;
  readonly nivelActual: NivelNatacion;
  readonly nivelPropuesto: NivelNatacion;
  readonly motivo: string;
  readonly motivoRechazo: string | null;
  readonly resueltaPorNombres: string | null;
  readonly resueltaPorApellidos: string | null;
  readonly creadaEn: Date;
  readonly resueltaEn: Date | null;
}

interface FilaDeRecomendacion {
  id: string;
  alumno_id: string;
  entrenador_id: string;
  entrenador_nombres: string;
  entrenador_apellidos: string;
  estado: EstadoRecomendacion;
  nivel_actual: NivelNatacion;
  nivel_propuesto: NivelNatacion;
  motivo: string;
  motivo_rechazo: string | null;
  resuelta_por_nombres: string | null;
  resuelta_por_apellidos: string | null;
  creada_en: Date;
  resuelta_en: Date | null;
}

function recomendacionLeida(fila: FilaDeRecomendacion): RecomendacionLeida {
  return {
    id: fila.id,
    alumnoId: fila.alumno_id,
    entrenadorId: fila.entrenador_id,
    entrenadorNombres: fila.entrenador_nombres,
    entrenadorApellidos: fila.entrenador_apellidos,
    estado: fila.estado,
    nivelActual: fila.nivel_actual,
    nivelPropuesto: fila.nivel_propuesto,
    motivo: fila.motivo,
    motivoRechazo: fila.motivo_rechazo,
    resueltaPorNombres: fila.resuelta_por_nombres,
    resueltaPorApellidos: fila.resuelta_por_apellidos,
    creadaEn: fila.creada_en,
    resueltaEn: fila.resuelta_en,
  };
}

/** Las recomendaciones de un alumno, de la más nueva a la más antigua (`creado_en` e id descendentes). Con `limite`, solo las primeras (la más reciente: `1`). */
export async function leerRecomendacionesDelAlumno(
  tx: TransaccionAcademia,
  alumnoId: string,
  limite: number | null = null,
): Promise<RecomendacionLeida[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeRecomendacion[]>`
    SELECT s.id::text AS id, s.alumno_id::text AS alumno_id, s.entrenador_id::text AS entrenador_id,
           e.nombres AS entrenador_nombres, e.apellidos AS entrenador_apellidos,
           s.estado::text AS estado, s.nivel_actual::text AS nivel_actual, s.nivel_propuesto::text AS nivel_propuesto,
           s.motivo, s.motivo_rechazo, r.nombres AS resuelta_por_nombres, r.apellidos AS resuelta_por_apellidos,
           s.creado_en AS creada_en, s.resuelta_en
      FROM solicitudes_cambio_nivel s
      JOIN usuarios e ON e.academia_id = s.academia_id AND e.id = s.entrenador_id
      LEFT JOIN usuarios r ON r.academia_id = s.academia_id AND r.id = s.resuelta_por
     WHERE s.academia_id = ${tx.academiaId}::uuid AND s.alumno_id = ${alumnoId}::uuid
     ORDER BY s.creado_en DESC, s.id DESC
     LIMIT ${limite}::int`;
  return filas.map(recomendacionLeida);
}

/** La recomendación `PENDIENTE` del alumno (como mucho una: la 013 no deja dos), sin bloquear; `null` si no tiene. Solo `id` y `nivelPropuesto`. */
export async function leerRecomendacionPendienteDelAlumno(
  tx: TransaccionAcademia,
  alumnoId: string,
): Promise<{ readonly id: string; readonly nivelPropuesto: NivelNatacion } | null> {
  const filas = await tx.cliente.$queryRaw<{ id: string; nivel_propuesto: NivelNatacion }[]>`
    SELECT id::text AS id, nivel_propuesto::text AS nivel_propuesto
      FROM solicitudes_cambio_nivel
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid AND estado = 'PENDIENTE'::estado_solicitud_cambio_nivel
     ORDER BY creado_en DESC, id DESC
     LIMIT 1`;
  const fila = filas[0];
  return fila ? { id: fila.id, nivelPropuesto: fila.nivel_propuesto } : null;
}

/** Una recomendación por id, sin bloquear (`null` si no existe o es de otra academia). El id tiene que ser un UUID: quien llama lo comprueba. */
export async function leerRecomendacion(tx: TransaccionAcademia, id: string): Promise<RecomendacionLeida | null> {
  const filas = await tx.cliente.$queryRaw<FilaDeRecomendacion[]>`
    SELECT s.id::text AS id, s.alumno_id::text AS alumno_id, s.entrenador_id::text AS entrenador_id,
           e.nombres AS entrenador_nombres, e.apellidos AS entrenador_apellidos,
           s.estado::text AS estado, s.nivel_actual::text AS nivel_actual, s.nivel_propuesto::text AS nivel_propuesto,
           s.motivo, s.motivo_rechazo, r.nombres AS resuelta_por_nombres, r.apellidos AS resuelta_por_apellidos,
           s.creado_en AS creada_en, s.resuelta_en
      FROM solicitudes_cambio_nivel s
      JOIN usuarios e ON e.academia_id = s.academia_id AND e.id = s.entrenador_id
      LEFT JOIN usuarios r ON r.academia_id = s.academia_id AND r.id = s.resuelta_por
     WHERE s.academia_id = ${tx.academiaId}::uuid AND s.id = ${id}::uuid`;
  const fila = filas[0];
  return fila === undefined ? null : recomendacionLeida(fila);
}

/** Una recomendación de la bandeja: con el alumno (nombre y nivel actual). */
export interface PendienteLeida extends RecomendacionLeida {
  readonly alumnoNombres: string;
  readonly alumnoApellidos: string;
  readonly alumnoNivel: NivelNatacion;
}

interface FilaDePendiente extends FilaDeRecomendacion {
  alumno_nombres: string;
  alumno_apellidos: string;
  alumno_nivel: NivelNatacion;
}

/** Las recomendaciones `PENDIENTE` de la academia, de la más antigua a la más nueva (`creado_en` e id), como mucho `limite` (criterio 16; DT-21). */
export async function leerPendientes(tx: TransaccionAcademia, limite: number): Promise<PendienteLeida[]> {
  const filas = await tx.cliente.$queryRaw<FilaDePendiente[]>`
    SELECT s.id::text AS id, s.alumno_id::text AS alumno_id, s.entrenador_id::text AS entrenador_id,
           e.nombres AS entrenador_nombres, e.apellidos AS entrenador_apellidos,
           s.estado::text AS estado, s.nivel_actual::text AS nivel_actual, s.nivel_propuesto::text AS nivel_propuesto,
           s.motivo, s.motivo_rechazo, NULL::text AS resuelta_por_nombres, NULL::text AS resuelta_por_apellidos,
           s.creado_en AS creada_en, s.resuelta_en,
           a.nombres AS alumno_nombres, a.apellidos AS alumno_apellidos, a.nivel::text AS alumno_nivel
      FROM solicitudes_cambio_nivel s
      JOIN usuarios e ON e.academia_id = s.academia_id AND e.id = s.entrenador_id
      JOIN alumnos a ON a.academia_id = s.academia_id AND a.id = s.alumno_id
     WHERE s.academia_id = ${tx.academiaId}::uuid AND s.estado = 'PENDIENTE'
     ORDER BY s.creado_en, s.id
     LIMIT ${limite}::int`;
  return filas.map((fila) => ({
    ...recomendacionLeida(fila),
    alumnoNombres: fila.alumno_nombres,
    alumnoApellidos: fila.alumno_apellidos,
    alumnoNivel: fila.alumno_nivel,
  }));
}

/** La evaluación de un entrenador para un alumno en un mes, o `null` si no existe. */
export async function leerEvaluacionDelEntrenador(
  tx: TransaccionAcademia,
  alumnoId: string,
  entrenadorId: string,
  mes: { readonly anio: number; readonly mes: number },
): Promise<EvaluacionLeida | null> {
  const filas = await tx.cliente.$queryRaw<FilaDeEvaluacion[]>`
    SELECT e.id::text AS id, e.entrenador_id::text AS entrenador_id, u.nombres AS entrenador_nombres, u.apellidos AS entrenador_apellidos,
           e.anio::int AS anio, e.mes::int AS mes,
           e.nivel_crol::text AS crol, e.nivel_espalda::text AS espalda, e.nivel_pecho::text AS pecho, e.nivel_mariposa::text AS mariposa,
           e.resistencia::text AS resistencia, e.respiracion::text AS respiracion,
           e.tiempo_25m_cs AS tiempo25m, e.tiempo_50m_cs AS tiempo50m, e.observaciones, e.actualizado_en AS actualizada_en
      FROM evaluaciones e
      JOIN usuarios u ON u.academia_id = e.academia_id AND u.id = e.entrenador_id
     WHERE e.academia_id = ${tx.academiaId}::uuid AND e.alumno_id = ${alumnoId}::uuid AND e.entrenador_id = ${entrenadorId}::uuid
       AND e.anio = ${mes.anio}::smallint AND e.mes = ${mes.mes}::smallint`;
  const fila = filas[0];
  return fila === undefined ? null : evaluacionLeida(fila);
}

/** El alumno de un id para el progreso que ve recepción (criterio 24): de la academia y nunca un `CLIENTE`. Un `INACTIVO` sí (su historial no se pierde). */
export interface AlumnoDelProgreso {
  readonly id: string;
  readonly nombres: string;
  readonly apellidos: string;
  readonly nivel: NivelNatacion;
}

export async function leerAlumnoDelProgreso(
  tx: TransaccionAcademia,
  alumnoId: string,
): Promise<AlumnoDelProgreso | null> {
  const filas = await tx.cliente.$queryRaw<AlumnoDelProgreso[]>`
    SELECT id::text AS id, nombres, apellidos, nivel::text AS nivel
      FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid AND estado <> 'CLIENTE'`;
  return filas[0] ?? null;
}
