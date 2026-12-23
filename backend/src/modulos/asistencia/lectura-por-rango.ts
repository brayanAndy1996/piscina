import type { DiaSemana } from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * Las lecturas de asistencia que usan los reportes de la 034 (DT-21: cada tabla con su `academia_id` vive con su módulo). Solo lectura: sin bloqueos, sin escribir y sin auditar,
 * dentro de la transacción de quien llama. Toda tabla de cada consulta lleva `academia_id = tx.academiaId` (RLS y filtro, criterio 6).
 */

/** Los filtros de las sesiones de R4 (criterio 15); todos opcionales. */
export interface FiltrosDeSesiones {
  /** Días `AAAA-MM-DD`, los dos incluidos. */
  readonly desde: string;
  readonly hasta: string;
  readonly claseId?: string | undefined;
  readonly nivel?: string | undefined;
  /** `HH:MM`: todas las clases que empiezan a esa hora. */
  readonly horaInicio?: string | undefined;
  readonly entrenadorId?: string | undefined;
  /** Con un valor, solo las clases activas de ese entrenador (el alcance `SUS_CLASES`, 012 DR-4). */
  readonly soloDelEntrenador?: string | undefined;
  /** Como mucho estas sesiones: quien llama pide una más que su tope para saber si se pasó. */
  readonly limite: number;
}

/** Una sesión leída: una clase en una fecha o, sin clase (038a), un nivel y una hora en una fecha, con sus cuentas y las horas de la sesión. */
export interface SesionLeida {
  readonly fecha: string;
  /** `null` en la sesión de un horario sin clase con entrenador: tampoco hay aforo ni entrenador. */
  readonly claseId: string | null;
  readonly nivel: 'BASICO' | 'INTERMEDIO' | 'AVANZADO';
  readonly diaSemana: DiaSemana;
  readonly claseHoraInicio: string;
  readonly claseHoraFin: string;
  readonly aforo: number | null;
  /** Las horas de la sesión: las de la recuperación de cierre vigente de ese día o, si no hay, las de la clase. */
  readonly horaInicio: string;
  readonly horaFin: string;
  readonly deRecuperacionDeCierre: boolean;
  readonly entrenadorNombres: string | null;
  readonly entrenadorApellidos: string | null;
  readonly asistentes: number;
  readonly puntuales: number;
  readonly tardes: number;
  readonly deOtroHorario: number;
  readonly recuperando: number;
  readonly faltas: number;
}

interface FilaDeSesion {
  fecha: string;
  clase_id: string | null;
  nivel: SesionLeida['nivel'];
  dia_semana: number;
  clase_hora_inicio: string;
  clase_hora_fin: string;
  aforo: number | null;
  hora_inicio: string;
  hora_fin: string;
  de_recuperacion: boolean;
  nombres: string | null;
  apellidos: string | null;
  asistentes: number;
  puntuales: number;
  tardes: number;
  de_otro_horario: number;
  recuperando: number;
  faltas: number;
}

/**
 * Las sesiones del rango (spec 034, criterios 15 y 17; 038a, criterio 12): un par (clase, fecha) —o, sin clase, un (nivel, fecha, hora)— con al menos una asistencia de clase (las `PARTICULAR` de una
 * clase particular no entran, P4) o una falta sin cubrir (DT-6), de las clases que cumplen los filtros, ordenadas por fecha, hora de inicio de la sesión, nivel (el orden de D-15) e id de la clase.
 * Las sesiones sin clase cumplen los filtros de nivel y hora, pero no salen con un filtro por clase o por entrenador ni con `soloDelEntrenador`. En una sesión de recuperación de cierre (017b: ese
 * día la clase tiene una recuperación vigente) solo cuentan las asistencias `RECUPERACION` (P4) y sus horas son las de la recuperación; en una normal cuentan las `NORMAL`, las `FUERA_HORARIO` y
 * las `RECUPERACION` de una agendada. Una falta cubierta ya es una asistencia (la fila de `inasistencias` lleva `asistencia_id`). El aforo, el nivel, las horas y el entrenador de una clase son los
 * de ahora (no hay historial, 012 DR-4); puntual o tarde es lo guardado al marcar (D-11).
 */
export async function leerSesionesPorRango(
  tx: TransaccionAcademia,
  filtros: FiltrosDeSesiones,
): Promise<SesionLeida[]> {
  const claseId = filtros.claseId?.toLowerCase() ?? null;
  const entrenadorId = filtros.entrenadorId?.toLowerCase() ?? null;
  const soloDelEntrenador = filtros.soloDelEntrenador?.toLowerCase() ?? null;
  const nivel = filtros.nivel ?? null;
  const horaInicio = filtros.horaInicio ?? null;
  const conSinClase = claseId === null && entrenadorId === null && soloDelEntrenador === null;
  const filas = await tx.cliente.$queryRaw<FilaDeSesion[]>`
    WITH visibles AS (
      SELECT c.id, c.nivel, c.dia_semana, c.hora_inicio, c.hora_fin, c.aforo, c.entrenador_id
        FROM clases c
       WHERE c.academia_id = ${tx.academiaId}::uuid
         AND (${claseId}::uuid IS NULL OR c.id = ${claseId}::uuid)
         AND (${nivel}::text IS NULL OR c.nivel::text = ${nivel}::text)
         AND (${horaInicio}::text IS NULL OR to_char(c.hora_inicio, 'HH24:MI') = ${horaInicio}::text)
         AND (${entrenadorId}::uuid IS NULL OR c.entrenador_id = ${entrenadorId}::uuid)
         AND (${soloDelEntrenador}::uuid IS NULL OR (c.entrenador_id = ${soloDelEntrenador}::uuid AND c.activo))
    ), registros AS (
      SELECT s.clase_id, s.fecha, s.nivel, s.hora_inicio, s.estado_llegada::text AS estado_llegada, s.tipo::text AS tipo, false AS falta
        FROM asistencias s
       WHERE s.academia_id = ${tx.academiaId}::uuid AND s.clase_particular_id IS NULL
         AND s.fecha >= ${filtros.desde}::date AND s.fecha <= ${filtros.hasta}::date
         AND (s.clase_id IN (SELECT id FROM visibles)
              OR (s.clase_id IS NULL AND ${conSinClase}::boolean
                  AND (${nivel}::text IS NULL OR s.nivel::text = ${nivel}::text)
                  AND (${horaInicio}::text IS NULL OR to_char(s.hora_inicio, 'HH24:MI') = ${horaInicio}::text)))
         AND (s.tipo = 'RECUPERACION'::tipo_asistencia
              OR NOT EXISTS (SELECT 1 FROM recuperaciones_cierre r
                              WHERE r.academia_id = s.academia_id AND r.clase_id = s.clase_id AND r.fecha = s.fecha AND r.vigente))
      UNION ALL
      SELECT i.clase_id, i.fecha, i.nivel, i.hora_inicio, NULL, NULL, true
        FROM inasistencias i
       WHERE i.academia_id = ${tx.academiaId}::uuid AND i.asistencia_id IS NULL
         AND i.fecha >= ${filtros.desde}::date AND i.fecha <= ${filtros.hasta}::date
         AND (i.clase_id IN (SELECT id FROM visibles)
              OR (i.clase_id IS NULL AND ${conSinClase}::boolean
                  AND (${nivel}::text IS NULL OR i.nivel::text = ${nivel}::text)
                  AND (${horaInicio}::text IS NULL OR to_char(i.hora_inicio, 'HH24:MI') = ${horaInicio}::text)))
    )
    SELECT to_char(g.fecha, 'YYYY-MM-DD') AS fecha, g.clase_id::text AS clase_id, COALESCE(v.nivel, g.nivel_sin_clase)::text AS nivel,
           COALESCE(v.dia_semana, EXTRACT(ISODOW FROM g.fecha))::int AS dia_semana,
           to_char(COALESCE(v.hora_inicio, g.hora_sin_clase), 'HH24:MI') AS clase_hora_inicio,
           to_char(COALESCE(v.hora_fin, g.hora_sin_clase + INTERVAL '1 hour'), 'HH24:MI') AS clase_hora_fin, v.aforo::int AS aforo,
           to_char(COALESCE(r.hora_inicio, v.hora_inicio, g.hora_sin_clase), 'HH24:MI') AS hora_inicio,
           to_char(COALESCE(r.hora_fin, v.hora_fin, g.hora_sin_clase + INTERVAL '1 hour'), 'HH24:MI') AS hora_fin,
           (r.id IS NOT NULL) AS de_recuperacion, u.nombres, u.apellidos,
           g.asistentes, g.puntuales, g.tardes, g.de_otro_horario, g.recuperando, g.faltas
      FROM (SELECT clase_id, fecha,
                   (CASE WHEN clase_id IS NULL THEN nivel END) AS nivel_sin_clase,
                   (CASE WHEN clase_id IS NULL THEN hora_inicio END) AS hora_sin_clase,
                   (count(*) FILTER (WHERE NOT falta))::int AS asistentes,
                   (count(*) FILTER (WHERE NOT falta AND estado_llegada = 'PUNTUAL'))::int AS puntuales,
                   (count(*) FILTER (WHERE NOT falta AND estado_llegada = 'TARDE'))::int AS tardes,
                   (count(*) FILTER (WHERE tipo = 'FUERA_HORARIO'))::int AS de_otro_horario,
                   (count(*) FILTER (WHERE tipo = 'RECUPERACION'))::int AS recuperando,
                   (count(*) FILTER (WHERE falta))::int AS faltas
              FROM registros GROUP BY 1, 2, 3, 4) g
      LEFT JOIN visibles v ON v.id = g.clase_id
      LEFT JOIN usuarios u ON u.academia_id = ${tx.academiaId}::uuid AND u.id = v.entrenador_id
      LEFT JOIN recuperaciones_cierre r
        ON r.academia_id = ${tx.academiaId}::uuid AND r.clase_id = g.clase_id AND r.fecha = g.fecha AND r.vigente
     ORDER BY g.fecha, COALESCE(r.hora_inicio, v.hora_inicio, g.hora_sin_clase), COALESCE(v.nivel, g.nivel_sin_clase), v.id
     LIMIT ${filtros.limite}::int`;
  return filas.map((fila) => ({
    fecha: fila.fecha,
    claseId: fila.clase_id,
    nivel: fila.nivel,
    diaSemana: fila.dia_semana as DiaSemana,
    claseHoraInicio: fila.clase_hora_inicio,
    claseHoraFin: fila.clase_hora_fin,
    aforo: fila.aforo,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
    deRecuperacionDeCierre: fila.de_recuperacion,
    entrenadorNombres: fila.nombres,
    entrenadorApellidos: fila.apellidos,
    asistentes: fila.asistentes,
    puntuales: fila.puntuales,
    tardes: fila.tardes,
    deOtroHorario: fila.de_otro_horario,
    recuperando: fila.recuperando,
    faltas: fila.faltas,
  }));
}

/** El alumno de R5, sin su DNI ni datos de contacto (criterio 9). */
export interface AlumnoParaReporte {
  readonly nombres: string;
  readonly apellidos: string;
  readonly nivel: 'BASICO' | 'INTERMEDIO' | 'AVANZADO';
  readonly estado: 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO' | 'INACTIVO';
}

/**
 * El alumno de R5 (criterio 8): con la misma condición de `ConsultaDeAsistenciaService.delMes` (la academia de la transacción y que no sea `CLIENTE`); `null` si no se puede mostrar
 * (no existe, es de otra academia o es un cliente). Un `INACTIVO` o `ALUMNO_VENCIDO` se puede consultar: su historia sigue.
 */
export async function leerAlumnoParaReporte(
  tx: TransaccionAcademia,
  alumnoId: string,
): Promise<AlumnoParaReporte | null> {
  const [alumno] = await tx.cliente.$queryRaw<{ nombres: string; apellidos: string; nivel: string; estado: string }[]>`
    SELECT nombres, apellidos, nivel::text AS nivel, estado::text AS estado FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid AND estado <> 'CLIENTE'`;
  return alumno === undefined ? null : (alumno as unknown as AlumnoParaReporte);
}

/** Una asistencia en otro horario (`FUERA_HORARIO`, 020) para R13 (spec 034b, criterio 27): la clase a la que vino, la persona y cuándo llegó; la autorización (quién y por qué) la lee `auditoria`. */
export interface AsistenciaEnOtroHorario {
  readonly id: string;
  readonly fecha: string;
  readonly llegadaEn: Date;
  readonly registradaPor: { readonly nombres: string; readonly apellidos: string };
  readonly alumno: { readonly nombres: string; readonly apellidos: string };
  readonly clase: {
    readonly id: string;
    readonly nivel: 'BASICO' | 'INTERMEDIO' | 'AVANZADO';
    readonly diaSemana: DiaSemana;
    readonly horaInicio: string;
    readonly horaFin: string;
  };
}

interface FilaDeOtroHorario {
  id: string;
  fecha: string;
  llegada_en: Date;
  alumno_nombres: string;
  alumno_apellidos: string;
  registrada_por_nombres: string;
  registrada_por_apellidos: string;
  clase_id: string;
  nivel: AsistenciaEnOtroHorario['clase']['nivel'];
  dia_semana: number;
  hora_inicio: string;
  hora_fin: string;
}

/**
 * Las asistencias `FUERA_HORARIO` con `fecha` (la de Lima de la llegada) en `[desde, hasta]`, por instante de llegada e id, como mucho `limite` (quien llama pide una más que su tope): la lectura
 * de R13 de la 034b (criterios 27 y 28). Sin bloquear, sin DNI, ficha médica ni apoderado; el motivo de la autorización no se lee aquí (vive en `auditoria`, DT-13).
 */
export async function leerAsistenciasEnOtroHorario(
  tx: TransaccionAcademia,
  rango: { desde: string; hasta: string },
  limite: number,
): Promise<AsistenciaEnOtroHorario[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeOtroHorario[]>`
    SELECT s.id::text AS id, to_char(s.fecha, 'YYYY-MM-DD') AS fecha, s.llegada_en, a.nombres AS alumno_nombres, a.apellidos AS alumno_apellidos,
           u.nombres AS registrada_por_nombres, u.apellidos AS registrada_por_apellidos, c.id::text AS clase_id, c.nivel::text AS nivel,
           c.dia_semana::int AS dia_semana, to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS hora_fin
      FROM asistencias s
      JOIN clases c ON c.academia_id = s.academia_id AND c.id = s.clase_id
      JOIN alumnos a ON a.academia_id = s.academia_id AND a.id = s.alumno_id
      JOIN usuarios u ON u.academia_id = s.academia_id AND u.id = s.registrado_por
     WHERE s.academia_id = ${tx.academiaId}::uuid AND s.tipo = 'FUERA_HORARIO'::tipo_asistencia
       AND s.fecha >= ${rango.desde}::date AND s.fecha <= ${rango.hasta}::date
     ORDER BY s.llegada_en, s.id
     LIMIT ${limite}::int`;
  return filas.map((fila) => ({
    id: fila.id,
    fecha: fila.fecha,
    llegadaEn: fila.llegada_en,
    registradaPor: { nombres: fila.registrada_por_nombres, apellidos: fila.registrada_por_apellidos },
    alumno: { nombres: fila.alumno_nombres, apellidos: fila.alumno_apellidos },
    clase: {
      id: fila.clase_id,
      nivel: fila.nivel,
      diaSemana: fila.dia_semana as DiaSemana,
      horaInicio: fila.hora_inicio,
      horaFin: fila.hora_fin,
    },
  }));
}
