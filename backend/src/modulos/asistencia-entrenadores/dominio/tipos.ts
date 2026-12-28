import type { NivelNatacion, TipoAsistenciaEntrenador } from '@aquagestion/contratos';

/**
 * Los datos del dominio de la asistencia de los entrenadores (spec 035a, «Definiciones»). Las fechas son `AAAA-MM-DD` y las horas, `HH:MM`, las dos de America/Lima; los instantes, `Date`.
 */

/** La asistencia válida (no anulada) de una sesión. */
export interface MarcaDeSesion {
  readonly id: string;
  readonly entrenadorId: string;
  readonly tipo: TipoAsistenciaEntrenador;
  readonly llegadaEn: Date;
  readonly estadoLlegada: 'PUNTUAL' | 'TARDE' | null;
  readonly metodo: 'QR' | 'MANUAL';
  readonly motivo: string | null;
  readonly registradoPor: string;
  /** La asistencia anterior del bloque, en una seguida; `null` en una marca. */
  readonly continuaDe: string | null;
}

/**
 * Criterio 18 (y d): la asistencia válida cubre al titular de la sesión si es de titular o si es suya (quien cubrió y ahora es el titular no está reemplazado por sí mismo). Una sola regla para el día y para lo que
 * leen R6 y «Mi asistencia».
 */
export const cubreAlTitular = (marca: Pick<MarcaDeSesion, 'tipo' | 'entrenadorId'>, titularId: string): boolean =>
  marca.tipo === 'TITULAR' || marca.entrenadorId === titularId;

/** Una sesión: una clase con entrenador en una fecha (o su recuperación de cierre, con sus horas). Como mucho una por clase y fecha. */
export interface SesionDeEntrenador {
  readonly claseId: string;
  readonly fecha: string;
  readonly nivel: NivelNatacion;
  readonly horaInicio: string;
  readonly horaFin: string;
  /** Quien ya tiene la falta o la asistencia de titular; si no hay ninguna, el entrenador de la clase ahora. */
  readonly titularId: string;
  /** La piscina está cerrada en esa franja: no cuenta, ni como dictada ni como falta. */
  readonly cerrada: boolean;
  /** Ya tiene una falta registrada. */
  readonly conFalta: boolean;
  readonly marca: MarcaDeSesion | null;
  /** Entrenadores a los que se les anuló la asistencia de esta sesión. */
  readonly anuladaPara: readonly string[];
  /**
   * El titular se lee de la clase (no hay nada guardado de la sesión) y el entrenador, el estado o la vigencia de la clase cambiaron cuando ella ya había empezado: ese titular no recibe falta ni seguida (criterio 18, a).
   */
  readonly cambiadaYaEmpezada: boolean;
  /**
   * El titular estaba desactivado cuando ella empezó, o se reactivó cuando ya había empezado: no recibe falta ni seguida (criterio 18, f y g).
   */
  readonly titularAusente: boolean;
}

/** Una clase particular no cancelada: solo une bloques y ocupa al entrenador (P-3: no se marca). */
export interface ParticularDelDia {
  readonly entrenadorId: string;
  readonly fecha: string;
  readonly horaInicio: string;
  readonly duracionMinutos: number;
}

export function minutosDeLaHora(hora: string): number {
  return Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));
}

export function horaDeLosMinutos(minutos: number): string {
  return `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
}

/** ¿Se cruzan las franjas `[inicio, fin)`? */
export function seCruzanLasHoras(
  a: { horaInicio: string; horaFin: string },
  b: { horaInicio: string; horaFin: string },
): boolean {
  return a.horaInicio < b.horaFin && b.horaInicio < a.horaFin;
}

/** La llave de una sesión: como mucho hay una por clase y fecha. */
export const claveDeSesion = (claseId: string, fecha: string): string => `${claseId}|${fecha}`;
