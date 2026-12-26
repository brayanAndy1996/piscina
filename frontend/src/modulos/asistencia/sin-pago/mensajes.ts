import { esErrorDeApi } from '../../../api/cliente';
import { mensajeGeneral, TEXTO_ALUMNO_NO_ENCONTRADO } from '../../../lib/errores';

/** Los textos de la asistencia sin pago (spec 043b). Todo en español y sin códigos. */

/** «1 clase», «3 clases». */
export function textoDeCantidadDeClases(cantidad: number): string {
  return `${cantidad} ${cantidad === 1 ? 'clase' : 'clases'}`;
}

/** El aviso de «Renovar» del mes en curso (criterio 38). */
export function textoDeClasesPorDescontar(cantidad: number): string {
  return `Ya asistió a ${textoDeCantidadDeClases(cantidad)} sin pagar: ${cantidad === 1 ? 'se descuenta' : 'se descuentan'} de este mes.`;
}

/** En el resultado rojo, con el permiso agotado o retirado (criterio 28). */
export function textoDePermisoQueNoSirve({ usadas, tope }: { usadas: number; tope: number }): string {
  if (usadas >= tope) return `Ya usó ${tope === 1 ? 'la clase' : `las ${tope} clases`} de su permiso.`;
  return `Se le quitó el permiso para asistir sin pago (había usado ${usadas} de ${tope}).`;
}

/** Cuántas asistencias sin pago quedaron marcadas como avisadas. */
export function textoDeAvisadas(avisadas: number, nombre: string): string {
  if (avisadas === 0) return `Las asistencias de ${nombre} ya estaban avisadas.`;
  return `Marcaste como ${avisadas === 1 ? 'avisada 1 asistencia' : `avisadas ${avisadas} asistencias`} de ${nombre}.`;
}

/** El 409 del permiso que ya usó más clases de las que se piden: se muestra en el campo del diálogo. */
export function usadasDeTopeMenor(error: unknown): number | null {
  if (!esErrorDeApi(error, 409, 'TOPE_MENOR_A_LO_USADO')) return null;
  const usadas = (error.detalles as { usadas?: unknown } | null | undefined)?.usadas;
  return typeof usadas === 'number' ? usadas : null;
}

export function mensajeDePermiso(error: unknown): string {
  if (esErrorDeApi(error, 409, 'MENSUALIDAD_VIGENTE')) return 'Ya tiene pagado este mes: no necesita permiso.';
  if (esErrorDeApi(error, 409, 'ALUMNO_INACTIVO')) return 'El alumno está inactivo y no puede asistir sin pagar.';
  if (esErrorDeApi(error, 409, 'SIN_HORARIO_PREVIO')) {
    return 'No tiene un horario anterior al que asistir. Inscríbelo o renueva su mensualidad.';
  }
  const usadas = usadasDeTopeMenor(error);
  if (usadas !== null) return `Ya usó ${textoDeCantidadDeClases(usadas)} de su permiso: no puede ser menos.`;
  if (esErrorDeApi(error, 404)) return TEXTO_ALUMNO_NO_ENCONTRADO;
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para hacer esto.';
  return mensajeGeneral(error);
}

export function mensajeDeAviso(error: unknown): string {
  if (esErrorDeApi(error, 404)) return 'No encontramos esas asistencias. Revisa la lista y vuelve a intentarlo.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para hacer esto.';
  return mensajeGeneral(error);
}
