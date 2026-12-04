import type { Cierre, CierreDeLaLista, ClaseAfectada, ClaseParticularAfectada } from '@aquagestion/contratos';
import { sql, type TransaccionAcademia } from '../../infraestructura/prisma';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import type { FranjaDeCierre } from './dominio/franja';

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
 * el número de clases que afecta (0 si está anulado): las clases `activo` de la academia con el día de la semana de su fecha cuya hora cae en el cierre.
 */
export async function leerCierresDelRango(
  tx: TransaccionAcademia,
  rango: { desde: string; hasta: string },
  tope: number,
): Promise<{ cierres: CierreDeLaLista[]; hayMas: boolean }> {
  const filas = await tx.cliente.$queryRaw<(FilaDelCierre & { clases_afectadas: number })[]>`
    SELECT z.id::text AS id, to_char(z.fecha, 'YYYY-MM-DD') AS fecha, z.todo_el_dia, to_char(z.hora_inicio, 'HH24:MI') AS hora_inicio,
           to_char(z.hora_fin, 'HH24:MI') AS hora_fin, z.motivo::text AS motivo, z.detalle, z.estado::text AS estado, z.registrado_en, z.anulado_en,
           z.motivo_anulacion,
           (SELECT count(*)::int FROM clases c
             WHERE z.estado = 'VIGENTE'::estado_cierre AND c.academia_id = z.academia_id AND c.activo
               AND c.dia_semana = EXTRACT(ISODOW FROM z.fecha)::int
               AND (z.todo_el_dia OR (z.hora_inicio < c.hora_fin AND c.hora_inicio < z.hora_fin))) AS clases_afectadas
      FROM cierres z
     WHERE z.academia_id = ${tx.academiaId}::uuid AND z.fecha BETWEEN ${rango.desde}::date AND ${rango.hasta}::date
     ORDER BY z.fecha, z.hora_inicio NULLS FIRST, z.id
     LIMIT ${tope + 1}`;
  return {
    cierres: filas.slice(0, tope).map((fila) => ({ ...aCierre(fila), clasesAfectadas: fila.clases_afectadas })),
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
}

interface FilaDeAlumnoAfectado {
  clase_id: string;
  id: string;
  nombres: string;
  apellidos: string;
  pago_pendiente: boolean;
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

/**
 * Las clases afectadas por un cierre vigente, con sus alumnos afectados (criterio 12, DT-3): las clases `activo` con el día de la semana de la fecha del cierre cuya ocurrencia cae en él, por hora de
 * inicio y nivel; y, de cada una, los alumnos con la clase en su matrícula del mes de la fecha `VIGENTE`, o `RESERVADA` que ocupa cupo (con el pago pendiente), si la ocurrencia está incluida en su mensualidad
 * (posterior a la creación de la matrícula y a la entrada de la clase), por apellidos, nombres e id. Se calcula al leer, con `ahora` para decidir qué reserva sigue ocupando cupo.
 */
export async function leerClasesAfectadas(
  tx: TransaccionAcademia,
  cierre: Cierre,
  ahora: Date,
): Promise<ClaseAfectada[]> {
  const clases = await tx.cliente.$queryRaw<FilaDeClaseAfectada[]>`
    SELECT c.id::text AS id, c.nivel::text AS nivel, c.dia_semana::int AS dia_semana, to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio,
           to_char(c.hora_fin, 'HH24:MI') AS hora_fin, u.nombres AS entrenador_nombres, u.apellidos AS entrenador_apellidos
      FROM clases c
      JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
     WHERE c.academia_id = ${tx.academiaId}::uuid AND c.activo AND c.dia_semana = EXTRACT(ISODOW FROM ${cierre.fecha}::date)::int
       AND (${cierre.todoElDia}::boolean
            OR (${cierre.horaInicio}::time < c.hora_fin AND c.hora_inicio < ${cierre.horaFin}::time))
     ORDER BY c.hora_inicio, c.nivel, c.id`;
  if (clases.length === 0) return [];
  // `orden_id` no se lee: está para que `SELECT DISTINCT … ORDER BY a.id` sea válido en PostgreSQL.
  const alumnos = await tx.cliente.$queryRaw<FilaDeAlumnoAfectado[]>`
    SELECT DISTINCT mc.clase_id::text AS clase_id, a.id::text AS id, a.nombres, a.apellidos, (m.estado = 'RESERVADA'::estado_matricula) AS pago_pendiente,
           a.id AS orden_id
      FROM matricula_clases mc
      JOIN matriculas m ON m.academia_id = mc.academia_id AND m.id = mc.matricula_id
      JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
      JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id
     WHERE mc.academia_id = ${tx.academiaId}::uuid AND mc.clase_id = ANY(${clases.map((clase) => clase.id)}::uuid[])
       AND m.anio = EXTRACT(YEAR FROM ${cierre.fecha}::date)::int AND m.mes = EXTRACT(MONTH FROM ${cierre.fecha}::date)::int
       AND (m.estado = 'VIGENTE'::estado_matricula
            OR (m.estado = 'RESERVADA'::estado_matricula AND (m.reserva_vence_en IS NULL OR m.reserva_vence_en > ${ahora}::timestamptz)))
       AND ((${cierre.fecha}::date + c.hora_inicio) AT TIME ZONE 'America/Lima') > m.creado_en
       AND (mc.agregada_en IS NULL OR ((${cierre.fecha}::date + c.hora_inicio) AT TIME ZONE 'America/Lima') > mc.agregada_en)
     ORDER BY a.apellidos, a.nombres, a.id`;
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
