import type {
  ConceptoMovimiento,
  EstadoCaja,
  EstadoCierre,
  EstadoClaseParticular,
  EstadoDePagoDeReporte,
  EstadoMensualidad,
  EstadoPago,
  EstadoVisibleAgendada,
  EstadoVisibleRecuperable,
  MetodoPago,
  MotivoCierre,
  Periodo,
  ResultadoCierre,
  TipoDeExcepcion,
} from '@aquagestion/contratos';
import { fechaDeBase, hoyEnLima, horaEnLima } from '../../../comun/fechas';
import { periodoEnPalabras } from '../../../comun/periodo';

/**
 * Las palabras y los formatos de los archivos de los reportes (spec 033, criterio 33): los conceptos, métodos, estados y resultados se escriben en palabras
 * («Mensualidad», «Transferencia», «Faltante»), las fechas como `DD/MM/AAAA` y los meses como «Enero de 2026». Todo en America/Lima y sin depender de la zona del servidor.
 */

export const NOMBRE_DE_CONCEPTO: Readonly<Record<ConceptoMovimiento, string>> = {
  INSCRIPCION: 'Inscripción',
  MENSUALIDAD: 'Mensualidad',
  CLASE_PARTICULAR: 'Clase particular',
  EGRESO_MENOR: 'Egreso menor',
  PAGO_ENTRENADOR: 'Pago a entrenador',
  AJUSTE: 'Ajuste',
};

export const NOMBRE_DE_METODO: Readonly<Record<MetodoPago, string>> = {
  EFECTIVO: 'Efectivo',
  YAPE: 'Yape',
  TRANSFERENCIA: 'Transferencia',
};

export const NOMBRE_DE_RESULTADO: Readonly<Record<ResultadoCierre, string>> = {
  CUADRA: 'Cuadra',
  SOBRANTE: 'Sobrante',
  FALTANTE: 'Faltante',
  MIXTO: 'Sobra y falta',
};

export const NOMBRE_DE_ESTADO_DE_CAJA: Readonly<Record<EstadoCaja, string>> = {
  ABIERTA: 'Abierta',
  CERRADA: 'Cerrada',
};

export const NOMBRE_DE_ESTADO_DE_PAGO: Readonly<Record<EstadoDePagoDeReporte, string>> = {
  PENDIENTE_VERIFICACION: 'Pendiente de verificación',
  RECHAZADO: 'Rechazado',
};

export const NOMBRE_DE_ORIGEN_DE_PAGO_A_ENTRENADOR: Readonly<Record<'DESDE_CAJA' | 'EXTERNO', string>> = {
  DESDE_CAJA: 'Desde la caja',
  EXTERNO: 'Externo',
};

/** Los estados de la mensualidad en palabras (034, R7). */
export const NOMBRE_DE_ESTADO_DE_MENSUALIDAD: Readonly<Record<EstadoMensualidad, string>> = {
  AL_DIA: 'Al día',
  POR_VENCER: 'Por vencer',
  VENCIDO: 'Vencido',
  PENDIENTE_VERIFICACION: 'Pendiente de verificación',
};

/** Las palabras de R10, R13 y R15 (034b): estados de la clase particular y de su pago, tipos de excepción, estados de las habilitaciones y recuperaciones, y motivos y estados de los cierres. */
export const NOMBRE_DE_ESTADO_DE_CLASE_PARTICULAR: Readonly<Record<EstadoClaseParticular, string>> = {
  CREADA: 'Creada',
  AUTORIZADA: 'Autorizada',
  PAGADA: 'Pagada',
  REALIZADA: 'Realizada',
  CANCELADA: 'Cancelada',
};

export const NOMBRE_DE_ESTADO_DEL_PAGO: Readonly<Record<EstadoPago, string>> = {
  PENDIENTE_VERIFICACION: 'Pendiente de verificación',
  CONFIRMADO: 'Confirmado',
  RECHAZADO: 'Rechazado',
};

export const NOMBRE_DE_TIPO_DE_EXCEPCION: Readonly<Record<TipoDeExcepcion, string>> = {
  RECUPERABLE: 'Clase recuperable',
  RECUPERACION: 'Recuperación agendada',
  FUERA_HORARIO: 'Otro horario',
  AJUSTE_MONTO: 'Ajuste de monto',
};

export const NOMBRE_DE_ESTADO_DE_RECUPERABLE: Readonly<Record<EstadoVisibleRecuperable, string>> = {
  VIGENTE: 'Vigente',
  AGOTADA: 'Agotada',
  VENCIDA: 'Vencida',
  ANULADA: 'Anulada',
};

export const NOMBRE_DE_ESTADO_DE_RECUPERACION: Readonly<Record<EstadoVisibleAgendada, string>> = {
  PENDIENTE: 'Pendiente',
  ASISTIDA: 'Asistida',
  FALTA: 'Falta',
  CANCELADA: 'Cancelada',
};

export const NOMBRE_DE_MOTIVO_DE_CIERRE: Readonly<Record<MotivoCierre, string>> = {
  FERIADO: 'Feriado',
  MANTENIMIENTO: 'Mantenimiento',
  OTRO: 'Otro',
};

export const NOMBRE_DE_ESTADO_DE_CIERRE: Readonly<Record<EstadoCierre, string>> = {
  VIGENTE: 'Vigente',
  ANULADO: 'Anulado',
};

const MESES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const;

/** `AAAA-MM-DD` como `DD/MM/AAAA`. */
export function fechaCorta(fecha: string): string {
  const [anio = '', mes = '', dia = ''] = fecha.split('-');
  return `${dia}/${mes}/${anio}`;
}

/** `AAAA-MM` como «Enero de 2026». */
export function mesEnPalabras(mes: string): string {
  const [anio = '', numero = '1'] = mes.split('-');
  return `${MESES[Number(numero) - 1] ?? numero} de ${anio}`;
}

/** Los meses de un cobro en una celda: «Enero de 2026» con uno y «Enero a marzo de 2027» con varios (039b); vacía si el ingreso no tiene meses. */
export function mesesEnPalabras(periodo: Periodo | null): string | null {
  if (periodo === null) return null;
  const texto = periodoEnPalabras(periodo);
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** Un instante como `AAAA-MM-DD HH:MM` de Lima (la fecha y la hora de las celdas de fecha y hora). */
export function fechaYHoraEnLima(instanteIso: string): string {
  const instante = fechaDeBase(new Date(instanteIso));
  return `${hoyEnLima(instante)} ${horaEnLima(instante)}`;
}

/** «Generado el 11/11/2026 a las 10:00 (hora de Lima) por Rosa Alvarez». */
export function textoDeGeneracion(instanteIso: string, quien: { nombres: string; apellidos: string }): string {
  const [fecha = '', hora = ''] = fechaYHoraEnLima(instanteIso).split(' ');
  return `Generado el ${fechaCorta(fecha)} a las ${hora} (hora de Lima) por ${quien.nombres} ${quien.apellidos}`;
}

/** «Del 01/11/2026 al 11/11/2026». */
export function textoDelPeriodo(desde: string, hasta: string): string {
  return `Del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`;
}

/** «De septiembre de 2026 a noviembre de 2026»: el rango de meses `AAAA-MM` de R14 (criterio 33). */
export function textoDelPeriodoEnMeses(desde: string, hasta: string): string {
  const enMinuscula = (texto: string): string => texto.charAt(0).toLowerCase() + texto.slice(1);
  return `De ${enMinuscula(mesEnPalabras(desde))} a ${enMinuscula(mesEnPalabras(hasta))}`;
}
