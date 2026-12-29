import type { CodigoRechazoAsistencia, EstadoLlegada, MotivoClaseNoEnCurso } from '@aquagestion/contratos';
import { estadoDeLlegada } from './llegada';
import { dentroDeLaVentana, ventanaDeLaClase } from './ventana';

/**
 * Qué hacer con una autorización de asistencia en otro horario (spec 020, criterio 4; HU-38, RN-15, RN-30, D-16). Funciones puras, sin base de datos, sin Nest y sin reloj propio: todo lo que dependa
 * de la hora lo recibe en `ahora` y `hoy` (de Lima), y las horas de las clases son `HH:MM` de Lima.
 */

/** Una sesión del alumno hoy (su clase normal, una recuperación de cierre o una agendada): solo importa cuándo empieza y cuándo termina. */
export interface SesionDeLaAutorizacion {
  readonly horaInicio: string;
  readonly horaFin: string;
}

/** La clase C (con su hora y su fila ya bloqueadas). */
export interface ClaseDeLaAutorizacion {
  readonly activo: boolean;
  /** El día de la semana ISO de la clase (1 lunes … 7 domingo). */
  readonly diaSemana: number;
  readonly horaInicio: string;
  readonly horaFin: string;
}

/** Lo que `decidirAutorizacion` necesita saber, ya leído de la base dentro de la transacción y después de los bloqueos (DT-3). */
export interface EntradaDeLaAutorizacion {
  /** «Ahora», leído después de tomar todos los bloqueos. */
  readonly ahora: Date;
  /** La fecha de hoy en Lima, `AAAA-MM-DD`. */
  readonly hoy: string;
  /** El día de la semana ISO de `hoy`. */
  readonly diaIsoDeHoy: number;
  /** La tolerancia de tardanza de la academia, en minutos. */
  readonly toleranciaMinutos: number;
  readonly alumnoInactivo: boolean;
  /** Hoy ya tiene una asistencia (sin las particulares) a la hora de inicio de C: una por hora (045a, criterio 18). */
  readonly yaTieneAsistenciaAEsaHora: boolean;
  /** La matrícula del día, o `null` si no hay. */
  readonly matricula: { readonly clasesTotales: number; readonly clasesUsadas: number } | null;
  /** Sin matrícula del día, un pago `PENDIENTE_VERIFICACION` de una matrícula `RESERVADA` del mes. */
  readonly pagoEnVerificacion: boolean;
  /** Las sesiones del alumno hoy, cerradas o no. */
  readonly sesionesDeHoy: readonly SesionDeLaAutorizacion[];
  readonly clase: ClaseDeLaAutorizacion;
  /** La ocurrencia de hoy de la clase C cae en un cierre vigente. */
  readonly claseCerrada: boolean;
  /** El cupo de la hora de C (0 si está cerrada). */
  readonly cupo: number;
  /** La ocupación de esa hora hoy (matrículas del mes con ese día y hora + extras de hoy). */
  readonly ocupacion: number;
}

/** Los pasos a a e: se responden con `rechazoAsistenciaSchema`, como la tarjeta del escaneo. */
export type CodigoDeRechazoDeLaAutorizacion = Extract<
  CodigoRechazoAsistencia,
  | 'ALUMNO_INACTIVO'
  | 'ASISTENCIA_YA_REGISTRADA'
  | 'PAGO_EN_VERIFICACION'
  | 'MENSUALIDAD_NO_VIGENTE'
  | 'SIN_CLASES_RESTANTES'
>;

export type DecisionDeAutorizacion =
  | { readonly tipo: 'RECHAZO'; readonly codigo: CodigoDeRechazoDeLaAutorizacion }
  | { readonly tipo: 'EN_SU_HORARIO'; readonly sesion: SesionDeLaAutorizacion }
  | { readonly tipo: 'CLASE_NO_EN_CURSO'; readonly motivo: MotivoClaseNoEnCurso }
  | { readonly tipo: 'HORARIO_CERRADO' }
  | { readonly tipo: 'SIN_CUPO' }
  | { readonly tipo: 'REGISTRAR'; readonly estadoLlegada: EstadoLlegada };

/** Los cupos libres de una hora ese día: `max(0, cupo − ocupación)`. */
export function cuposLibres(cupo: number, ocupacion: number): number {
  return Math.max(0, cupo - ocupacion);
}

/**
 * ¿La clase está en curso? `null` si lo está y, si no, el motivo en el orden del criterio 4 (paso g): inactiva, de otro día de la semana, todavía no empieza o ya terminó. La ventana es `[inicio, fin)` de Lima.
 */
export function motivoDeClaseNoEnCurso(
  clase: ClaseDeLaAutorizacion,
  hoy: string,
  diaIsoDeHoy: number,
  ahora: Date,
): MotivoClaseNoEnCurso | null {
  if (!clase.activo) return 'CLASE_INACTIVA';
  if (clase.diaSemana !== diaIsoDeHoy) return 'OTRO_DIA';
  const ventana = ventanaDeLaClase(hoy, clase.horaInicio, clase.horaFin);
  if (ahora.getTime() < ventana.inicio.getTime()) return 'NO_EMPIEZA';
  if (ahora.getTime() >= ventana.fin.getTime()) return 'YA_TERMINO';
  return null;
}

/**
 * Qué hacer con la autorización (criterio 4). La primera validación que falla decide, en este orden: alumno inactivo → ya tiene una asistencia a esa hora (045a) → sin matrícula del día con un pago en verificación →
 * sin matrícula del día → sin clases restantes → alguna sesión suya contiene «ahora» → C no está en curso → la ocurrencia de C está cerrada → sin cupo en la hora de C hoy. Si pasan todas, registrar con el estado de
 * llegada contra el inicio de C (D-11, por minuto). No mira `CLASE_NO_INCLUIDA`, los días ni las franjas del plan, ni el nivel.
 */
export function decidirAutorizacion(entrada: EntradaDeLaAutorizacion): DecisionDeAutorizacion {
  const rechazo = (codigo: CodigoDeRechazoDeLaAutorizacion): DecisionDeAutorizacion => ({ tipo: 'RECHAZO', codigo });

  if (entrada.alumnoInactivo) return rechazo('ALUMNO_INACTIVO');
  if (entrada.yaTieneAsistenciaAEsaHora) return rechazo('ASISTENCIA_YA_REGISTRADA');
  const { matricula } = entrada;
  if (matricula === null)
    return rechazo(entrada.pagoEnVerificacion ? 'PAGO_EN_VERIFICACION' : 'MENSUALIDAD_NO_VIGENTE');
  if (matricula.clasesTotales - matricula.clasesUsadas <= 0) return rechazo('SIN_CLASES_RESTANTES');

  const enSuSesion = entrada.sesionesDeHoy.find((sesion) =>
    dentroDeLaVentana(entrada.ahora, ventanaDeLaClase(entrada.hoy, sesion.horaInicio, sesion.horaFin)),
  );
  if (enSuSesion) {
    return { tipo: 'EN_SU_HORARIO', sesion: { horaInicio: enSuSesion.horaInicio, horaFin: enSuSesion.horaFin } };
  }

  const motivo = motivoDeClaseNoEnCurso(entrada.clase, entrada.hoy, entrada.diaIsoDeHoy, entrada.ahora);
  if (motivo !== null) return { tipo: 'CLASE_NO_EN_CURSO', motivo };
  if (entrada.claseCerrada) return { tipo: 'HORARIO_CERRADO' };
  if (cuposLibres(entrada.cupo, entrada.ocupacion) < 1) return { tipo: 'SIN_CUPO' };

  const ventana = ventanaDeLaClase(entrada.hoy, entrada.clase.horaInicio, entrada.clase.horaFin);
  return {
    tipo: 'REGISTRAR',
    estadoLlegada: estadoDeLlegada(entrada.ahora, ventana.inicio, entrada.toleranciaMinutos),
  };
}
