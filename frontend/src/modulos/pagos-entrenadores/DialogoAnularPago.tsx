import { anularPagoEntrenadorSchema, type PagoEntrenador } from '@aquagestion/contratos';
import { useRef } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoAreaTexto, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { erroresPorCampo } from '../../lib/errores';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { formatearPeriodo, nombreCompleto } from './formato';
import { useAnularPago } from './hooks';
import { esAnulacionSinSalida, mensajeDeAnulacionDePago } from './mensajes';

interface Propiedades {
  pago: PagoEntrenador;
  alCerrar: () => void;
  /** Se llama con el pago como quedó. */
  alTerminar: (pago: PagoEntrenador) => void;
}

/**
 * «Anular pago» (HU-39, criterio 18 y 23 d de 019): con un motivo de 3 a 200 caracteres y una confirmación. El pago no se edita ni se borra: queda
 * como «Anulado» y el entrenador lo ve así. Si salió de la caja, su egreso no se devuelve (DR-3).
 */
export function DialogoAnularPago({ pago, alCerrar, alTerminar }: Propiedades) {
  const { register, handleSubmit, setError, clearErrors, formState } = useForm<{ motivo: string }>({
    defaultValues: { motivo: '' },
  });
  const anular = useAnularPago();
  const enCurso = useRef(false);
  useAlPerderSesion(anular.error);
  const pendiente = anular.isPending;
  const sinSalida = anular.isError && esAnulacionSinSalida(anular.error);

  const alEnviar = (campos: { motivo: string }) => {
    if (enCurso.current || pendiente) return;
    const validado = anularPagoEntrenadorSchema.safeParse({ motivo: campos.motivo });
    if (!validado.success) {
      setError('motivo', { message: validado.error.issues[0]?.message ?? 'Escribe el motivo de la anulación.' });
      return;
    }
    enCurso.current = true;
    anular.mutate(
      { id: pago.id, datos: validado.data },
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
    <Modal titulo="Anular pago" alCerrar={() => !pendiente && alCerrar()}>
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <p className="break-words text-slate-700">
          Pago de {formatearSoles(pago.monto)} a {nombreCompleto(pago.entrenador)} del periodo{' '}
          {formatearPeriodo(pago.periodo)}: {pago.concepto}. Al anularlo, el entrenador lo verá como «Anulado».
          {pago.origen === 'DESDE_CAJA'
            ? ' Como salió de la caja, su egreso se queda en ella: si el dinero vuelve, el cierre mostrará un sobrante que se explica en la observación.'
            : ''}
        </p>
        <fieldset disabled={pendiente || sinSalida} className="min-w-0">
          <legend className="sr-only">Anulación del pago</legend>
          <CampoAreaTexto
            etiqueta="Motivo de la anulación"
            ayuda="De 3 a 200 caracteres. Por ejemplo: «Monto equivocado»."
            error={formState.errors.motivo?.message}
            {...register('motivo', { onChange: () => clearErrors('motivo') })}
          />
        </fieldset>
        {errorGeneral ? <Alerta>{mensajeDeAnulacionDePago(anular.error)}</Alerta> : null}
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
