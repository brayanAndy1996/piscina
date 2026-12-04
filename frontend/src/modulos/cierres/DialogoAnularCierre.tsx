import { anularCierreSchema, type Cierre } from '@aquagestion/contratos';
import { useRef } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoAreaTexto, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { erroresPorCampo } from '../../lib/errores';
import { formatearFechaCalendario } from '../../lib/fechas';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { ETIQUETA_MOTIVO, horarioDelCierre } from './etiquetas';
import { useAnularCierre } from './hooks';
import { esAnulacionSinSalida, mensajeDeAnulacionDeCierre } from './mensajes';

interface Propiedades {
  cierre: Cierre;
  alCerrar: () => void;
  /** Se llama con el cierre como quedó. */
  alTerminar: (cierre: Cierre) => void;
}

/**
 * «Anular cierre» (criterio 9 de 017a): con un motivo de 3 a 200 caracteres. Solo antes de que empiece; la API lo decide. Al anularlo, sus clases
 * vuelven a ser normales.
 */
export function DialogoAnularCierre({ cierre, alCerrar, alTerminar }: Propiedades) {
  const { register, handleSubmit, setError, clearErrors, formState } = useForm<{ motivo: string }>({
    defaultValues: { motivo: '' },
  });
  const anular = useAnularCierre();
  const enCurso = useRef(false);
  useAlPerderSesion(anular.error);
  const pendiente = anular.isPending;
  const sinSalida = anular.isError && esAnulacionSinSalida(anular.error);

  const alEnviar = (campos: { motivo: string }) => {
    if (enCurso.current || pendiente) return;
    const validado = anularCierreSchema.safeParse({ motivo: campos.motivo });
    if (!validado.success) {
      setError('motivo', { message: validado.error.issues[0]?.message ?? 'Escribe el motivo de la anulación.' });
      return;
    }
    enCurso.current = true;
    anular.mutate(
      { id: cierre.id, datos: validado.data },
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
    <Modal titulo="Anular cierre" alCerrar={() => !pendiente && alCerrar()}>
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <p className="text-slate-700">
          Cierre del {formatearFechaCalendario(cierre.fecha)}: {horarioDelCierre(cierre).toLowerCase()} ·{' '}
          {ETIQUETA_MOTIVO[cierre.motivo]}. Al anularlo, las clases de ese horario vuelven a ser normales y se podrá
          marcar asistencia.
        </p>
        <fieldset disabled={pendiente || sinSalida} className="min-w-0">
          <legend className="sr-only">Anulación del cierre</legend>
          <CampoAreaTexto
            etiqueta="Motivo de la anulación"
            ayuda="De 3 a 200 caracteres. Por ejemplo: «Se canceló el mantenimiento»."
            error={formState.errors.motivo?.message}
            {...register('motivo', { onChange: () => clearErrors('motivo') })}
          />
        </fieldset>
        {errorGeneral ? <Alerta>{mensajeDeAnulacionDeCierre(anular.error)}</Alerta> : null}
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
