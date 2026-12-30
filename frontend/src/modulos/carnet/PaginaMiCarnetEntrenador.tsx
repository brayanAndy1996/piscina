import { useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, ESTILO_ENLACE } from '../../componentes/ui';
import { DialogoFoto } from '../foto/DialogoFoto';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { BotonDescargarPdfDeEntrenador } from './BotonDescargarPdf';
import { useMiCarnetDeEntrenador } from './hooks';
import { mensajeDeCarnetDeEntrenador } from './mensajes';
import { VistaCarnetEntrenador } from './VistaCarnetEntrenador';

/**
 * `/panel/mi-carnet-de-entrenador`: el carnet del propio entrenador (spec 047a, criterios 25 y 27), con el QR grande, «Descargar PDF» y «Agregar
 * foto» o «Cambiar foto» (D-44.2: la suya no necesita aprobación). No pide ningún id: la API usa la sesión.
 */
export function PaginaMiCarnetEntrenador() {
  return (
    <RequierePermiso permiso="MI_CARNET_DE_ENTRENADOR">
      <ContenidoMiCarnet />
    </RequierePermiso>
  );
}

function ContenidoMiCarnet() {
  const consulta = useMiCarnetDeEntrenador();
  useAlPerderSesion(consulta.error);
  const [eligiendoFoto, setEligiendoFoto] = useState(false);
  const [guardada, setGuardada] = useState(false);
  // Ante un 401 o 403 no queda ningún dato a la vista, ni el que ya se había cargado.
  const sinAcceso = esErrorDeApi(consulta.error, 401) || esErrorDeApi(consulta.error, 403);
  const carnet = sinAcceso ? undefined : consulta.data;
  const titulo = carnet?.foto ? 'Cambiar foto' : 'Agregar foto';

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <h1 className="titulo-pagina">Mi carnet</h1>

      {guardada && carnet ? (
        <p role="status" className="rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito">
          Se guardó tu foto.
        </p>
      ) : null}

      {carnet ? (
        <>
          {consulta.isError ? (
            <Alerta>No pudimos actualizar tu carnet. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          <VistaCarnetEntrenador
            carnet={carnet}
            acciones={
              <>
                <BotonDescargarPdfDeEntrenador entrenadorId={null} />
                <button
                  type="button"
                  onClick={() => {
                    setGuardada(false);
                    setEligiendoFoto(true);
                  }}
                  className={ESTILO_BOTON.secundario}
                >
                  {titulo}
                </button>
              </>
            }
          />
          {eligiendoFoto ? (
            <DialogoFoto
              titulo={titulo}
              destino={{ tipo: 'mi-carnet' }}
              nombre={`${carnet.entrenador.nombres} ${carnet.entrenador.apellidos}`}
              alCerrar={() => setEligiendoFoto(false)}
              alGuardar={() => {
                setEligiendoFoto(false);
                setGuardada(true);
              }}
            />
          ) : null}
        </>
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-3">
            <Alerta>{mensajeDeCarnetDeEntrenador(consulta.error)}</Alerta>
            <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
              Volver a intentar
            </button>
          </div>
        )
      ) : (
        <Cargando texto="Cargando tu carnet…" />
      )}
    </div>
  );
}
