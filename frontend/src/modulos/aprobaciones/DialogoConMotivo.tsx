import { type MotivoDeResolucion, motivoDeResolucionSchema } from '@aquagestion/contratos';
import { type ReactNode, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoAreaTexto, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { erroresPorCampo } from '../../lib/errores';
import { aUnaLinea } from '../evaluaciones/campos';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useResolver } from './hooks';
import { esResolucionYaHecha } from './mensajes';

interface Propiedades {
  titulo: string;
  /** Qué se rechaza o anula y qué pasa después. */
  descripcion: ReactNode;
  etiqueta: string;
  ayuda: string;
  textoDelBoton: string;
  textoEnviando: string;
  enviar: (datos: MotivoDeResolucion) => Promise<unknown>;
  mensajeDeError: (error: unknown) => string;
  alCerrar: () => void;
  /** Se llama cuando la API responde 200. */
  alTerminar: () => void;
}

interface Campos {
  motivo: string;
}

/**
 * Rechazar o anular con un motivo (spec 013, criterios 18 y 29; 041a, criterios 20, 21 y 33). El motivo es obligatorio (de 3 a 200 caracteres) y queda en la
 * auditoría. Valida con el esquema compartido. Mientras va en camino no se envía otro. Si otra persona ya lo resolvió (o el entrenador envió otra versión), lo
 * dice, no deja repetir y lo de abajo se vuelve a pedir.
 */
export function DialogoConMotivo({
  titulo,
  descripcion,
  etiqueta,
  ayuda,
  textoDelBoton,
  textoEnviando,
  enviar,
  mensajeDeError,
  alCerrar,
  alTerminar,
}: Propiedades) {
  const { register, handleSubmit, setError, clearErrors, formState } = useForm<Campos>({
    defaultValues: { motivo: '' },
  });
  const enCurso = useRef(false);
  const resolver = useResolver(enviar);
  useAlPerderSesion(resolver.error);
  const enviando = resolver.isPending;
  const sinSalida = resolver.isError && esResolucionYaHecha(resolver.error);

  const cerrar = () => {
    if (!enviando) alCerrar();
  };

  const alEnviar = (campos: Campos) => {
    // Dos envíos en el mismo paso, antes de que el botón se pinte desactivado: el segundo no envía nada.
    if (enCurso.current || enviando) return;
    const validado = motivoDeResolucionSchema.safeParse({ motivo: aUnaLinea(campos.motivo) });
    if (!validado.success) {
      setError('motivo', { message: validado.error.issues[0]?.message ?? 'Escribe el motivo.' });
      return;
    }
    enCurso.current = true;
    resolver.mutate(validado.data, {
      onSuccess: () => alTerminar(),
      onError: (falla) => {
        for (const { campo, mensaje } of erroresPorCampo(falla)) {
          if (campo === 'motivo') setError('motivo', { message: mensaje });
        }
      },
      onSettled: () => {
        enCurso.current = false;
      },
    });
  };

  const errorGeneral =
    resolver.isError &&
    !esErrorDeApi(resolver.error, 401) &&
    !esErrorDeCambioDeSesion(resolver.error) &&
    erroresPorCampo(resolver.error).length === 0;

  return (
    <Modal titulo={titulo} alCerrar={cerrar}>
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <p className="break-words text-pizarra">{descripcion}</p>
        <fieldset disabled={enviando || sinSalida} className="min-w-0">
          <legend className="sr-only">{etiqueta}</legend>
          <CampoAreaTexto
            etiqueta={etiqueta}
            ayuda={ayuda}
            error={formState.errors.motivo?.message}
            {...register('motivo', { onChange: () => clearErrors('motivo') })}
          />
        </fieldset>
        {errorGeneral ? <Alerta>{mensajeDeError(resolver.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={enviando} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button type="submit" disabled={enviando || sinSalida} className={ESTILO_BOTON.peligro}>
            {enviando ? textoEnviando : textoDelBoton}
          </button>
        </div>
      </form>
    </Modal>
  );
}
