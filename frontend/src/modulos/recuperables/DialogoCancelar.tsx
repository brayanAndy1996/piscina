import { cancelarRecuperacionSchema, type ClaseRecuperable, type RecuperacionAgendada } from '@aquagestion/contratos';
import { useRef } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoAreaTexto, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { erroresPorCampo } from '../../lib/errores';
import { formatearMes } from '../../lib/fechas';
import { recuperacionEnTexto } from '../cierres/etiquetas';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useCancelarRecuperacion } from './hooks';
import { esCancelarSinSalida, mensajeDeCancelar } from './mensajes';

interface Propiedades {
  alumnoId: string;
  nombre: string;
  habilitacion: ClaseRecuperable;
  recuperacion: RecuperacionAgendada;
  alCerrar: () => void;
  /** Se llama con la recuperación como quedó. */
  alTerminar: (recuperacion: RecuperacionAgendada) => void;
}

/**
 * «Cancelar» una recuperación agendada (criterio 26 de 018b): con un motivo de 3 a 200 caracteres. La unidad vuelve a estar disponible y el lugar en la
 * clase se libera; cambiar la recuperación es cancelarla y agendar otra. Si la clase ya empezó o ya tiene asistencia, la API lo rechaza y aquí se dice.
 */
export function DialogoCancelar({ alumnoId, nombre, habilitacion, recuperacion, alCerrar, alTerminar }: Propiedades) {
  const { register, handleSubmit, setError, clearErrors, formState } = useForm<{ motivo: string }>({
    defaultValues: { motivo: '' },
  });
  const cancelar = useCancelarRecuperacion(alumnoId);
  const enCurso = useRef(false);
  useAlPerderSesion(cancelar.error);
  const pendiente = cancelar.isPending;
  const sinSalida = cancelar.isError && esCancelarSinSalida(cancelar.error);

  const alEnviar = (campos: { motivo: string }) => {
    if (enCurso.current || pendiente) return;
    const validado = cancelarRecuperacionSchema.safeParse({ motivo: campos.motivo });
    if (!validado.success) {
      setError('motivo', { message: validado.error.issues[0]?.message ?? 'Escribe el motivo de la cancelación.' });
      return;
    }
    enCurso.current = true;
    cancelar.mutate(
      { id: recuperacion.id, datos: validado.data },
      {
        onSuccess: alTerminar,
        onError: (falla) => {
          for (const { campo, mensaje } of erroresPorCampo(falla)) {
            if (campo === 'motivo') setError('motivo', { message: mensaje });
          }
        },
        onSettled: () => {
          enCurso.current = false;
        },
      },
    );
  };

  const errorGeneral =
    cancelar.isError &&
    !esErrorDeApi(cancelar.error, 401) &&
    !esErrorDeCambioDeSesion(cancelar.error) &&
    erroresPorCampo(cancelar.error).length === 0;

  return (
    <Modal titulo="Cancelar recuperación" alCerrar={() => !pendiente && alCerrar()}>
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <p className="text-slate-700">
          Alumno: <strong className="break-words text-slate-900">{nombre}</strong>. Recuperación del{' '}
          {recuperacionEnTexto(recuperacion)}. Al cancelarla, el lugar en la clase se libera y la clase vuelve a estar
          disponible en las clases recuperables de {formatearMes(habilitacion.mesOrigen)}.
        </p>
        <fieldset disabled={pendiente || sinSalida} className="min-w-0">
          <legend className="sr-only">Cancelación de la recuperación</legend>
          <CampoAreaTexto
            etiqueta="Motivo de la cancelación"
            ayuda="De 3 a 200 caracteres. Por ejemplo: «El alumno pidió otro día». Queda en la auditoría."
            error={formState.errors.motivo?.message}
            {...register('motivo', {
              onChange: () => {
                clearErrors('motivo');
                if (cancelar.isError) cancelar.reset();
              },
            })}
          />
        </fieldset>
        {errorGeneral ? <Alerta>{mensajeDeCancelar(cancelar.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={alCerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button type="submit" disabled={pendiente || sinSalida} className={ESTILO_BOTON.peligro}>
            {pendiente ? 'Cancelando…' : 'Confirmar cancelación'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
