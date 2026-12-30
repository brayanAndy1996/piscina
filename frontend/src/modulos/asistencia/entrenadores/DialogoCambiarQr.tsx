import {
  contienePrefijoQrEntrenador,
  type EntrenadorDeAsistencia,
  MENSAJE_MOTIVO_CON_QR,
  regenerarQrEntrenadorSchema,
} from '@aquagestion/contratos';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../../api/cliente';
import { Alerta, CampoAreaTexto, ESTILO_BOTON, Modal } from '../../../componentes/ui';
import { nuevaClaveUuid } from '../../../lib/uuid';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../../sesion/hooks';
import { useCambiarQrDeEntrenador } from './hooks';
import { mensajeDeEntrenador, nombreDeEntrenador } from './textos';

interface Propiedades {
  entrenador: EntrenadorDeAsistencia;
  alCerrar: () => void;
  alCambiar: (generadoEn: string) => void;
  /** Opcional: el servidor respondió 403; la pantalla de atrás decide qué deja de mostrar. */
  alQuedarSinPermiso?: () => void;
}

/** Cambiar el QR de un entrenador con motivo (criterio 5). La clave se genera al abrir: un reintento no lo cambia otra vez. */
export function DialogoCambiarQr({ entrenador, alCerrar, alCambiar, alQuedarSinPermiso }: Propiedades) {
  const [clave] = useState(nuevaClaveUuid);
  const { register, handleSubmit, setError, setValue, clearErrors, formState } = useForm<{ motivo: string }>({
    defaultValues: { motivo: '' },
  });
  const cambiar = useCambiarQrDeEntrenador();
  useAlPerderSesion(cambiar.error);
  const enCurso = useRef(false);
  const pendiente = cambiar.isPending;

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  const alEnviar = ({ motivo }: { motivo: string }) => {
    if (enCurso.current || pendiente) return;
    // Si la lectora escribió un QR en el motivo, se borra: el código no se queda en la pantalla (criterio 3).
    if (contienePrefijoQrEntrenador(motivo)) {
      setValue('motivo', '');
      return setError('motivo', { message: MENSAJE_MOTIVO_CON_QR });
    }
    const validado = regenerarQrEntrenadorSchema.safeParse({ motivo, claveIdempotencia: clave });
    if (!validado.success) return setError('motivo', { message: validado.error.issues[0]?.message ?? '' });
    enCurso.current = true;
    cambiar.mutate(
      { id: entrenador.id, datos: validado.data },
      {
        onSuccess: ({ generadoEn }) => alCambiar(generadoEn),
        onError: (error) => {
          if (esErrorDeApi(error, 403)) alQuedarSinPermiso?.();
        },
        onSettled: () => {
          enCurso.current = false;
        },
      },
    );
  };

  const errorGeneral = cambiar.isError && !esErrorDeApi(cambiar.error, 401) && !esErrorDeCambioDeSesion(cambiar.error);

  return (
    <Modal titulo="Cambiar su QR" alCerrar={cerrar}>
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <p className="text-pizarra">
          El QR actual de <strong className="break-words text-noche">{nombreDeEntrenador(entrenador)}</strong> deja de
          servir al instante. Verá el nuevo en «Mi QR», en su inicio.
        </p>
        <CampoAreaTexto
          etiqueta="Motivo"
          ayuda="De 3 a 200 caracteres. Por ejemplo: «Compartió una foto de su QR»."
          disabled={pendiente}
          error={formState.errors.motivo?.message}
          {...register('motivo', { onChange: () => clearErrors('motivo') })}
        />
        {errorGeneral ? <Alerta>{mensajeDeEntrenador(cambiar.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            Volver
          </button>
          <button type="submit" disabled={pendiente} className={ESTILO_BOTON.primario}>
            {pendiente ? 'Cambiando…' : 'Cambiar QR'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
