import type { MotivoDescuentoNoAplicable, TipoDescuento } from '@aquagestion/contratos';
import { formatearSoles } from '../../lib/dinero';
import { esErrorDeApi } from '../../api/cliente';

/** Cómo se muestran los códigos de descuento (spec 015, HU-10). La web solo muestra: el descuento y el total los decide la API. */

/** `"10.00"` o `"10"` de un porcentaje como `10 %`; `"20.00"` de un monto fijo como `S/ 20.00`. Todo sobre el texto, sin `number`. */
export function formatearValorDeDescuento(tipo: TipoDescuento, valor: string): string {
  if (tipo === 'MONTO_FIJO') return formatearSoles(valor);
  return `${valor.replace(/\.0+$/, '')} %`;
}

/** El motivo de un 409 `DESCUENTO_NO_APLICABLE` en palabras de la persona (DR-10). Un código desactivado se informa como «no existe». */
export const MENSAJE_DE_MOTIVO: Readonly<Record<MotivoDescuentoNoAplicable, string>> = {
  NO_EXISTE: 'Ese código no existe. Revisa que esté bien escrito.',
  NO_VIGENTE: 'Ese código está fuera de su fecha de vigencia.',
  NO_APLICA_AL_PLAN: 'Ese código no aplica al plan elegido.',
  AGOTADO: 'Ese código ya no tiene usos disponibles.',
  LIMITE_DEL_ALUMNO: 'Este alumno ya usó ese código el máximo de veces.',
};

const MOTIVOS = new Set<string>(Object.keys(MENSAJE_DE_MOTIVO));

/** El motivo de un 409 `DESCUENTO_NO_APLICABLE`, o `null` si el error es otro. */
export function motivoDelError(error: unknown): MotivoDescuentoNoAplicable | null {
  if (!esErrorDeApi(error, 409, 'DESCUENTO_NO_APLICABLE')) return null;
  const detalles: unknown = error.detalles;
  if (typeof detalles !== 'object' || detalles === null || !('motivo' in detalles)) return null;
  const motivo = detalles.motivo;
  return typeof motivo === 'string' && MOTIVOS.has(motivo) ? (motivo as MotivoDescuentoNoAplicable) : null;
}

/** El mensaje de un error al aplicar un código: el del motivo si es un 409 de descuento; si no, `null` para que quien llama decida. */
export function mensajeDeDescuento(error: unknown): string | null {
  const motivo = motivoDelError(error);
  return motivo ? MENSAJE_DE_MOTIVO[motivo] : null;
}
