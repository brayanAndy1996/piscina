import type { Multimedia } from '@aquagestion/contratos';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { formatearFecha } from '../../lib/fechas';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useBorrarFoto } from './hooks';
import { mensajeDeBorrar } from './mensajes';

interface Propiedades {
  foto: Multimedia;
  nombre: string;
  alCerrar: () => void;
  /** Se llama cuando la foto ya no está: se borró, o ya la había borrado otra persona (404). */
  alBorrar: (yaNoEstaba: boolean) => void;
}

/**
 * Confirmar el borrado de una foto (spec 014a, criterio 21; DR-4). Borrar no se puede deshacer: el archivo se borra de verdad. Un 404 (otra persona
 * ya la había borrado, o el alumno dejó de ser suyo) se trata como hecho: la foto ya no está (DT-17).
 */
export function DialogoBorrarFoto({ foto, nombre, alCerrar, alBorrar }: Propiedades) {
  const borrar = useBorrarFoto();
  useAlPerderSesion(borrar.error);
  const pendiente = borrar.isPending;
  const errorGeneral = borrar.isError && !esErrorDeApi(borrar.error, 401) && !esErrorDeCambioDeSesion(borrar.error);

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };
  const confirmar = () => {
    if (pendiente) return;
    borrar.mutate(foto.id, {
      onSuccess: () => alBorrar(false),
      onError: (falla) => {
        if (esErrorDeApi(falla, 404)) alBorrar(true);
      },
    });
  };

  return (
    <Modal titulo="Borrar la foto" alCerrar={cerrar}>
      <div className="mt-2 space-y-4">
        <p className="text-slate-700">
          ¿Borrar la foto del {formatearFecha(foto.subidaEn)} de{' '}
          <strong className="break-words text-slate-900">{nombre}</strong>? No se puede deshacer.
        </p>
        {errorGeneral && !esErrorDeApi(borrar.error, 404) ? <Alerta>{mensajeDeBorrar(borrar.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            Volver
          </button>
          <button type="button" onClick={confirmar} disabled={pendiente} className={ESTILO_BOTON.peligro}>
            {pendiente ? 'Borrando…' : 'Borrar la foto'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
