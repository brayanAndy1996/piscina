import { Alerta, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useQuitarQrYape } from './hooks';

/** Confirmación de «Quitar QR» (lote 037b, criterio 6.8). Un fallo deja el diálogo abierto con su mensaje. */
export function DialogoQuitarQrYape({ alCerrar, alQuitar }: { alCerrar: () => void; alQuitar: () => void }) {
  const quitar = useQuitarQrYape();
  useAlPerderSesion(quitar.error);

  function confirmar() {
    quitar.mutate(undefined, {
      onSuccess: () => {
        alQuitar();
        alCerrar();
      },
    });
  }

  return (
    <Modal titulo="¿Quitar el QR de Yape?" alCerrar={alCerrar}>
      <p className="mt-2 text-pizarra">Quienes paguen verán solo el número de Yape.</p>
      {quitar.isError && !esErrorDeCambioDeSesion(quitar.error) ? (
        <div className="mt-4">
          <Alerta>{mensajeGeneral(quitar.error)}</Alerta>
        </div>
      ) : null}
      <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={alCerrar} className={ESTILO_BOTON.secundario}>
          Cancelar
        </button>
        <button type="button" onClick={confirmar} disabled={quitar.isPending} className={ESTILO_BOTON.peligro}>
          {quitar.isPending ? 'Quitando…' : 'Quitar'}
        </button>
      </div>
    </Modal>
  );
}
