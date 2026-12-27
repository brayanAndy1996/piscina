import type { EstadoVisibleAgendada, NivelNatacion } from '@aquagestion/contratos';
import { diaIsoEnLima, instanteEnLima } from '../../asistencia/dominio/ventana';
import { ocurrenciaCerrada } from '../../cierres/dominio/afectacion';
import type { FranjaDeCierre } from '../../cierres/dominio/franja';
import { cupoLibre } from '../../mensualidades/dominio/cupo';
import { disponibles, estadoVisible, type DatosDeHabilitacion } from './estado';

/**
 * Las decisiones de la agenda de recuperación (spec 018b, criterios 21, 24, 25, 26 y 27; HU-36, RN-24, DR-6 a DR-13). Funciones puras: sin base de datos, sin Nest y sin reloj propio. «Ahora» y «hoy»
 * llegan como argumentos, y todas las fechas (`AAAA-MM-DD`) y horas (`HH:MM`) son de America/Lima, sin depender de la zona del proceso ni de la de la base.
 */

export type MotivoRecuperableNoDisponible = 'ANULADA' | 'VENCIDA' | 'SIN_DISPONIBLES' | 'FECHA_LIMITE';
export type MotivoHorarioNoPermitido = 'PASADO' | 'DIA_DE_LA_SEMANA' | 'CLASE_INACTIVA';
export type TipoDeSesionDelDia = 'NORMAL' | 'RECUPERACION' | 'AGENDADA';

/** Una sesión que el alumno ya tiene en el día (DR-9): su tipo y sus horas. En una recuperación de cierre, las de la recuperación. */
export interface SesionDelAlumno {
  readonly tipo: TipoDeSesionDelDia;
  readonly horaInicio: string;
  readonly horaFin: string;
}

/** La clase en que se quiere agendar (con su fila y la de su hora ya bloqueadas al agendar). */
export interface ClaseParaAgendar {
  readonly nivel: NivelNatacion;
  readonly diaSemana: number;
  readonly horaInicio: string;
  readonly horaFin: string;
  readonly activo: boolean;
}

/** Lo que cuenta para el cupo de la hora el día de la agenda (criterio 21; 038b, criterio 29). */
export interface OcupacionDelDia {
  /** Las matrículas que ocupan cupo en el mes de la fecha con ese día y hora, de cualquier nivel y plan. */
  readonly matriculas: number;
  /** Los extras de esa hora en la fecha: agendadas, asistencias en otro horario y afectados de recuperaciones de cierre. */
  readonly extras: number;
  /** Los lugares apartados para titulares de prioridad: solo si la fecha es de un mes posterior al en curso (D-06; 039c). */
  readonly reservas: number;
  readonly esMesFuturo: boolean;
}

export interface EntradaDeAgendar<C extends FranjaDeCierre> {
  readonly alumnoInactivo: boolean;
  readonly habilitacion: DatosDeHabilitacion;
  /** Las agendadas de la habilitación que apartan una unidad con «ahora» (definición «Agendada que aparta»). */
  readonly apartadas: number;
  readonly ahora: Date;
  /** Hoy de Lima, `AAAA-MM-DD`. */
  readonly hoy: string;
  /** La fecha pedida, `AAAA-MM-DD`. */
  readonly fecha: string;
  readonly clase: ClaseParaAgendar;
  /** El cupo de la hora de la clase (0 si está cerrada). */
  readonly cupo: number;
  readonly nivelDelAlumno: NivelNatacion;
  /** Los cierres `VIGENTE` de la academia en `fecha`. */
  readonly cierres: readonly C[];
  /** La sesión que el alumno ya tiene a la hora de la clase ese día (la primera por tipo), o `null` (045a: a otra hora del mismo día sí se agenda). */
  readonly sesionAEsaHora: SesionDelAlumno | null;
  readonly ocupacion: OcupacionDelDia;
}

export type RechazoDeAgendar<C extends FranjaDeCierre> =
  | { readonly codigo: 'ALUMNO_INACTIVO' }
  | { readonly codigo: 'RECUPERABLE_NO_DISPONIBLE'; readonly motivo: MotivoRecuperableNoDisponible }
  | { readonly codigo: 'HORARIO_NO_PERMITIDO'; readonly motivo: MotivoHorarioNoPermitido }
  | { readonly codigo: 'NIVEL_DISTINTO' }
  | { readonly codigo: 'HORARIO_CERRADO'; readonly cierre: C }
  | { readonly codigo: 'ALUMNO_CON_SESION_A_ESA_HORA'; readonly sesion: SesionDelAlumno }
  | { readonly codigo: 'SIN_CUPO' };

export type DecisionDeAgendar<C extends FranjaDeCierre> =
  { readonly tipo: 'AGENDAR' } | { readonly tipo: 'RECHAZO'; readonly rechazo: RechazoDeAgendar<C> };

/** El cupo libre de una hora un día (criterio 21; 038b): `cupo − matrículas del mes − extras del día − (mes futuro ? reservas de prioridad : 0)`. Puede ser menor que 0 si se bajó el cupo (DR-5 de 004). */
export function cupoDelDia(cupo: number, ocupacion: OcupacionDelDia): number {
  return cupoLibre({
    cupo,
    ocupacion: ocupacion.matriculas + ocupacion.extras,
    reservas: ocupacion.reservas,
    esTitular: false,
    esMesFuturo: ocupacion.esMesFuturo,
  });
}

/** Lo que se muestra como «cupos restantes» de la oferta: el cupo libre, nunca negativo. */
export function cuposRestantesDelDia(cupo: number, ocupacion: OcupacionDelDia): number {
  return Math.max(0, cupoDelDia(cupo, ocupacion));
}

/**
 * Por qué una habilitación no admite una agenda el día `fecha`, o `null` si la admite (criterio 25). En este orden: `ANULADA`, `VENCIDA` (hoy después de la fecha límite), `SIN_DISPONIBLES` (nada que agendar,
 * ya sea por las usadas o por las agendadas que apartan) y `FECHA_LIMITE` (la fecha es posterior a la fecha límite).
 */
export function motivoNoDisponible(
  habilitacion: DatosDeHabilitacion,
  apartadas: number,
  hoy: string,
  fecha: string,
): MotivoRecuperableNoDisponible | null {
  const visible = estadoVisible(habilitacion, hoy);
  if (visible === 'ANULADA') return 'ANULADA';
  if (visible === 'VENCIDA') return 'VENCIDA';
  if (disponibles(habilitacion, hoy, apartadas) < 1) return 'SIN_DISPONIBLES';
  if (fecha > habilitacion.fechaLimite) return 'FECHA_LIMITE';
  return null;
}

/** Por qué la clase no admite una agenda en `fecha`, o `null` (criterio 25): `PASADO` (el inicio no es posterior a «ahora»), `DIA_DE_LA_SEMANA` o `CLASE_INACTIVA`. */
export function motivoHorarioNoPermitido(
  clase: ClaseParaAgendar,
  fecha: string,
  ahora: Date,
): MotivoHorarioNoPermitido | null {
  if (instanteEnLima(fecha, clase.horaInicio).getTime() <= ahora.getTime()) return 'PASADO';
  if (diaIsoEnLima(fecha) !== clase.diaSemana) return 'DIA_DE_LA_SEMANA';
  if (!clase.activo) return 'CLASE_INACTIVA';
  return null;
}

/** El primer cierre vigente que se cruza con la ocurrencia de la clase en `fecha`, o `null`. */
export function cierreDeLaOcurrencia<C extends FranjaDeCierre>(
  fecha: string,
  clase: Pick<ClaseParaAgendar, 'horaInicio' | 'horaFin'>,
  cierres: readonly C[],
): C | null {
  return cierres.find((cierre) => ocurrenciaCerrada(fecha, clase.horaInicio, clase.horaFin, [cierre])) ?? null;
}

/**
 * La decisión de agendar (criterio 25), en el orden de la spec: alumno inactivo → habilitación sin lugar → horario no permitido → nivel distinto → ocurrencia cerrada → sesión del alumno a esa hora (045a) → sin cupo.
 * No exige mensualidad vigente (DR-8) ni las reglas de días y franjas del plan (DR-6).
 */
export function decidirAgenda<C extends FranjaDeCierre>(entrada: EntradaDeAgendar<C>): DecisionDeAgendar<C> {
  const rechazo = (r: RechazoDeAgendar<C>): DecisionDeAgendar<C> => ({ tipo: 'RECHAZO', rechazo: r });
  if (entrada.alumnoInactivo) return rechazo({ codigo: 'ALUMNO_INACTIVO' });
  const noDisponible = motivoNoDisponible(entrada.habilitacion, entrada.apartadas, entrada.hoy, entrada.fecha);
  if (noDisponible !== null) return rechazo({ codigo: 'RECUPERABLE_NO_DISPONIBLE', motivo: noDisponible });
  const horario = motivoHorarioNoPermitido(entrada.clase, entrada.fecha, entrada.ahora);
  if (horario !== null) return rechazo({ codigo: 'HORARIO_NO_PERMITIDO', motivo: horario });
  if (entrada.clase.nivel !== entrada.nivelDelAlumno) return rechazo({ codigo: 'NIVEL_DISTINTO' });
  const cierre = cierreDeLaOcurrencia(entrada.fecha, entrada.clase, entrada.cierres);
  if (cierre !== null) return rechazo({ codigo: 'HORARIO_CERRADO', cierre });
  if (entrada.sesionAEsaHora !== null) {
    return rechazo({ codigo: 'ALUMNO_CON_SESION_A_ESA_HORA', sesion: entrada.sesionAEsaHora });
  }
  if (cupoDelDia(entrada.cupo, entrada.ocupacion) < 1) return rechazo({ codigo: 'SIN_CUPO' });
  return { tipo: 'AGENDAR' };
}

/**
 * Si la oferta del día está vacía por la habilitación o la fecha (criterio 24): fuera de `[hoy, fecha_limite]`, sin disponibles, anulada o vencida. Una oferta vacía responde 200, no un error.
 */
export function ofertaPermitida(
  habilitacion: DatosDeHabilitacion,
  apartadas: number,
  hoy: string,
  fecha: string,
): boolean {
  return fecha >= hoy && motivoNoDisponible(habilitacion, apartadas, hoy, fecha) === null;
}

/** Si una clase entra en la oferta de una fecha (criterio 24): activa, de su día de la semana y del nivel del alumno, con la ocurrencia sin empezar ni cerrar. */
export function claseEnLaOferta<C extends FranjaDeCierre>(
  clase: ClaseParaAgendar,
  nivelDelAlumno: NivelNatacion,
  fecha: string,
  ahora: Date,
  cierres: readonly C[],
): boolean {
  return (
    motivoHorarioNoPermitido(clase, fecha, ahora) === null &&
    clase.nivel === nivelDelAlumno &&
    cierreDeLaOcurrencia(fecha, clase, cierres) === null
  );
}

/** Lo que se ve de una agendada (criterio 24): `CANCELADA`, `ASISTIDA`, `FALTA` (su clase ya terminó sin asistencia) o `PENDIENTE`. */
export function estadoVisibleDeLaAgendada(
  agendada: {
    readonly estado: 'AGENDADA' | 'CANCELADA';
    readonly asistida: boolean;
    readonly fecha: string;
    readonly horaFin: string;
  },
  ahora: Date,
): EstadoVisibleAgendada {
  if (agendada.estado === 'CANCELADA') return 'CANCELADA';
  if (agendada.asistida) return 'ASISTIDA';
  return instanteEnLima(agendada.fecha, agendada.horaFin).getTime() <= ahora.getTime() ? 'FALTA' : 'PENDIENTE';
}

export type DecisionDeCancelar =
  | { readonly tipo: 'YA_CANCELADA' }
  | { readonly tipo: 'CANCELAR' }
  | { readonly tipo: 'RECHAZO'; readonly codigo: 'RECUPERACION_ASISTIDA' | 'RECUPERACION_YA_EMPEZO' };

/** La decisión de cancelar (criterio 26): ya cancelada (200 sin escribir) → asistida → su ventana ya empezó (el inicio no es posterior a «ahora») → cancelar. */
export function decidirCancelacion(
  agendada: {
    readonly estado: 'AGENDADA' | 'CANCELADA';
    readonly asistida: boolean;
    readonly fecha: string;
    readonly horaInicio: string;
  },
  ahora: Date,
): DecisionDeCancelar {
  if (agendada.estado === 'CANCELADA') return { tipo: 'YA_CANCELADA' };
  if (agendada.asistida) return { tipo: 'RECHAZO', codigo: 'RECUPERACION_ASISTIDA' };
  if (instanteEnLima(agendada.fecha, agendada.horaInicio).getTime() <= ahora.getTime()) {
    return { tipo: 'RECHAZO', codigo: 'RECUPERACION_YA_EMPEZO' };
  }
  return { tipo: 'CANCELAR' };
}
