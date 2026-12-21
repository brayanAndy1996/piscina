import type { ConceptoMovimiento, EstadoDePagoDeReporte } from '@aquagestion/contratos';
import { formatearSoles } from '../../lib/dinero';
import { capitalizar, formatearFechaCalendario, formatearMes } from '../../lib/fechas';

/** Los conceptos de la caja en palabras, como los lleva el Excel («Mensualidad», no `MENSUALIDAD`). */
export const ETIQUETA_DE_CONCEPTO: Readonly<Record<ConceptoMovimiento, string>> = {
  INSCRIPCION: 'Inscripción',
  MENSUALIDAD: 'Mensualidad',
  CLASE_PARTICULAR: 'Clase particular',
  AJUSTE: 'Ajuste',
  EGRESO_MENOR: 'Egreso menor',
  PAGO_ENTRENADOR: 'Pago a entrenador',
};

/** Un monto con signo (`"-4.50"`, el neto) como `S/ 4.50` o `-S/ 4.50`: se parte el texto y nunca pasa por `number`. */
export function formatearSolesConSigno(monto: string): string {
  return monto.startsWith('-') ? `-${formatearSoles(monto.slice(1))}` : formatearSoles(monto);
}

/** Un mes `AAAA-MM` como «Enero de 2026». */
export function mesEnPalabras(mes: string): string {
  return capitalizar(formatearMes(mes));
}

/** Un rango de días como `01/12/2026 al 31/12/2026`. */
export function rangoEnPalabras(desde: string, hasta: string): string {
  return `${formatearFechaCalendario(desde)} al ${formatearFechaCalendario(hasta)}`;
}

/** El estado de un pago de R8 en palabras. */
export const ETIQUETA_DE_ESTADO_DE_PAGO: Readonly<Record<EstadoDePagoDeReporte, string>> = {
  PENDIENTE_VERIFICACION: 'Pendiente de verificación',
  RECHAZADO: 'Rechazado',
};

/** Un rango de meses como `diciembre de 2026 a diciembre de 2026` (R14). */
export function mesesEnPalabras(desde: string, hasta: string): string {
  return `${formatearMes(desde)} a ${formatearMes(hasta)}`;
}
