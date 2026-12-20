import { type MesDeApertura } from '@aquagestion/contratos';
import { z } from 'zod';
import { ErrorDeApi } from '../../api/cliente';
import { formatearDiaYMes, formatearMes, mesAnterior, nombreDelMes, ultimoDiaDelMes } from '../../lib/fechas';

/** Los textos y las reglas de la sección «Inscripción anticipada» de `/panel/clases` (031b, criterio 25). Solo muestran lo que dice la API. */

/** Cuántos días de `mes - 1` quedan desde `ventanaDesde` hasta fin de mes, contado el propio día ("últimos 5 días de diciembre"). */
function diasDeLaVentana(ventanaDesde: string): number {
  const dia = Number(ventanaDesde.slice(8, 10));
  const ultimo = Number(ultimoDiaDelMes(ventanaDesde.slice(0, 7)).slice(8, 10));
  return ultimo - dia + 1;
}

/** El mes `AAAA-MM` en que se abre la inscripción de `mes`: el anterior. */
export function mesDeLaApertura(mes: string): string {
  return mesAnterior(mes);
}

/** El primer y el último día que admite «Abrir desde…»: los del mes anterior al que se abre. Salen del mes, no del reloj del navegador. */
export function limitesDeLaApertura(mes: string): { min: string; max: string } {
  const anterior = mesAnterior(mes);
  return { min: `${anterior}-01`, max: ultimoDiaDelMes(anterior) };
}

/**
 * Lo que está pasando con la inscripción de un mes: «Abiertas desde el 10/12.» o «Las inscripciones para enero se abren el 27/12 (últimos
 * 5 días de diciembre).» (criterio 25). `inscripcionDesde` ya es el menor entre la apertura y la ventana de renovación.
 */
export function textoDeLaApertura(mes: MesDeApertura): string {
  if (mes.abierta) return `Abiertas desde el ${formatearDiaYMes(mes.inscripcionDesde)}.`;
  const nombre = nombreDelMes(mes.mes);
  const desde = formatearDiaYMes(mes.inscripcionDesde);
  if (mes.inscripcionDesde === mes.ventanaDesde) {
    const dias = diasDeLaVentana(mes.ventanaDesde);
    const cola = dias === 1 ? 'último día' : `últimos ${dias} días`;
    const base = `Las inscripciones para ${nombre} se abren el ${desde} (${cola} de ${nombreDelMes(mesAnterior(mes.mes))}).`;
    return mes.abreEl ? `${base} La fecha que elegiste, el ${formatearDiaYMes(mes.abreEl)}, es posterior.` : base;
  }
  return `Las inscripciones para ${nombre} se abren el ${desde}, la fecha que elegiste.`;
}

/** «Abrir hoy» solo sirve si hoy es un día del mes anterior al que se abre (para M+2, todavía no) y la inscripción no está abierta. */
export function sePuedeAbrirHoy(mes: MesDeApertura, hoy: string): boolean {
  return !mes.abierta && hoy.slice(0, 7) === mesAnterior(mes.mes);
}

const detallesMesNoPermitido = z.object({ mesesPermitidos: z.array(z.string()) });

/** El 409 `MES_NO_PERMITIDO`: nombra los meses que sí se pueden programar, como los dice la API. */
export function mensajeMesNoPermitido(error: ErrorDeApi): string {
  const detalles = detallesMesNoPermitido.safeParse(error.detalles);
  if (!detalles.success || detalles.data.mesesPermitidos.length === 0) return error.message;
  const meses = detalles.data.mesesPermitidos.map(formatearMes);
  const lista = meses.length > 1 ? `${meses.slice(0, -1).join(', ')} y ${meses[meses.length - 1]}` : (meses[0] ?? '');
  return `Solo se puede programar la apertura de ${lista}. Actualizamos la lista.`;
}
