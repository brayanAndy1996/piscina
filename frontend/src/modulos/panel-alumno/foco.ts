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
    return mantenerAlineadaMientrasCarga(seccion);
  }, [listo, ubicacion.key, ubicacion.hash]);
}

/** Lo que hace la persona y termina la espera: desde ahí manda ella. */
const EVENTOS_DE_LA_PERSONA = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;

/** Cuánto tiempo se vuelve a alinear la sección si lo de arriba cambia de alto (la tarjeta del carnet y el calendario cargan aparte). */
const ESPERA_DE_LO_QUE_CARGA_MS = 3_000;

/**
 * Lo que está encima de la sección (la tarjeta del carnet con su QR, por ejemplo) carga con sus propias consultas y puede crecer después
 * de alinear, empujando la sección fuera de la pantalla. Durante unos segundos, cada cambio de alto de la página vuelve a alinearla,
 * mientras siga con el foco y la persona no haya tocado, pulsado una tecla ni movido la rueda. Sin `ResizeObserver` (jsdom) no hace nada.
 * Devuelve la limpieza del efecto.
 */
function mantenerAlineadaMientrasCarga(seccion: HTMLElement): () => void {
  if (typeof ResizeObserver === 'undefined') return () => {};
  const observador = new ResizeObserver(() => {
    if (document.activeElement === seccion) alinearPorArribaEnLaVentana(seccion);
  });
  observador.observe(document.body);
  let plazo = 0;
  const terminar = () => {
    observador.disconnect();
    window.clearTimeout(plazo);
    for (const evento of EVENTOS_DE_LA_PERSONA) window.removeEventListener(evento, terminar, true);
  };
  plazo = window.setTimeout(terminar, ESPERA_DE_LO_QUE_CARGA_MS);
  for (const evento of EVENTOS_DE_LA_PERSONA)
    window.addEventListener(evento, terminar, { capture: true, passive: true });
  return terminar;
}
