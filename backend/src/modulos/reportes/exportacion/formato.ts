import type { ConceptoMovimiento, EstadoCaja, MetodoPago, ResultadoCierre } from '@aquagestion/contratos';
import { fechaDeBase, hoyEnLima, horaEnLima } from '../../../comun/fechas';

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
};

export const NOMBRE_DE_ESTADO_DE_CAJA: Readonly<Record<EstadoCaja, string>> = {
  ABIERTA: 'Abierta',
  CERRADA: 'Cerrada',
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
