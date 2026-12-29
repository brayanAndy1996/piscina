import type {
  Cierre,
  CierreDeLaLista,
  CierreDelAlumno,
  CierreDelEntrenador,
  ClaseAfectada,
  ClaseParticularAfectada,
  HorarioSinClaseAfectado,
  Recuperacion,
} from '@aquagestion/contratos';
import { sql, type TransaccionAcademia } from '../../infraestructura/prisma';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import type { FranjaDeCierre } from './dominio/franja';
import { ocurrenciaEsDeSuMensualidadSql, recuperacionEsDelAlumnoSql } from './recuperacion-del-alumno';

/**
 * Las lecturas de los cierres (spec 017a, criterios 7, 9, 11, 12, 13 y 17). Todas filtran por la academia de `tx` (y la RLS lo repite en la base). Ninguna bloquea, escribe ni audita;
 * nunca llevan el DNI, la ficha médica, el apoderado ni el contacto. Las horas son `HH:MM` de Lima.
 */

interface FilaDelCierre {
  id: string;
  fecha: string;
  todo_el_dia: boolean;
  hora_inicio: string | null;
  hora_fin: string | null;
  motivo: Cierre['motivo'];
  detalle: string | null;
  estado: Cierre['estado'];
  registrado_en: Date;
  anulado_en: Date | null;
  motivo_anulacion: string | null;
}

/** Las columnas de un cierre, con la fecha y las horas como texto (el reloj de la base no interviene: son fechas y horas de Lima sin zona). */
const COLUMNAS_DEL_CIERRE = sql`id::text AS id, to_char(fecha, 'YYYY-MM-DD') AS fecha, todo_el_dia, to_char(hora_inicio, 'HH24:MI') AS hora_inicio,
  to_char(hora_fin, 'HH24:MI') AS hora_fin, motivo::text AS motivo, detalle, estado::text AS estado, registrado_en, anulado_en, motivo_anulacion`;

/** El cierre como la API lo muestra (`cierreSchema`). */
export function aCierre(fila: FilaDelCierre): Cierre {
  return {
    id: fila.id,
    fecha: fila.fecha,
    todoElDia: fila.todo_el_dia,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
    motivo: fila.motivo,
    detalle: fila.detalle,
    estado: fila.estado,
    registradoEn: fila.registrado_en.toISOString(),
    anulacion:
      fila.estado === 'ANULADO' && fila.anulado_en !== null && fila.motivo_anulacion !== null
        ? { en: fila.anulado_en.toISOString(), motivo: fila.motivo_anulacion }
        : null,
  };
}

/** Un cierre de la academia por su id, o `null` si no existe, es de otra academia o `id` no es un UUID. Sin bloquear. */
export async function leerCierre(tx: TransaccionAcademia, id: string): Promise<Cierre | null> {
  if (!PATRON_UUID.test(id)) return null;
  const filas = await tx.cliente.$queryRaw<FilaDelCierre[]>(
    sql`SELECT ${COLUMNAS_DEL_CIERRE} FROM cierres WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id.toLowerCase()}::uuid`,
  );
  const fila = filas[0];
  return fila ? aCierre(fila) : null;
}

/** Un cierre de la academia por la clave de idempotencia de su registro, o `null`. */
export async function leerCierrePorClave(tx: TransaccionAcademia, clave: string): Promise<Cierre | null> {
  const filas = await tx.cliente.$queryRaw<FilaDelCierre[]>(
    sql`SELECT ${COLUMNAS_DEL_CIERRE} FROM cierres WHERE academia_id = ${tx.academiaId}::uuid AND clave_idempotencia = ${clave.toLowerCase()}::uuid`,
  );
  const fila = filas[0];
  return fila ? aCierre(fila) : null;
}

/** Un cierre vigente de un día: lo que necesitan las decisiones (el marcado, el posterior, las particulares y el cruce de dos cierres). */
export interface CierreVigente extends FranjaDeCierre {
  readonly id: string;
}

interface FilaDeCierreVigente {
  id: string;
  fecha: string;
  todo_el_dia: boolean;
  hora_inicio: string | null;
  hora_fin: string | null;
}

function aCierreVigente(fila: FilaDeCierreVigente): CierreVigente {
  return {
    id: fila.id,
    fecha: fila.fecha,
    todoElDia: fila.todo_el_dia,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
  };
}

/** Los cierres `VIGENTE` de la academia de `tx` en `fecha`, por hora de inicio (todo el día primero) y id. Lo usan el marcado, el registro posterior y las particulares. */
export async function leerCierresVigentesDelDia(tx: TransaccionAcademia, fecha: string): Promise<CierreVigente[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeCierreVigente[]>`
    SELECT id::text AS id, to_char(fecha, 'YYYY-MM-DD') AS fecha, todo_el_dia, to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_fin, 'HH24:MI') AS hora_fin
      FROM cierres
     WHERE academia_id = ${tx.academiaId}::uuid AND fecha = ${fecha}::date AND estado = 'VIGENTE'::estado_cierre
     ORDER BY hora_inicio NULLS FIRST, id`;
  return filas.map(aCierreVigente);
}

/** Los cierres vigentes de la academia con fecha en `[desde, hasta]` (`AAAA-MM-DD`, los dos incluidos), por fecha y hora (045a: las clases extra miran varios días de una vez). Sin bloquear. */
export async function leerCierresVigentesDelRango(
  tx: TransaccionAcademia,
  desde: string,
  hasta: string,
): Promise<CierreVigente[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeCierreVigente[]>`
    SELECT id::text AS id, to_char(fecha, 'YYYY-MM-DD') AS fecha, todo_el_dia, to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_fin, 'HH24:MI') AS hora_fin
      FROM cierres
     WHERE academia_id = ${tx.academiaId}::uuid AND fecha >= ${desde}::date AND fecha <= ${hasta}::date AND estado = 'VIGENTE'::estado_cierre
     ORDER BY fecha, hora_inicio NULLS FIRST, id`;
  return filas.map(aCierreVigente);
}

/**
 * El primer cierre vigente de `fecha` que se cruza con la franja `[horaInicio, horaFin)` (horas de Lima, `HH:MM`), o `null`: el de todo el día, o el de una franja que empieza antes de que
 * termine la otra y termina después de que empiece. Lo usan las escrituras de clases particulares (criterio 17); una franja que empieza cuando termina el cierre, o termina cuando empieza, no se cruza.
 */
export async function buscarCierreQueSeCruza(
  tx: TransaccionAcademia,
  franja: { fecha: string; horaInicio: string; horaFin: string },
): Promise<CierreVigente | null> {
  const filas = await tx.cliente.$queryRaw<FilaDeCierreVigente[]>`
    SELECT id::text AS id, to_char(fecha, 'YYYY-MM-DD') AS fecha, todo_el_dia, to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_fin, 'HH24:MI') AS hora_fin
      FROM cierres
     WHERE academia_id = ${tx.academiaId}::uuid AND fecha = ${franja.fecha}::date AND estado = 'VIGENTE'::estado_cierre
       AND (todo_el_dia OR (hora_inicio < ${franja.horaFin}::time AND ${franja.horaInicio}::time < hora_fin))
     ORDER BY hora_inicio NULLS FIRST, id
     LIMIT 1`;
  const fila = filas[0];
  return fila ? aCierreVigente(fila) : null;
}

/**
 * Los cierres con `fecha` en `[desde, hasta]`, de los dos estados, por fecha, hora de inicio (todo el día primero) e id, como mucho `tope` (se pide uno más para saber si `hayMas`), cada uno con
 * el número de clases que afecta (0 si está anulado): las clases `activo` de la academia con el día de la semana de su fecha cuya hora cae en el cierre; y, desde la 017b, cuántas de ellas
 * aún no tienen recuperación (`clasesSinRecuperacion`, criterio 11).
 */
export async function leerCierresDelRango(
  tx: TransaccionAcademia,
  rango: { desde: string; hasta: string },
  tope: number,
): Promise<{ cierres: CierreDeLaLista[]; hayMas: boolean }> {
  const filas = await tx.cliente.$queryRaw<
    (FilaDelCierre & { clases_afectadas: number; clases_sin_recuperacion: number })[]
  >`
    SELECT z.id::text AS id, to_char(z.fecha, 'YYYY-MM-DD') AS fecha, z.todo_el_dia, to_char(z.hora_inicio, 'HH24:MI') AS hora_inicio,
           to_char(z.hora_fin, 'HH24:MI') AS hora_fin, z.motivo::text AS motivo, z.detalle, z.estado::text AS estado, z.registrado_en, z.anulado_en,
           z.motivo_anulacion,
           (SELECT count(*)::int FROM clases c
             WHERE z.estado = 'VIGENTE'::estado_cierre AND c.academia_id = z.academia_id AND c.activo
               AND c.dia_semana = EXTRACT(ISODOW FROM z.fecha)::int
               AND (z.todo_el_dia OR (z.hora_inicio < c.hora_fin AND c.hora_inicio < z.hora_fin))) AS clases_afectadas,
           (SELECT count(*)::int FROM clases c
             WHERE z.estado = 'VIGENTE'::estado_cierre AND c.academia_id = z.academia_id AND c.activo
               AND c.dia_semana = EXTRACT(ISODOW FROM z.fecha)::int
               AND (z.todo_el_dia OR (z.hora_inicio < c.hora_fin AND c.hora_inicio < z.hora_fin))
               AND NOT EXISTS (SELECT 1 FROM recuperaciones_cierre r
                                WHERE r.academia_id = z.academia_id AND r.cierre_id = z.id AND r.clase_id = c.id)) AS clases_sin_recuperacion
      FROM cierres z
     WHERE z.academia_id = ${tx.academiaId}::uuid AND z.fecha BETWEEN ${rango.desde}::date AND ${rango.hasta}::date
     ORDER BY z.fecha, z.hora_inicio NULLS FIRST, z.id
     LIMIT ${tope + 1}`;
  return {
    cierres: filas.slice(0, tope).map((fila) => ({
      ...aCierre(fila),
      clasesAfectadas: fila.clases_afectadas,
      clasesSinRecuperacion: fila.clases_sin_recuperacion,
    })),
    hayMas: filas.length > tope,
  };
}

interface FilaDeClaseAfectada {
  id: string;
  nivel: ClaseAfectada['nivel'];
  dia_semana: number;
  hora_inicio: string;
  hora_fin: string;
  entrenador_nombres: string;
  entrenador_apellidos: string;
  recuperacion_fecha: string | null;
  recuperacion_hora_inicio: string | null;
  recuperacion_hora_fin: string | null;
  recuperacion_asignada_en: Date | null;
  recuperacion_actualizada_en: Date | null;
}

/** Un alumno afectado por la ocurrencia cerrada de una clase (DT-3, DT-23), con su matrícula del mes para las decisiones de la recuperación. */
export interface AlumnoAfectado {
  clase_id: string;
  id: string;
  nombres: string;
  apellidos: string;
  pago_pendiente: boolean;
  matricula_id: string;
}

interface FilaDeParticularAfectada {
  id: string;
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  estado: ClaseParticularAfectada['estado'];
  alumno_nombres: string;
  alumno_apellidos: string;
  entrenador_nombres: string;
  entrenador_apellidos: string;
}

/** La recuperación de una fila con las columnas `recuperacion_*`, o `null` si la clase no tiene. */
function aRecuperacion(fila: {
  recuperacion_fecha: string | null;
  recuperacion_hora_inicio: string | null;
  recuperacion_hora_fin: string | null;
  recuperacion_asignada_en: Date | null;
  recuperacion_actualizada_en: Date | null;
}): Recuperacion | null {
  if (
    fila.recuperacion_fecha === null ||
    fila.recuperacion_hora_inicio === null ||
    fila.recuperacion_hora_fin === null ||
    fila.recuperacion_asignada_en === null ||
    fila.recuperacion_actualizada_en === null
  ) {
    return null;
  }
  return {
    fecha: fila.recuperacion_fecha,
    horaInicio: fila.recuperacion_hora_inicio,
    horaFin: fila.recuperacion_hora_fin,
    asignadaEn: fila.recuperacion_asignada_en.toISOString(),
    actualizadaEn: fila.recuperacion_actualizada_en.toISOString(),
  };
}

/**
 * Los alumnos afectados por la ocurrencia cerrada de las clases `claseIds` del cierre `cierre` (criterio 12, DT-3, DT-23): con un día y una hora de su horario unidos a la clase (vista `horarios_con_clase`, 038a)
 * en su matrícula del mes de la fecha `VIGENTE`, o `RESERVADA` que sigue ocupando cupo (con el pago pendiente), si la recuperación de esa clase en el cierre es del alumno (`recuperacionEsDelAlumnoSql`: la
 * ocurrencia está incluida en su mensualidad, la recuperación es posterior a sus cambios y no recuperó ya ese cierre), por apellidos, nombres e id. Con `conLaRecuperacionGuardada` en `false` no se mira la fecha y hora guardadas (se está
 * eligiendo otra). Se calcula al leer, con `ahora` para decidir qué reserva sigue ocupando cupo. Una lectura: no bloquea.
 */
export async function leerAlumnosAfectados(
  tx: TransaccionAcademia,
  cierre: Cierre,
  claseIds: readonly string[],
  ahora: Date,
  conLaRecuperacionGuardada = true,
): Promise<AlumnoAfectado[]> {
  if (claseIds.length === 0) return [];
  // `orden_id` no se lee: está para que `SELECT DISTINCT … ORDER BY a.id` sea válido en PostgreSQL.
  return tx.cliente.$queryRaw<AlumnoAfectado[]>`
    SELECT DISTINCT h.clase_id::text AS clase_id, a.id::text AS id, a.nombres, a.apellidos, (m.estado = 'RESERVADA'::estado_matricula) AS pago_pendiente,
           m.id::text AS matricula_id, a.id AS orden_id
      FROM horarios_con_clase h
      JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
      JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
      JOIN cierres z ON z.academia_id = h.academia_id AND z.id = ${cierre.id}::uuid
      LEFT JOIN recuperaciones_cierre r
        ON r.academia_id = z.academia_id AND r.cierre_id = z.id AND r.clase_id = h.clase_id AND ${conLaRecuperacionGuardada}::boolean
     WHERE h.academia_id = ${tx.academiaId}::uuid AND h.clase_id = ANY(${[...claseIds]}::uuid[])
       AND m.anio = EXTRACT(YEAR FROM z.fecha)::int AND m.mes = EXTRACT(MONTH FROM z.fecha)::int
       AND (m.estado = 'VIGENTE'::estado_matricula
            OR (m.estado = 'RESERVADA'::estado_matricula AND (m.reserva_vence_en IS NULL OR m.reserva_vence_en > ${ahora}::timestamptz)))
       AND ${recuperacionEsDelAlumnoSql('principal')}
     ORDER BY a.apellidos, a.nombres, a.id`;
}

/**
 * Los horarios sin clase con entrenador afectados por un cierre vigente (038a, criterio 10), agrupados por nivel, día y hora (por hora y nivel), con sus alumnos: las mismas condiciones de
 * `leerAlumnosAfectados` (matrícula del mes de la fecha que ocupa cupo, ocurrencia incluida en su mensualidad y sin haberla recuperado ya) para las filas del día de la fecha que se cruzan con el cierre y no tienen clase.
 */
export async function leerHorariosSinClaseAfectados(
  tx: TransaccionAcademia,
  cierre: Cierre,
  ahora: Date,
): Promise<HorarioSinClaseAfectado[]> {
  const filas = await tx.cliente.$queryRaw<
    {
      nivel: HorarioSinClaseAfectado['nivel'];
      dia_semana: number;
      hora_inicio: string;
      hora_fin: string;
      id: string;
      nombres: string;
      apellidos: string;
      pago_pendiente: boolean;
    }[]
  >`
    SELECT h.nivel::text AS nivel, h.dia_semana::int AS dia_semana, to_char(h.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(h.hora_fin, 'HH24:MI') AS hora_fin,
           a.id::text AS id, a.nombres, a.apellidos, (m.estado = 'RESERVADA'::estado_matricula) AS pago_pendiente
      FROM horarios_con_clase h
      JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
      JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
      JOIN cierres z ON z.academia_id = h.academia_id AND z.id = ${cierre.id}::uuid
      -- Sin clase no hay recuperación: la fila queda nula y solo cuenta que no la haya recuperado ya con la clase de antes.
      LEFT JOIN recuperaciones_cierre r ON r.academia_id = z.academia_id AND r.cierre_id = z.id AND r.clase_id = h.clase_id
     WHERE h.academia_id = ${tx.academiaId}::uuid AND h.clase_id IS NULL AND h.dia_semana = EXTRACT(ISODOW FROM ${cierre.fecha}::date)::int
       AND (${cierre.todoElDia}::boolean
            OR (${cierre.horaInicio}::time < h.hora_fin AND h.hora_inicio < ${cierre.horaFin}::time))
       AND m.anio = EXTRACT(YEAR FROM ${cierre.fecha}::date)::int AND m.mes = EXTRACT(MONTH FROM ${cierre.fecha}::date)::int
       AND (m.estado = 'VIGENTE'::estado_matricula
            OR (m.estado = 'RESERVADA'::estado_matricula AND (m.reserva_vence_en IS NULL OR m.reserva_vence_en > ${ahora}::timestamptz)))
       AND ${recuperacionEsDelAlumnoSql('principal')}
     ORDER BY h.hora_inicio, h.nivel, a.apellidos, a.nombres, a.id`;
  const grupos = new Map<string, HorarioSinClaseAfectado>();
  for (const fila of filas) {
    const llave = `${fila.nivel}|${fila.hora_inicio}`;
    let grupo = grupos.get(llave);
    if (!grupo) {
      grupo = {
        nivel: fila.nivel,
        diaSemana: fila.dia_semana as HorarioSinClaseAfectado['diaSemana'],
        horaInicio: fila.hora_inicio,
        horaFin: fila.hora_fin,
        alumnos: [],
      };
      grupos.set(llave, grupo);
    }
    grupo.alumnos.push({
      id: fila.id,
      nombres: fila.nombres,
      apellidos: fila.apellidos,
      pagoPendiente: fila.pago_pendiente,
    });
  }
  return [...grupos.values()];
}

/**
 * Las clases afectadas por un cierre vigente, con sus alumnos afectados y su recuperación (criterio 12, DT-3): las clases `activo` con el día de la semana de la fecha del cierre cuya ocurrencia cae
 * en él, por hora de inicio y nivel; y, de cada una, `leerAlumnosAfectados` y la recuperación de ese cierre (`null` si no la tiene).
 */
export async function leerClasesAfectadas(
  tx: TransaccionAcademia,
  cierre: Cierre,
  ahora: Date,
): Promise<ClaseAfectada[]> {
  const clases = await tx.cliente.$queryRaw<FilaDeClaseAfectada[]>`
    SELECT c.id::text AS id, c.nivel::text AS nivel, c.dia_semana::int AS dia_semana, to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio,
           to_char(c.hora_fin, 'HH24:MI') AS hora_fin, u.nombres AS entrenador_nombres, u.apellidos AS entrenador_apellidos,
           to_char(r.fecha, 'YYYY-MM-DD') AS recuperacion_fecha, to_char(r.hora_inicio, 'HH24:MI') AS recuperacion_hora_inicio,
           to_char(r.hora_fin, 'HH24:MI') AS recuperacion_hora_fin, r.asignada_en AS recuperacion_asignada_en, r.actualizado_en AS recuperacion_actualizada_en
      FROM clases c
      JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
      LEFT JOIN recuperaciones_cierre r ON r.academia_id = c.academia_id AND r.cierre_id = ${cierre.id}::uuid AND r.clase_id = c.id
     WHERE c.academia_id = ${tx.academiaId}::uuid AND c.activo AND c.dia_semana = EXTRACT(ISODOW FROM ${cierre.fecha}::date)::int
       AND (${cierre.todoElDia}::boolean
            OR (${cierre.horaInicio}::time < c.hora_fin AND c.hora_inicio < ${cierre.horaFin}::time))
     ORDER BY c.hora_inicio, c.nivel, c.id`;
  const alumnos = await leerAlumnosAfectados(
    tx,
    cierre,
    clases.map((clase) => clase.id),
    ahora,
  );
  return clases.map((clase) => ({
    id: clase.id,
    nivel: clase.nivel,
    diaSemana: clase.dia_semana,
    horaInicio: clase.hora_inicio,
    horaFin: clase.hora_fin,
    entrenador: { nombres: clase.entrenador_nombres, apellidos: clase.entrenador_apellidos },
    alumnos: alumnos
      .filter((alumno) => alumno.clase_id === clase.id)
      .map((alumno) => ({
        id: alumno.id,
        nombres: alumno.nombres,
        apellidos: alumno.apellidos,
        pagoPendiente: alumno.pago_pendiente,
      })),
    recuperacion: aRecuperacion(clase),
  }));
}

/** Una clase afectada por un cierre vigente en el reporte R15 (spec 034b, criterio 29): como `ClaseAfectada`, pero con la cantidad de alumnos afectados y no su lista; sin ids de personas. */
export interface ClaseAfectadaParaReporte {
  readonly id: string;
  readonly nivel: ClaseAfectada['nivel'];
  readonly diaSemana: number;
  readonly horaInicio: string;
  readonly horaFin: string;
  readonly entrenador: { readonly nombres: string; readonly apellidos: string };
  readonly alumnosAfectados: number;
  readonly recuperacion: { readonly fecha: string; readonly horaInicio: string; readonly horaFin: string } | null;
}

/**
 * Las clases afectadas por un cierre vigente como las ve el reporte R15: las mismas de `leerClasesAfectadas` (y de `GET /api/cierres/{id}`, criterio 30: la misma función y la misma
 * cuenta de alumnos afectados), pero con `alumnosAfectados` como cantidad y sin los nombres de los alumnos. Una lectura: no bloquea.
 */
export async function leerClasesAfectadasParaReporte(
  tx: TransaccionAcademia,
  cierre: Cierre,
  ahora: Date,
): Promise<ClaseAfectadaParaReporte[]> {
  const clases = await leerClasesAfectadas(tx, cierre, ahora);
  return clases.map(({ recuperacion, ...clase }) => ({
    id: clase.id,
    nivel: clase.nivel,
    diaSemana: clase.diaSemana,
    horaInicio: clase.horaInicio,
    horaFin: clase.horaFin,
    entrenador: clase.entrenador,
    alumnosAfectados: clase.alumnos.length,
    recuperacion:
      recuperacion === null || recuperacion === undefined
        ? null
        : { fecha: recuperacion.fecha, horaInicio: recuperacion.horaInicio, horaFin: recuperacion.horaFin },
  }));
}

/**
 * Las clases particulares afectadas por un cierre vigente (criterio 12): las `CREADA`, `AUTORIZADA` o `PAGADA` de la fecha del cierre cuyo `[inicio, fin)` se cruza con él, por hora de inicio e id. Con la
 * persona y el entrenador por su nombre; sin DNI, ficha médica, apoderado ni contacto.
 */
export async function leerParticularesAfectadas(
  tx: TransaccionAcademia,
  cierre: Cierre,
): Promise<ClaseParticularAfectada[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeParticularAfectada[]>`
    SELECT p.id::text AS id, to_char(p.fecha, 'YYYY-MM-DD') AS fecha, to_char(p.hora_inicio, 'HH24:MI') AS hora_inicio,
           to_char(p.hora_inicio + make_interval(mins => p.duracion_minutos::int), 'HH24:MI') AS hora_fin, p.estado::text AS estado,
           a.nombres AS alumno_nombres, a.apellidos AS alumno_apellidos, u.nombres AS entrenador_nombres, u.apellidos AS entrenador_apellidos
      FROM clases_particulares p
      JOIN alumnos a ON a.academia_id = p.academia_id AND a.id = p.alumno_id
      JOIN usuarios u ON u.academia_id = p.academia_id AND u.id = p.entrenador_id
     WHERE p.academia_id = ${tx.academiaId}::uuid AND p.fecha = ${cierre.fecha}::date
       AND p.estado IN ('CREADA'::estado_clase_particular, 'AUTORIZADA'::estado_clase_particular, 'PAGADA'::estado_clase_particular)
       AND (${cierre.todoElDia}::boolean
            OR (${cierre.horaInicio}::time < p.hora_inicio + make_interval(mins => p.duracion_minutos::int) AND p.hora_inicio < ${cierre.horaFin}::time))
     ORDER BY p.hora_inicio, p.id`;
  return filas.map((fila) => ({
    id: fila.id,
    fecha: fila.fecha,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
    estado: fila.estado,
    alumno: { nombres: fila.alumno_nombres, apellidos: fila.alumno_apellidos },
    entrenador: { nombres: fila.entrenador_nombres, apellidos: fila.entrenador_apellidos },
  }));
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 017b · Recuperaciones (criterios 7, 9, 26 y 27) y paneles (criterios 36 y 37). Lecturas sin bloquear, con la `tx` de quien llama.
// ---------------------------------------------------------------------------------------------------------------------------------

/** Una recuperación guardada. */
export interface RecuperacionGuardada {
  id: string;
  cierreId: string;
  claseId: string;
  fecha: string;
  horaInicio: string;
  horaFin: string;
  asignadaEn: Date;
  actualizadaEn: Date;
}

interface FilaDeRecuperacion {
  id: string;
  cierre_id: string;
  clase_id: string;
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  asignada_en: Date;
  actualizado_en: Date;
}

const COLUMNAS_DE_LA_RECUPERACION = sql`r.id::text AS id, r.cierre_id::text AS cierre_id, r.clase_id::text AS clase_id, to_char(r.fecha, 'YYYY-MM-DD') AS fecha,
  to_char(r.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(r.hora_fin, 'HH24:MI') AS hora_fin, r.asignada_en, r.actualizado_en`;

function aRecuperacionGuardada(fila: FilaDeRecuperacion): RecuperacionGuardada {
  return {
    id: fila.id,
    cierreId: fila.cierre_id,
    claseId: fila.clase_id,
    fecha: fila.fecha,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
    asignadaEn: fila.asignada_en,
    actualizadaEn: fila.actualizado_en,
  };
}

/** La recuperación como la API la muestra (`recuperacionSchema`). */
export function recuperacionParaLaApi(recuperacion: RecuperacionGuardada): Recuperacion {
  return {
    fecha: recuperacion.fecha,
    horaInicio: recuperacion.horaInicio,
    horaFin: recuperacion.horaFin,
    asignadaEn: recuperacion.asignadaEn.toISOString(),
    actualizadaEn: recuperacion.actualizadaEn.toISOString(),
  };
}

/** El entrenador de una clase de la academia (sin bloquear), o `undefined` si `claseId` no es un UUID, no existe o es de otra academia (DT-44 de 016). */
export async function leerEntrenadorDeLaClase(tx: TransaccionAcademia, claseId: string): Promise<string | undefined> {
  if (!PATRON_UUID.test(claseId)) return undefined;
  const filas = await tx.cliente.$queryRaw<{ entrenador_id: string }[]>`
    SELECT entrenador_id::text AS entrenador_id FROM clases WHERE academia_id = ${tx.academiaId}::uuid AND id = ${claseId.toLowerCase()}::uuid`;
  return filas[0]?.entrenador_id;
}

/** Una clase afectada por un cierre, tal como la necesita la recuperación. */
export interface ClaseParaRecuperar {
  id: string;
  entrenadorId: string;
  diaSemana: number;
}

/**
 * La clase `claseId` si es una clase afectada por el cierre (`activo`, con el día de la semana de su fecha y una hora que cae en él), o `null`: una clase de otra academia, que no existe o que no cruza
 * el cierre. No mira el estado del cierre (un cierre anulado responde `CIERRE_ANULADO`, no 404).
 */
export async function leerClaseAfectada(
  tx: TransaccionAcademia,
  cierre: Cierre,
  claseId: string,
): Promise<ClaseParaRecuperar | null> {
  if (!PATRON_UUID.test(claseId)) return null;
  const filas = await tx.cliente.$queryRaw<{ id: string; entrenador_id: string; dia_semana: number }[]>`
    SELECT c.id::text AS id, c.entrenador_id::text AS entrenador_id, c.dia_semana::int AS dia_semana
      FROM clases c
     WHERE c.academia_id = ${tx.academiaId}::uuid AND c.id = ${claseId.toLowerCase()}::uuid AND c.activo
       AND c.dia_semana = EXTRACT(ISODOW FROM ${cierre.fecha}::date)::int
       AND (${cierre.todoElDia}::boolean
            OR (${cierre.horaInicio}::time < c.hora_fin AND c.hora_inicio < ${cierre.horaFin}::time))`;
  const fila = filas[0];
  return fila ? { id: fila.id, entrenadorId: fila.entrenador_id, diaSemana: fila.dia_semana } : null;
}

/** La recuperación de una clase en un cierre, o `null`. */
export async function leerRecuperacion(
  tx: TransaccionAcademia,
  cierreId: string,
  claseId: string,
): Promise<RecuperacionGuardada | null> {
  const filas = await tx.cliente.$queryRaw<FilaDeRecuperacion[]>(
    sql`SELECT ${COLUMNAS_DE_LA_RECUPERACION} FROM recuperaciones_cierre r
         WHERE r.academia_id = ${tx.academiaId}::uuid AND r.cierre_id = ${cierreId}::uuid AND r.clase_id = ${claseId}::uuid`,
  );
  const fila = filas[0];
  return fila ? aRecuperacionGuardada(fila) : null;
}

/** Las recuperaciones de un cierre (todas las que tiene), por fecha y hora. */
export async function leerRecuperacionesDelCierre(
  tx: TransaccionAcademia,
  cierreId: string,
): Promise<RecuperacionGuardada[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeRecuperacion[]>(
    sql`SELECT ${COLUMNAS_DE_LA_RECUPERACION} FROM recuperaciones_cierre r
         WHERE r.academia_id = ${tx.academiaId}::uuid AND r.cierre_id = ${cierreId}::uuid
         ORDER BY r.fecha, r.hora_inicio, r.id`,
  );
  return filas.map(aRecuperacionGuardada);
}

/**
 * Las recuperaciones vigentes (de un cierre `VIGENTE`) de `fecha` cuya ventana se cruza con la franja de un cierre nuevo: todo el día, o `[horaInicio, horaFin)`. Lo usa el registro de un cierre
 * (criterio 7, `RECUPERACION_EN_EL_CIERRE`).
 */
export async function leerRecuperacionesQueSeCruzan(
  tx: TransaccionAcademia,
  franja: { fecha: string; todoElDia: boolean; horaInicio: string | null; horaFin: string | null },
): Promise<RecuperacionGuardada[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeRecuperacion[]>(
    sql`SELECT ${COLUMNAS_DE_LA_RECUPERACION}
          FROM recuperaciones_cierre r
          JOIN cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id
         WHERE r.academia_id = ${tx.academiaId}::uuid AND r.fecha = ${franja.fecha}::date AND z.estado = 'VIGENTE'::estado_cierre
           AND (${franja.todoElDia}::boolean OR (r.hora_inicio < ${franja.horaFin}::time AND ${franja.horaInicio}::time < r.hora_fin))
         ORDER BY r.hora_inicio, r.id`,
  );
  return filas.map(aRecuperacionGuardada);
}

/**
 * ¿La clase ya tiene una recuperación **vigente** en `fecha` en otro cierre? `recuperaciones_cierre_una_por_dia_key` (único parcial `WHERE vigente`, DT-30) no deja dos filas vigentes de la misma clase en una
 * fecha (DT-5): se pregunta antes para responder `DIA_DE_LA_CLASE` y no un 500. La recuperación de un cierre anulado ya no ocupa la fecha (ronda 1, criterio 42). `excluirId` es la que se está cambiando.
 */
export async function claseYaSeDictaEseDia(
  tx: TransaccionAcademia,
  claseId: string,
  fecha: string,
  excluirId: string | null,
): Promise<boolean> {
  const filas = await tx.cliente.$queryRaw<{ existe: number }[]>`
    SELECT 1 AS existe FROM recuperaciones_cierre
     WHERE academia_id = ${tx.academiaId}::uuid AND clase_id = ${claseId}::uuid AND fecha = ${fecha}::date AND vigente
       AND (${excluirId}::uuid IS NULL OR id <> ${excluirId}::uuid)
     LIMIT 1`;
  return filas.length > 0;
}

/**
 * Los alumnos de la clase afectados por el cierre (los de `leerAlumnosAfectados`, también los de matrícula `RESERVADA`) que ya tienen otra clase de su matrícula ese día de la semana de la
 * recuperación o una recuperación vigente de otra clase de su matrícula esa fecha (criterio 26, DR-9: se evitan choques el mismo día; la recuperación no cuenta para «una por día», D-33). Solo `{ nombres, apellidos }`, por apellidos y nombres.
 */
export async function leerAlumnosConClaseEseDia(
  tx: TransaccionAcademia,
  cierre: Cierre,
  claseId: string,
  fechaDeLaRecuperacion: string,
  ahora: Date,
): Promise<{ nombres: string; apellidos: string }[]> {
  // Sin mirar la fecha y la hora ya guardadas: se está eligiendo otra.
  const afectados = await leerAlumnosAfectados(tx, cierre, [claseId], ahora, false);
  if (afectados.length === 0) return [];
  const conClase = await tx.cliente.$queryRaw<{ matricula_id: string }[]>`
    SELECT mc.matricula_id::text AS matricula_id
      FROM horarios_con_clase mc
     WHERE mc.academia_id = ${tx.academiaId}::uuid AND mc.matricula_id = ANY(${afectados.map((alumno) => alumno.matricula_id)}::uuid[])
       AND mc.clase_id IS DISTINCT FROM ${claseId}::uuid AND mc.dia_semana = EXTRACT(ISODOW FROM ${fechaDeLaRecuperacion}::date)::int
    UNION
    SELECT h.matricula_id::text AS matricula_id
      FROM horarios_con_clase h
      JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
      JOIN recuperaciones_cierre r ON r.academia_id = h.academia_id AND r.clase_id = h.clase_id
      JOIN cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id
     WHERE h.academia_id = ${tx.academiaId}::uuid AND h.matricula_id = ANY(${afectados.map((alumno) => alumno.matricula_id)}::uuid[])
       AND h.clase_id <> ${claseId}::uuid AND r.fecha = ${fechaDeLaRecuperacion}::date AND z.estado = 'VIGENTE'::estado_cierre
       AND ${recuperacionEsDelAlumnoSql('principal')}`;
  const matriculas = new Set(conClase.map((fila) => fila.matricula_id));
  const vistos = new Set<string>();
  const alumnos: { nombres: string; apellidos: string }[] = [];
  for (const alumno of afectados) {
    if (!matriculas.has(alumno.matricula_id) || vistos.has(alumno.id)) continue;
    vistos.add(alumno.id);
    alumnos.push({ nombres: alumno.nombres, apellidos: alumno.apellidos });
  }
  return alumnos;
}

interface FilaDeCierreDelAlumno {
  fecha: string;
  todo_el_dia: boolean;
  hora_inicio: string | null;
  hora_fin: string | null;
  motivo: CierreDelAlumno['motivo'];
  detalle: string | null;
  dia_semana: number;
  clase_hora_inicio: string;
  clase_hora_fin: string;
  nivel: CierreDelAlumno['clase']['nivel'];
  recuperacion_fecha: string | null;
  recuperacion_hora_inicio: string | null;
  recuperacion_hora_fin: string | null;
  recuperacion_no_le_toca: boolean;
}

/**
 * Las ocurrencias cerradas que ve el alumno de la sesión (criterio 36, HU-41, D-14): de cada cierre vigente con `fecha` desde `desde` (el primer día del mes en curso), los días y horas (con clase o sin ella, 038a) de sus matrículas
 * `VIGENTE` del mes en curso o del siguiente (`anio`/`mes` por número de mes: `mesEnCurso` y `mesSiguiente` son `anio * 12 + mes`) cuya ocurrencia cerrada está incluida en su mensualidad
 * (`ocurrenciaEsDeSuMensualidadSql`), con su recuperación, o `null` si no la tiene o no es suya (con `recuperacionNoLeToca`; `recuperacionEsDelAlumnoSql`: antes de sus cambios o de un cierre que ya recuperó). Por fecha y hora de la clase. Sin ids.
 */
export async function leerCierresDelAlumno(
  tx: TransaccionAcademia,
  alumnoId: string,
  rango: { desde: string; mesEnCurso: number },
): Promise<CierreDelAlumno[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeCierreDelAlumno[]>`
    SELECT to_char(z.fecha, 'YYYY-MM-DD') AS fecha, z.todo_el_dia, to_char(z.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(z.hora_fin, 'HH24:MI') AS hora_fin,
           z.motivo::text AS motivo, z.detalle, h.dia_semana::int AS dia_semana, to_char(h.hora_inicio, 'HH24:MI') AS clase_hora_inicio,
           to_char(h.hora_fin, 'HH24:MI') AS clase_hora_fin, h.nivel::text AS nivel,
           to_char(r.fecha, 'YYYY-MM-DD') AS recuperacion_fecha, to_char(r.hora_inicio, 'HH24:MI') AS recuperacion_hora_inicio,
           to_char(r.hora_fin, 'HH24:MI') AS recuperacion_hora_fin,
           (r.fecha IS NULL AND EXISTS (
              SELECT 1 FROM recuperaciones_cierre ra WHERE ra.academia_id = z.academia_id AND ra.cierre_id = z.id AND ra.clase_id = h.clase_id
           )) AS recuperacion_no_le_toca
      FROM matriculas m
      JOIN horarios_con_clase h ON h.academia_id = m.academia_id AND h.matricula_id = m.id
      JOIN cierres z
        ON z.academia_id = m.academia_id AND z.estado = 'VIGENTE'::estado_cierre AND z.fecha >= ${rango.desde}::date
       AND EXTRACT(YEAR FROM z.fecha)::int = m.anio AND EXTRACT(MONTH FROM z.fecha)::int = m.mes
       AND EXTRACT(ISODOW FROM z.fecha)::int = h.dia_semana
       AND (z.todo_el_dia OR (z.hora_inicio < h.hora_fin AND h.hora_inicio < z.hora_fin))
      -- La recuperación que no es suya no se une: el cierre se muestra igual, sin ella (038a, criterio 13 b).
      LEFT JOIN recuperaciones_cierre r
        ON r.academia_id = z.academia_id AND r.cierre_id = z.id AND r.clase_id = h.clase_id AND ${recuperacionEsDelAlumnoSql('principal')}
     WHERE m.academia_id = ${tx.academiaId}::uuid AND m.alumno_id = ${alumnoId}::uuid AND m.estado = 'VIGENTE'::estado_matricula
       AND (m.anio * 12 + m.mes) BETWEEN ${rango.mesEnCurso}::int AND ${rango.mesEnCurso + 1}::int
       AND ${ocurrenciaEsDeSuMensualidadSql('principal')}
     ORDER BY z.fecha, h.hora_inicio, h.clase_id`;
  return filas.map((fila) => ({
    fecha: fila.fecha,
    todoElDia: fila.todo_el_dia,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
    motivo: fila.motivo,
    detalle: fila.detalle,
    clase: {
      diaSemana: fila.dia_semana,
      horaInicio: fila.clase_hora_inicio,
      horaFin: fila.clase_hora_fin,
      nivel: fila.nivel,
    },
    recuperacion:
      fila.recuperacion_fecha === null || fila.recuperacion_hora_inicio === null || fila.recuperacion_hora_fin === null
        ? null
        : {
            fecha: fila.recuperacion_fecha,
            horaInicio: fila.recuperacion_hora_inicio,
            horaFin: fila.recuperacion_hora_fin,
          },
    ...(fila.recuperacion_no_le_toca ? { recuperacionNoLeToca: true as const } : {}),
  }));
}

interface FilaDeCierreDelEntrenador {
  cierre_id: string;
  fecha: string;
  todo_el_dia: boolean;
  hora_inicio: string | null;
  hora_fin: string | null;
  motivo: CierreDelEntrenador['motivo'];
  detalle: string | null;
  dia_semana: number;
  clase_hora_inicio: string;
  clase_hora_fin: string;
  nivel: CierreDelEntrenador['clases'][number]['nivel'];
  alumnos_afectados: number;
  recuperacion_fecha: string | null;
  recuperacion_hora_inicio: string | null;
  recuperacion_hora_fin: string | null;
}

/**
 * Los cierres vigentes con `fecha` desde `desde` que afectan a clases del entrenador (criterio 37, HU-41, RN-18): por el `entrenador_id` actual de la clase, cada una con su hora, nivel, el número de
 * alumnos afectados (los de `leerAlumnosAfectados`: sin nombres) y su recuperación o `null`; la clase sin alumnos afectados y sin recuperación no se lista. Por fecha, hora de inicio del cierre e id; las clases, por hora de inicio y nivel.
 */
export async function leerCierresDelEntrenador(
  tx: TransaccionAcademia,
  entrenadorId: string,
  rango: { desde: string; ahora: Date },
): Promise<CierreDelEntrenador[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeCierreDelEntrenador[]>`
    SELECT z.id::text AS cierre_id, to_char(z.fecha, 'YYYY-MM-DD') AS fecha, z.todo_el_dia, to_char(z.hora_inicio, 'HH24:MI') AS hora_inicio,
           to_char(z.hora_fin, 'HH24:MI') AS hora_fin, z.motivo::text AS motivo, z.detalle, c.dia_semana::int AS dia_semana,
           to_char(c.hora_inicio, 'HH24:MI') AS clase_hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS clase_hora_fin, c.nivel::text AS nivel,
           (SELECT count(DISTINCT m.alumno_id)::int
              FROM horarios_con_clase h
              JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
             WHERE h.academia_id = c.academia_id AND h.clase_id = c.id
               AND m.anio = EXTRACT(YEAR FROM z.fecha)::int AND m.mes = EXTRACT(MONTH FROM z.fecha)::int
               AND (m.estado = 'VIGENTE'::estado_matricula
                    OR (m.estado = 'RESERVADA'::estado_matricula AND (m.reserva_vence_en IS NULL OR m.reserva_vence_en > ${rango.ahora}::timestamptz)))
               AND ${recuperacionEsDelAlumnoSql('principal')}) AS alumnos_afectados,
           to_char(r.fecha, 'YYYY-MM-DD') AS recuperacion_fecha, to_char(r.hora_inicio, 'HH24:MI') AS recuperacion_hora_inicio,
           to_char(r.hora_fin, 'HH24:MI') AS recuperacion_hora_fin
      FROM cierres z
      JOIN clases c
        ON c.academia_id = z.academia_id AND c.activo AND c.entrenador_id = ${entrenadorId}::uuid
       AND c.dia_semana = EXTRACT(ISODOW FROM z.fecha)::int
       AND (z.todo_el_dia OR (z.hora_inicio < c.hora_fin AND c.hora_inicio < z.hora_fin))
      LEFT JOIN recuperaciones_cierre r ON r.academia_id = z.academia_id AND r.cierre_id = z.id AND r.clase_id = c.id
     WHERE z.academia_id = ${tx.academiaId}::uuid AND z.estado = 'VIGENTE'::estado_cierre AND z.fecha >= ${rango.desde}::date
     ORDER BY z.fecha, z.hora_inicio NULLS FIRST, z.id, c.hora_inicio, c.nivel, c.id`;
  const cierres = new Map<string, CierreDelEntrenador>();
  for (const fila of filas) {
    // Una clase sin alumnos afectados y sin recuperación no le dice nada al entrenador (DT-28): no se muestra.
    if (fila.alumnos_afectados === 0 && fila.recuperacion_fecha === null) continue;
    let cierre = cierres.get(fila.cierre_id);
    if (!cierre) {
      cierre = {
        fecha: fila.fecha,
        todoElDia: fila.todo_el_dia,
        horaInicio: fila.hora_inicio,
        horaFin: fila.hora_fin,
        motivo: fila.motivo,
        detalle: fila.detalle,
        clases: [],
      };
      cierres.set(fila.cierre_id, cierre);
    }
    cierre.clases.push({
      diaSemana: fila.dia_semana,
      horaInicio: fila.clase_hora_inicio,
      horaFin: fila.clase_hora_fin,
      nivel: fila.nivel,
      alumnosAfectados: fila.alumnos_afectados,
      recuperacion:
        fila.recuperacion_fecha === null ||
        fila.recuperacion_hora_inicio === null ||
        fila.recuperacion_hora_fin === null
          ? null
          : {
              fecha: fila.recuperacion_fecha,
              horaInicio: fila.recuperacion_hora_inicio,
              horaFin: fila.recuperacion_hora_fin,
            },
    });
  }
  return [...cierres.values()];
}
