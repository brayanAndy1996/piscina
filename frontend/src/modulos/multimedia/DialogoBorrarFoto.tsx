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
  /** Se llama al cerrarse el borrado: se borró (`false`) o la API respondió 404 (`true`); quien llama dice qué pasó según el rol. */
  alBorrar: (yaNoEstaba: boolean) => void;
}

/**
 * Confirmar el borrado de una foto (spec 014a, criterio 21; DR-4; 041b, criterio 44). Borrar no se puede deshacer: el archivo se borra de verdad. Un 404
 * cierra el diálogo y vuelve a pedir la lista (DT-17): la foto ya no está, el alumno dejó de estar activo o, para un entrenador, la subió otra persona.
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
        <p className="text-pizarra">
          ¿Borrar la foto del {formatearFecha(foto.subidaEn)} de{' '}
          <strong className="break-words text-noche">{nombre}</strong>? No se puede deshacer.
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
