/** El motivo de un cierre: el mismo que lleva el cierre (spec 018b, criterio 35). */
export type MotivoDeCierre = 'FERIADO' | 'MANTENIMIENTO' | 'OTRO';

const TEXTO_DEL_MOTIVO: Readonly<Record<MotivoDeCierre, string>> = {
  FERIADO: 'feriado',
  MANTENIMIENTO: 'mantenimiento',
  OTRO: 'otro motivo',
};

/**
 * El `motivo_cancelacion` de una agendada cancelada por un cierre: «Cierre del DD/MM/AAAA: feriado» (de 30 a 36 caracteres, dentro del `CHECK` de 3 a 200 de la
 * columna). `fecha` es la fecha de Lima del cierre en `AAAA-MM-DD`. Sin el detalle del cierre. Función pura.
 */
export function motivoDeCancelacionPorCierre(cierre: {
  readonly fecha: string;
  readonly motivo: MotivoDeCierre;
}): string {
  const [anio = '', mes = '', dia = ''] = cierre.fecha.split('-');
  return `Cierre del ${dia}/${mes}/${anio}: ${TEXTO_DEL_MOTIVO[cierre.motivo]}`;
}
