import {
  type ClaseDeReporte,
  type ConceptoMovimiento,
  type EstadoDePagoDeReporte,
  type EstadoPago,
  NOMBRE_DIA,
  NOMBRE_NIVEL,
  type TipoDeExcepcion,
  type TipoDeSesion,
} from '@aquagestion/contratos';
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

/** «Jorge Salazar Ruiz»: los nombres y apellidos de una persona de un reporte. */
export function nombreCompleto(persona: { nombres: string; apellidos: string }): string {
  return `${persona.nombres} ${persona.apellidos}`;
}

/** Un porcentaje o un promedio de la API (texto con un decimal) como `45.0 %`. Nunca se recalcula aquí. */
export function formatearPorcentaje(texto: string): string {
  return `${texto} %`;
}

/** La clase como se lee en una tabla o en una lista: «Lunes 18:00 a 19:00 · Básico». */
export function clasePorEscrito(clase: Pick<ClaseDeReporte, 'diaSemana' | 'horaInicio' | 'horaFin' | 'nivel'>): string {
  return `${NOMBRE_DIA[clase.diaSemana]} ${clase.horaInicio} a ${clase.horaFin} · ${NOMBRE_NIVEL[clase.nivel]}`;
}

/** El tipo de una sesión de R4 en palabras (034, criterio 36). */
export const ETIQUETA_DE_TIPO_DE_SESION: Readonly<Record<TipoDeSesion, string>> = {
  NORMAL: 'Normal',
  RECUPERACION_CIERRE: 'Recuperación de cierre',
};

/** El estado de un pago de una clase particular (R10) en palabras. */
export const ETIQUETA_DE_ESTADO_DEL_PAGO: Readonly<Record<EstadoPago, string>> = {
  ...ETIQUETA_DE_ESTADO_DE_PAGO,
  CONFIRMADO: 'Confirmado',
};

/** El tipo de una excepción de R13 en palabras (034, criterios 27 y 36). */
export const ETIQUETA_DE_TIPO_DE_EXCEPCION: Readonly<Record<TipoDeExcepcion, string>> = {
  RECUPERABLE: 'Clases recuperables',
  RECUPERACION: 'Recuperación agendada',
  FUERA_HORARIO: 'Otro horario',
  AJUSTE_MONTO: 'Ajuste de monto',
};
