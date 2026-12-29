import { useIsMutating, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { iniciarDescarga } from '../../lib/descargas-en-curso';
import { CLAVE_CERRAR_SESION, useAlPerderSesion, useConfirmarSesion, useVigilanteDeLaSesion } from '../sesion/hooks';

export interface Entrega {
  senal: AbortSignal;
  /** Si todavía se puede entregar el archivo: nadie canceló, no se está cerrando la sesión y sigue siendo la de la página. */
  sigue: () => boolean;
}

/**
 * Lo común de una descarga de fotos, una o todas (lote 037, criterios 8.1 a 8.3): confirma la sesión, se cancela al salir de la pantalla, al
 * cerrar sesión o si la sesión pasa a ser de otra persona, y no entrega nada en esos casos. Un error de sesión sigue la regla de sesión perdida.
 * Mientras se cierra la sesión no empieza ninguna, y `cerrandoLaSesion` desactiva los botones (criterio 54 de 006).
 */
export function useDescargaDeFotos(mensajeDeError: (error: unknown) => string) {
  const [pendiente, setPendiente] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [fallo, setFallo] = useState<unknown>(null);
  const actual = useRef<AbortController | null>(null);
  const confirmarSesion = useConfirmarSesion();
  const vigilarLaSesion = useVigilanteDeLaSesion();
  useAlPerderSesion(fallo);
  const cliente = useQueryClient();
  const seEstaCerrandoLaSesion = useCallback(
    () => cliente.isMutating({ mutationKey: CLAVE_CERRAR_SESION }) > 0,
    [cliente],
  );
  const cerrandoLaSesion = useIsMutating({ mutationKey: CLAVE_CERRAR_SESION }) > 0;
  useEffect(() => () => actual.current?.abort(), []);

  /** `trabajo` devuelve lo que hay que decir al terminar, o `null`. */
  const descargar = async (trabajo: (entrega: Entrega) => Promise<string | null>) => {
    if (actual.current || seEstaCerrandoLaSesion()) return;
    const { controlador, terminar } = iniciarDescarga();
    actual.current = controlador;
    const sesion = vigilarLaSesion();
    const dejarDeVigilar = sesion.vigilar(() => controlador.abort());
    const sigue = () => {
      if (seEstaCerrandoLaSesion()) controlador.abort();
      return !controlador.signal.aborted && sesion.sigue();
    };
    setPendiente(true);
    setMensaje(null);
    setFallo(null);
    // Cancelar (o cerrar sesión) deja el botón libre al instante, sin esperar a las peticiones en camino.
    const soltar = () => {
      if (actual.current === controlador) {
        actual.current = null;
        setPendiente(false);
      }
    };
    controlador.signal.addEventListener('abort', soltar);
    try {
      await confirmarSesion();
      if (!sigue()) return;
      const aviso = await trabajo({ senal: controlador.signal, sigue });
      if (sigue()) setMensaje(aviso);
    } catch (error) {
      if (controlador.signal.aborted) return;
      setFallo(error);
      const deSesion = esErrorDeApi(error, 401) || !sesion.sigue();
      setMensaje(deSesion ? null : mensajeDeError(error));
    } finally {
      // Si un error cortó el trabajo, las peticiones que siguieran en camino se cancelan.
      dejarDeVigilar();
      soltar();
      controlador.signal.removeEventListener('abort', soltar);
      controlador.abort();
      terminar();
    }
  };

  const cancelar = () => actual.current?.abort();

  return { pendiente, mensaje, cerrandoLaSesion, descargar, cancelar };
}
