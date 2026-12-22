import { useCallback, useEffect, useState } from 'react';
import { useAlPerderSesion } from '../sesion/hooks';
import { pedirQrDelPersonal, pedirQrDeSolicitud } from './api';

export type ImagenDeObjeto =
  { estado: 'cargando' } | { estado: 'lista'; url: string } | { estado: 'error'; error: unknown };

type Pedir = (senal: AbortSignal) => Promise<Blob>;

/**
 * Una imagen que se pide con `fetch` (con la sesión o con una cabecera propia) y se muestra con una URL de objeto (lote 037b, criterio 6.9).
 * La URL se revoca al salir o al cambiar lo pedido, y una petición en camino se cancela. Nada va a la caché ni al almacenamiento del
 * navegador. `pedir` en `null` no pide nada; debe ser estable entre renderizados. `fallar` marca como rota una imagen que no se pudo pintar.
 */
export function useImagenDeObjeto(pedir: Pedir | null): { imagen: ImagenDeObjeto; fallar: () => void } {
  const [resultado, setResultado] = useState<{ de: Pedir; imagen: ImagenDeObjeto } | null>(null);
  useEffect(() => {
    if (!pedir) return;
    const control = new AbortController();
    let url: string | null = null;
    void pedir(control.signal).then(
      (contenido) => {
        if (control.signal.aborted) return;
        url = URL.createObjectURL(contenido);
        setResultado({ de: pedir, imagen: { estado: 'lista', url } });
      },
      (error: unknown) => {
        if (control.signal.aborted) return;
        setResultado({ de: pedir, imagen: { estado: 'error', error } });
      },
    );
    return () => {
      control.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [pedir]);
  const fallar = useCallback(() => {
    if (pedir) setResultado({ de: pedir, imagen: { estado: 'error', error: null } });
  }, [pedir]);
  return { imagen: resultado && resultado.de === pedir ? resultado.imagen : { estado: 'cargando' }, fallar };
}

/** El QR de quien paga, o `null` si la academia no tiene QR para esta solicitud (criterios 6.7 y 6.9). */
export function useQrDeSolicitud(nombreCorto: string, token: string, hayQr: boolean) {
  const pedir = useCallback(
    (senal: AbortSignal) => pedirQrDeSolicitud(nombreCorto, token, senal),
    [nombreCorto, token],
  );
  const { imagen, fallar } = useImagenDeObjeto(hayQr ? pedir : null);
  return hayQr ? { imagen, fallar } : null;
}

export type QrDeSolicitud = ReturnType<typeof useQrDeSolicitud>;

/**
 * El QR en los diálogos de cobro (criterio 6.10): se pide una sola vez por diálogo, la primera vez que Yape está elegido. Devuelve la URL de
 * la imagen solo con Yape elegido y la imagen en la mano; sin QR (404) u otro fallo, `null` y no se muestra nada.
 */
export function useQrDeRecepcion(conYape: boolean): string | null {
  const [pedido, setPedido] = useState(conYape);
  if (conYape && !pedido) setPedido(true);
  const { imagen } = useImagenDeObjeto(pedido ? pedirQrDelPersonal : null);
  useAlPerderSesion(imagen.estado === 'error' ? imagen.error : null);
  return conYape && imagen.estado === 'lista' ? imagen.url : null;
}
