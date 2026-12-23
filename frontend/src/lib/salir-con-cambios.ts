import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';

/**
 * El navegador llama a los oyentes de `popstate` en el orden en que se agregaron, y el del router se agrega al montar la aplicación. Este se agrega
 * al cargar el módulo (antes), para poder detener «Atrás» antes de que el router cambie de página. Sin una página con cambios, no hace nada.
 */
let guardia: ((evento: PopStateEvent) => void) | null = null;
window.addEventListener('popstate', (evento) => guardia?.(evento));

/** La página con cambios que hay montada, para las salidas que no son suyas. */
let preguntar: ((salir: () => void) => void) | null = null;

/** Para las salidas que se piden desde fuera de la página («Cerrar sesión», en la cabecera): si hay cambios sin guardar, primero pregunta. */
export function salirPreguntando(salir: () => void): void {
  if (preguntar) preguntar(salir);
  else salir();
}

/**
 * «Salir con cambios pide confirmar» (spec 042, criterio 31). La web usa `BrowserRouter`, sin el bloqueo de navegación de React Router, así que
 * se cubren las salidas: recargar o cerrar la pestaña (aviso del navegador), los enlaces de la página, «Atrás» y «Adelante» del navegador,
 * los botones de la propia página (`pedirSalir`) y «Cerrar sesión» (`salirPreguntando`). Una redirección de la sesión (401, cambio de contraseña) no se frena.
 */
export function useSalirConCambios(hayCambios: boolean) {
  const navegar = useNavigate();
  // `puedeFallar`: la salida puede no llegar a irse de la página (cerrar sesión sin red); entonces se sigue preguntando.
  const [pendiente, setPendiente] = useState<{ salir: () => void; puedeFallar?: boolean } | null>(null);
  const activo = useRef(hayCambios);
  const permitido = useRef(false);
  useEffect(() => {
    activo.current = hayCambios;
  }, [hayCambios]);

  useEffect(() => {
    // La posición de esta página en el historial (la numera React Router): sirve para volver a ella si se pulsa «Atrás».
    const posicionDe = (estado: unknown): number | null => {
      const idx = (estado as { idx?: unknown } | null)?.idx;
      return typeof idx === 'number' ? idx : null;
    };
    const aqui = posicionDe(window.history.state);
    let ignorarUno = false;
    const frenar = () => activo.current && !permitido.current;

    const alRecargar = (evento: BeforeUnloadEvent) => {
      if (frenar()) evento.preventDefault();
    };
    const alPulsar = (evento: MouseEvent) => {
      if (!frenar() || evento.defaultPrevented || evento.button !== 0) return;
      if (evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey) return;
      const enlace = evento.target instanceof Element ? evento.target.closest<HTMLAnchorElement>('a[href]') : null;
      if (!enlace || enlace.target === '_blank' || enlace.hasAttribute('download')) return;
      const destino = new URL(enlace.href, window.location.href);
      // Un `tel:`, otro sitio (lo cubre el aviso del navegador) o un ancla de esta misma página no sacan de ella.
      if (destino.origin !== window.location.origin || destino.pathname === window.location.pathname) return;
      evento.preventDefault();
      evento.stopPropagation();
      setPendiente({
        salir: () => {
          permitido.current = true;
          void navegar(`${destino.pathname}${destino.search}${destino.hash}`);
        },
      });
    };
    const alRetroceder = (evento: PopStateEvent) => {
      if (ignorarUno) {
        // Es la vuelta a esta página que se pidió abajo: el router no tiene que enterarse.
        ignorarUno = false;
        evento.stopImmediatePropagation();
        return;
      }
      const alli = posicionDe(evento.state);
      if (!frenar() || aqui === null || alli === null || alli === aqui) return;
      // Va antes que el oyente del router: se detiene, se vuelve aquí y se pregunta.
      evento.stopImmediatePropagation();
      ignorarUno = true;
      window.history.go(aqui - alli);
      setPendiente({
        salir: () => {
          permitido.current = true;
          window.history.go(alli - aqui);
        },
      });
    };

    window.addEventListener('beforeunload', alRecargar);
    guardia = alRetroceder;
    document.addEventListener('click', alPulsar, true);
    return () => {
      window.removeEventListener('beforeunload', alRecargar);
      if (guardia === alRetroceder) guardia = null;
      document.removeEventListener('click', alPulsar, true);
    };
  }, [navegar]);

  /** Sale enseguida si no hay cambios; si los hay, deja la salida pendiente de confirmar. */
  const pedirSalir = useCallback((salir: () => void) => {
    if (activo.current && !permitido.current) setPendiente({ salir });
    else salir();
  }, []);

  useEffect(() => {
    const desdeFuera = (salir: () => void) => {
      if (activo.current && !permitido.current) setPendiente({ salir, puedeFallar: true });
      else salir();
    };
    preguntar = desdeFuera;
    return () => {
      if (preguntar === desdeFuera) preguntar = null;
    };
  }, []);

  return {
    /** Hay una salida esperando confirmación. */
    preguntando: pendiente !== null,
    pedirSalir,
    confirmar: () => {
      const salida = pendiente;
      setPendiente(null);
      if (!salida?.puedeFallar) permitido.current = true;
      salida?.salir();
    },
    quedarse: () => setPendiente(null),
    /** Lo llama la página antes de irse por su cuenta (al guardar). */
    permitir: () => {
      permitido.current = true;
    },
  };
}
