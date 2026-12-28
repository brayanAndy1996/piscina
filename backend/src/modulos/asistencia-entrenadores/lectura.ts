import type { NivelNatacion, TipoAsistenciaEntrenador } from '@aquagestion/contratos';
import { fechaDeBase } from '../../comun/fechas';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { instanteEnLima } from '../asistencia/dominio/ventana';
import { leerCierresVigentesDelRango } from '../cierres/lectura';
import { ocurrenciaCerrada } from '../cierres/dominio/afectacion';
import type { FranjaDeCierre } from '../cierres/dominio/franja';
import {
  armarSesiones,
  type AsistenciaGuardada,
  type CambiosDelTitular,
  type ClaseBase,
  type FaltaGuardada,
  type RecuperacionBase,
} from './dominio/sesiones';
import {
  claveDeSesion,
  horaDeLosMinutos,
  minutosDeLaHora,
  type ParticularDelDia,
  type SesionDeEntrenador,
} from './dominio/tipos';

/**
 * Las lecturas de la asistencia de los entrenadores (spec 035a). Todas filtran por la academia de `tx` (y la RLS lo repite en la base).
 *
 * Cada consulta es una tabla sola o una unión con la lista ya acotada (`MATERIALIZED` y `= ANY (ARRAY(…))`), y el cruce se hace en memoria: con una academia que las estadísticas de PostgreSQL todavía no conocen, una
 * consulta que cruce tablas de toda la academia puede tardar decenas de segundos.
 */

export interface DatosDelRango {
  readonly clases: readonly ClaseBase[];
  readonly cierres: readonly FranjaDeCierre[];
  readonly sesiones: SesionDeEntrenador[];
  readonly particulares: ParticularDelDia[];
  readonly entrenadores: Map<string, EntrenadorLeido>;
  /** Cuándo se desactivó o reactivó cada entrenador desde el primer día del rango (criterio 18, f y g). */
  readonly titulares: ReadonlyMap<string, CambiosDelTitular>;
}

export interface EntrenadorLeido {
  readonly id: string;
  readonly nombres: string;
  readonly apellidos: string;
  readonly activo: boolean;
  readonly creadoEn: Date;
}

export interface AsistenciaLeida extends AsistenciaGuardada {
  readonly claveIdempotencia: string | null;
}

interface FilaDeClase {
  id: string;
  nivel: NivelNatacion;
  dia_semana: number;
  hora_inicio: string;
  hora_fin: string;
  entrenador_id: string;
  activo: boolean;
  vigencia_inicio: string | null;
  vigencia_fin: string | null;
  creado_en: Date;
  actualizado_en: Date;
}

interface FilaDeAsistencia {
  id: string;
  entrenador_id: string;
  clase_id: string;
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  tipo: TipoAsistenciaEntrenador;
  llegada_en: Date;
  estado_llegada: 'PUNTUAL' | 'TARDE' | null;
  metodo: 'QR' | 'MANUAL';
  motivo: string | null;
  registrado_por: string;
  clave_idempotencia: string | null;
  continua_de: string | null;
  anulada: boolean;
}

function aAsistencia(fila: FilaDeAsistencia): AsistenciaLeida {
  return {
    id: fila.id,
    entrenadorId: fila.entrenador_id,
    claseId: fila.clase_id,
    fecha: fila.fecha,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
    tipo: fila.tipo,
    llegadaEn: fechaDeBase(fila.llegada_en),
    estadoLlegada: fila.estado_llegada,
    metodo: fila.metodo,
    motivo: fila.motivo,
    registradoPor: fila.registrado_por,
    claveIdempotencia: fila.clave_idempotencia,
    continuaDe: fila.continua_de,
    anulada: fila.anulada,
  };
}

export async function leerClases(tx: TransaccionAcademia): Promise<ClaseBase[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeClase[]>`
    SELECT id::text AS id, nivel::text AS nivel, dia_semana::int AS dia_semana, to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_fin, 'HH24:MI') AS hora_fin,
           entrenador_id::text AS entrenador_id, activo, to_char(vigencia_inicio, 'YYYY-MM-DD') AS vigencia_inicio, to_char(vigencia_fin, 'YYYY-MM-DD') AS vigencia_fin, creado_en, actualizado_en
      FROM clases
     WHERE academia_id = ${tx.academiaId}::uuid`;
  return filas.map((fila) => ({
    id: fila.id,
    nivel: fila.nivel,
    diaSemana: fila.dia_semana,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
    entrenadorId: fila.entrenador_id,
    activo: fila.activo,
    vigenciaInicio: fila.vigencia_inicio,
    vigenciaFin: fila.vigencia_fin,
    creadoEn: fechaDeBase(fila.creado_en),
    cambiadaEn: fechaDeBase(fila.actualizado_en),
  }));
}

/** Las recuperaciones de cierre vigentes (su cierre está `VIGENTE`) del rango. */
async function leerRecuperaciones(tx: TransaccionAcademia, desde: string, hasta: string): Promise<RecuperacionBase[]> {
  const filas = await tx.cliente.$queryRaw<
    { clase_id: string; fecha: string; hora_inicio: string; hora_fin: string }[]
  >`
    SELECT clase_id::text AS clase_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_fin, 'HH24:MI') AS hora_fin
      FROM recuperaciones_cierre
     WHERE academia_id = ${tx.academiaId}::uuid AND vigente AND fecha BETWEEN ${desde}::date AND ${hasta}::date`;
  return filas.map((fila) => ({
    claseId: fila.clase_id,
    fecha: fila.fecha,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
  }));
}

/** Todas las asistencias del rango, también las anuladas. */
export async function leerAsistenciasDelRango(
  tx: TransaccionAcademia,
  desde: string,
  hasta: string,
): Promise<AsistenciaLeida[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeAsistencia[]>`
    SELECT id::text AS id, entrenador_id::text AS entrenador_id, clase_id::text AS clase_id, to_char(fecha, 'YYYY-MM-DD') AS fecha,
           to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_fin, 'HH24:MI') AS hora_fin, tipo::text AS tipo, llegada_en, estado_llegada::text AS estado_llegada,
           metodo::text AS metodo, motivo, registrado_por::text AS registrado_por, clave_idempotencia::text AS clave_idempotencia, continua_de::text AS continua_de,
           (anulada_en IS NOT NULL) AS anulada
      FROM asistencias_entrenador
     WHERE academia_id = ${tx.academiaId}::uuid AND fecha BETWEEN ${desde}::date AND ${hasta}::date
     ORDER BY registrado_en, id`;
  return filas.map(aAsistencia);
}

/**
 * Un piso de cuántos registros tiene el periodo, sin traer las filas y contando como mucho `hasta`: las asistencias válidas de una fecha anterior a `antesDe` y sin ningún cierre (`salvo`) son todas un registro
 * (`dominio/registros.ts`). No cuenta las faltas, ni lo de `antesDe`, ni los días con cierre.
 */
export async function contarRegistrosSeguros(
  tx: TransaccionAcademia,
  filtro: {
    readonly desde: string;
    readonly hasta: string;
    readonly antesDe: string;
    readonly salvo: readonly string[];
    readonly entrenadorId?: string | undefined;
  },
  hasta: number,
): Promise<number> {
  const entrenadorId = filtro.entrenadorId ?? null;
  const filas = await tx.cliente.$queryRaw<{ cuantos: number }[]>`
    SELECT count(*)::int AS cuantos
      FROM (SELECT 1
              FROM asistencias_entrenador
             WHERE academia_id = ${tx.academiaId}::uuid AND fecha BETWEEN ${filtro.desde}::date AND ${filtro.hasta}::date AND fecha < ${filtro.antesDe}::date
               AND fecha <> ALL(${[...filtro.salvo]}::date[]) AND anulada_en IS NULL
               AND (${entrenadorId}::uuid IS NULL OR entrenador_id = ${entrenadorId}::uuid)
             LIMIT ${hasta}) AS primeras`;
  return filas[0]?.cuantos ?? 0;
}

export async function leerFaltas(tx: TransaccionAcademia, desde: string, hasta: string): Promise<FaltaGuardada[]> {
  const filas = await tx.cliente.$queryRaw<
    { entrenador_id: string; clase_id: string; fecha: string; hora_inicio: string; hora_fin: string }[]
  >`
    SELECT entrenador_id::text AS entrenador_id, clase_id::text AS clase_id, to_char(fecha, 'YYYY-MM-DD') AS fecha,
           to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_fin, 'HH24:MI') AS hora_fin
      FROM faltas_entrenador
     WHERE academia_id = ${tx.academiaId}::uuid AND fecha BETWEEN ${desde}::date AND ${hasta}::date`;
  return filas.map((fila) => ({
    entrenadorId: fila.entrenador_id,
    claseId: fila.clase_id,
    fecha: fila.fecha,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
  }));
}

/** Las particulares no canceladas del rango, sin las que caen en un cierre (un cierre corta el bloque). */
async function leerParticulares(
  tx: TransaccionAcademia,
  desde: string,
  hasta: string,
  cierres: readonly FranjaDeCierre[],
): Promise<ParticularDelDia[]> {
  const filas = await tx.cliente.$queryRaw<
    { entrenador_id: string; fecha: string; hora_inicio: string; duracion_minutos: number }[]
  >`
    SELECT entrenador_id::text AS entrenador_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, to_char(hora_inicio, 'HH24:MI') AS hora_inicio, duracion_minutos::int AS duracion_minutos
      FROM clases_particulares
     WHERE academia_id = ${tx.academiaId}::uuid AND fecha BETWEEN ${desde}::date AND ${hasta}::date AND estado <> 'CANCELADA'::estado_clase_particular`;
  return filas
    .map((fila) => ({
      entrenadorId: fila.entrenador_id,
      fecha: fila.fecha,
      horaInicio: fila.hora_inicio,
      duracionMinutos: fila.duracion_minutos,
    }))
    .filter(
      (particular) =>
        !ocurrenciaCerrada(
          particular.fecha,
          particular.horaInicio,
          horaDeLosMinutos(Math.min(minutosDeLaHora(particular.horaInicio) + particular.duracionMinutos, 24 * 60 - 1)),
          cierres,
        ),
    );
}

/** Los días de `desde` a `hasta`, los dos incluidos (aritmética de calendario en UTC: no depende de la zona del proceso). */
function diasDe(desde: string, hasta: string): string[] {
  const dias: string[] = [];
  const fin = Date.parse(`${hasta}T00:00:00Z`);
  for (let instante = Date.parse(`${desde}T00:00:00Z`); instante <= fin; instante += 24 * 60 * 60 * 1000) {
    dias.push(new Date(instante).toISOString().slice(0, 10));
  }
  return dias;
}

/**
 * La última baja y la última reactivación de cada cuenta desde `desde` (las de antes no cambian nada: son anteriores a todas las sesiones que se leen). Salen de la auditoría, que se escribe en la misma transacción
 * que el cambio de estado, con el mismo reloj, y no se modifica: `usuarios.actualizado_en` no sirve (lo mueve también cada ingreso) y no hace falta una columna nueva (DT-25).
 */
async function leerCambiosDeEstado(
  tx: TransaccionAcademia,
  desde: string,
): Promise<Map<string, { bajaEn: Date | null; reactivadoEn: Date | null }>> {
  const filas = await tx.cliente.$queryRaw<{ id: string; accion: string; en: Date }[]>`
    SELECT entidad_id::text AS id, accion, max(fecha_hora) AS en
      FROM auditoria
     WHERE academia_id = ${tx.academiaId}::uuid AND fecha_hora >= ${instanteEnLima(desde, '00:00')}::timestamptz
       AND accion IN ('USUARIO_DESACTIVADO', 'USUARIO_REACTIVADO') AND entidad = 'usuario' AND entidad_id IS NOT NULL
     GROUP BY entidad_id, accion`;
  const cambios = new Map<string, { bajaEn: Date | null; reactivadoEn: Date | null }>();
  for (const fila of filas) {
    const propios = cambios.get(fila.id) ?? { bajaEn: null, reactivadoEn: null };
    if (fila.accion === 'USUARIO_DESACTIVADO') propios.bajaEn = fechaDeBase(fila.en);
    else propios.reactivadoEn = fechaDeBase(fila.en);
    cambios.set(fila.id, propios);
  }
  return cambios;
}

/** Las sesiones de todos los entrenadores en un rango corto de fechas, con lo que hace falta para sus bloques (`dominio/sesiones.ts`). */
export async function leerSesionesDeEntrenadores(
  tx: TransaccionAcademia,
  rango: { desde: string; hasta: string },
): Promise<DatosDelRango> {
  const { desde, hasta } = rango;
  const clases = await leerClases(tx);
  const cierres = await leerCierresVigentesDelRango(tx, desde, hasta);
  const recuperaciones = await leerRecuperaciones(tx, desde, hasta);
  const asistencias = await leerAsistenciasDelRango(tx, desde, hasta);
  const faltas = await leerFaltas(tx, desde, hasta);
  const particulares = await leerParticulares(tx, desde, hasta, cierres);
  // Primero las cuentas y después sus cambios: si una se reactiva entre las dos lecturas, o sigue inactiva aquí o ya se ve cuándo se reactivó.
  const entrenadores = await leerEntrenadores(tx);
  const cambios = await leerCambiosDeEstado(tx, desde);
  const titulares = new Map<string, CambiosDelTitular>(
    [...entrenadores.values()].map(({ id, activo }) => [
      id,
      { activo, bajaEn: null, reactivadoEn: null, ...cambios.get(id) },
    ]),
  );
  const sesiones = armarSesiones({
    fechas: diasDe(desde, hasta),
    clases,
    recuperaciones,
    cierres,
    asistencias,
    faltas,
    titulares,
  });
  return { clases, cierres, sesiones, particulares, entrenadores, titulares };
}

/**
 * Las llaves de las sesiones con alumnos (P-4): ese día la clase tiene al menos un alumno con la mensualidad `VIGENTE` o `FINALIZADA` que cubre la fecha, una clase extra o recuperación agendada, o alguna asistencia de
 * alumno. Son los que había al empezar (criterio 18, e): no cuenta la mensualidad cuyo pago se confirmó después del inicio de la sesión, ni la hora que se le agregó después con un cambio de horario, ni la fila que
 * pasó a ese nivel después; sin pago confirmado en la base, cuenta.
 */
export async function leerConAlumnos(
  tx: TransaccionAcademia,
  sesiones: readonly SesionDeEntrenador[],
  clases: readonly ClaseBase[],
): Promise<Set<string>> {
  const conAlumnos = new Set<string>();
  if (sesiones.length === 0) return conAlumnos;
  const fechas = sesiones.map((sesion) => sesion.fecha).sort();
  const desde = fechas[0] as string;
  const hasta = fechas.at(-1) as string;
  const inicioDe = (sesion: SesionDeEntrenador): Date => instanteEnLima(sesion.fecha, sesion.horaInicio);
  const primerInicio = new Date(Math.min(...sesiones.map((sesion) => inicioDe(sesion).getTime())));
  // Solo importan los pagos confirmados después de que empezó la primera sesión: casi siempre, pocos o ninguno. Una tabla sola, sin cruces.
  const tardios = await tx.cliente.$queryRaw<{ cobro_id: string; verificado_en: Date }[]>`
    SELECT cobro_id::text AS cobro_id, verificado_en
      FROM pagos
     WHERE academia_id = ${tx.academiaId}::uuid AND estado = 'CONFIRMADO'::estado_pago AND verificado_en > ${primerInicio}::timestamptz AND cobro_id IS NOT NULL`;
  const confirmadoEn = new Map(tardios.map((pago) => [pago.cobro_id, fechaDeBase(pago.verificado_en)]));
  const horarios = await tx.cliente.$queryRaw<
    {
      dia_semana: number;
      hora_inicio: string;
      nivel: string;
      fecha_inicio: string;
      fecha_fin: string;
      cobro_tardio: string | null;
      agregada_tarde: Date | null;
      nivel_tarde: Date | null;
    }[]
  >`
    WITH mat AS MATERIALIZED (
      SELECT id, fecha_inicio, fecha_fin, cobro_id FROM matriculas
       WHERE academia_id = ${tx.academiaId}::uuid AND estado IN ('VIGENTE'::estado_matricula, 'FINALIZADA'::estado_matricula)
         AND fecha_inicio <= ${hasta}::date AND fecha_fin >= ${desde}::date
    )
    SELECT DISTINCT h.dia_semana::int AS dia_semana, to_char(h.hora_inicio, 'HH24:MI') AS hora_inicio, h.nivel::text AS nivel,
           to_char(mat.fecha_inicio, 'YYYY-MM-DD') AS fecha_inicio, to_char(mat.fecha_fin, 'YYYY-MM-DD') AS fecha_fin,
           CASE WHEN mat.cobro_id = ANY(${[...confirmadoEn.keys()]}::uuid[]) THEN mat.cobro_id::text END AS cobro_tardio,
           CASE WHEN h.agregada_en >= ${primerInicio}::timestamptz THEN h.agregada_en END AS agregada_tarde,
           CASE WHEN h.nivel_desde >= ${primerInicio}::timestamptz THEN h.nivel_desde END AS nivel_tarde
      FROM matricula_horarios h
      JOIN mat ON mat.id = h.matricula_id
     WHERE h.academia_id = ${tx.academiaId}::uuid AND h.matricula_id = ANY (ARRAY(SELECT m.id FROM mat m))`;
  const porHorario = new Map<
    string,
    { inicio: string; fin: string; confirmada: Date | null; agregada: Date | null; conEseNivel: Date | null }[]
  >();
  for (const fila of horarios) {
    const llave = `${fila.dia_semana}|${fila.hora_inicio}|${fila.nivel}`;
    const periodos = porHorario.get(llave) ?? [];
    periodos.push({
      inicio: fila.fecha_inicio,
      fin: fila.fecha_fin,
      confirmada: (fila.cobro_tardio === null ? undefined : confirmadoEn.get(fila.cobro_tardio)) ?? null,
      agregada: fila.agregada_tarde === null ? null : fechaDeBase(fila.agregada_tarde),
      conEseNivel: fila.nivel_tarde === null ? null : fechaDeBase(fila.nivel_tarde),
    });
    porHorario.set(llave, periodos);
  }
  const conOtros = await tx.cliente.$queryRaw<{ clase_id: string; fecha: string }[]>`
    SELECT clase_id::text AS clase_id, to_char(fecha, 'YYYY-MM-DD') AS fecha
      FROM recuperaciones_agendadas
     WHERE academia_id = ${tx.academiaId}::uuid AND estado = 'AGENDADA'::estado_recuperacion_agendada AND fecha BETWEEN ${desde}::date AND ${hasta}::date
    UNION
    SELECT clase_id::text AS clase_id, to_char(fecha, 'YYYY-MM-DD') AS fecha
      FROM asistencias
     WHERE academia_id = ${tx.academiaId}::uuid AND fecha BETWEEN ${desde}::date AND ${hasta}::date AND clase_id IS NOT NULL`;
  const directas = new Set(conOtros.map((fila) => claveDeSesion(fila.clase_id, fila.fecha)));
  const porId = new Map(clases.map((clase) => [clase.id, clase]));
  for (const sesion of sesiones) {
    const clave = claveDeSesion(sesion.claseId, sesion.fecha);
    const clase = porId.get(sesion.claseId);
    const deSuHorario =
      clase !== undefined &&
      (porHorario.get(`${clase.diaSemana}|${clase.horaInicio}|${clase.nivel}`) ?? []).some(
        (periodo) =>
          periodo.inicio <= sesion.fecha &&
          periodo.fin >= sesion.fecha &&
          (periodo.confirmada === null || periodo.confirmada <= inicioDe(sesion)) &&
          (periodo.agregada === null || periodo.agregada < inicioDe(sesion)) &&
          (periodo.conEseNivel === null || periodo.conEseNivel < inicioDe(sesion)),
      );
    if (deSuHorario || directas.has(clave)) conAlumnos.add(clave);
  }
  return conAlumnos;
}

/** Los entrenadores de la academia (activos e inactivos), por id. */
export async function leerEntrenadores(tx: TransaccionAcademia): Promise<Map<string, EntrenadorLeido>> {
  const filas = await tx.cliente.$queryRaw<
    { id: string; nombres: string; apellidos: string; activo: boolean; creado_en: Date }[]
  >`
    SELECT id::text AS id, nombres, apellidos, (estado = 'ACTIVO'::estado_usuario) AS activo, creado_en
      FROM usuarios
     WHERE academia_id = ${tx.academiaId}::uuid AND rol = 'ENTRENADOR'::rol_usuario`;
  return new Map(
    filas.map((fila) => [
      fila.id,
      {
        id: fila.id,
        nombres: fila.nombres,
        apellidos: fila.apellidos,
        activo: fila.activo,
        creadoEn: fechaDeBase(fila.creado_en),
      },
    ]),
  );
}

/** La asistencia (aunque esté anulada) que registró esa clave, o `null`. */
export async function leerAsistenciaPorClave(tx: TransaccionAcademia, clave: string): Promise<AsistenciaLeida | null> {
  const filas = await tx.cliente.$queryRaw<FilaDeAsistencia[]>`
    SELECT id::text AS id, entrenador_id::text AS entrenador_id, clase_id::text AS clase_id, to_char(fecha, 'YYYY-MM-DD') AS fecha,
           to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_fin, 'HH24:MI') AS hora_fin, tipo::text AS tipo, llegada_en, estado_llegada::text AS estado_llegada,
           metodo::text AS metodo, motivo, registrado_por::text AS registrado_por, clave_idempotencia::text AS clave_idempotencia, continua_de::text AS continua_de,
           (anulada_en IS NOT NULL) AS anulada
      FROM asistencias_entrenador
     WHERE academia_id = ${tx.academiaId}::uuid AND clave_idempotencia = ${clave}::uuid`;
  return filas[0] ? aAsistencia(filas[0]) : null;
}

/** La asistencia con su fila bloqueada `FOR UPDATE` (para anularla) y, si ya está anulada, cuándo; `null` si no es de la academia. */
export async function bloquearAsistencia(
  tx: TransaccionAcademia,
  id: string,
): Promise<(AsistenciaLeida & { readonly registradoEn: Date; readonly anuladaEn: Date | null }) | null> {
  const filas = await tx.cliente.$queryRaw<(FilaDeAsistencia & { registrado_en: Date; anulada_en: Date | null })[]>`
    SELECT id::text AS id, entrenador_id::text AS entrenador_id, clase_id::text AS clase_id, to_char(fecha, 'YYYY-MM-DD') AS fecha,
           to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_fin, 'HH24:MI') AS hora_fin, tipo::text AS tipo, llegada_en, estado_llegada::text AS estado_llegada,
           metodo::text AS metodo, motivo, registrado_por::text AS registrado_por, clave_idempotencia::text AS clave_idempotencia, continua_de::text AS continua_de,
           (anulada_en IS NOT NULL) AS anulada, registrado_en, anulada_en
      FROM asistencias_entrenador
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid
       FOR UPDATE`;
  const fila = filas[0];
  return fila
    ? {
        ...aAsistencia(fila),
        registradoEn: fechaDeBase(fila.registrado_en),
        anuladaEn: fila.anulada_en === null ? null : fechaDeBase(fila.anulada_en),
      }
    : null;
}
