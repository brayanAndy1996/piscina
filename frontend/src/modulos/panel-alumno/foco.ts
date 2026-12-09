import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { alinearPorArribaEnLaVentana } from '../../lib/foco-a-la-vista';

/** Las partes del inicio del alumno a las que llevan «Mi asistencia» y «Mi nivel» del menú (spec 021c, criterio 94; DT-35). */
const SECCIONES_CON_ANCLA: ReadonlySet<string> = new Set(['mi-asistencia', 'mi-nivel']);

/**
 * Al llegar a `/panel#mi-asistencia` o `/panel#mi-nivel`, pasa el foco al contenedor de esa sección (DT-36): en una aplicación de una sola página
 * el navegador no salta al ancla después de dibujar, y sin mover el foco el teclado y el lector de pantalla se quedan en el menú. Luego deja
 * el borde superior de la sección justo debajo del `scroll-padding-top`, a la vista y por encima de la barra inferior (DT-54 de 021c). Depende de `location.key`, así que cada toque lo repite;
 * `listo` es verdadero cuando el panel ya está dibujado (con el panel en error no pasa nada). Sin `scrollIntoView`: jsdom no lo tiene.
 */
export function useFocoEnLaSeccion(listo: boolean): void {
  const ubicacion = useLocation();
  useEffect(() => {
    if (!listo) return;
    const id = ubicacion.hash.slice(1);
    if (!SECCIONES_CON_ANCLA.has(id)) return;
    const seccion = document.getElementById(id);
    if (!seccion) return;
    // Sin desplazarse al enfocar: en el celular la sección (más alta que lo visible) quedaría mal alineada; se alinea a mano (DT-54).
    seccion.focus({ preventScroll: true });
    alinearPorArribaEnLaVentana(seccion);
  }, [listo, ubicacion.key, ubicacion.hash]);
}
