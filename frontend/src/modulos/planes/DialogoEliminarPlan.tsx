import type { Plan } from '@aquagestion/contratos';
import { useEffect, useRef } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useActualizarPlan, useEliminarPlan } from './hooks';

interface Propiedades {
  plan: Plan;
  alCerrar: () => void;
  /** Se cierra la ventana y se dice qué pasó (eliminado, desactivado o ya no existía). */
  alTerminar: (texto: string) => void;
}

/**
 * «Eliminar» un plan (lote 037, criterio 7.5; D-43): confirma y manda el `DELETE`. La web no sabe de antemano si el plan tuvo alumnos (DT-7):
 * lo dice la API, y entonces, si está activo, se ofrece desactivarlo con el `PATCH` de siempre.
 */
export function DialogoEliminarPlan({ plan, alCerrar, alTerminar }: Propiedades) {
  const eliminar = useEliminarPlan();
  const desactivar = useActualizarPlan();
  useAlPerderSesion(eliminar.error, desactivar.error);
  const pendiente = eliminar.isPending || desactivar.isPending;

  const conMatriculas = esErrorDeApi(eliminar.error, 409, 'PLAN_CON_MATRICULAS');
  // Con un 409 no hay nada que reintentar: la ventana solo se cierra (o desactiva).
  const rechazado = conMatriculas || esErrorDeApi(eliminar.error, 409, 'PLAN_EN_CODIGO_DE_DESCUENTO');
  const fallo = desactivar.error ?? eliminar.error;
  const mensaje =
    fallo === null || esErrorDeApi(fallo, 401) || esErrorDeCambioDeSesion(fallo) ? null : mensajeGeneral(fallo);

  // Con el 409, «Eliminar» desaparece (y «Desactivar» se apaga mientras guarda): el foco no debe caer al `body`.
  const botonCerrar = useRef<HTMLButtonElement>(null);
  const botonDesactivar = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (rechazado && !pendiente) (botonDesactivar.current ?? botonCerrar.current)?.focus();
  }, [rechazado, pendiente]);

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  const confirmar = () => {
    eliminar.mutate(plan.id, {
      onSuccess: () => alTerminar(`Plan «${plan.nombre}» eliminado.`),
      onError: (error) => {
        if (esErrorDeApi(error, 404)) alTerminar(`El plan «${plan.nombre}» ya no existe.`);
      },
    });
  };

  return (
    <Modal titulo="Eliminar plan" alCerrar={cerrar}>
      <div className="mt-3 space-y-4">
        {rechazado ? null : (
          <p className="break-words text-noche">
            ¿Eliminar el plan {plan.nombre}? Solo se elimina un plan que nunca tuvo alumnos. No se puede deshacer.
          </p>
        )}
        {mensaje ? <Alerta>{mensaje}</Alerta> : null}
        {conMatriculas && !plan.activo ? <p className="text-noche">Este plan ya está desactivado.</p> : null}
        <div className="flex flex-wrap justify-end gap-3">
          <button
            ref={botonCerrar}
            type="button"
            disabled={pendiente}
            onClick={cerrar}
            className={ESTILO_BOTON.secundario}
          >
            {rechazado ? 'Cerrar' : 'Cancelar'}
          </button>
          {conMatriculas && plan.activo ? (
            <button
              ref={botonDesactivar}
              type="button"
              disabled={pendiente}
              onClick={() =>
                desactivar.mutate(
                  { id: plan.id, cambios: { activo: false } },
                  { onSuccess: () => alTerminar(`Plan «${plan.nombre}» desactivado.`) },
                )
              }
              className={ESTILO_BOTON.primario}
            >
              {desactivar.isPending ? 'Desactivando…' : 'Desactivar'}
            </button>
          ) : null}
          {rechazado ? null : (
            <button type="button" disabled={pendiente} onClick={confirmar} className={ESTILO_BOTON.peligro}>
              {eliminar.isPending ? 'Eliminando…' : 'Eliminar'}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
