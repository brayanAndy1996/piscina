import { useRef } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON } from '../../componentes/ui';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useReactivarCuenta } from './hooks';
import { mensajeDeReactivacion } from './mensajes';

/**
 * «Reactivar cuenta» (043a, criterios 12 y 20 b). Quien lo usa lo mantiene montado: después de reactivar, la cuenta se vuelve a pedir y deja de
 * estar bloqueada, pero el resultado sigue a la vista. La API decide si se puede; `puedeReactivar` solo dice si ofrecer el botón.
 */
export function ReactivarCuenta({ alumnoId, puedeReactivar }: { alumnoId: string; puedeReactivar: boolean }) {
  const reactivar = useReactivarCuenta(alumnoId);
  const enCurso = useRef(false);
  useAlPerderSesion(reactivar.error);

  if (reactivar.isSuccess) {
    return (
      <p
        role="status"
        className="rounded-control border border-exito/30 bg-exito-fondo px-3 py-2 text-sm font-semibold text-exito"
      >
        {reactivar.data.reactivada
          ? 'Se reactivó la cuenta. Ya puede entrar sin volver a ingresar.'
          : 'La cuenta ya no estaba bloqueada.'}
      </p>
    );
  }

  const pulsar = () => {
    // Dos clics en el mismo paso, antes de que el botón se pinte desactivado: el segundo no envía nada.
    if (enCurso.current) return;
    enCurso.current = true;
    reactivar.mutate(undefined, {
      onSettled: () => {
        enCurso.current = false;
      },
    });
  };
  const error =
    reactivar.isError && !esErrorDeApi(reactivar.error, 401) && !esErrorDeCambioDeSesion(reactivar.error)
      ? mensajeDeReactivacion(reactivar.error)
      : null;
  if (!puedeReactivar && error === null) return null;

  return (
    <div className="space-y-2">
      {error ? <Alerta>{error}</Alerta> : null}
      {puedeReactivar ? (
        <button type="button" onClick={pulsar} disabled={reactivar.isPending} className={ESTILO_BOTON.primario}>
          {reactivar.isPending ? 'Reactivando…' : 'Reactivar cuenta'}
        </button>
      ) : null}
    </div>
  );
}
