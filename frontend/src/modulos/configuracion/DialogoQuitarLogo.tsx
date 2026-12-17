import { Alerta, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useQuitarLogo } from './hooks';

/**
 * Confirmación de «Quitar logo» (spec 022a, criterio 23; PQ-3): la academia vuelve al distintivo genérico. Al confirmar, la cabecera y la
 * vista previa lo muestran enseguida. Un fallo deja el diálogo abierto con su mensaje: «Quitar» vuelve a intentarlo.
 */
export function DialogoQuitarLogo({ alCerrar, alQuitar }: { alCerrar: () => void; alQuitar: () => void }) {
  const quitar = useQuitarLogo();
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
    <Modal titulo="¿Quitar el logo?" alCerrar={alCerrar}>
      <p className="mt-2 text-pizarra">Tu academia volverá a mostrar el distintivo genérico.</p>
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
