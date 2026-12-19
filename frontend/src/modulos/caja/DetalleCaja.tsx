import { puede } from '@aquagestion/contratos';
import { Link, useParams } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Aviso, Cargando, ESTILO_BOTON, ESTILO_ENLACE } from '../../componentes/ui';
import { useRecienPedida } from '../../lib/base-de-llenado';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario } from '../../lib/fechas';
import { useAnchoDePagina } from '../panel/ancho';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { CierresDeLaCaja } from './CierresDeLaCaja';
import { useDetalleCaja, useHoyEnLima } from './hooks';
import { ListaMovimientos } from './ListaMovimientos';
import { ResumenCaja } from './ResumenCaja';

/** `/panel/cajas/:id`: una caja del historial, de solo lectura (HU-27, criterio 41). Quien tiene `VER_REPORTES_FINANCIEROS`. */
export function DetalleCaja() {
  const { id = '' } = useParams();
  return (
    <RequierePermiso permiso="VER_REPORTES_FINANCIEROS">
      {/* La ruta no desmonta la página cuando solo cambia el id: con la `key`, cada caja empieza de cero (criterio 56, DT-16). */}
      <ContenidoDelDetalle key={id} id={id} />
    </RequierePermiso>
  );
}

function VolverAlHistorial() {
  return (
    <Link to="/panel/cajas" className={ESTILO_ENLACE}>
      ← Volver al historial de caja
    </Link>
  );
}

function ContenidoDelDetalle({ id }: { id: string }) {
  useAnchoDePagina('amplio');
  const usuario = useUsuario();
  const consulta = useDetalleCaja(id);
  useAlPerderSesion(consulta.error);
  const verCaja = useRecienPedida(consulta);
  const hoy = useHoyEnLima();
  const caja = consulta.data;
  // "De otro día" se decide con el "hoy" de Lima de esta página, no solo con lo que la API dijo al responder.
  const deOtroDia = caja !== undefined && (caja.deOtroDia || caja.fecha !== hoy);

  if (consulta.isError && !verCaja) {
    return (
      <div className="flex flex-col gap-4">
        <VolverAlHistorial />
        <h1 className="titulo-pagina">Detalle de la caja</h1>
        {esErrorDeApi(consulta.error, 404) ? (
          <Alerta>No se encontró la caja. Puede que no exista o que no tengas acceso a ella.</Alerta>
        ) : (
          <div className="space-y-3">
            {esErrorDeApi(consulta.error, 401) ? null : (
              <Alerta>No se pudo cargar la caja. {mensajeGeneral(consulta.error)}</Alerta>
            )}
            <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
              Reintentar
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <VolverAlHistorial />
      <h1 className="titulo-pagina">Detalle de la caja</h1>

      {verCaja && caja !== undefined ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar la caja. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}

          {caja.estado === 'ABIERTA' ? (
            <div className="space-y-3">
              {deOtroDia ? (
                <Aviso>
                  La caja del {formatearFechaCalendario(caja.fecha)} sigue abierta. No admite egresos ni cobros: solo se
                  puede cerrar.
                </Aviso>
              ) : null}
              {puede(usuario.rol, 'ABRIR_CERRAR_CAJA') ? (
                <Link to="/panel/caja" className={ESTILO_BOTON.primario}>
                  Ir a la caja del día
                </Link>
              ) : null}
            </div>
          ) : null}

          <ResumenCaja caja={caja} />
          <CierresDeLaCaja caja={caja} />
          <h2 className="titulo-seccion">Movimientos</h2>
          <ListaMovimientos movimientos={caja.movimientos} />
        </>
      ) : (
        <Cargando texto="Cargando la caja…" />
      )}
    </div>
  );
}
