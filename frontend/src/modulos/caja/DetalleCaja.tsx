import { puede } from '@aquagestion/contratos';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Aviso, Cargando, ESTILO_BOTON, ESTILO_ENLACE } from '../../componentes/ui';
import { useRecienPedida } from '../../lib/base-de-llenado';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario } from '../../lib/fechas';
import { alcanceDe } from '../../lib/permisos';
import { useAnchoDePagina } from '../panel/ancho';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { CierresDeLaCaja } from './CierresDeLaCaja';
import { DialogoCierre } from './DialogoCierre';
import { useDetalleCaja, useHoyEnLima } from './hooks';
import { ListaMovimientos } from './ListaMovimientos';
import { mensajeDeCaja } from './mensajes';
import { ResumenCaja } from './ResumenCaja';

/**
 * `/panel/cajas/:id`: una caja del historial, de solo lectura (HU-27, criterio 41); el administrador puede cerrar aquí la caja abierta de otra persona
 * (030, criterio 32). Quien tiene `VER_REPORTES_FINANCIEROS`.
 */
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
  const [cerrando, setCerrando] = useState(false);
  const [hecho, setHecho] = useState<string | null>(null);
  const [problema, setProblema] = useState<string | null>(null);
  const hoy = useHoyEnLima();
  const caja = consulta.data;
  // "De otro día" se decide con el "hoy" de Lima de esta página, no solo con lo que la API dijo al responder.
  const deOtroDia = caja !== undefined && (caja.deOtroDia || caja.fecha !== hoy);
  // La caja abierta de otra persona: solo el administrador la cierra desde aquí (la propia se usa en «Tu caja»).
  const esDeOtraPersona = caja !== undefined && caja.abiertaPor.id !== usuario.id;
  // Igual que la API (`alcanceDeCajas`): sale de la matriz, no del nombre del rol. Quien ve todas las cajas y puede cerrar cajas, cierra también la de otra persona.
  const puedeCerrarLaDeOtra =
    puede(usuario.rol, 'ABRIR_CERRAR_CAJA') && alcanceDe(usuario.rol, 'VER_REPORTES_FINANCIEROS') === 'TODO';

  /** Un error que dejó la caja distinta de como se veía: la consulta ya se vuelve a pedir; aquí solo se explica y se cierra el diálogo. */
  const alFallar = (error: unknown) => {
    setHecho(null);
    setProblema(mensajeDeCaja(error));
    setCerrando(false);
  };
  const recargar = async () => (await consulta.refetch()).data ?? null;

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

      {hecho ? (
        <p role="status" className="rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito">
          {hecho}
        </p>
      ) : null}
      {problema ? <Alerta>{problema}</Alerta> : null}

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
              {esDeOtraPersona ? (
                // El administrador cierra la caja que otra persona dejó abierta (D-39, criterio 23): el mismo diálogo de cierre.
                puedeCerrarLaDeOtra ? (
                  <div>
                    <button type="button" onClick={() => setCerrando(true)} className={ESTILO_BOTON.primario}>
                      Cerrar caja
                    </button>
                  </div>
                ) : null
              ) : puede(usuario.rol, 'ABRIR_CERRAR_CAJA') ? (
                <Link to="/panel/caja" className={ESTILO_BOTON.primario}>
                  Ir a tu caja
                </Link>
              ) : null}
            </div>
          ) : null}

          <ResumenCaja caja={caja} />
          <CierresDeLaCaja caja={caja} />
          <h2 className="titulo-seccion">Movimientos</h2>
          <ListaMovimientos movimientos={caja.movimientos} />

          {cerrando && caja.estado === 'ABIERTA' && puedeCerrarLaDeOtra ? (
            <DialogoCierre
              caja={caja}
              recargar={recargar}
              alCerrar={() => setCerrando(false)}
              alCerrarLaCaja={() => {
                setProblema(null);
                setHecho('Caja cerrada. Este es el resultado del cierre.');
                setCerrando(false);
              }}
              alFallar={alFallar}
            />
          ) : null}
        </>
      ) : (
        <Cargando texto="Cargando la caja…" />
      )}
    </div>
  );
}
