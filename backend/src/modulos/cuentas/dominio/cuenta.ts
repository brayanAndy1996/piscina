import type { EstadoDeCuenta } from '@aquagestion/contratos';
import { diasEntre, sumarDias } from '../../cierres/dominio/calendario';

/**
 * La cuenta del alumno y la falta de pago (spec 043a, criterios 1 a 5 y 12; D-43 punto 20; DT-2 y DT-9). Funciones puras, sin base de datos ni Nest: las fechas son `AAAA-MM-DD` de Lima, que ya
 * viene calculada, así que la zona del proceso no interviene. Una sola función decide el aviso, el 403 y lo que ve recepción.
 */

/** El plazo, en días de deuda, que da la academia antes de bloquear: el día 16 ya está bloqueada (D-43, DT-9: no se configura). */
export const DIAS_DE_PLAZO = 15;
/** El primer día de deuda con cuenta regresiva: los días 13, 14 y 15. */
export const PRIMER_DIA_DE_CUENTA_REGRESIVA = 13;

export interface EntradaDeCuenta {
  readonly hoy: string;
  /** L: el último día del último mes pagado o, si se le liberaron todos, el día de la última liberación; `null` si no hay nada de eso. */
  readonly ultimoDiaCubierto: string | null;
  readonly pagoEnRevision: boolean;
  /** Un permiso para asistir sin pagar del mes en curso, con clases por usar (043b, criterio 30). */
  readonly permisoVigente: boolean;
  /** El bloqueo abierto de `bloqueos_cuenta`, o `null`. */
  readonly bloqueoGuardado: { readonly bloqueadaDesde: string } | null;
  readonly inactivo: boolean;
}

export interface CuentaEvaluada {
  readonly estado: EstadoDeCuenta;
  /** 3, 2 o 1 con `POR_BLOQUEAR`; si no, `null`. */
  readonly diasParaBloqueo: number | null;
  /** El día en que se bloqueará si no paga (L + 16); `null` si ya está bloqueada, si no hay L, si el alumno es `INACTIVO` o si ese día ya pasó. */
  readonly bloqueaEl: string | null;
  /** El día desde el que está bloqueada; `null` si no lo está. */
  readonly bloqueadaDesde: string | null;
}

type Aviso = Pick<CuentaEvaluada, 'estado' | 'diasParaBloqueo'>;

function aviso(entrada: EntradaDeCuenta): Aviso {
  const sin = (estado: EstadoDeCuenta): Aviso => ({ estado, diasParaBloqueo: null });
  // La tabla del criterio 1, en orden.
  if (entrada.bloqueoGuardado !== null) return sin('BLOQUEADA');
  const { ultimoDiaCubierto } = entrada;
  if (ultimoDiaCubierto === null || entrada.inactivo) return sin('SIN_AVISO');
  const deuda = diasEntre(ultimoDiaCubierto, entrada.hoy);
  if (deuda <= 0) return sin('SIN_AVISO');
  if (entrada.pagoEnRevision) return sin('EN_REVISION');
  if (entrada.permisoVigente || deuda < PRIMER_DIA_DE_CUENTA_REGRESIVA) return sin('RENUEVA');
  if (deuda <= DIAS_DE_PLAZO) return { estado: 'POR_BLOQUEAR', diasParaBloqueo: DIAS_DE_PLAZO + 1 - deuda };
  return sin('BLOQUEADA');
}

export function estadoDeLaCuenta(entrada: EntradaDeCuenta): CuentaEvaluada {
  const { estado, diasParaBloqueo } = aviso(entrada);
  const dia =
    entrada.ultimoDiaCubierto === null || entrada.inactivo
      ? null
      : sumarDias(entrada.ultimoDiaCubierto, DIAS_DE_PLAZO + 1);
  if (estado === 'BLOQUEADA') {
    return {
      estado,
      diasParaBloqueo,
      bloqueaEl: null,
      bloqueadaDesde: entrada.bloqueoGuardado?.bloqueadaDesde ?? dia,
    };
  }
  return { estado, diasParaBloqueo, bloqueaEl: dia !== null && dia > entrada.hoy ? dia : null, bloqueadaDesde: null };
}

export interface EntradaDeReactivacion extends EntradaDeCuenta {
  readonly bloqueoGuardado: { readonly bloqueadaDesde: string; readonly pagadoHasta: string | null } | null;
  /** `true` si tiene algún mes pagado: sin él, L sale de una liberación y no hay ningún pago. */
  readonly tieneMesPagado: boolean;
}

/**
 * ¿Se puede reactivar la cuenta? (criterio 12). Hace falta un bloqueo guardado, un pago confirmado después de él (L posterior al que tenía al bloquearse o, si no tenía ningún mes pagado, algún
 * mes pagado) y que hoy no le toque estar bloqueada por su cuenta **sin contar los pagos en revisión** (DT-11): un Yape sin aprobar mantiene abierta una cuenta que nadie bloqueó, pero no reactiva una bloqueada.
 */
export function puedeReactivarse(entrada: EntradaDeReactivacion): boolean {
  const { bloqueoGuardado, ultimoDiaCubierto } = entrada;
  if (bloqueoGuardado === null || !entrada.tieneMesPagado || ultimoDiaCubierto === null) return false;
  const { pagadoHasta } = bloqueoGuardado;
  if (pagadoHasta !== null && ultimoDiaCubierto <= pagadoHasta) return false;
  return estadoDeLaCuenta({ ...entrada, bloqueoGuardado: null, pagoEnRevision: false }).estado !== 'BLOQUEADA';
}
