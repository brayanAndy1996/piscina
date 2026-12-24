import { escribirComentarioSchema } from '@aquagestion/contratos';
import { useRef } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoAreaTexto, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { erroresPorCampo, mensajeGeneral, TEXTO_ALUMNO_NO_ENCONTRADO } from '../../lib/errores';
import { nuevaClaveUuid } from '../../lib/uuid';
import { TEXTO_LO_VERA_LA_FAMILIA } from '../aprobaciones/EstadoDePropuesta';
import { aUnaLinea } from '../evaluaciones/campos';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useEscribirComentario } from './hooks';

interface Propiedades {
  alumnoId: string;
  nombre: string;
  /** El texto de un rechazado que se corrige. */
  textoInicial?: string;
  alCerrar: () => void;
  alEnviado: () => void;
}

interface Campos {
  texto: string;
}

function mensajeDeEscribir(error: unknown): string {
  return esErrorDeApi(error, 404) ? TEXTO_ALUMNO_NO_ENCONTRADO : mensajeGeneral(error);
}

/**
 * «Escribir un comentario» (spec 041a, criterios 19 y 32; P7). El comentario queda pendiente hasta que recepción lo confirme y no se edita: se escribe otro. Va en
 * una línea, como las observaciones. La clave de idempotencia se conserva mientras el texto sea el mismo (un doble clic o un reintento tras un corte no lo
 * duplica); si el texto cambia, es otro comentario y lleva otra clave.
 */
export function DialogoComentario({ alumnoId, nombre, textoInicial = '', alCerrar, alEnviado }: Propiedades) {
  const { register, handleSubmit, setError, clearErrors, formState } = useForm<Campos>({
    defaultValues: { texto: textoInicial },
  });
  const enCurso = useRef(false);
  const ultimo = useRef<{ texto: string; clave: string } | null>(null);
  const escribir = useEscribirComentario(alumnoId);
  useAlPerderSesion(escribir.error);
  const enviando = escribir.isPending;
  const sinSalida =
    escribir.isError &&
    (esErrorDeApi(escribir.error, 404) || esErrorDeApi(escribir.error, 409, 'LIMITE_DE_COMENTARIOS'));

  const cerrar = () => {
    if (!enviando) alCerrar();
  };

  const alEnviar = (campos: Campos) => {
    // Dos envíos en el mismo paso, antes de que el botón se pinte desactivado: el segundo no envía nada.
    if (enCurso.current || enviando) return;
    const texto = aUnaLinea(campos.texto);
    if (ultimo.current?.texto !== texto) ultimo.current = { texto, clave: nuevaClaveUuid() };
    const validado = escribirComentarioSchema.safeParse({ texto, claveIdempotencia: ultimo.current.clave });
    if (!validado.success) {
      setError('texto', { message: validado.error.issues[0]?.message ?? 'Escribe el comentario.' });
      return;
    }
    enCurso.current = true;
    escribir.mutate(validado.data, {
      onSuccess: alEnviado,
      onError: (falla) => {
        for (const { campo, mensaje } of erroresPorCampo(falla)) {
          if (campo === 'texto') setError('texto', { message: mensaje });
        }
      },
      onSettled: () => {
        enCurso.current = false;
      },
    });
  };

  const errorGeneral =
    escribir.isError &&
    !esErrorDeApi(escribir.error, 401) &&
    !esErrorDeCambioDeSesion(escribir.error) &&
    erroresPorCampo(escribir.error).length === 0;

  return (
    <Modal titulo="Escribir un comentario" alCerrar={cerrar}>
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <p className="break-words text-pizarra">
          Alumno: <strong className="text-noche">{nombre}</strong>
        </p>
        <p
          role="note"
          className="rounded-control border border-informacion/30 bg-informacion-fondo p-3 text-sm text-noche"
        >
          {TEXTO_LO_VERA_LA_FAMILIA} Después de enviarlo no se puede editar.
        </p>
        <fieldset disabled={enviando || sinSalida} className="min-w-0">
          <legend className="sr-only">Comentario</legend>
          <CampoAreaTexto
            etiqueta="Comentario"
            ayuda="De 3 a 1 000 caracteres. Los saltos de línea se guardan como espacios."
            rows={5}
            error={formState.errors.texto?.message}
            {...register('texto', { onChange: () => clearErrors('texto') })}
          />
        </fieldset>
        {errorGeneral ? <Alerta>{mensajeDeEscribir(escribir.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={enviando} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button type="submit" disabled={enviando || sinSalida} className={ESTILO_BOTON.primario}>
            {enviando ? 'Enviando…' : 'Enviar comentario'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
