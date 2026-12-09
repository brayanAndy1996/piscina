import { useEffect } from 'react';
import { useLocation } from 'react-router';

/** Las partes del inicio del alumno a las que llevan «Mi asistencia» y «Mi nivel» del menú (spec 021c, criterio 94; DT-35). */
const SECCIONES_CON_ANCLA: ReadonlySet<string> = new Set(['mi-asistencia', 'mi-nivel']);

/**
 * Al llegar a `/panel#mi-asistencia` o `/panel#mi-nivel`, pasa el foco al contenedor de esa sección (DT-36): en una aplicación de una sola página
 * el navegador no salta al ancla después de dibujar, y sin mover el foco el teclado y el lector de pantalla se quedan en el menú. El navegador
 * lleva el elemento a la vista respetando el `scroll-padding` de la barra inferior. Depende de `location.key`, así que cada toque lo repite;
 * `listo` es verdadero cuando el panel ya está dibujado (con el panel en error no pasa nada). Sin `scrollIntoView`: jsdom no lo tiene.
 */
export function useFocoEnLaSeccion(listo: boolean): void {
  const ubicacion = useLocation();
  useEffect(() => {
    if (!listo) return;
    const id = ubicacion.hash.slice(1);
    if (!SECCIONES_CON_ANCLA.has(id)) return;
    document.getElementById(id)?.focus();
  }, [listo, ubicacion.key, ubicacion.hash]);
}
