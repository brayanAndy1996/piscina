import { type Periodo, periodoDeMeses } from '@aquagestion/contratos';

/**
 * El periodo de un cobro (spec 039, criterio 18; DT-10): sus meses seguidos desde el primero, como lo muestran las respuestas, y en palabras para los correos y los archivos.
 * Funciones puras: no dependen del reloj ni de la zona del proceso.
 */

/** Lo que hace falta de un cobro para saber qué meses cubre: el primero y cuántos. */
export interface MesesDeUnCobro {
  readonly anio: number;
  readonly mes: number;
  readonly meses: number;
}

/** `{ desde, hasta, cantidad }` de un cobro. */
export function periodoDelCobro({ anio, mes, meses }: MesesDeUnCobro): Periodo {
  return periodoDeMeses(`${String(anio).padStart(4, '0')}-${String(mes).padStart(2, '0')}`, meses);
}

const NOMBRES_DE_MES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
] as const;

const partes = (texto: string): { nombre: string; anio: string } => {
  const [anio = '', numero = ''] = texto.split('-');
  return { nombre: NOMBRES_DE_MES[Number(numero) - 1] ?? numero, anio };
};

/** «diciembre de 2026», «enero a marzo de 2027» o «noviembre de 2026 a febrero de 2027». */
export function periodoEnPalabras({ desde, hasta, cantidad }: Periodo): string {
  const primero = partes(desde);
  if (cantidad === 1) return `${primero.nombre} de ${primero.anio}`;
  const ultimo = partes(hasta);
  return primero.anio === ultimo.anio
    ? `${primero.nombre} a ${ultimo.nombre} de ${ultimo.anio}`
    : `${primero.nombre} de ${primero.anio} a ${ultimo.nombre} de ${ultimo.anio}`;
}
