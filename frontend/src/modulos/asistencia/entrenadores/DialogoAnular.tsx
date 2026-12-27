import {
  anularAsistenciaEntrenadorSchema,
  contienePrefijoQrEntrenador,
  MENSAJE_MOTIVO_CON_QR,
  type SesionDelDiaDeEntrenadores,
} from '@aquagestion/contratos';
import { useRef } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../../api/cliente';
import { Alerta, CampoAreaTexto, ESTILO_BOTON, Modal } from '../../../componentes/ui';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../../sesion/hooks';
import { useAnularAsistenciaDeEntrenador } from './hooks';
import { claseEnTexto, mensajeDeEntrenador, nombreDeEntrenador } from './textos';

interface Propiedades {
  sesion: SesionDelDiaDeEntrenadores;
  asistencia: NonNullable<SesionDelDiaDeEntrenadores['asistencia']>;
  alCerrar: () => void;
  alAnular: () => void;
}

/** Anular una asistencia con motivo (criterio 19): se leyó a otra persona o se fue antes. No se borra; la API la deja anotada. */
export function DialogoAnular({ sesion, asistencia, alCerrar, alAnular }: Propiedades) {
  const { register, handleSubmit, setError, setValue, clearErrors, formState } = useForm<{ motivo: string }>({
    defaultValues: { motivo: '' },
  });
  const anular = useAnularAsistenciaDeEntrenador();
  useAlPerderSesion(anular.error);
  const enCurso = useRef(false);
  const pendiente = anular.isPending;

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
    const validado = anularAsistenciaEntrenadorSchema.safeParse({ motivo });
    if (!validado.success) return setError('motivo', { message: validado.error.issues[0]?.message ?? '' });
    enCurso.current = true;
    anular.mutate(
      { id: asistencia.id, motivo: validado.data.motivo },
      {
        onSuccess: alAnular,
        onSettled: () => {
          enCurso.current = false;
        },
      },
    );
  };

  const errorGeneral = anular.isError && !esErrorDeApi(anular.error, 401) && !esErrorDeCambioDeSesion(anular.error);

  return (
    <Modal titulo="Anular asistencia" alCerrar={cerrar}>
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <p className="text-pizarra">
          <strong className="break-words text-noche">{nombreDeEntrenador(asistencia.entrenador)}</strong>, llegada de
          las {asistencia.horaLlegada} en la clase de {claseEnTexto(sesion.clase)}.
        </p>
        <p className="text-sm text-pizarra">
          No se borra: queda quién la anuló y por qué. Si la clase ya terminó, queda la falta del titular.
        </p>
        <CampoAreaTexto
          etiqueta="Motivo"
          ayuda="De 3 a 200 caracteres. Por ejemplo: «Se leyó a otra persona»."
          disabled={pendiente}
          error={formState.errors.motivo?.message}
          {...register('motivo', { onChange: () => clearErrors('motivo') })}
        />
        {errorGeneral ? <Alerta>{mensajeDeEntrenador(anular.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            Volver
          </button>
          <button type="submit" disabled={pendiente} className={ESTILO_BOTON.peligro}>
            {pendiente ? 'Anulando…' : 'Anular asistencia'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
