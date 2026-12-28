import type { NivelNatacion } from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { recuperacionEsDelAlumnoSql } from '../cierres';
import { CAUSA_PLAN_COMPLETO } from '../recuperables/quitar-extras';
import { sinExtrasQuitadas } from './dominio/sesiones';
import { ocurrenciaIncluida } from './dominio/validaciones';
import { instanteEnLima } from './dominio/ventana';

/**
 * Lecturas del marcado de asistencia (spec 009a), sin Nest, con la `tx` de quien llama. Las dos que bloquean (`bloquearAlumno…` y
 * `bloquearMatriculaDelDia`) van en el orden del criterio 14: alumno `FOR SHARE` → matrícula `FOR UPDATE` → (009b, criterio 37) las clases de la matrícula con
 * `FOR KEY SHARE` → (registro posterior) la falta del día con `FOR UPDATE`. Nunca se bloquea `clases` con `FOR UPDATE` ni con `FOR SHARE`.
 */

export interface FilaDelAlumno {
  id: string;
  nombres: string;
  apellidos: string;
  nivel: NivelNatacion;
  estado: 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO' | 'INACTIVO';
  foto_clave: string | null;
}

export interface FilaDeMatricula {
  id: string;
  anio: number;
  mes: number;
  desde: string;
  hasta: string;
  clases_totales: number;
  clases_usadas: number;
  creado_en: Date;
}

/** Una clase o, en una sesión de un horario sin clase con entrenador (038a, P4), su día, hora y nivel, con `id` nulo. */
export interface FilaDeClase {
  id: string | null;
  nivel: NivelNatacion;
  dia_semana: number;
  hora_inicio: string;
  hora_fin: string;
  /** Cuándo entró el día y la hora a la matrícula con un cambio de horario (010c); nulo si estuvo desde el principio. Solo lo trae `leerClasesDelDia`. */
  agregada_en?: Date | null;
}

export interface FilaDeAsistencia {
  id: string;
  alumno_id: string;
  /** Nulos en la asistencia de una clase particular (016b). Una asistencia de grupo siempre tiene matrícula, nivel y hora; la clase es nula si el horario no tenía entrenador (038a). */
  matricula_id: string | null;
  clase_id: string | null;
  nivel: NivelNatacion | null;
  /** `HH:MM`: el inicio de la sesión registrada, y su fin (una hora después). */
  hora_inicio: string | null;
  hora_fin: string | null;
  fecha: string;
  llegada_en: Date;
  estado_llegada: 'PUNTUAL' | 'TARDE';
  metodo: 'QR' | 'MANUAL';
  registro_posterior: boolean;
  /** `NORMAL`, `RECUPERACION` (017b), `FUERA_HORARIO` (020), `PARTICULAR` o `SIN_PAGO` (043b, sin matrícula). */
  tipo: 'NORMAL' | 'RECUPERACION' | 'FUERA_HORARIO' | 'PARTICULAR' | 'SIN_PAGO';
}

/**
 * Una sesión del alumno en un día (spec 017b, criterio 29; 018b, criterio 28): su clase normal, la recuperación de una de sus clases cerradas o una recuperación agendada. En una recuperación de cierre,
 * `hora_inicio` y `hora_fin` son las de la recuperación (no las de la clase), y `fecha_cerrada` es la fecha del cierre de la ocurrencia que se recupera. En una normal o una agendada, `fecha_cerrada` es `null`.
 */
export interface SesionDelDia extends FilaDeClase {
  tipo: 'NORMAL' | 'RECUPERACION' | 'AGENDADA';
  fecha_cerrada: string | null;
  /** Las horas de la clase misma (en una normal, las mismas de `hora_inicio` y `hora_fin`): lo que la respuesta dice de la clase. */
  clase_hora_inicio: string;
  clase_hora_fin: string;
  /** Solo de la clase normal: su ocurrencia de ese día está incluida en la mensualidad (inicio posterior a la creación de la matrícula y a cuando la clase entró, 010c). La recuperación y la agendada siempre lo están (se leen así). */
  incluida: boolean;
  /** Solo de una agendada (018b): su fila, su habilitación con lo que hace falta para decidir y responder. */
  agendada?: DatosDeLaAgendada;
  /** Solo de una clase extra (045a), que también es de tipo `AGENDADA`: su fila y la matrícula del mes de la que descuenta. */
  extra?: DatosDeLaExtra;
  /** Solo de una extra que se quitó al completar el plan (045a, criterio 16). */
  quitada?: true;
  /** Solo de la sesión de quien asiste sin pagar (043b): su horario de siempre, sin mensualidad. */
  conPermiso?: true;
}

/** Lo que el marcado necesita de una clase extra del día (045a). */
export interface DatosDeLaExtra {
  id: string;
  asistencia_id: string | null;
  matricula_id: string;
}

/** Lo que el marcado necesita de una recuperación agendada del día: la agendada, su habilitación (con sus contadores) y la matrícula de origen. */
export interface DatosDeLaAgendada {
  id: string;
  asistencia_id: string | null;
  habilitacion_id: string;
  matricula_origen_id: string;
  cantidad: number;
  usadas: number;
  fecha_limite: string;
  /** El mes de la matrícula de origen. */
  anio_origen: number;
  mes_origen: number;
}

/**
 * El alumno de un QR: se busca solo por `(academia de la sesión, qr_token)`, nunca un `CLIENTE` (RN-05), con `FOR SHARE`. Si la regeneración del
 * QR tiene la fila, la sentencia espera y vuelve a evaluar `qr_token` con la versión confirmada: un token regenerado no marca (criterio 4, DT-4).
 */
export async function bloquearAlumnoPorToken(tx: TransaccionAcademia, token: string): Promise<FilaDelAlumno | null> {
  const filas = await tx.cliente.$queryRaw<FilaDelAlumno[]>`
    SELECT id::text AS id, nombres, apellidos, nivel::text AS nivel, estado::text AS estado, foto_clave
      FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND qr_token = ${token} AND estado <> 'CLIENTE'
       FOR SHARE`;
  return filas[0] ?? null;
}

/** El alumno de un id (la vía manual): de la academia de la sesión y nunca un `CLIENTE`, con `FOR SHARE`. */
export async function bloquearAlumnoPorId(tx: TransaccionAcademia, id: string): Promise<FilaDelAlumno | null> {
  const filas = await tx.cliente.$queryRaw<FilaDelAlumno[]>`
    SELECT id::text AS id, nombres, apellidos, nivel::text AS nivel, estado::text AS estado, foto_clave
      FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid AND estado <> 'CLIENTE'
       FOR SHARE`;
  return filas[0] ?? null;
}

/**
 * La matrícula `VIGENTE` del alumno que cubre `hoy` (`anio`, `mes`, `fecha_inicio` ≤ hoy ≤ `fecha_fin`), con `FOR UPDATE`: es el punto de orden del
 * descuento y de «una por hora» (DT-5; 045a). Hay como mucho una (índice `matriculas_alumno_mes_ocupa_cupo_key`).
 */
export async function bloquearMatriculaDelDia(
  tx: TransaccionAcademia,
  alumnoId: string,
  hoy: string,
): Promise<FilaDeMatricula | null> {
  const [anio = 0, mes = 0] = hoy.split('-').map(Number);
  const filas = await tx.cliente.$queryRaw<FilaDeMatricula[]>`
    SELECT id::text AS id, anio::int AS anio, mes::int AS mes,
           to_char(fecha_inicio, 'YYYY-MM-DD') AS desde, to_char(fecha_fin, 'YYYY-MM-DD') AS hasta,
           clases_totales::int AS clases_totales, clases_usadas::int AS clases_usadas, creado_en
      FROM matriculas
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid AND estado = 'VIGENTE'
       AND anio = ${anio}::int AND mes = ${mes}::int
       AND fecha_inicio <= ${hoy}::date AND fecha_fin >= ${hoy}::date
       FOR UPDATE`;
  return filas[0] ?? null;
}

/**
 * Una agendada del alumno ese día, tal como se lee antes de bloquear (018b, criterio 28; 045a): `AGENDADA`, asistida o no; una de la 018 de una habilitación `VIGENTE`, o una clase extra, que no tiene
 * habilitación y cuya matrícula de origen es la de su mes. Sin bloquear; sirve para saber qué filas tomar.
 */
export interface AgendadaDelDia {
  id: string;
  habilitacion_id: string | null;
  matricula_origen_id: string;
  clase_id: string;
}

export async function leerAgendadasDelDia(
  tx: TransaccionAcademia,
  alumnoId: string,
  dia: string,
): Promise<AgendadaDelDia[]> {
  return tx.cliente.$queryRaw<AgendadaDelDia[]>`
    SELECT ra.id::text AS id, ra.clase_recuperable_id::text AS habilitacion_id, COALESCE(ra.matricula_id, h.matricula_origen_id)::text AS matricula_origen_id,
           ra.clase_id::text AS clase_id
      FROM recuperaciones_agendadas ra
      LEFT JOIN clases_recuperables h ON h.academia_id = ra.academia_id AND h.id = ra.clase_recuperable_id
     WHERE ra.academia_id = ${tx.academiaId}::uuid AND ra.alumno_id = ${alumnoId}::uuid AND ra.fecha = ${dia}::date AND ra.estado = 'AGENDADA'::estado_recuperacion_agendada
       AND (h.id IS NULL OR h.estado = 'VIGENTE'::estado_clase_recuperable)
     ORDER BY ra.id`;
}

/**
 * Con recuperaciones agendadas ese día (018b, criterio 28): la matrícula del día y las matrículas de origen de las agendadas, todas con `FOR UPDATE` en una sola sentencia ordenada por `id` (así dos marcados del mismo
 * alumno no se esperan en cruz y la tarea de faltas, que bloquea las matrículas de sus candidatos, se ordena con ellos). Devuelve la matrícula del día o `null`; las de origen solo se bloquean.
 */
export async function bloquearMatriculasConOrigen(
  tx: TransaccionAcademia,
  alumnoId: string,
  hoy: string,
  origenIds: readonly string[],
): Promise<FilaDeMatricula | null> {
  const [anio = 0, mes = 0] = hoy.split('-').map(Number);
  const filas = await tx.cliente.$queryRaw<(FilaDeMatricula & { del_dia: boolean })[]>`
    SELECT id::text AS id, anio::int AS anio, mes::int AS mes,
           to_char(fecha_inicio, 'YYYY-MM-DD') AS desde, to_char(fecha_fin, 'YYYY-MM-DD') AS hasta,
           clases_totales::int AS clases_totales, clases_usadas::int AS clases_usadas, creado_en,
           (estado = 'VIGENTE' AND anio = ${anio}::int AND mes = ${mes}::int AND fecha_inicio <= ${hoy}::date AND fecha_fin >= ${hoy}::date) AS del_dia
      FROM matriculas
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid
       AND ((estado = 'VIGENTE' AND anio = ${anio}::int AND mes = ${mes}::int AND fecha_inicio <= ${hoy}::date AND fecha_fin >= ${hoy}::date)
            OR id = ANY(${origenIds}::uuid[]))
     ORDER BY id
       FOR UPDATE`;
  const delDia = filas.find((fila) => fila.del_dia);
  if (!delDia) return null;
  return {
    id: delDia.id,
    anio: delDia.anio,
    mes: delDia.mes,
    desde: delDia.desde,
    hasta: delDia.hasta,
    clases_totales: delDia.clases_totales,
    clases_usadas: delDia.clases_usadas,
    creado_en: delDia.creado_en,
  };
}

/** Las habilitaciones de esas agendadas con `FOR UPDATE`, por id (después de las matrículas, 018b). */
export async function bloquearHabilitacionesDeLasAgendadas(
  tx: TransaccionAcademia,
  habilitacionIds: readonly string[],
): Promise<void> {
  await tx.cliente.$queryRaw`
    SELECT 1 AS bloqueada FROM clases_recuperables
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${habilitacionIds}::uuid[])
     ORDER BY id
       FOR UPDATE`;
}

/** Las agendadas del alumno de ese día con `FOR UPDATE`, por id (después de las habilitaciones, 018b). */
export async function bloquearAgendadasDelDia(tx: TransaccionAcademia, alumnoId: string, dia: string): Promise<void> {
  await tx.cliente.$queryRaw`
    SELECT 1 AS bloqueada FROM recuperaciones_agendadas
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid AND fecha = ${dia}::date AND estado = 'AGENDADA'::estado_recuperacion_agendada
     ORDER BY id
       FOR UPDATE`;
}

/** `true` si la matrícula bloqueada cubre `hoy` (por si el día cambió mientras la lectura esperaba el bloqueo, DT-16). */
export function cubreElDia(matricula: FilaDeMatricula, hoy: string): boolean {
  const [anio = 0, mes = 0] = hoy.split('-').map(Number);
  return matricula.anio === anio && matricula.mes === mes && matricula.desde <= hoy && hoy <= matricula.hasta;
}

/** La asistencia con esta clave de idempotencia en la academia, o `null`. */
export async function leerAsistenciaPorClave(tx: TransaccionAcademia, clave: string): Promise<FilaDeAsistencia | null> {
  const filas = await tx.cliente.$queryRaw<FilaDeAsistencia[]>`
    SELECT id::text AS id, alumno_id::text AS alumno_id, matricula_id::text AS matricula_id, clase_id::text AS clase_id,
           nivel::text AS nivel, to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_inicio + INTERVAL '1 hour', 'HH24:MI') AS hora_fin,
           to_char(fecha, 'YYYY-MM-DD') AS fecha, llegada_en, estado_llegada::text AS estado_llegada, metodo::text AS metodo,
           registro_posterior, tipo::text AS tipo
      FROM asistencias
     WHERE academia_id = ${tx.academiaId}::uuid AND clave_idempotencia = ${clave}::uuid`;
  return filas[0] ?? null;
}

/**
 * Las asistencias del día del alumno que pueden contar para una sesión (todas menos las `PARTICULAR`), la más temprana primero (criterio 41, D-33). La asistencia de una sesión sale de aquí con
 * `asistenciaDeLaSesionElegida`: la de su misma hora (045a; `asistencias_una_por_hora_key`, y cada recuperación admite la suya, `asistencias_una_por_recuperacion_key`).
 */
export async function leerAsistenciasDelDia(
  tx: TransaccionAcademia,
  alumnoId: string,
  dia: string,
): Promise<FilaDeAsistencia[]> {
  return tx.cliente.$queryRaw<FilaDeAsistencia[]>`
    SELECT id::text AS id, alumno_id::text AS alumno_id, matricula_id::text AS matricula_id, clase_id::text AS clase_id,
           nivel::text AS nivel, to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_inicio + INTERVAL '1 hour', 'HH24:MI') AS hora_fin,
           to_char(fecha, 'YYYY-MM-DD') AS fecha, llegada_en, estado_llegada::text AS estado_llegada, metodo::text AS metodo,
           registro_posterior, tipo::text AS tipo
      FROM asistencias
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid AND fecha = ${dia}::date AND tipo <> 'PARTICULAR'
     ORDER BY llegada_en, id`;
}

/** Sin matrícula del día: el alumno tiene una matrícula `RESERVADA` del mes con un pago `PENDIENTE_VERIFICACION` (una renovación por Yape, DR-3). */
export async function hayPagoEnVerificacion(tx: TransaccionAcademia, alumnoId: string, hoy: string): Promise<boolean> {
  const [anio = 0, mes = 0] = hoy.split('-').map(Number);
  const filas = await tx.cliente.$queryRaw<{ existe: number }[]>`
    SELECT 1 AS existe
      FROM matriculas m
      JOIN pagos p ON p.academia_id = m.academia_id AND p.cobro_id = m.cobro_id
     WHERE m.academia_id = ${tx.academiaId}::uuid AND m.alumno_id = ${alumnoId}::uuid AND m.estado = 'RESERVADA'
       AND m.anio = ${anio}::int AND m.mes = ${mes}::int AND p.estado = 'PENDIENTE_VERIFICACION'
     LIMIT 1`;
  return filas.length > 0;
}

/** Las filas del horario de la matrícula que caen en `diaIso` (por la regla DR-4 de 005, como mucho una), con su clase o sin ella (`id` nulo), de la más temprana a la más tarde. */
export async function leerClasesDelDia(
  tx: TransaccionAcademia,
  matriculaId: string,
  diaIso: number,
): Promise<FilaDeClase[]> {
  return tx.cliente.$queryRaw<FilaDeClase[]>`
    SELECT h.clase_id::text AS id, h.nivel::text AS nivel, h.dia_semana::int AS dia_semana,
           to_char(h.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(h.hora_fin, 'HH24:MI') AS hora_fin, h.agregada_en
      FROM horarios_con_clase h
     WHERE h.academia_id = ${tx.academiaId}::uuid AND h.matricula_id = ${matriculaId}::uuid AND h.dia_semana = ${diaIso}::int
     ORDER BY h.hora_inicio`;
}

/**
 * Las sesiones del día `dia` del alumno (017b, criterio 29; 018b, criterio 28), de la más temprana a la más tarde (a igual hora, la clase normal, luego las recuperaciones por fecha cerrada y `clase_id` y luego
 * las agendadas por `agendada_en` e `id`, P-1): las clases normales de la matrícula de ese día de la semana, las recuperaciones vigentes con fecha `dia` de las clases de la matrícula para las que es «alumno con la
 * recuperación» (`recuperacionEsDelAlumnoSql`: su ocurrencia cerrada está incluida en su mensualidad, la recuperación es posterior a sus cambios y no recuperó ya ese cierre) y las recuperaciones agendadas `AGENDADA` del
 * alumno con fecha `dia` de habilitaciones `VIGENTE` (asistidas o no: así «ya tiene su asistencia» se ve) y sus clases extra (045a). Sin matrícula del día, solo las agendadas y las extras. La clase normal se devuelve aunque esté cerrada: el cierre se
 * decide con `ocurrenciaCerrada`. Con el plan completo, el marcado hace pasar la agendada delante de la clase normal y de la recuperación de cierre de su misma hora (045, criterio 14; `soloRecuperableConPlanCompleto`). Las extras quitadas al completar el plan solo están si a `instante` son la única sesión de su hora (`sinExtrasQuitadas`).
 */
export async function leerSesionesDelDia(
  tx: TransaccionAcademia,
  entrada: { alumnoId: string; matriculaId: string | null; dia: string; diaIso: number; instante: Date },
): Promise<SesionDelDia[]> {
  const { alumnoId, matriculaId, dia, diaIso } = entrada;
  const delPlan = matriculaId === null ? [] : await leerSesionesDeLaMatricula(tx, matriculaId, dia, diaIso);
  const agendadas = await tx.cliente.$queryRaw<
    (FilaDeClase & {
      agendada_id: string;
      asistencia_id: string | null;
      matricula_id: string | null;
      quitada: boolean;
      habilitacion_id: string | null;
      matricula_origen_id: string | null;
      cantidad: number | null;
      usadas: number | null;
      fecha_limite: string | null;
      anio_origen: number | null;
      mes_origen: number | null;
    })[]
  >`
    SELECT c.id::text AS id, c.nivel::text AS nivel, c.dia_semana::int AS dia_semana,
           to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS hora_fin,
           ra.id::text AS agendada_id, ra.asistencia_id::text AS asistencia_id, ra.matricula_id::text AS matricula_id, ra.quitada, h.id::text AS habilitacion_id,
           h.matricula_origen_id::text AS matricula_origen_id, h.cantidad::int AS cantidad, h.usadas::int AS usadas, to_char(h.fecha_limite, 'YYYY-MM-DD') AS fecha_limite,
           mo.anio::int AS anio_origen, mo.mes::int AS mes_origen
      FROM (SELECT a.id, a.academia_id, a.clase_id, a.clase_recuperable_id, a.matricula_id, a.asistencia_id, a.agendada_en, false AS quitada
              FROM recuperaciones_agendadas a
             WHERE a.academia_id = ${tx.academiaId}::uuid AND a.alumno_id = ${alumnoId}::uuid AND a.fecha = ${dia}::date AND a.estado = 'AGENDADA'::estado_recuperacion_agendada
            UNION ALL
            -- 045a: la extra que se quitó al completar el plan sigue siendo la sesión de esa hora, para que la lectura responda que no le quedan clases (criterios 15 y 16). Solo mientras el plan siga completo: nunca se marca.
            SELECT a.id, a.academia_id, a.clase_id, a.clase_recuperable_id, a.matricula_id, a.asistencia_id, a.agendada_en, true
              FROM recuperaciones_agendadas a
             WHERE a.academia_id = ${tx.academiaId}::uuid AND a.matricula_id = ${matriculaId}::uuid AND a.fecha = ${dia}::date AND a.estado = 'CANCELADA'::estado_recuperacion_agendada
               AND a.motivo_cancelacion = ${CAUSA_PLAN_COMPLETO}::text
               AND EXISTS (SELECT 1 FROM matriculas m WHERE m.academia_id = a.academia_id AND m.id = a.matricula_id AND m.clases_usadas >= m.clases_totales)) AS ra
      LEFT JOIN clases_recuperables h ON h.academia_id = ra.academia_id AND h.id = ra.clase_recuperable_id
      LEFT JOIN matriculas mo ON mo.academia_id = h.academia_id AND mo.id = h.matricula_origen_id
      JOIN clases c ON c.academia_id = ra.academia_id AND c.id = ra.clase_id
     WHERE h.id IS NULL OR h.estado = 'VIGENTE'::estado_clase_recuperable
     ORDER BY (ra.matricula_id IS NULL), ra.quitada, ra.agendada_en, ra.id`;
  const sesiones: SesionDelDia[] = [
    ...delPlan,
    ...agendadas.map((fila) => ({
      id: fila.id,
      nivel: fila.nivel,
      dia_semana: fila.dia_semana,
      hora_inicio: fila.hora_inicio,
      hora_fin: fila.hora_fin,
      tipo: 'AGENDADA' as const,
      fecha_cerrada: null,
      clase_hora_inicio: fila.hora_inicio,
      clase_hora_fin: fila.hora_fin,
      incluida: true,
      ...(fila.quitada ? { quitada: true as const } : {}),
      ...datosDeLaAgendadaOExtra(fila),
    })),
  ].sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio));
  return sinExtrasQuitadas(sesiones, dia, entrada.instante);
}

/** Una fila de `recuperaciones_agendadas` es una extra (con su matrícula) o una agendada de la 018 (con su habilitación). */
function datosDeLaAgendadaOExtra(fila: {
  agendada_id: string;
  asistencia_id: string | null;
  matricula_id: string | null;
  habilitacion_id: string | null;
  matricula_origen_id: string | null;
  cantidad: number | null;
  usadas: number | null;
  fecha_limite: string | null;
  anio_origen: number | null;
  mes_origen: number | null;
}): { extra: DatosDeLaExtra } | { agendada: DatosDeLaAgendada } {
  if (fila.matricula_id !== null) {
    return { extra: { id: fila.agendada_id, asistencia_id: fila.asistencia_id, matricula_id: fila.matricula_id } };
  }
  return {
    agendada: {
      id: fila.agendada_id,
      asistencia_id: fila.asistencia_id,
      habilitacion_id: fila.habilitacion_id ?? '',
      matricula_origen_id: fila.matricula_origen_id ?? '',
      cantidad: fila.cantidad ?? 0,
      usadas: fila.usadas ?? 0,
      fecha_limite: fila.fecha_limite ?? '',
      anio_origen: fila.anio_origen ?? 0,
      mes_origen: fila.mes_origen ?? 0,
    },
  };
}

/** Las sesiones de la matrícula del día: sus clases normales y las recuperaciones de cierre (017b), de la más temprana a la más tarde. */
async function leerSesionesDeLaMatricula(
  tx: TransaccionAcademia,
  matriculaId: string,
  dia: string,
  diaIso: number,
): Promise<SesionDelDia[]> {
  const normales = await leerClasesDelDia(tx, matriculaId, diaIso);
  const [creada] = await tx.cliente.$queryRaw<{ creado_en: Date }[]>`
    SELECT creado_en FROM matriculas WHERE academia_id = ${tx.academiaId}::uuid AND id = ${matriculaId}::uuid`;
  const recuperaciones = await tx.cliente.$queryRaw<
    (FilaDeClase & { fecha_cerrada: string; clase_hora_inicio: string; clase_hora_fin: string })[]
  >`
    SELECT c.id::text AS id, c.nivel::text AS nivel, c.dia_semana::int AS dia_semana,
           to_char(r.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(r.hora_fin, 'HH24:MI') AS hora_fin, h.agregada_en,
           to_char(z.fecha, 'YYYY-MM-DD') AS fecha_cerrada, to_char(c.hora_inicio, 'HH24:MI') AS clase_hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS clase_hora_fin
      FROM matriculas m
      JOIN horarios_con_clase h ON h.academia_id = m.academia_id AND h.matricula_id = m.id
      JOIN clases c ON c.academia_id = h.academia_id AND c.id = h.clase_id
      JOIN recuperaciones_cierre r ON r.academia_id = c.academia_id AND r.clase_id = c.id AND r.fecha = ${dia}::date AND r.vigente
      JOIN cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id AND z.estado = 'VIGENTE'::estado_cierre
     WHERE m.academia_id = ${tx.academiaId}::uuid AND m.id = ${matriculaId}::uuid
       AND ${recuperacionEsDelAlumnoSql('principal')}
     ORDER BY r.hora_inicio, z.fecha, c.id`;
  return [
    ...normales.map((clase) => {
      return {
        ...clase,
        tipo: 'NORMAL' as const,
        fecha_cerrada: null,
        clase_hora_inicio: clase.hora_inicio,
        clase_hora_fin: clase.hora_fin,
        incluida:
          creada === undefined ||
          ocurrenciaIncluida(instanteEnLima(dia, clase.hora_inicio), creada.creado_en, clase.agregada_en),
      };
    }),
    ...recuperaciones.map((sesion) => ({ ...sesion, tipo: 'RECUPERACION' as const, incluida: true })),
  ].sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio));
}

/** `true` si la asistencia es la de una clase extra (045a): para repetir su respuesta. */
export async function esAsistenciaDeUnaExtra(tx: TransaccionAcademia, asistenciaId: string): Promise<boolean> {
  const filas = await tx.cliente.$queryRaw<{ existe: number }[]>`
    SELECT 1 AS existe FROM recuperaciones_agendadas
     WHERE academia_id = ${tx.academiaId}::uuid AND asistencia_id = ${asistenciaId}::uuid AND matricula_id IS NOT NULL`;
  return filas.length > 0;
}

/** La agendada a la que pertenece una asistencia (para repetir una respuesta ya registrada), con su habilitación; `null` si la asistencia no es de una agendada. */
export async function leerAgendadaDeLaAsistencia(
  tx: TransaccionAcademia,
  asistenciaId: string,
): Promise<DatosDeLaAgendada | null> {
  const filas = await tx.cliente.$queryRaw<DatosDeLaAgendada[]>`
    SELECT ra.id::text AS id, ra.asistencia_id::text AS asistencia_id, h.id::text AS habilitacion_id, h.matricula_origen_id::text AS matricula_origen_id,
           h.cantidad::int AS cantidad, h.usadas::int AS usadas, to_char(h.fecha_limite, 'YYYY-MM-DD') AS fecha_limite, mo.anio::int AS anio_origen, mo.mes::int AS mes_origen
      FROM recuperaciones_agendadas ra
      JOIN clases_recuperables h ON h.academia_id = ra.academia_id AND h.id = ra.clase_recuperable_id
      JOIN matriculas mo ON mo.academia_id = h.academia_id AND mo.id = h.matricula_origen_id
     WHERE ra.academia_id = ${tx.academiaId}::uuid AND ra.asistencia_id = ${asistenciaId}::uuid`;
  return filas[0] ?? null;
}

/** Las horas y la fecha cerrada de la recuperación vigente de una clase en una fecha (para repetir la respuesta de una asistencia `RECUPERACION`: una asistencia impide anular su cierre). */
export async function leerRecuperacionDeLaAsistencia(
  tx: TransaccionAcademia,
  claseId: string,
  fecha: string,
): Promise<{ hora_inicio: string; hora_fin: string; fecha_cerrada: string } | null> {
  const filas = await tx.cliente.$queryRaw<{ hora_inicio: string; hora_fin: string; fecha_cerrada: string }[]>`
    SELECT to_char(r.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(r.hora_fin, 'HH24:MI') AS hora_fin, to_char(z.fecha, 'YYYY-MM-DD') AS fecha_cerrada
      FROM recuperaciones_cierre r
      JOIN cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id
     WHERE r.academia_id = ${tx.academiaId}::uuid AND r.clase_id = ${claseId}::uuid AND r.fecha = ${fecha}::date AND r.vigente`;
  return filas[0] ?? null;
}

/** Una clase por id (para repetir la respuesta de una asistencia ya registrada). */
export async function leerClase(tx: TransaccionAcademia, claseId: string): Promise<FilaDeClase | null> {
  const filas = await tx.cliente.$queryRaw<FilaDeClase[]>`
    SELECT id::text AS id, nivel::text AS nivel, dia_semana::int AS dia_semana,
           to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_fin, 'HH24:MI') AS hora_fin
      FROM clases WHERE academia_id = ${tx.academiaId}::uuid AND id = ${claseId}::uuid`;
  return filas[0] ?? null;
}

/** Las clases de una matrícula, tal como están guardadas ahora. */
export async function leerClasesDeLaMatricula(
  tx: TransaccionAcademia,
  matriculaId: string,
): Promise<{ clases_totales: number; clases_usadas: number } | null> {
  const filas = await tx.cliente.$queryRaw<{ clases_totales: number; clases_usadas: number }[]>`
    SELECT clases_totales::int AS clases_totales, clases_usadas::int AS clases_usadas
      FROM matriculas WHERE academia_id = ${tx.academiaId}::uuid AND id = ${matriculaId}::uuid`;
  return filas[0] ?? null;
}

/**
 * Las clases de la matrícula con `FOR KEY SHARE` (spec 009b, criterio 37, DT-22): el mismo modo que toma la llave foránea del `INSERT` en `asistencias`, pero
 * antes de leer «ahora». Si la agenda, el otro horario o un `PATCH` tienen la clase con `FOR UPDATE` (`bloquearClase`), el marcado espera aquí y
 * lee la hora después de la espera; no espera a otros marcados ni a una edición de la clase que no cambie su llave. Todas las clases de la matrícula, en una
 * sola sentencia ordenada por `clases.id`, y no solo la del día (el día definitivo sale de «ahora», DT-18). Desde la 018b, también las clases de las agendadas del día (en la misma sentencia).
 */
export async function bloquearClasesDeLaMatricula(
  tx: TransaccionAcademia,
  matriculaId: string | null,
  claseIdsDeAgendadas: readonly string[] = [],
): Promise<void> {
  await tx.cliente.$queryRaw`
    SELECT 1 AS bloqueada
      FROM clases
     WHERE academia_id = ${tx.academiaId}::uuid
       AND (id IN (SELECT clase_id FROM horarios_con_clase WHERE academia_id = ${tx.academiaId}::uuid AND matricula_id = ${matriculaId}::uuid)
            OR id = ANY(${claseIdsDeAgendadas}::uuid[]))
     ORDER BY id
       FOR KEY SHARE`;
}

/** Las faltas del alumno de ese día con `FOR UPDATE` (el registro posterior las cubre, criterio 28): después de la matrícula y de sus clases. */
export async function bloquearFaltasDelDia(tx: TransaccionAcademia, alumnoId: string, fecha: string): Promise<void> {
  await tx.cliente.$queryRaw`
    SELECT 1 AS bloqueada
      FROM inasistencias
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid AND fecha = ${fecha}::date
     ORDER BY id
       FOR UPDATE`;
}
