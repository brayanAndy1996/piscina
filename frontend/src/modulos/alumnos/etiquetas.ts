import { ESTADOS_MENSUALIDAD, type FiltroDeMensualidad } from '@aquagestion/contratos';
import { ETIQUETA_ESTADO_MENSUALIDAD } from '../mensualidades/etiquetas';

/** «Sin mensualidad»: lo que dice la lista de quien no pagó ni este mes ni el anterior (o es inactivo), spec 025a, P-4. */
export const TEXTO_SIN_MENSUALIDAD = 'Sin mensualidad';

/** Las opciones del filtro «Mensualidad»: los cuatro estados de la 010b y «Sin mensualidad», en ese orden. */
export const FILTROS_DE_MENSUALIDAD_CON_ETIQUETA: readonly (readonly [FiltroDeMensualidad, string])[] = [
  ...ESTADOS_MENSUALIDAD.map((estado) => [estado, ETIQUETA_ESTADO_MENSUALIDAD[estado]] as const),
  ['SIN_MENSUALIDAD', TEXTO_SIN_MENSUALIDAD] as const,
];

/** La insignia de la matrícula que ocupa cupo con el pago por confirmar (reserva o Yape en verificación), spec 025b, criterio 30. */
export const TEXTO_PAGO_PENDIENTE = 'Pago pendiente';
