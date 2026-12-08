import { formatearSoles } from '@aquagestion/contratos';
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { Icono, X } from './iconos';

/**
 * Animaciones de la interfaz (spec 021, criterios 15 a 17 y 35 a 37). Casi todas son CSS (`estilos.css`); aquí solo lo que necesita
 * JavaScript: el conteo de los montos y el aviso de movimiento reducido.
 */

const MOVIMIENTO_REDUCIDO = '(prefers-reduced-motion: reduce)';

function suscribirseAlMovimiento(avisar: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
  const consulta = window.matchMedia(MOVIMIENTO_REDUCIDO);
  if (typeof consulta.addEventListener === 'function') {
    consulta.addEventListener('change', avisar);
    return () => consulta.removeEventListener('change', avisar);
  }
  consulta.addListener(avisar);
  return () => consulta.removeListener(avisar);
}

function movimientoReducidoAhora(): boolean {
  // Sin `matchMedia` (jsdom, por ejemplo) no se puede leer la preferencia: cuenta como movimiento reducido (criterio 36).
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia(MOVIMIENTO_REDUCIDO).matches;
}

/** `true` si la persona pidió menos movimiento o si la web no puede saberlo. Se actualiza si cambia la preferencia. */
export function usePrefiereMenosMovimiento(): boolean {
  return useSyncExternalStore(suscribirseAlMovimiento, movimientoReducidoAhora, () => true);
}

/** El retraso de la entrada de cada hermano: 50 ms por posición, hasta 6 (la sexta en adelante entran juntas). */
export function retrasoEscalonado(indice: number): CSSProperties {
  return { animationDelay: `${Math.min(Math.max(indice, 0), 5) * 50}ms` };
}

const DURACION_CONTEO_MS = 500;
const PATRON_MONTO = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;

/** El monto de la API ("1240.00") en céntimos enteros, o `null` si no tiene la forma de un monto. Nunca pasa por coma flotante. */
function aCentimos(monto: string): number | null {
  const partes = PATRON_MONTO.exec(monto.trim());
  if (!partes) return null;
  const centimos = Number(partes[2]) * 100 + Number((partes[3] ?? '').padEnd(2, '0'));
  return partes[1] === '-' ? -centimos : centimos;
}

function deCentimosATexto(centimos: number): string {
  const absoluto = Math.abs(centimos);
  const entera = Math.trunc(absoluto / 100);
  const decimales = String(absoluto % 100).padStart(2, '0');
  return `${centimos < 0 ? '-' : ''}${entera}.${decimales}`;
}

/**
 * Un monto que cuenta hasta su valor en 500 ms al aparecer o al cambiar (criterio 15). Cuenta en céntimos enteros y lo escribe con
 * `formatearSoles`, como todo el sistema. Mientras cuenta, el número que se ve es `aria-hidden` y el valor final está para los lectores
 * de pantalla; al terminar queda un solo elemento con el texto final. Con movimiento reducido muestra el valor final desde el inicio.
 */
export function MontoAnimado({ monto }: { monto: string }) {
  const reducido = usePrefiereMenosMovimiento();
  const meta = aCentimos(monto);
  // `valor` es lo que se ve ahora, en céntimos; `meta` es hacia donde va.
  const [vista, setVista] = useState<{ meta: number | null; valor: number | null }>(() => ({
    meta,
    valor: reducido || meta === null ? meta : 0,
  }));
  const mostrado = useRef(vista.valor ?? 0);

  // Si el monto cambia mientras cuenta, sigue desde donde iba hacia el valor nuevo.
  if (vista.meta !== meta) {
    setVista({ meta, valor: reducido || meta === null || vista.valor === null ? meta : vista.valor });
  }

  useEffect(() => {
    if (meta === null || reducido) {
      mostrado.current = meta ?? 0;
      return;
    }
    const desde = mostrado.current;
    if (desde === meta) return;
    let cuadro = 0;
    let inicio: number | null = null;
    const paso = (ahora: number) => {
      inicio ??= ahora;
      const avance = Math.min(1, (ahora - inicio) / DURACION_CONTEO_MS);
      const suave = 1 - (1 - avance) ** 3;
      const valor = avance >= 1 ? meta : Math.round(desde + (meta - desde) * suave);
      mostrado.current = valor;
      setVista({ meta, valor });
      if (valor !== meta) cuadro = requestAnimationFrame(paso);
    };
    cuadro = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(cuadro);
  }, [meta, reducido]);

  const textoFinal = formatearSoles(monto);
  if (reducido || meta === null || vista.valor === null || vista.valor === meta) {
    return <span className="tabular-nums">{textoFinal}</span>;
  }
  return (
    <>
      <span aria-hidden="true" className="tabular-nums">
        {formatearSoles(deCentimosATexto(vista.valor))}
      </span>
      <span className="sr-only">{textoFinal}</span>
    </>
  );
}

/**
 * La confirmación o el rechazo de una acción (criterio 16): un círculo de éxito que aparece con un rebote y un check que se dibuja
 * (450 ms), o un aspa de error cuyo contenedor se sacude (400 ms). Es decorativo: el texto del resultado lleva el significado.
 */
export function IconoResultado({ tipo, className = 'size-24' }: { tipo: 'exito' | 'error'; className?: string }) {
  if (tipo === 'exito') {
    return (
      <span
        aria-hidden="true"
        className={`inline-grid animate-pop place-items-center rounded-full bg-exito-fondo text-exito ${className}`}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="size-1/2"
        >
          <path d="M5 12.5l4.5 4.5L19 7.5" strokeDasharray="40" className="animate-trazo" />
        </svg>
      </span>
    );
  }
  return (
    <span aria-hidden="true" className={`inline-grid animate-sacudir place-items-center ${className}`}>
      <span className="grid size-full animate-pop place-items-center rounded-full bg-error-fondo text-error">
        <Icono icono={X} strokeWidth={2.6} className="size-1/2" />
      </span>
    </span>
  );
}

/** Un punto aqua que late, para marcar lo que espera atención. Va siempre junto a un texto. 14 px por omisión. */
export function PuntoLatido({ className = 'size-3.5' }: { className?: string }) {
  return (
    <span aria-hidden="true" className={`inline-block shrink-0 animate-latido rounded-full bg-aqua ${className}`} />
  );
}
