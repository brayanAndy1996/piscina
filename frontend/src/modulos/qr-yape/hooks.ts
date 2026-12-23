import { useCallback, useEffect, useState } from 'react';
import { useAlPerderSesion } from '../sesion/hooks';
import { pedirQrDelPersonal, pedirQrDeSolicitud } from './api';

export type ImagenDeObjeto =
  { estado: 'cargando' } | { estado: 'lista'; url: string } | { estado: 'error'; error: unknown };

type Pedir = (senal: AbortSignal) => Promise<Blob>;

/**
 * Una imagen que se pide con `fetch` (con la sesión o con una cabecera propia) y se muestra con una URL de objeto (lote 037b, criterio 6.9).
 * La URL se revoca al salir o al cambiar lo pedido, y una petición en camino se cancela. Nada va a la caché ni al almacenamiento del
 * navegador. `pedir` en `null` no pide nada; debe ser estable entre renderizados. Al cambiar `version` se pide otra vez: desde ese mismo
 * renderizado la imagen está `cargando`, así la anterior nunca se ve junto a datos nuevos. `fallar` marca como rota una imagen que no se
 * pudo pintar.
 */
export function useImagenDeObjeto(pedir: Pedir | null, version = 0): { imagen: ImagenDeObjeto; fallar: () => void } {
  const [resultado, setResultado] = useState<{ de: Pedir; version: number; imagen: ImagenDeObjeto } | null>(null);
  useEffect(() => {
    if (!pedir) return;
    const control = new AbortController();
    let url: string | null = null;
    void pedir(control.signal).then(
      (contenido) => {
        if (control.signal.aborted) return;
        url = URL.createObjectURL(contenido);
        setResultado({ de: pedir, version, imagen: { estado: 'lista', url } });
      },
      (error: unknown) => {
        if (control.signal.aborted) return;
        setResultado({ de: pedir, version, imagen: { estado: 'error', error } });
      },
    );
    return () => {
      control.abort();
      if (url) URL.revokeObjectURL(url);
      // Lo revocado no se guarda: si se vuelve a pedir lo mismo, no se pinta una URL que ya no existe.
      setResultado(null);
    };
  }, [pedir, version]);
  const fallar = useCallback(() => {
    if (pedir) setResultado({ de: pedir, version, imagen: { estado: 'error', error: null } });
  }, [pedir, version]);
  const vigente = resultado && resultado.de === pedir && resultado.version === version;
  return { imagen: vigente ? resultado.imagen : { estado: 'cargando' }, fallar };
}

/**
 * El QR de quien paga, o `null` si la academia no tiene QR para esta solicitud (criterios 6.7 y 6.9). `version` es la de los datos de pago
 * que se ven (`dataUpdatedAt` de la consulta): cada respuesta nueva trae también la imagen de nuevo, porque la academia pudo cambiar el QR
 * junto con el número y el titular, y así «Actualizar» recupera además una imagen que falló.
 */
export function useQrDeSolicitud(nombreCorto: string, token: string, hayQr: boolean, version: number) {
  const pedir = useCallback(
    (senal: AbortSignal) => pedirQrDeSolicitud(nombreCorto, token, senal),
    [nombreCorto, token],
  );
  const { imagen, fallar } = useImagenDeObjeto(hayQr ? pedir : null, version);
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
