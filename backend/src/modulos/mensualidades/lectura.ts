import {
  type ClaseDeMensualidad,
  diaYHoraSchema,
  type NivelNatacion,
  type RenovacionRegistrada,
  type RespuestaRenovacion,
} from '@aquagestion/contratos';
import { aTextoMonto } from '../../comun/dinero';
import { periodoDelCobro } from '../../comun/periodo';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import {
  claveDeDiaYHora,
  type DiaYHoraDelHorario,
  type FilaDelHorario,
  leerDiasYHorasDeMatriculas,
  leerHorarioDeLaMatricula,
} from '../matriculas';
import { leerPago } from '../pagos';
import { horarioOrdenado } from './dominio/horario';
import { alumnoNoEncontrado } from './errores';

/**
 * Lecturas de la renovación (spec 010a). Todas con la `tx` de quien llama y siempre con `academia_id` (más la seguridad a nivel de fila): un id de
 * otra academia se comporta como uno que no existe. Las que dicen «sin bloquear» no toman ningún bloqueo de fila.
 */

export type EstadoDelAlumno = 'CLIENTE' | 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO' | 'INACTIVO';

export interface AlumnoLeido {
  readonly id: string;
  readonly dni: string;
  readonly nombres: string;
  readonly apellidos: string;
  readonly nivel: NivelNatacion;
  readonly estado: EstadoDelAlumno;
}

interface FilaDelAlumno {
  id: string;
  dni: string;
  nombres: string;
  apellidos: string;
  nivel: NivelNatacion;
  estado: EstadoDelAlumno;
}

/**
 * El alumno, sin bloquear nada: 404 `NO_ENCONTRADO` si el id no es un UUID, no existe, es de otra academia o es un `CLIENTE` (RN-05). El DNI es el
 * dato que necesita el bloqueo consultivo y no sale de aquí. Se puede corregir (042): lo que protege al alumno es el bloqueo de su fila.
 */
export async function leerAlumno(tx: TransaccionAcademia, idPedido: string): Promise<AlumnoLeido> {
  if (!PATRON_UUID.test(idPedido)) throw alumnoNoEncontrado();
  const filas = await tx.cliente.$queryRaw<FilaDelAlumno[]>`
    SELECT id::text AS id, dni, nombres, apellidos, nivel::text AS nivel, estado::text AS estado
      FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${idPedido.toLowerCase()}::uuid AND estado <> 'CLIENTE'::estado_alumno`;
  const fila = filas[0];
  if (!fila) throw alumnoNoEncontrado();
  return fila;
}

export interface MatriculaDelAlumno {
  readonly id: string;
  readonly anio: number;
  readonly mes: number;
  readonly estado: 'RESERVADA' | 'VIGENTE' | 'FINALIZADA' | 'CANCELADA';
  readonly reservaVenceEn: Date | null;
  readonly planId: string;
}

interface FilaDeMatricula {
  id: string;
  anio: number;
  mes: number;
  estado: MatriculaDelAlumno['estado'];
  reserva_vence_en: Date | null;
  plan_id: string;
}

/** Todas las matrículas del alumno, por id, sin bloquear. */
export async function leerMatriculasDelAlumno(
  tx: TransaccionAcademia,
  alumnoId: string,
): Promise<MatriculaDelAlumno[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeMatricula[]>`
    SELECT id::text AS id, anio::int AS anio, mes::int AS mes, estado::text AS estado, reserva_vence_en, plan_id::text AS plan_id
      FROM matriculas
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid
     ORDER BY id`;
  return filas.map(aMatricula);
}

/** Las matrículas del alumno con `FOR UPDATE`, ordenadas por id (el orden de bloqueos de la 010a, criterio 13). */
export async function bloquearMatriculasDelAlumno(
  tx: TransaccionAcademia,
  alumnoId: string,
): Promise<MatriculaDelAlumno[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeMatricula[]>`
    SELECT id::text AS id, anio::int AS anio, mes::int AS mes, estado::text AS estado, reserva_vence_en, plan_id::text AS plan_id
      FROM matriculas
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid
     ORDER BY id
       FOR UPDATE`;
  return filas.map(aMatricula);
}

function aMatricula(fila: FilaDeMatricula): MatriculaDelAlumno {
  return {
    id: fila.id,
    anio: fila.anio,
    mes: fila.mes,
    estado: fila.estado,
    reservaVenceEn: fila.reserva_vence_en,
    planId: fila.plan_id,
  };
}

/**
 * ¿La matrícula ya tiene al alumno registrado en su mes (pagada o en verificación)? Es la definición del índice único
 * `matriculas_alumno_mes_ocupa_cupo_key`: `VIGENTE` o `RESERVADA`. Una `CANCELADA` o `FINALIZADA` no cuenta (criterio 3).
 */
export function registraElMes(matricula: Pick<MatriculaDelAlumno, 'estado'>): boolean {
  return matricula.estado === 'VIGENTE' || matricula.estado === 'RESERVADA';
}

/**
 * Los días y horas (`día@HH:MM`) en los que el alumno es titular de prioridad (D-06, DT-3, DR-12, criterio 45): los de su matrícula `VIGENTE` (pago confirmado) de `mes`, sin importar el nivel, el plan ni
 * la clase; una `RESERVADA` en verificación no da prioridad. Sin bloquear. Quien llama decide si el alumno ya tiene la matrícula del mes siguiente (entonces no es titular).
 */
export async function horarioDeLaTitularidad(
  tx: TransaccionAcademia,
  alumnoId: string,
  mes: { anio: number; mes: number },
): Promise<Set<string>> {
  const filas = await tx.cliente.$queryRaw<{ dia: number; hora: string }[]>`
    SELECT h.dia_semana::int AS dia, to_char(h.hora_inicio, 'HH24:MI') AS hora
      FROM matriculas m
      JOIN matricula_horarios h ON h.academia_id = m.academia_id AND h.matricula_id = m.id
     WHERE m.academia_id = ${tx.academiaId}::uuid AND m.alumno_id = ${alumnoId}::uuid
       AND m.anio = ${mes.anio}::smallint AND m.mes = ${mes.mes}::smallint
       AND m.estado = 'VIGENTE'::estado_matricula`;
  return new Set(filas.map((fila) => claveDeDiaYHora(fila.dia, fila.hora)));
}

export interface PagoDeLaClave {
  readonly id: string;
  readonly alumnoId: string;
  readonly metodo: 'EFECTIVO' | 'YAPE' | 'TRANSFERENCIA';
  readonly concepto: string;
  readonly estado: 'PENDIENTE_VERIFICACION' | 'CONFIRMADO' | 'RECHAZADO';
  readonly monto: string;
  readonly numeroOperacionNormalizado: string | null;
  readonly fechaOperacion: string | null;
  /** El cobro del pago no tiene solicitud: es una renovación. */
  readonly esDeRenovacion: boolean;
  /** El primer mes del cobro y cuántos meses cubre (039b). */
  readonly mes: string;
  readonly meses: number;
  readonly planId: string;
  /** Los días y horas de la matrícula del primer mes (`leerDiasYHorasDeMatriculas`), por día y hora: los que se eligieron al registrar. */
  readonly horario: readonly DiaYHoraDelHorario[];
  /** El ajuste guardado en el cobro del pago (039, criterio 11), o `null` si no tiene. */
  readonly montoAjustado: string | null;
  readonly motivoAjuste: string | null;
}

interface FilaDelPagoDeLaClave {
  id: string;
  alumno_id: string;
  matricula_id: string;
  metodo: PagoDeLaClave['metodo'];
  concepto: string;
  estado: PagoDeLaClave['estado'];
  monto: string;
  numero_operacion_normalizado: string | null;
  fecha_operacion: string | null;
  solicitud_id: string | null;
  anio: number;
  mes: number;
  meses: number;
  plan_id: string;
  monto_ajustado: string | null;
  motivo_ajuste: string | null;
}

/** El pago de la academia con esa clave de idempotencia, de cualquier alumno, método y estado (la clave es única por academia), sin bloquear. */
export async function leerPagoDeLaClave(
  tx: TransaccionAcademia,
  claveIdempotencia: string,
): Promise<PagoDeLaClave | null> {
  const filas = await tx.cliente.$queryRaw<FilaDelPagoDeLaClave[]>`
    SELECT p.id::text AS id, p.alumno_id::text AS alumno_id, m.id::text AS matricula_id, p.metodo::text AS metodo,
           p.concepto::text AS concepto, p.estado::text AS estado, p.monto::text AS monto, p.numero_operacion_normalizado,
           p.fecha_operacion::text AS fecha_operacion, c.solicitud_id::text AS solicitud_id, c.anio::int AS anio, c.mes::int AS mes,
           c.meses::int AS meses, c.plan_id::text AS plan_id, c.monto_ajustado::text AS monto_ajustado, c.motivo_ajuste
      FROM pagos p
      JOIN cobros c ON c.academia_id = p.academia_id AND c.id = p.cobro_id
      JOIN matriculas m ON m.academia_id = c.academia_id AND m.cobro_id = c.id AND m.anio = c.anio AND m.mes = c.mes
     WHERE p.academia_id = ${tx.academiaId}::uuid AND p.clave_idempotencia = ${claveIdempotencia.toLowerCase()}::uuid`;
  const fila = filas[0];
  if (!fila) return null;
  return {
    id: fila.id,
    alumnoId: fila.alumno_id,
    metodo: fila.metodo,
    concepto: fila.concepto,
    estado: fila.estado,
    monto: fila.monto,
    numeroOperacionNormalizado: fila.numero_operacion_normalizado,
    fechaOperacion: fila.fecha_operacion,
    esDeRenovacion: fila.solicitud_id === null,
    mes: `${fila.anio}-${String(fila.mes).padStart(2, '0')}`,
    meses: fila.meses,
    planId: fila.plan_id,
    horario: await leerDiasYHorasDeMatriculas(tx, [fila.matricula_id]),
    montoAjustado: fila.monto_ajustado,
    motivoAjuste: fila.motivo_ajuste,
  };
}

/** El horario de una matrícula, por día y hora, sin bloquear (lo que muestran la oferta y la respuesta del registro). `id` es `null` en un día y una hora sin clase con entrenador (038a). */
export async function leerClasesDeLaMatricula(
  tx: TransaccionAcademia,
  matriculaId: string,
): Promise<ClaseDeMensualidad[]> {
  return (await leerHorarioDeLaMatricula(tx, matriculaId)).map(aClaseDeMensualidad);
}

/** Una fila del horario como la muestran las respuestas de mensualidades: sin el nivel. */
export function aClaseDeMensualidad(fila: FilaDelHorario): ClaseDeMensualidad {
  return { id: fila.claseId, diaSemana: fila.diaSemana, horaInicio: fila.horaInicio, horaFin: fila.horaFin };
}

interface FilaDeLaRenovacion {
  matricula_id: string;
  anio: number;
  mes: number;
  meses: number;
  plan_id: string;
  plan_nombre: string;
  fecha_inicio: string;
  fecha_fin: string;
  clases_totales: number;
  estado_pago: 'PENDIENTE_VERIFICACION' | 'CONFIRMADO' | 'RECHAZADO';
  monto: string;
}

/**
 * La respuesta del registro (criterio 11), armada solo con lo guardado: el cobro, la matrícula de su primer mes (con sus clases; el fin es el del último mes), el pago y la auditoría `RENOVACION_REGISTRADA`
 * (de ahí salen los días y horas con prioridad, que ya no se pueden recalcular una vez que el alumno tiene la matrícula del mes siguiente). Sirve para el 201
 * y para el 200 repetido: los dos cuerpos son iguales salvo `repetida`.
 */
export async function leerRespuestaDelPago(
  tx: TransaccionAcademia,
  pagoId: string,
  repetida: boolean,
): Promise<RespuestaRenovacion> {
  const filas = await tx.cliente.$queryRaw<FilaDeLaRenovacion[]>`
    SELECT m.id::text AS matricula_id, c.anio::int AS anio, c.mes::int AS mes, c.meses::int AS meses, c.plan_id::text AS plan_id,
           pl.nombre AS plan_nombre, m.fecha_inicio::text AS fecha_inicio,
           (SELECT max(u.fecha_fin) FROM matriculas u WHERE u.academia_id = c.academia_id AND u.cobro_id = c.id)::text AS fecha_fin,
           m.clases_totales::int AS clases_totales, p.estado::text AS estado_pago, p.monto::text AS monto
      FROM pagos p
      JOIN cobros c ON c.academia_id = p.academia_id AND c.id = p.cobro_id
      JOIN matriculas m ON m.academia_id = c.academia_id AND m.cobro_id = c.id AND m.anio = c.anio AND m.mes = c.mes
      JOIN planes pl ON pl.academia_id = c.academia_id AND pl.id = c.plan_id
     WHERE p.academia_id = ${tx.academiaId}::uuid AND p.id = ${pagoId}::uuid`;
  const fila = filas[0];
  const pago = await leerPago(tx, pagoId);
  if (!fila || !pago) throw new Error('La renovación no dejó su matrícula o su pago.');
  const clases = await leerClasesDeLaMatricula(tx, fila.matricula_id);
  const auditadas = await tx.cliente.$queryRaw<{ con_prioridad: unknown }[]>`
    SELECT datos_despues -> 'conPrioridad' AS con_prioridad
      FROM auditoria
     WHERE academia_id = ${tx.academiaId}::uuid AND accion = 'RENOVACION_REGISTRADA' AND entidad = 'matricula'
       AND entidad_id = ${fila.matricula_id}
     ORDER BY fecha_hora DESC, id DESC
     LIMIT 1`;
  const guardada = auditadas[0]?.con_prioridad;
  // Las auditorías de antes de la 038b guardaban ids de clase: no son días y horas y no se muestran.
  const conPrioridad = horarioOrdenado(
    (Array.isArray(guardada) ? guardada : []).flatMap((fila) => {
      const leida = diaYHoraSchema.safeParse(fila);
      return leida.success ? [leida.data] : [];
    }),
  );
  const renovacion: RenovacionRegistrada = {
    matriculaId: fila.matricula_id,
    periodo: periodoDelCobro(fila),
    estado: fila.estado_pago === 'CONFIRMADO' ? 'VIGENTE' : 'EN_VERIFICACION',
    plan: { id: fila.plan_id, nombre: fila.plan_nombre },
    clases,
    fechaInicio: fila.fecha_inicio,
    fechaFin: fila.fecha_fin,
    clasesTotales: fila.clases_totales,
    total: aTextoMonto(fila.monto),
    conPrioridad,
  };
  return { renovacion, pago, repetida };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 010c · Cambio de horario
// ---------------------------------------------------------------------------------------------------------------------------------

export interface MatriculaParaElCambio {
  readonly id: string;
  readonly alumnoId: string;
  readonly anio: number;
  readonly mes: number;
  readonly estado: MatriculaDelAlumno['estado'];
  readonly reservaVenceEn: Date | null;
  readonly planId: string;
  readonly clasesTotales: number;
  readonly clasesUsadas: number;
}

interface FilaParaElCambio {
  id: string;
  alumno_id: string;
  anio: number;
  mes: number;
  estado: MatriculaDelAlumno['estado'];
  reserva_vence_en: Date | null;
  plan_id: string;
  clases_totales: number;
  clases_usadas: number;
}

function aMatriculaParaElCambio(fila: FilaParaElCambio): MatriculaParaElCambio {
  return {
    id: fila.id,
    alumnoId: fila.alumno_id,
    anio: fila.anio,
    mes: fila.mes,
    estado: fila.estado,
    reservaVenceEn: fila.reserva_vence_en,
    planId: fila.plan_id,
    clasesTotales: fila.clases_totales,
    clasesUsadas: fila.clases_usadas,
  };
}

/**
 * El alumno dueño de una matrícula, sin bloquear nada (el primer paso del cambio de horario, para poder bloquear el alumno antes que la matrícula): 404
 * `NO_ENCONTRADO` si el id no es un UUID, no existe, es de otra academia o es de un `CLIENTE` (RN-05). El alumno de una matrícula no cambia nunca.
 */
export async function leerAlumnoDeLaMatricula(tx: TransaccionAcademia, matriculaIdPedido: string): Promise<string> {
  if (!PATRON_UUID.test(matriculaIdPedido)) throw alumnoNoEncontrado();
  const filas = await tx.cliente.$queryRaw<{ alumno_id: string }[]>`
    SELECT m.alumno_id::text AS alumno_id
      FROM matriculas m
      JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
     WHERE m.academia_id = ${tx.academiaId}::uuid AND m.id = ${matriculaIdPedido.toLowerCase()}::uuid
       AND a.estado <> 'CLIENTE'::estado_alumno`;
  const fila = filas[0];
  if (!fila) throw alumnoNoEncontrado();
  return fila.alumno_id;
}

/**
 * La matrícula del alumno con `FOR UPDATE` (después del alumno), o `null` si no existe, es de otra academia o es de otro alumno (el cambio de nivel directo, 029,
 * responde lo mismo en los tres casos). `matriculaId` tiene que ser un UUID: quien llama lo comprueba.
 */
export async function bloquearMatriculaDelAlumno(
  tx: TransaccionAcademia,
  matriculaId: string,
  alumnoId: string,
): Promise<MatriculaParaElCambio | null> {
  const filas = await tx.cliente.$queryRaw<FilaParaElCambio[]>`
    SELECT id::text AS id, alumno_id::text AS alumno_id, anio::int AS anio, mes::int AS mes, estado::text AS estado, reserva_vence_en,
           plan_id::text AS plan_id, clases_totales::int AS clases_totales, clases_usadas::int AS clases_usadas
      FROM matriculas
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${matriculaId}::uuid AND alumno_id = ${alumnoId}::uuid
       FOR UPDATE`;
  const fila = filas[0];
  return fila ? aMatriculaParaElCambio(fila) : null;
}

/** La matrícula del alumno con `FOR UPDATE` (después del alumno): 404 si dejó de existir. */
export async function bloquearMatriculaParaElCambio(
  tx: TransaccionAcademia,
  matriculaId: string,
  alumnoId: string,
): Promise<MatriculaParaElCambio> {
  const matricula = await bloquearMatriculaDelAlumno(tx, matriculaId, alumnoId);
  if (!matricula) throw alumnoNoEncontrado();
  return matricula;
}

/** Todas las matrículas del alumno con lo que necesita el cambio de horario, ordenadas por mes, sin bloquear (la lectura del criterio 46). */
export async function leerMatriculasParaElCambio(
  tx: TransaccionAcademia,
  alumnoId: string,
): Promise<MatriculaParaElCambio[]> {
  const filas = await tx.cliente.$queryRaw<FilaParaElCambio[]>`
    SELECT id::text AS id, alumno_id::text AS alumno_id, anio::int AS anio, mes::int AS mes, estado::text AS estado, reserva_vence_en,
           plan_id::text AS plan_id, clases_totales::int AS clases_totales, clases_usadas::int AS clases_usadas
      FROM matriculas
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid
     ORDER BY anio, mes, id`;
  return filas.map(aMatriculaParaElCambio);
}
