import { anularRecuperablesSchema, type ClaseRecuperable } from '@aquagestion/contratos';
import { useRef } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoAreaTexto, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { erroresPorCampo } from '../../lib/errores';
import { formatearFechaCalendario, formatearMes } from '../../lib/fechas';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useAnularRecuperables } from './hooks';
import { esAnularSinSalida, mensajeDeAnular } from './mensajes';

interface Propiedades {
  alumnoId: string;
  nombre: string;
  habilitacion: ClaseRecuperable;
  alCerrar: () => void;
  /** Se llama con la habilitación como quedó. */
  alTerminar: (claseRecuperable: ClaseRecuperable) => void;
}

/**
 * «Anular» unas clases pasadas (la habilitación del criterio 8 de 018a): con un motivo de 3 a 200 caracteres. Solo si no tiene clases usadas; la API lo decide.
 * Después, las clases no usadas de ese mes se pueden pasar otra vez. No hay clave: anular dos veces responde lo mismo.
 */
export function DialogoAnular({ alumnoId, nombre, habilitacion, alCerrar, alTerminar }: Propiedades) {
  const { register, handleSubmit, setError, clearErrors, formState } = useForm<{ motivo: string }>({
    defaultValues: { motivo: '' },
  });
  const anular = useAnularRecuperables(alumnoId);
  const enCurso = useRef(false);
  useAlPerderSesion(anular.error);
  const pendiente = anular.isPending;
  const sinSalida = anular.isError && esAnularSinSalida(anular.error);
  const una = habilitacion.cantidad === 1;

  const alEnviar = (campos: { motivo: string }) => {
    if (enCurso.current || pendiente) return;
    const validado = anularRecuperablesSchema.safeParse({ motivo: campos.motivo });
    if (!validado.success) {
      setError('motivo', { message: validado.error.issues[0]?.message ?? 'Escribe el motivo de la anulación.' });
      return;
    }
    enCurso.current = true;
    anular.mutate(
      { id: habilitacion.id, datos: validado.data },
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
    anular.isError &&
    !esErrorDeApi(anular.error, 401) &&
    !esErrorDeCambioDeSesion(anular.error) &&
    erroresPorCampo(anular.error).length === 0;

  return (
    <Modal titulo="Anular clases recuperables" alCerrar={() => !pendiente && alCerrar()}>
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <p className="text-pizarra">
          Alumno: <strong className="break-words text-noche">{nombre}</strong>. Vas a anular{' '}
          {una ? '1 clase pasada' : `${habilitacion.cantidad} clases pasadas`} de {formatearMes(habilitacion.mesOrigen)}
          , con fecha límite {formatearFechaCalendario(habilitacion.fechaLimite)}. Al{' '}
          {una ? 'anularla, el alumno ya no podrá usarla' : 'anularlas, el alumno ya no podrá usarlas'} y las clases no
          usadas de ese mes se podrán pasar otra vez.
        </p>
        <fieldset disabled={pendiente || sinSalida} className="min-w-0">
          <legend className="sr-only">Anulación de las clases pasadas</legend>
          <CampoAreaTexto
            etiqueta="Motivo de la anulación"
            ayuda="De 3 a 200 caracteres. Por ejemplo: «Se pasaron por error». Queda en la auditoría."
            error={formState.errors.motivo?.message}
            {...register('motivo', {
              onChange: () => {
                clearErrors('motivo');
                if (anular.isError) anular.reset();
              },
            })}
          />
        </fieldset>
        {errorGeneral ? <Alerta>{mensajeDeAnular(anular.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={alCerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button type="submit" disabled={pendiente || sinSalida} className={ESTILO_BOTON.peligro}>
            {pendiente ? 'Anulando…' : 'Confirmar anulación'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
