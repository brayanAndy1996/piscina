import { type MiPago } from '@aquagestion/contratos';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON, Insignia } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario } from '../../lib/fechas';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { formatearPeriodo } from './formato';
import { useMisPagos } from './hooks';

/**
 * `/panel/mis-pagos`: los pagos que recibió el entrenador, en solo lectura (HU-39, criterio 24 de 019). Cada uno dice el periodo, la fecha, el
 * concepto, el monto y si está «Cancelado» (pagado) o «Anulado» (registrado por error, con el monto tachado). No muestra de dónde salió el
 * dinero, quién lo registró ni el motivo de una anulación (DR-11): la API tampoco los envía.
 */
export function PaginaMisPagos() {
  return (
    <RequierePermiso permiso="VER_PAGOS_RECIBIDOS" alcance="PROPIO">
      <ContenidoMisPagos />
    </RequierePermiso>
  );
}

function ContenidoMisPagos() {
  const consulta = useMisPagos();
  useAlPerderSesion(consulta.error);
  const pagos = consulta.data;

  return (
    <div className="space-y-4">
      <Link to="/panel" className="inline-block text-sky-800 underline">
        ← Volver al inicio
      </Link>
      <h1 className="text-2xl font-semibold text-slate-900">Mis pagos</h1>
      <p className="text-slate-700">
        Los pagos que la academia registró a tu nombre. «Cancelado» quiere decir que ya se te pagó; «Anulado», que se
        registró por error y no cuenta.
      </p>

      {pagos ? (
        pagos.length === 0 ? (
          <p className="rounded-2xl bg-white p-6 text-center text-slate-700 ring-1 ring-sky-100">
            Todavía no tienes pagos registrados.
          </p>
        ) : (
          <ul aria-label="Mis pagos" className="space-y-3">
            {pagos.map((pago) => (
              <li key={pago.id}>
                <TarjetaDeMiPago pago={pago} />
              </li>
            ))}
          </ul>
        )
      ) : consulta.isError ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) ? null : (
            <Alerta>No se pudieron cargar tus pagos. {mensajeGeneral(consulta.error)}</Alerta>
          )}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : (
        <p role="status" className="text-slate-700">
          Cargando tus pagos…
        </p>
      )}
    </div>
  );
}

function TarjetaDeMiPago({ pago }: { pago: MiPago }) {
  const anulado = pago.estado === 'ANULADO';
  return (
    <article className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-sky-100">
      <div className="min-w-0 space-y-1">
        <p className="break-words font-semibold text-slate-900">{pago.concepto}</p>
        <p className="text-sm text-slate-700">
          Periodo {formatearPeriodo(pago.periodo)} · Pagado el {formatearFechaCalendario(pago.fechaPago)}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <Insignia color={anulado ? 'gris' : 'verde'}>{anulado ? 'Anulado' : 'Cancelado'}</Insignia>
        <p className={`text-right font-semibold text-slate-900 ${anulado ? 'line-through' : ''}`}>
          {formatearSoles(pago.monto)}
        </p>
      </div>
    </article>
  );
}
