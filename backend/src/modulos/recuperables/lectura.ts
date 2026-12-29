import type { ClaseRecuperable, MiClaseRecuperable, RecuperablesDelEscaneo } from '@aquagestion/contratos';
import { hoyEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { sql, vacio, type TransaccionAcademia } from '../../infraestructura/prisma';
import { disponibles, estadoVisible } from './dominio/estado';
import type { MatriculaDeOrigen } from './dominio/habilitacion';
import { haceDoceMeses, textoDeMes } from './dominio/meses';

/**
 * Las lecturas de las clases recuperables (spec 018a, criterios 5, 8, 10, 11, 12 y 13). Todas filtran por la academia de `tx` (y la RLS lo repite en la base). Las de la ficha, el panel y el escaneo no
 * bloquean ni escriben; los `bloquear…` son de las escrituras y se llaman en el orden de `index.ts`. Nunca llevan el DNI, la ficha médica ni el apoderado. Las fechas son `AAAA-MM-DD` de Lima, como
 * texto: el reloj de la base no interviene.
 */

export interface FilaDeHabilitacion {
  id: string;
  alumno_id: string;
  matricula_origen_id: string;
  anio: number;
  mes: number;
  cantidad: number;
  usadas: number;
  fecha_limite: string;
  motivo: string;
  estado: 'VIGENTE' | 'ANULADA';
  clave_idempotencia: string;
  autorizado_en: Date;
  autorizado_por_nombres: string;
  autorizado_por_apellidos: string;
  anulado_en: Date | null;
  motivo_anulacion: string | null;
  /** Las agendadas que apartan una unidad con el «ahora» de la lectura (018b); ausente si la lectura no lo pidió (el `FOR UPDATE` de una escritura que decide antes de leer «ahora»). */
  apartadas?: number;
}

/**
 * Cuántas agendadas aparta cada habilitación `h` con «ahora» (018b, definición «Agendada que aparta»): `AGENDADA`, sin asistencia, con su ventana sin terminar (su fin, en Lima, es posterior a «ahora») y su
 * ocurrencia no cerrada (ningún cierre `VIGENTE` de la academia en esa fecha se cruza con la clase). Una agendada cuyo cierre se anula vuelve a apartar.
 */
function apartadasDe(ahora: Date, excepto?: string) {
  return sql`(SELECT count(*)::int
      FROM recuperaciones_agendadas a
      JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id
     WHERE a.academia_id = h.academia_id AND a.clase_recuperable_id = h.id
       AND a.estado = 'AGENDADA'::estado_recuperacion_agendada AND a.asistencia_id IS NULL
       ${excepto === undefined ? vacio : sql`AND a.id <> ${excepto}::uuid`}
       AND ((a.fecha + c.hora_fin) AT TIME ZONE 'America/Lima') > ${ahora}::timestamptz
       AND NOT EXISTS (
             SELECT 1 FROM cierres z
              WHERE z.academia_id = a.academia_id AND z.fecha = a.fecha AND z.estado = 'VIGENTE'::estado_cierre
                AND (z.todo_el_dia OR (z.hora_inicio < c.hora_fin AND c.hora_inicio < z.hora_fin))))`;
}

const COLUMNAS_BASE = sql`h.id::text AS id, h.alumno_id::text AS alumno_id, h.matricula_origen_id::text AS matricula_origen_id, m.anio::int AS anio, m.mes::int AS mes,
  h.cantidad::int AS cantidad, h.usadas::int AS usadas, to_char(h.fecha_limite, 'YYYY-MM-DD') AS fecha_limite, h.motivo, h.estado::text AS estado,
  h.clave_idempotencia::text AS clave_idempotencia, h.autorizado_en, u.nombres AS autorizado_por_nombres, u.apellidos AS autorizado_por_apellidos,
  h.anulado_en, h.motivo_anulacion`;

/** Las columnas de una habilitación: con «ahora», también cuántas agendadas aparta (`apartadas`); sin él, solo lo guardado. */
function columnas(ahora?: Date) {
  return ahora === undefined ? COLUMNAS_BASE : sql`${COLUMNAS_BASE}, ${apartadasDe(ahora)} AS apartadas`;
}

const DESDE = sql`FROM clases_recuperables h
  JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_origen_id
  JOIN usuarios u ON u.academia_id = h.academia_id AND u.id = h.autorizado_por`;

/** La habilitación como la ve recepción (`claseRecuperableSchema`), con el estado visible y los disponibles de «hoy» de Lima. */
export function aClaseRecuperable(fila: FilaDeHabilitacion, hoy: string): ClaseRecuperable {
  const datos = {
    estado: fila.estado,
    cantidad: fila.cantidad,
    usadas: fila.usadas,
    fechaLimite: fila.fecha_limite,
  } as const;
  return {
    id: fila.id,
    mesOrigen: textoDeMes(fila.anio, fila.mes),
    cantidad: fila.cantidad,
    usadas: fila.usadas,
    disponibles: disponibles(datos, hoy, fila.apartadas ?? 0),
    fechaLimite: fila.fecha_limite,
    motivo: fila.motivo,
    estadoVisible: estadoVisible(datos, hoy),
    autorizadoEn: fila.autorizado_en.toISOString(),
    autorizadoPor: { nombres: fila.autorizado_por_nombres, apellidos: fila.autorizado_por_apellidos },
    anulacion:
      fila.estado === 'ANULADA' && fila.anulado_en !== null && fila.motivo_anulacion !== null
        ? { en: fila.anulado_en.toISOString(), motivo: fila.motivo_anulacion }
        : null,
  };
}

/** La habilitación como la ve el alumno o su apoderado (`miClaseRecuperableSchema`): sin id, sin quién autorizó y sin anulación. */
export function aMiClaseRecuperable(fila: FilaDeHabilitacion, hoy: string): MiClaseRecuperable {
  const completa = aClaseRecuperable(fila, hoy);
  return {
    mesOrigen: completa.mesOrigen,
    cantidad: completa.cantidad,
    usadas: completa.usadas,
    disponibles: completa.disponibles,
    fechaLimite: completa.fechaLimite,
    motivo: completa.motivo,
    estadoVisible: completa.estadoVisible,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// El alumno
// ---------------------------------------------------------------------------------------------------------------------------------

export interface AlumnoParaRecuperables {
  readonly id: string;
  readonly estado: 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO' | 'INACTIVO';
}

/** El alumno de la academia (no `CLIENTE`) sin bloquear, o `null` si no existe, es de otra academia, es un cliente o `id` no es un UUID. */
export async function leerAlumno(tx: TransaccionAcademia, id: string): Promise<AlumnoParaRecuperables | null> {
  if (!PATRON_UUID.test(id)) return null;
  const filas = await tx.cliente.$queryRaw<AlumnoParaRecuperables[]>`
    SELECT id::text AS id, estado::text AS estado FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id.toLowerCase()}::uuid AND estado <> 'CLIENTE'::estado_alumno`;
  return filas[0] ?? null;
}

/**
 * El alumno con `FOR UPDATE` (`alumnos` en el orden de bloqueos): serializa a quienes habilitan, anulan, agendan y a la tarea del cierre de mes sobre el mismo alumno. `null` como `leerAlumno`.
 */
export async function bloquearAlumno(tx: TransaccionAcademia, id: string): Promise<AlumnoParaRecuperables | null> {
  if (!PATRON_UUID.test(id)) return null;
  const filas = await tx.cliente.$queryRaw<AlumnoParaRecuperables[]>`
    SELECT id::text AS id, estado::text AS estado FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id.toLowerCase()}::uuid AND estado <> 'CLIENTE'::estado_alumno
       FOR UPDATE`;
  return filas[0] ?? null;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// La matrícula de origen
// ---------------------------------------------------------------------------------------------------------------------------------

interface FilaDeMatriculaDeOrigen {
  id: string;
  estado: 'VIGENTE' | 'FINALIZADA';
  clases_totales: number;
  clases_usadas: number;
}

function aMatriculaDeOrigen(fila: FilaDeMatriculaDeOrigen): MatriculaDeOrigen {
  return {
    id: fila.id,
    estado: fila.estado,
    clasesTotales: fila.clases_totales,
    clasesUsadas: fila.clases_usadas,
  };
}

/**
 * La matrícula del alumno del mes `anio`-`mes` (la de M−1), `VIGENTE` o `FINALIZADA` (una `CANCELADA` o `RESERVADA` no cuenta), con `FOR SHARE` si `bloquear`: así la tarea del cierre de mes, que la toma con
 * `FOR UPDATE`, espera a quien decide sobre ella. Si hubiera más de una, la `FINALIZADA` más reciente.
 */
export async function leerMatriculaDeOrigen(
  tx: TransaccionAcademia,
  alumnoId: string,
  mes: { anio: number; mes: number },
  bloquear: boolean,
): Promise<MatriculaDeOrigen | null> {
  const filas = await tx.cliente.$queryRaw<FilaDeMatriculaDeOrigen[]>(
    sql`SELECT id::text AS id, estado::text AS estado, clases_totales::int AS clases_totales, clases_usadas::int AS clases_usadas
          FROM matriculas
         WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid AND anio = ${mes.anio}::int AND mes = ${mes.mes}::int
           AND estado IN ('VIGENTE'::estado_matricula, 'FINALIZADA'::estado_matricula)
         ORDER BY (estado = 'FINALIZADA'::estado_matricula) DESC, creado_en DESC, id
         LIMIT 1
         ${bloquear ? sql`FOR SHARE` : vacio}`,
  );
  const fila = filas[0];
  return fila ? aMatriculaDeOrigen(fila) : null;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Habilitaciones
// ---------------------------------------------------------------------------------------------------------------------------------

/** El alumno de una habilitación de la academia, sin bloquear (DT-19: el orden `alumnos` → `clases_recuperables`), o `null` si no existe, es de otra academia o `id` no es un UUID. */
export async function leerAlumnoDeLaHabilitacion(tx: TransaccionAcademia, id: string): Promise<string | null> {
  if (!PATRON_UUID.test(id)) return null;
  const filas = await tx.cliente.$queryRaw<{ alumno_id: string }[]>`
    SELECT alumno_id::text AS alumno_id FROM clases_recuperables WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id.toLowerCase()}::uuid`;
  return filas[0]?.alumno_id ?? null;
}

/** Una habilitación de la academia por su id, o `null` si no existe, es de otra academia o `id` no es un UUID. Sin bloquear. Con `ahora`, trae también las agendadas que apartan. */
export async function leerHabilitacion(
  tx: TransaccionAcademia,
  id: string,
  ahora?: Date,
): Promise<FilaDeHabilitacion | null> {
  if (!PATRON_UUID.test(id)) return null;
  const filas = await tx.cliente.$queryRaw<FilaDeHabilitacion[]>(
    sql`SELECT ${columnas(ahora)} ${DESDE} WHERE h.academia_id = ${tx.academiaId}::uuid AND h.id = ${id.toLowerCase()}::uuid`,
  );
  return filas[0] ?? null;
}

/** La habilitación con `FOR UPDATE` (solo su fila: `OF h`), con el alumno ya bloqueado. No trae `apartadas`: «ahora» se lee después de bloquear. */
export async function bloquearHabilitacion(tx: TransaccionAcademia, id: string): Promise<FilaDeHabilitacion | null> {
  if (!PATRON_UUID.test(id)) return null;
  const filas = await tx.cliente.$queryRaw<FilaDeHabilitacion[]>(
    sql`SELECT ${columnas()} ${DESDE} WHERE h.academia_id = ${tx.academiaId}::uuid AND h.id = ${id.toLowerCase()}::uuid FOR UPDATE OF h`,
  );
  return filas[0] ?? null;
}

/** La habilitación con esa clave de idempotencia (en la academia de `tx`), o `null`. Con `ahora`, trae también las agendadas que apartan. */
export async function leerHabilitacionPorClave(
  tx: TransaccionAcademia,
  clave: string,
  ahora?: Date,
): Promise<FilaDeHabilitacion | null> {
  const filas = await tx.cliente.$queryRaw<FilaDeHabilitacion[]>(
    sql`SELECT ${columnas(ahora)} ${DESDE} WHERE h.academia_id = ${tx.academiaId}::uuid AND h.clave_idempotencia = ${clave.toLowerCase()}::uuid`,
  );
  return filas[0] ?? null;
}

/** La habilitación `VIGENTE` de una matrícula de origen, o `null` (como mucho una: `clases_recuperables_una_por_matricula_key`). */
export async function leerHabilitacionVigenteDeLaMatricula(
  tx: TransaccionAcademia,
  matriculaId: string,
  ahora?: Date,
): Promise<FilaDeHabilitacion | null> {
  const filas = await tx.cliente.$queryRaw<FilaDeHabilitacion[]>(
    sql`SELECT ${columnas(ahora)} ${DESDE}
         WHERE h.academia_id = ${tx.academiaId}::uuid AND h.matricula_origen_id = ${matriculaId}::uuid AND h.estado = 'VIGENTE'::estado_clase_recuperable`,
  );
  return filas[0] ?? null;
}

/**
 * Las habilitaciones de un alumno de los últimos 12 meses por `autorizado_en` (fecha de Lima de `ahora`), de la más nueva a la más vieja (criterio 11, DT-23), con las agendadas que apartan con `ahora`.
 */
export async function leerHabilitacionesDelAlumno(
  tx: TransaccionAcademia,
  alumnoId: string,
  ahora: Date,
): Promise<FilaDeHabilitacion[]> {
  return tx.cliente.$queryRaw<FilaDeHabilitacion[]>(
    sql`SELECT ${columnas(ahora)} ${DESDE}
         WHERE h.academia_id = ${tx.academiaId}::uuid AND h.alumno_id = ${alumnoId}::uuid
           AND (h.autorizado_en AT TIME ZONE 'America/Lima')::date >= ${haceDoceMeses(hoyEnLima(ahora))}::date
         ORDER BY h.autorizado_en DESC, h.id DESC`,
  );
}

/** Una habilitación del reporte R13 (spec 034b): la fila de siempre y los nombres del alumno. */
export interface HabilitacionDelRango extends FilaDeHabilitacion {
  alumno_nombres: string;
  alumno_apellidos: string;
}

/**
 * Las habilitaciones con `autorizado_en` en el rango `[desde, hasta]` de fechas de Lima (incluidas), de los dos estados (también las anuladas), por instante de autorización e id: como mucho `limite`
 * (quien llama pide una más que su tope para saber si se pasó). Es la lectura del reporte R13 de la 034b (criterios 27 y 28): sin bloquear, sin DNI, ficha médica ni apoderado.
 */
export async function leerHabilitacionesDelRango(
  tx: TransaccionAcademia,
  rango: { desde: string; hasta: string },
  limite: number,
): Promise<HabilitacionDelRango[]> {
  return tx.cliente.$queryRaw<HabilitacionDelRango[]>(
    sql`SELECT ${COLUMNAS_BASE}, al.nombres AS alumno_nombres, al.apellidos AS alumno_apellidos
          ${DESDE}
          JOIN alumnos al ON al.academia_id = h.academia_id AND al.id = h.alumno_id
         WHERE h.academia_id = ${tx.academiaId}::uuid
           AND (h.autorizado_en AT TIME ZONE 'America/Lima')::date BETWEEN ${rango.desde}::date AND ${rango.hasta}::date
         ORDER BY h.autorizado_en, h.id
         LIMIT ${limite}::int`,
  );
}

/** Cuántas agendadas aparta la habilitación con «ahora» (018b, criterio 8 y 25): las que no se cancelaron ni se asistieron, con su ventana sin terminar y su ocurrencia sin cerrar; sin contar la agendada `excepto`, si se da. */
export async function contarApartadas(
  tx: TransaccionAcademia,
  habilitacionId: string,
  ahora: Date,
  excepto?: string,
): Promise<number> {
  const filas = await tx.cliente.$queryRaw<{ apartadas: number }[]>(
    sql`SELECT ${apartadasDe(ahora, excepto)} AS apartadas FROM clases_recuperables h WHERE h.academia_id = ${tx.academiaId}::uuid AND h.id = ${habilitacionId}::uuid`,
  );
  return filas[0]?.apartadas ?? 0;
}

/**
 * Las habilitaciones del panel del alumno (criterio 13): las `VIGENTE` guardadas (visibles `VIGENTE`, `AGOTADA` o `VENCIDA`) cuya fecha límite es de los últimos 60 días o posterior, por fecha límite y, en
 * empate, por mes de origen.
 */
export async function leerHabilitacionesDelPanel(
  tx: TransaccionAcademia,
  alumnoId: string,
  ahora: Date,
): Promise<FilaDeHabilitacion[]> {
  return tx.cliente.$queryRaw<FilaDeHabilitacion[]>(
    sql`SELECT ${columnas(ahora)} ${DESDE}
         WHERE h.academia_id = ${tx.academiaId}::uuid AND h.alumno_id = ${alumnoId}::uuid AND h.estado = 'VIGENTE'::estado_clase_recuperable
           AND h.fecha_limite >= (${hoyEnLima(ahora)}::date - 60)
         ORDER BY h.fecha_limite, m.anio, m.mes, h.id`,
  );
}

/**
 * Lo que el escaneo muestra (criterio 12): la suma de los disponibles de las habilitaciones `VIGENTE` con fecha límite desde hoy (de Lima, con `ahora`) y la fecha límite más próxima entre las que tienen
 * disponibles; `null` si no hay ninguna. Los disponibles restan las agendadas que apartan con `ahora` (018b). Una sola consulta, sin bloqueos.
 */
export async function resumenParaElEscaneo(
  tx: TransaccionAcademia,
  alumnoId: string,
  ahora: Date,
): Promise<RecuperablesDelEscaneo | null> {
  const hoy = hoyEnLima(ahora);
  const filas = await tx.cliente.$queryRaw<{ disponibles: number; vence_el: string | null }[]>(
    sql`SELECT COALESCE(SUM(GREATEST(0, d.libres)), 0)::int AS disponibles, to_char(MIN(d.fecha_limite), 'YYYY-MM-DD') AS vence_el
          FROM (SELECT h.fecha_limite, h.cantidad - h.usadas - ${apartadasDe(ahora)} AS libres
                  FROM clases_recuperables h
                 WHERE h.academia_id = ${tx.academiaId}::uuid AND h.alumno_id = ${alumnoId}::uuid AND h.estado = 'VIGENTE'::estado_clase_recuperable
                   AND h.fecha_limite >= ${hoy}::date AND h.usadas < h.cantidad) d
         WHERE d.libres > 0`,
  );
  const fila = filas[0];
  if (!fila || fila.disponibles <= 0 || fila.vence_el === null) return null;
  return { disponibles: fila.disponibles, vencenEl: fila.vence_el };
}
