import { useEffect, useState, useSyncExternalStore } from 'react';

/**
 * El logo de la academia en la web (spec 022a, criterios 24 y 28; DT-12). La dirección pública es la misma para todos
 * (`/api/a/{nombreCorto}/logo`) y la ruta ignora la consulta: el navegador reutiliza la imagen de una misma dirección dentro del
 * documento aunque tenga `no-cache`, así que, al guardar o quitar el logo, la pestaña agrega un valor `?v=` que cambia. Vive solo en la
 * memoria de la pestaña (no en `localStorage`): las demás sesiones ven el cambio en su siguiente carga de página.
 */

/** La dirección del logo público de una academia, con la versión en memoria de esta pestaña si hay una. */
export function direccionDelLogo(nombreCorto: string, version?: string): string {
  const base = `/api/a/${encodeURIComponent(nombreCorto)}/logo`;
  return version ? `${base}?v=${encodeURIComponent(version)}` : base;
}

const versiones = new Map<string, string>();
const oyentes = new Set<() => void>();
let quitados = 0;

function avisar() {
  for (const oyente of oyentes) oyente();
}

/** Cambia la versión del logo de `nombreCorto` (el `actualizadoEn` de lo guardado): todos los cuadros de la pestaña lo piden de nuevo. */
export function fijarVersionDeLogo(nombreCorto: string, version: string): void {
  versiones.set(nombreCorto, version);
  avisar();
}

/** Después de quitar el logo: un valor nuevo cada vez (un contador) para que ningún cuadro conserve la imagen anterior. */
export function marcarLogoQuitado(nombreCorto: string): void {
  quitados += 1;
  versiones.set(nombreCorto, `quitado-${quitados}`);
  avisar();
}

function suscribir(oyente: () => void): () => void {
  oyentes.add(oyente);
  return () => oyentes.delete(oyente);
}

/** La versión en memoria del logo de `nombreCorto`, o `undefined` si esta pestaña no lo cambió. */
export function useVersionDeLogo(nombreCorto: string | undefined): string | undefined {
  return useSyncExternalStore(
    suscribir,
    () => (nombreCorto === undefined ? undefined : versiones.get(nombreCorto)),
    () => undefined,
  );
}

/**
 * El logo ya cargado: la dirección que se pidió con un objeto `Image`, fuera del DOM (no con `fetch`: las peticiones del marco no
 * cambian, spec 022a, criterio 27). `null` mientras carga, si responde 404, 403 o 429, si falla o sin nombre corto. Con un logo nuevo
 * (otra versión) sigue el anterior hasta que cargue el nuevo.
 */
export function useLogoCargado(nombreCorto: string | undefined): string | null {
  const version = useVersionDeLogo(nombreCorto);
  const [cargado, setCargado] = useState<{ nombreCorto: string; direccion: string } | null>(null);

  useEffect(() => {
    if (nombreCorto === undefined) return;
    const direccion = direccionDelLogo(nombreCorto, version);
    const imagen = new Image();
    let vigente = true;
    imagen.onload = () => {
      if (vigente) setCargado({ nombreCorto, direccion });
    };
    imagen.onerror = () => {
      if (vigente) setCargado(null);
    };
    imagen.src = direccion;
    return () => {
      vigente = false;
      imagen.onload = null;
      imagen.onerror = null;
    };
  }, [nombreCorto, version]);

  return nombreCorto !== undefined && cargado?.nombreCorto === nombreCorto ? cargado.direccion : null;
}

/** Solo para las pruebas: olvida las versiones en memoria. */
export function olvidarVersionesDeLogo(): void {
  versiones.clear();
  quitados = 0;
  avisar();
}
