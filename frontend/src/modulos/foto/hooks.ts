import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useClavesCarnet } from '../carnet/hooks';
import { useConfirmarSesion } from '../sesion/hooks';
import { useClavesSolicitudes } from '../solicitudes/hooks';
import * as api from './api';
import { avisoDeArchivo } from './validacion';

export interface FotoElegida {
  archivo: File;
  /** Dirección local del archivo para la vista previa; se libera al cambiarlo o al salir. */
  url: string;
}

/**
 * La foto que la persona eligió: valida su tipo y su peso antes de aceptarla (sin llamar a la API) y crea la vista previa con una
 * dirección local, que libera al elegir otra, al quitarla y al salir (criterios 43 y 44 de 005, PB14). Un archivo que no sirve no se
 * conserva: solo queda el aviso.
 */
export function useFotoElegida() {
  const [foto, setFoto] = useState<FotoElegida | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const urlActual = useRef<string | null>(null);

  const liberar = useCallback(() => {
    if (urlActual.current) URL.revokeObjectURL(urlActual.current);
    urlActual.current = null;
  }, []);

  useEffect(() => liberar, [liberar]);

  const elegir = useCallback(
    (archivo: File | null) => {
      liberar();
      const problema = archivo ? avisoDeArchivo(archivo) : null;
      setAviso(problema);
      if (!archivo || problema) {
        setFoto(null);
        return;
      }
      const url = URL.createObjectURL(archivo);
      urlActual.current = url;
      setFoto({ archivo, url });
    },
    [liberar],
  );

  return { foto, aviso, elegir };
}

/** La subida de la foto. El token se queda en la memoria de la página: no se guarda en ningún almacenamiento del navegador. */
export function useSubirFoto(
  nombreCorto: string,
  opciones: { alTerminar?: () => Promise<unknown> | void; alFallar?: (error: unknown) => Promise<unknown> | void } = {},
) {
  const { alTerminar, alFallar } = opciones;
  return useMutation({
    mutationFn: ({ token, archivo }: { token: string; archivo: File }) => api.subirFoto(nombreCorto, token, archivo),
    // En la propia mutación y no en cada `mutate`: siguen corriendo aunque la página cambie mientras la subida espera.
    ...(alTerminar ? { onSuccess: alTerminar } : {}),
    ...(alFallar ? { onError: alFallar } : {}),
  });
}

/** La clave de la mutación de la foto del panel: quien mira sus fallas (la lista de alumnos) las separa de las de otras mutaciones. */
export const CLAVE_SUBIR_FOTO_DEL_PANEL = ['foto', 'panel'] as const;

/**
 * Sube la foto de un alumno o de una solicitud desde el panel (criterios 22, 23 y 28 de 008). Antes confirma que la sesión sigue siendo la de
 * la página. Pase lo que pase vuelve a pedir el carnet y las solicitudes: un 404 o un 409 dicen que lo que se veía ya no es lo que hay.
 */
export function useSubirFotoDelPanel() {
  const cliente = useQueryClient();
  const clavesCarnet = useClavesCarnet();
  const clavesSolicitudes = useClavesSolicitudes();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationKey: CLAVE_SUBIR_FOTO_DEL_PANEL,
    mutationFn: async ({ destino, imagen }: { destino: api.DestinoDeFoto; imagen: Blob }) => {
      await confirmarSesion();
      return api.subirFotoDelPanel(destino, imagen);
    },
    onSettled: () =>
      Promise.all([
        cliente.invalidateQueries({ queryKey: clavesCarnet.todas }),
        cliente.invalidateQueries({ queryKey: clavesSolicitudes.todas }),
      ]),
  });
}
