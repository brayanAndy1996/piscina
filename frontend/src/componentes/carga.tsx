/**
 * Carga con esqueleto (spec 021, criterio 12): bloques con brillo en lugar de un círculo que gira. El esqueleto es decorativo
 * (`aria-hidden`); el texto de carga y su rol son los de cada pantalla.
 */

/** Un bloque de carga. Su tamaño lo da `className` (por ejemplo `h-4 w-3/5`). */
export function Esqueleto({ className = 'h-4 w-full' }: { className?: string }) {
  return <div aria-hidden="true" className={`esqueleto ${className}`} />;
}

interface PropiedadesCargando {
  /** El texto de siempre de la pantalla («Cargando…», «Cargando la caja…»). */
  texto: string;
  /** `status` (por omisión) lo anuncia a los lectores de pantalla; `null` lo deja sin rol, como donde hoy no lo tiene. */
  rol?: 'status' | null;
  /** `bloque`: varias líneas y un bloque; `linea`: una sola línea. */
  variante?: 'bloque' | 'linea';
  /** Muestra el texto además del esqueleto. Si no, queda solo para los lectores de pantalla. */
  textoVisible?: boolean;
}

/** El esqueleto de una carga con su texto. Con `rol="status"` todo va dentro del mismo elemento con ese rol. */
export function Cargando({ texto, rol = 'status', variante = 'bloque', textoVisible = false }: PropiedadesCargando) {
  const contenido = (
    <>
      {variante === 'bloque' ? (
        <div aria-hidden="true" className="space-y-3">
          <Esqueleto className="h-5 w-3/5" />
          <Esqueleto className="h-3 w-full" />
          <Esqueleto className="h-3 w-5/6" />
          <Esqueleto className="h-10 w-full" />
        </div>
      ) : (
        <Esqueleto className="h-4 w-40 max-w-full" />
      )}
      <span className={textoVisible ? 'mt-3 block text-sm text-pizarra' : 'sr-only'}>{texto}</span>
    </>
  );
  return rol ? (
    <div role={rol} className="w-full">
      {contenido}
    </div>
  ) : (
    <div className="w-full">{contenido}</div>
  );
}
