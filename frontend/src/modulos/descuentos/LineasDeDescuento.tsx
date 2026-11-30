import type { DescuentoAplicado } from '@aquagestion/contratos';
import { formatearSoles } from '../../lib/dinero';
import { formatearValorDeDescuento } from './formato';

/**
 * Las líneas del descuento aplicado (HU-10, DR-9): «Precio S/ 42.00 · Descuento VERANO10 (10 %) −S/ 4.00 · Total S/ 38.00». Todo viene de la API; la web no
 * calcula nada. El monto descontado es la diferencia entre los totales redondeados.
 */
export function LineasDeDescuento({ descuento, className = '' }: { descuento: DescuentoAplicado; className?: string }) {
  return (
    <dl aria-label="Descuento aplicado" className={`space-y-0.5 text-sm text-slate-800 ${className}`}>
      <div className="flex justify-between gap-4">
        <dt>Precio</dt>
        <dd>{formatearSoles(descuento.totalSinDescuento)}</dd>
      </div>
      <div className="flex justify-between gap-4 text-emerald-900">
        <dt className="break-all">
          Descuento {descuento.codigo} ({formatearValorDeDescuento(descuento.tipo, descuento.valor)})
        </dt>
        <dd className="shrink-0">−{formatearSoles(descuento.montoDescontado)}</dd>
      </div>
      <div className="flex justify-between gap-4 font-semibold text-slate-900">
        <dt>Total</dt>
        <dd>{formatearSoles(descuento.total)}</dd>
      </div>
    </dl>
  );
}
