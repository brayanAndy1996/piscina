import type { RecuperacionAgendada } from '@aquagestion/contratos';
import { useRef } from 'react';
import { esErrorDeApi } from '../../../api/cliente';
import { Alerta, ESTILO_BOTON, Modal } from '../../../componentes/ui';
import { recuperacionEnTexto } from '../../cierres/etiquetas';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../../sesion/hooks';
import { useCambiarClasesExtra } from './hooks';
import { esSinSalida, mensajeDeClasesExtra } from './mensajes';

interface Propiedades {
  alumnoId: string;
  nombre: string;
  extra: RecuperacionAgendada;
  alCerrar: () => void;
  alTerminar: (mensaje: string) => void;
}

/** «Quitar» una clase extra (spec 045a, criterio 10): libera el lugar, sin motivo. Si ya empezó o el alumno asistió, la API lo rechaza y aquí se dice. */
export function DialogoQuitarExtra({ alumnoId, nombre, extra, alCerrar, alTerminar }: Propiedades) {
  const cambiar = useCambiarClasesExtra(alumnoId);
  const enCurso = useRef(false);
  useAlPerderSesion(cambiar.error);
  const pendiente = cambiar.isPending;
  const sinSalida = cambiar.isError && esSinSalida(cambiar.error);

  const quitar = () => {
    if (enCurso.current || pendiente) return;
    enCurso.current = true;
    cambiar.mutate(
      { asignar: [], quitar: [extra.id] },
      {
        onSuccess: () => alTerminar('Se quitó la clase extra.'),
        onSettled: () => {
          enCurso.current = false;
        },
      },
    );
  };

  return (
    <Modal titulo="Quitar clase extra" alCerrar={() => !pendiente && alCerrar()}>
      <div className="mt-2 space-y-4">
        <p className="text-pizarra">
          Vas a quitar la clase extra del {recuperacionEnTexto(extra)} de{' '}
          <strong className="break-words text-noche">{nombre}</strong>. Su lugar en esa clase queda libre.
        </p>
        {cambiar.isError && !esErrorDeApi(cambiar.error, 401) && !esErrorDeCambioDeSesion(cambiar.error) ? (
          <Alerta>{mensajeDeClasesExtra(cambiar.error, 'quitar')}</Alerta>
        ) : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={alCerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button type="button" onClick={quitar} disabled={pendiente || sinSalida} className={ESTILO_BOTON.peligro}>
            {pendiente ? 'Quitando…' : 'Quitar clase extra'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
