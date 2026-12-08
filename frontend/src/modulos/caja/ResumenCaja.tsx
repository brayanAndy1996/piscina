import type { Caja } from '@aquagestion/contratos';
import { Insignia, MontoAnimado, retrasoEscalonado } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { formatearFechaCalendario, formatearHora } from '../../lib/fechas';

const TITULO_ESPERADO = { yape: 'Yape esperado', transferencia: 'Transferencia esperada' } as const;

/**
 * Los datos de la caja y su resumen por método (HU-26, HU-27; criterio 38 b de 006): quién la abrió y cuándo, el monto inicial y, por
 * método, lo que entró y lo que se espera. Yape y transferencia se registran, pero no suman al efectivo del cajón (D-04, sección 4.3).
 * Las barras por método van solo en el inicio de recepción (DT-23 de 021b): aquí cada tarjeta ya trae sus montos en texto.
 */
export function ResumenCaja({ caja }: { caja: Caja }) {
  const { resumen } = caja;
  return (
    <section aria-label="Resumen de la caja" className="seccion space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="titulo-seccion tabular-nums">Caja del {formatearFechaCalendario(caja.fecha)}</h2>
          <p className="mt-1 break-words text-sm tabular-nums text-pizarra">
            Abierta por {caja.abiertaPor.nombres} {caja.abiertaPor.apellidos} a las {formatearHora(caja.abiertaEn)}
          </p>
        </div>
        <Insignia color={caja.estado === 'ABIERTA' ? 'verde' : 'gris'}>
          {caja.estado === 'ABIERTA' ? 'Abierta' : 'Cerrada'}
        </Insignia>
      </div>

      <ul className="grid gap-4 sm:grid-cols-3">
        <li className="tarjeta destacada animate-entrar p-4" style={retrasoEscalonado(0)}>
          <h3 className="titulo-tarjeta">Efectivo esperado</h3>
          <p className="mt-1 text-2xl font-extrabold text-noche sm:text-3xl">
            <MontoAnimado monto={resumen.esperado.efectivo} />
          </p>
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 text-sm text-pizarra">
            <dt>Monto inicial</dt>
            <dd className="tabular-nums">{formatearSoles(caja.montoInicial)}</dd>
            <dt>Ingresos</dt>
            <dd className="tabular-nums">{formatearSoles(resumen.ingresos.efectivo)}</dd>
            <dt>Egresos</dt>
            <dd className="tabular-nums">{formatearSoles(resumen.egresos.efectivo)}</dd>
          </dl>
        </li>
        {(['yape', 'transferencia'] as const).map((metodo, indice) => (
          <li key={metodo} className="tarjeta animate-entrar p-4" style={retrasoEscalonado(indice + 1)}>
            <h3 className="titulo-tarjeta">{TITULO_ESPERADO[metodo]}</h3>
            <p className="mt-1 text-2xl font-extrabold text-noche sm:text-3xl">
              <MontoAnimado monto={resumen.esperado[metodo]} />
            </p>
            <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 text-sm text-pizarra">
              <dt>Ingresos</dt>
              <dd className="tabular-nums">{formatearSoles(resumen.ingresos[metodo])}</dd>
            </dl>
          </li>
        ))}
      </ul>
      <p className="text-sm text-pizarra">
        Yape y transferencia se registran en la caja, pero no suman al efectivo que debe haber en el cajón.
      </p>
    </section>
  );
}
