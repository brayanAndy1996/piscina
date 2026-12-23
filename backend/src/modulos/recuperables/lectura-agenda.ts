import type {
  MiRecuperacion,
  NivelNatacion,
  RecuperacionAgendada,
  RecuperacionDelEntrenador,
} from '@aquagestion/contratos';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { sql, type TransaccionAcademia } from '../../infraestructura/prisma';
import { recuperacionEsDelAlumnoSql } from '../cierres';
import { claseVigenteEnMesSql } from '../clases/vigencia';
import type { ClaseParaAgendar, SesionDelAlumno } from './dominio/agenda';
import { estadoVisibleDeLaAgendada } from './dominio/agenda';

/**
 * Las lecturas de la agenda de recuperación (spec 018b, criterios 24 a 26). Todas filtran por la academia de `tx` (y la RLS lo repite en la base). Ninguna lleva el DNI, la ficha médica ni el apoderado. Las
 * fechas y las horas son de Lima, como texto (`AAAA-MM-DD` y `HH:MM`): ni la zona del proceso ni la de la base intervienen. Las que bloquean (`bloquear…`) se llaman en el orden de bloqueos de la 018 (DT-8).
 */

export interface FilaDeAgendada {
  id: string;
  clase_recuperable_id: string;
  alumno_id: string;
  clase_id: string;
  fecha: string;
  estado: 'AGENDADA' | 'CANCELADA';
  asistencia_id: string | null;
  clave_idempotencia: string;
  hora_inicio: string;
  hora_fin: string;
  nivel: NivelNatacion;
}

const COLUMNAS_DE_LA_AGENDADA = sql`a.id::text AS id, a.clase_recuperable_id::text AS clase_recuperable_id, a.alumno_id::text AS alumno_id, a.clase_id::text AS clase_id,
  to_char(a.fecha, 'YYYY-MM-DD') AS fecha, a.estado::text AS estado, a.asistencia_id::text AS asistencia_id, a.clave_idempotencia::text AS clave_idempotencia,
  to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS hora_fin, c.nivel::text AS nivel`;

const DESDE_LA_AGENDADA = sql`FROM recuperaciones_agendadas a JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id`;

/** La agendada como la API la muestra (`recuperacionAgendadaSchema`), con su estado visible a «ahora». */
export function aRecuperacionAgendada(fila: FilaDeAgendada, ahora: Date): RecuperacionAgendada {
  return {
    id: fila.id,
    fecha: fila.fecha,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
    nivel: fila.nivel,
    estadoVisible: estadoVisibleDeLaAgendada(
      { estado: fila.estado, asistida: fila.asistencia_id !== null, fecha: fila.fecha, horaFin: fila.hora_fin },
      ahora,
    ),
  };
}

/** Una agendada del reporte R13 (spec 034b): la clase donde se recupera, los nombres del alumno y de quien la agendó, y cuándo, con su estado visible. */
export interface AgendadaDelRango {
  readonly id: string;
  readonly agendadaEn: Date;
  readonly fecha: string;
  readonly estadoVisible: RecuperacionAgendada['estadoVisible'];
  readonly clase: { id: string; nivel: NivelNatacion; diaSemana: number; horaInicio: string; horaFin: string };
  readonly alumno: { nombres: string; apellidos: string };
  readonly agendadaPor: { nombres: string; apellidos: string };
}

interface FilaDeAgendadaDelRango extends FilaDeAgendada {
  dia_semana: number;
  agendada_en: Date;
  alumno_nombres: string;
  alumno_apellidos: string;
  agendada_por_nombres: string;
  agendada_por_apellidos: string;
}

/**
 * Las agendadas con `agendada_en` en el rango `[desde, hasta]` de fechas de Lima (incluidas), también las canceladas, por instante de agenda e id: como mucho `limite` (quien llama pide una más que su
 * tope). Es la lectura del reporte R13 de la 034b (criterios 27 y 28), con el estado visible calculado con `ahora` como en la 018b. Sin bloquear, sin DNI, ficha médica ni apoderado.
 */
export async function leerAgendadasDelRango(
  tx: TransaccionAcademia,
  rango: { desde: string; hasta: string },
  ahora: Date,
  limite: number,
): Promise<AgendadaDelRango[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeAgendadaDelRango[]>(
    sql`SELECT ${COLUMNAS_DE_LA_AGENDADA}, c.dia_semana::int AS dia_semana, a.agendada_en, al.nombres AS alumno_nombres, al.apellidos AS alumno_apellidos,
               u.nombres AS agendada_por_nombres, u.apellidos AS agendada_por_apellidos
          ${DESDE_LA_AGENDADA}
          JOIN alumnos al ON al.academia_id = a.academia_id AND al.id = a.alumno_id
          JOIN usuarios u ON u.academia_id = a.academia_id AND u.id = a.agendada_por
         WHERE a.academia_id = ${tx.academiaId}::uuid
           AND (a.agendada_en AT TIME ZONE 'America/Lima')::date BETWEEN ${rango.desde}::date AND ${rango.hasta}::date
         ORDER BY a.agendada_en, a.id
         LIMIT ${limite}::int`,
  );
  return filas.map((fila) => ({
    id: fila.id,
    agendadaEn: fila.agendada_en,
    fecha: fila.fecha,
    estadoVisible: aRecuperacionAgendada(fila, ahora).estadoVisible,
    clase: {
      id: fila.clase_id,
      nivel: fila.nivel,
      diaSemana: fila.dia_semana,
      horaInicio: fila.hora_inicio,
      horaFin: fila.hora_fin,
    },
    alumno: { nombres: fila.alumno_nombres, apellidos: fila.alumno_apellidos },
    agendadaPor: { nombres: fila.agendada_por_nombres, apellidos: fila.agendada_por_apellidos },
  }));
}

/** La agendada con `FOR UPDATE` (solo su fila: `OF a`), con el alumno y la habilitación ya bloqueados, o `null` si no existe, es de otra academia o `id` no es un UUID. */
export async function bloquearAgendada(tx: TransaccionAcademia, id: string): Promise<FilaDeAgendada | null> {
  if (!PATRON_UUID.test(id)) return null;
  const filas = await tx.cliente.$queryRaw<FilaDeAgendada[]>(
    sql`SELECT ${COLUMNAS_DE_LA_AGENDADA} ${DESDE_LA_AGENDADA}
         WHERE a.academia_id = ${tx.academiaId}::uuid AND a.id = ${id.toLowerCase()}::uuid FOR UPDATE OF a`,
  );
  return filas[0] ?? null;
}

/** Una agendada de la academia por su id, sin bloquear, o `null`. */
export async function leerAgendada(tx: TransaccionAcademia, id: string): Promise<FilaDeAgendada | null> {
  if (!PATRON_UUID.test(id)) return null;
  const filas = await tx.cliente.$queryRaw<FilaDeAgendada[]>(
    sql`SELECT ${COLUMNAS_DE_LA_AGENDADA} ${DESDE_LA_AGENDADA} WHERE a.academia_id = ${tx.academiaId}::uuid AND a.id = ${id.toLowerCase()}::uuid`,
  );
  return filas[0] ?? null;
}

/** La agendada con esa clave de idempotencia (en la academia de `tx`), o `null`. */
export async function leerAgendadaPorClave(tx: TransaccionAcademia, clave: string): Promise<FilaDeAgendada | null> {
  const filas = await tx.cliente.$queryRaw<FilaDeAgendada[]>(
    sql`SELECT ${COLUMNAS_DE_LA_AGENDADA} ${DESDE_LA_AGENDADA}
         WHERE a.academia_id = ${tx.academiaId}::uuid AND a.clave_idempotencia = ${clave.toLowerCase()}::uuid`,
  );
  return filas[0] ?? null;
}

/** Las agendadas de una habilitación (de todos los estados), por fecha, hora de inicio e id. */
export async function leerAgendadasDeLaHabilitacion(
  tx: TransaccionAcademia,
  habilitacionId: string,
): Promise<FilaDeAgendada[]> {
  return tx.cliente.$queryRaw<FilaDeAgendada[]>(
    sql`SELECT ${COLUMNAS_DE_LA_AGENDADA} ${DESDE_LA_AGENDADA}
         WHERE a.academia_id = ${tx.academiaId}::uuid AND a.clase_recuperable_id = ${habilitacionId}::uuid
         ORDER BY a.fecha, c.hora_inicio, a.id`,
  );
}

/** Inserta la agendada `AGENDADA` y devuelve su id. Un 23505 de `recuperaciones_agendadas_una_por_dia_key` o de la clave lo trata quien llama. */
export async function insertarAgendada(
  tx: TransaccionAcademia,
  datos: {
    habilitacionId: string;
    alumnoId: string;
    claseId: string;
    fecha: string;
    agendadaPor: string;
    ahora: Date;
    clave: string;
  },
): Promise<string> {
  const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
    INSERT INTO recuperaciones_agendadas (id, academia_id, clase_recuperable_id, alumno_id, clase_id, fecha, estado, agendada_por, agendada_en, clave_idempotencia, actualizado_en)
    VALUES (gen_random_uuid(), ${tx.academiaId}::uuid, ${datos.habilitacionId}::uuid, ${datos.alumnoId}::uuid, ${datos.claseId}::uuid, ${datos.fecha}::date,
            'AGENDADA'::estado_recuperacion_agendada, ${datos.agendadaPor}::uuid, ${datos.ahora}::timestamptz, ${datos.clave}::uuid, ${datos.ahora}::timestamptz)
    RETURNING id::text AS id`;
  const fila = filas[0];
  if (!fila) throw new Error('La inserción de la agendada no devolvió ninguna fila.');
  return fila.id;
}

/** Pasa la agendada de `AGENDADA` a `CANCELADA` (solo si sigue `AGENDADA` y sin asistencia). */
export async function cancelarAgendada(
  tx: TransaccionAcademia,
  datos: { id: string; canceladaPor: string; ahora: Date; motivo: string },
): Promise<void> {
  await tx.cliente.$executeRaw`
    UPDATE recuperaciones_agendadas
       SET estado = 'CANCELADA'::estado_recuperacion_agendada, cancelada_por = ${datos.canceladaPor}::uuid, cancelada_en = GREATEST(${datos.ahora}::timestamptz, agendada_en),
           motivo_cancelacion = ${datos.motivo}::text, actualizado_en = ${datos.ahora}::timestamptz
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${datos.id}::uuid AND estado = 'AGENDADA'::estado_recuperacion_agendada AND asistencia_id IS NULL`;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// El alumno y sus matrículas
// ---------------------------------------------------------------------------------------------------------------------------------

export interface AlumnoParaAgendar {
  readonly id: string;
  readonly estado: 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO' | 'INACTIVO';
  readonly nivel: NivelNatacion;
}

/** El nivel y el estado del alumno de la academia (no `CLIENTE`) sin bloquear, o `null`. */
export async function leerAlumnoParaAgendar(tx: TransaccionAcademia, id: string): Promise<AlumnoParaAgendar | null> {
  if (!PATRON_UUID.test(id)) return null;
  const filas = await tx.cliente.$queryRaw<AlumnoParaAgendar[]>`
    SELECT id::text AS id, estado::text AS estado, nivel::text AS nivel FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id.toLowerCase()}::uuid AND estado <> 'CLIENTE'::estado_alumno`;
  return filas[0] ?? null;
}

/** El alumno con `FOR UPDATE` (`alumnos` en el orden de bloqueos), con su nivel actual. */
export async function bloquearAlumnoParaAgendar(
  tx: TransaccionAcademia,
  id: string,
): Promise<AlumnoParaAgendar | null> {
  if (!PATRON_UUID.test(id)) return null;
  const filas = await tx.cliente.$queryRaw<AlumnoParaAgendar[]>`
    SELECT id::text AS id, estado::text AS estado, nivel::text AS nivel FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id.toLowerCase()}::uuid AND estado <> 'CLIENTE'::estado_alumno
       FOR UPDATE`;
  return filas[0] ?? null;
}

/** Las matrículas del alumno en el mes `mes` que ocupan cupo (`VIGENTE`, o `RESERVADA` sin vencer con «ahora»), con el rango de fechas que cubren. Sin bloquear. */
export async function leerMatriculasDelMes(
  tx: TransaccionAcademia,
  alumnoId: string,
  mes: { anio: number; mes: number },
  ahora: Date,
): Promise<{ id: string; desde: string; hasta: string }[]> {
  return tx.cliente.$queryRaw<{ id: string; desde: string; hasta: string }[]>`
    SELECT id::text AS id, to_char(fecha_inicio, 'YYYY-MM-DD') AS desde, to_char(fecha_fin, 'YYYY-MM-DD') AS hasta
      FROM matriculas
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid AND anio = ${mes.anio}::smallint AND mes = ${mes.mes}::smallint
       AND (estado = 'VIGENTE'::estado_matricula
            OR (estado = 'RESERVADA'::estado_matricula AND (reserva_vence_en IS NULL OR reserva_vence_en > ${ahora}::timestamptz)))`;
}

/** Los ids de las clases unidas al horario de unas matrículas: las que la oferta no repite. */
export async function leerIdsDeClasesDeLasMatriculas(
  tx: TransaccionAcademia,
  matriculaIds: readonly string[],
): Promise<Set<string>> {
  if (matriculaIds.length === 0) return new Set();
  const filas = await tx.cliente.$queryRaw<{ clase_id: string }[]>`
    SELECT DISTINCT clase_id::text AS clase_id FROM horarios_con_clase
     WHERE academia_id = ${tx.academiaId}::uuid AND matricula_id = ANY(${matriculaIds}::uuid[]) AND clase_id IS NOT NULL`;
  return new Set(filas.map((fila) => fila.clase_id));
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Las sesiones que el alumno ya tiene en un día (DR-9)
// ---------------------------------------------------------------------------------------------------------------------------------

const ORDEN_DEL_TIPO: Record<SesionDelAlumno['tipo'], number> = { NORMAL: 0, RECUPERACION: 1, AGENDADA: 2 };

/**
 * La primera sesión (por hora de inicio y, a igual hora, `NORMAL` → `RECUPERACION` → `AGENDADA`) que el alumno ya tiene el día `dia`: un día y una hora del horario de sus matrículas del mes que cubren el día (`diaIso` de la
 * semana), con clase o sin ella (038a), la recuperación de un cierre vigente de ese día de una de esas clases, o otra agendada `AGENDADA`. `null` si no tiene ninguna.
 */
export async function leerPrimeraSesionDelDia(
  tx: TransaccionAcademia,
  datos: {
    alumnoId: string;
    dia: string;
    diaIso: number;
    matriculas: readonly { id: string; desde: string; hasta: string }[];
  },
): Promise<SesionDelAlumno | null> {
  const delDia = datos.matriculas.filter((m) => m.desde <= datos.dia && datos.dia <= m.hasta).map((m) => m.id);
  const sesiones: SesionDelAlumno[] = [];
  if (delDia.length > 0) {
    const normales = await tx.cliente.$queryRaw<{ hora_inicio: string; hora_fin: string }[]>`
      SELECT to_char(h.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(h.hora_fin, 'HH24:MI') AS hora_fin
        FROM horarios_con_clase h
       WHERE h.academia_id = ${tx.academiaId}::uuid AND h.matricula_id = ANY(${delDia}::uuid[]) AND h.dia_semana = ${datos.diaIso}::int`;
    for (const fila of normales)
      sesiones.push({ tipo: 'NORMAL', horaInicio: fila.hora_inicio, horaFin: fila.hora_fin });
    const recuperaciones = await tx.cliente.$queryRaw<{ hora_inicio: string; hora_fin: string }[]>`
      SELECT to_char(r.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(r.hora_fin, 'HH24:MI') AS hora_fin
        FROM horarios_con_clase h
        JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
        JOIN recuperaciones_cierre r ON r.academia_id = h.academia_id AND r.clase_id = h.clase_id AND r.fecha = ${datos.dia}::date AND r.vigente
        JOIN cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id AND z.estado = 'VIGENTE'::estado_cierre
       WHERE h.academia_id = ${tx.academiaId}::uuid AND h.matricula_id = ANY(${delDia}::uuid[])
         AND ${recuperacionEsDelAlumnoSql('principal')}`;
    for (const fila of recuperaciones)
      sesiones.push({ tipo: 'RECUPERACION', horaInicio: fila.hora_inicio, horaFin: fila.hora_fin });
  }
  const agendadas = await tx.cliente.$queryRaw<{ hora_inicio: string; hora_fin: string }[]>`
    SELECT to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS hora_fin
      FROM recuperaciones_agendadas a
      JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id
     WHERE a.academia_id = ${tx.academiaId}::uuid AND a.alumno_id = ${datos.alumnoId}::uuid AND a.fecha = ${datos.dia}::date
       AND a.estado = 'AGENDADA'::estado_recuperacion_agendada`;
  for (const fila of agendadas)
    sesiones.push({ tipo: 'AGENDADA', horaInicio: fila.hora_inicio, horaFin: fila.hora_fin });
  sesiones.sort((a, b) => a.horaInicio.localeCompare(b.horaInicio) || ORDEN_DEL_TIPO[a.tipo] - ORDEN_DEL_TIPO[b.tipo]);
  return sesiones[0] ?? null;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// La oferta de un día
// ---------------------------------------------------------------------------------------------------------------------------------

export interface ClaseDeLaOferta extends ClaseParaAgendar {
  readonly id: string;
  readonly entrenadorNombres: string;
  readonly entrenadorApellidos: string;
}

interface FilaDeClaseDeLaOferta {
  id: string;
  nivel: NivelNatacion;
  dia_semana: number;
  hora_inicio: string;
  hora_fin: string;
  activo: boolean;
  aforo: number;
  nombres: string;
  apellidos: string;
}

/**
 * Las clases de la academia de un nivel y un día de la semana que están activas y vigentes en el mes de la fecha pedida (031a, criterio 9: una clase que no se dicta ese mes se trata
 * como inactiva), por hora de inicio e id, con el nombre de su entrenador. Sin bloquear.
 */
export async function leerClasesCandidatasDeLaOferta(
  tx: TransaccionAcademia,
  filtro: { nivel: NivelNatacion; diaIso: number; mes: { anio: number; mes: number } },
): Promise<ClaseDeLaOferta[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeClaseDeLaOferta[]>`
    SELECT c.id::text AS id, c.nivel::text AS nivel, c.dia_semana::int AS dia_semana, to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio,
           to_char(c.hora_fin, 'HH24:MI') AS hora_fin, c.activo, c.aforo::int AS aforo, u.nombres, u.apellidos
      FROM clases c
      JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
     WHERE c.academia_id = ${tx.academiaId}::uuid AND ${claseVigenteEnMesSql('c', filtro.mes)} AND c.nivel = ${filtro.nivel}::nivel_natacion AND c.dia_semana = ${filtro.diaIso}::int
     ORDER BY c.hora_inicio, c.id`;
  return filas.map((fila) => ({
    id: fila.id,
    nivel: fila.nivel,
    diaSemana: fila.dia_semana,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
    activo: fila.activo,
    aforo: fila.aforo,
    entrenadorNombres: fila.nombres,
    entrenadorApellidos: fila.apellidos,
  }));
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Los paneles (criterios 36 y 37): solo lectura, sin ids
// ---------------------------------------------------------------------------------------------------------------------------------

interface FilaDeRecuperacionDelPanel {
  fecha: string;
  estado: 'AGENDADA' | 'CANCELADA';
  asistida: boolean;
  hora_inicio: string;
  hora_fin: string;
  nivel: NivelNatacion;
  entrenador_nombres: string;
  entrenador_apellidos: string;
}

/**
 * Las agendadas del alumno con fecha desde `desde` (de todos los estados), por fecha, hora de inicio e id, como las ve el alumno o su apoderado (`miRecuperacionSchema`): sin id, sin el motivo de la
 * cancelación y sin quién agendó. Sin bloquear.
 */
export async function leerRecuperacionesDelPanel(
  tx: TransaccionAcademia,
  alumnoId: string,
  desde: string,
  ahora: Date,
): Promise<MiRecuperacion[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeRecuperacionDelPanel[]>`
    SELECT to_char(a.fecha, 'YYYY-MM-DD') AS fecha, a.estado::text AS estado, (a.asistencia_id IS NOT NULL) AS asistida,
           to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS hora_fin, c.nivel::text AS nivel,
           u.nombres AS entrenador_nombres, u.apellidos AS entrenador_apellidos
      FROM recuperaciones_agendadas a
      JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id
      JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
     WHERE a.academia_id = ${tx.academiaId}::uuid AND a.alumno_id = ${alumnoId}::uuid AND a.fecha >= ${desde}::date
     ORDER BY a.fecha, c.hora_inicio, a.id`;
  return filas.map((fila) => ({
    fecha: fila.fecha,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
    nivel: fila.nivel,
    entrenador: { nombres: fila.entrenador_nombres, apellidos: fila.entrenador_apellidos },
    estadoVisible: estadoVisibleDeLaAgendada(
      { estado: fila.estado, asistida: fila.asistida, fecha: fila.fecha, horaFin: fila.hora_fin },
      ahora,
    ),
  }));
}

interface FilaDeRecuperacionDelEntrenador {
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  nivel: NivelNatacion;
  nombres: string;
  apellidos: string;
}

/**
 * Las agendadas `AGENDADA` con fecha desde `desde` en las clases del entrenador (por el `entrenador_id` actual de la clase), por fecha, hora de inicio e id: la fecha, la clase y el nombre de quien
 * recupera. Sin ids, DNI, ficha médica ni apoderado. Sin bloquear.
 */
export async function leerRecuperacionesDelEntrenador(
  tx: TransaccionAcademia,
  entrenadorId: string,
  desde: string,
): Promise<RecuperacionDelEntrenador[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeRecuperacionDelEntrenador[]>`
    SELECT to_char(a.fecha, 'YYYY-MM-DD') AS fecha, to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS hora_fin,
           c.nivel::text AS nivel, l.nombres, l.apellidos
      FROM recuperaciones_agendadas a
      JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id AND c.entrenador_id = ${entrenadorId}::uuid
      JOIN alumnos l ON l.academia_id = a.academia_id AND l.id = a.alumno_id
     WHERE a.academia_id = ${tx.academiaId}::uuid AND a.estado = 'AGENDADA'::estado_recuperacion_agendada AND a.fecha >= ${desde}::date
     ORDER BY a.fecha, c.hora_inicio, a.id`;
  return filas.map((fila) => ({
    fecha: fila.fecha,
    clase: { horaInicio: fila.hora_inicio, horaFin: fila.hora_fin, nivel: fila.nivel },
    alumno: { nombres: fila.nombres, apellidos: fila.apellidos },
  }));
}
