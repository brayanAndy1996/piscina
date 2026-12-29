import type { Periodo } from '@aquagestion/contratos';
import { formatearPeriodo } from '../../lib/fechas';

/** La columna «Mes» de R2, R8 y R9 (039, criterio 26): «ene. 2027», o «ene. a mar. 2027» sin partirse. Una clase particular sin mes, «—». */
export function CeldaDePeriodo({ periodo }: { periodo: Periodo | null }) {
  if (periodo === null) return '—';
  return <span className="whitespace-nowrap">{formatearPeriodo(periodo, 'corta')}</span>;
}
