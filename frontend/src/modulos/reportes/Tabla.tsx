import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { ESTILO_BOTON } from '../../componentes/ui';

/** Las tablas largas se paginan de 50 en 50 en la pantalla (criterio 42); el Excel y el PDF llevan todas las filas. */
export const FILAS_POR_PAGINA = 50;

export interface Columna<Fila> {
  titulo: string;
  /** Los montos y las cantidades van alineados a la derecha. */
  numerica?: boolean;
  celda: (fila: Fila) => ReactNode;
}

interface PropiedadesTabla<Fila> {
  titulo: string;
  columnas: readonly Columna<Fila>[];
  filas: readonly Fila[];
  /** La llave de la fila; `indice` es su posición en toda la lista (las filas de la API no llevan ids que se puedan usar, criterio 35). */
  clave: (fila: Fila, indice: number) => string;
  /** Un texto que va debajo de la tabla (por ejemplo, de qué suman los totales). */
  nota?: string;
}

/**
 * Una tabla con su título, sus encabezados de columna y, si pasa de 50 filas, su paginación. En el celular se desplaza por dentro de su recuadro, sin
 * ensanchar la página (criterio 44); cuando de verdad desborda, el recuadro entra en el orden de Tab para poder desplazarlo con el teclado.
 */
export function Tabla<Fila>({ titulo, columnas, filas, clave, nota }: PropiedadesTabla<Fila>) {
  const idTitulo = useId();
  const [pagina, setPagina] = useState(0);
  const ultima = Math.max(0, Math.ceil(filas.length / FILAS_POR_PAGINA) - 1);
  const actual = Math.min(pagina, ultima);
  const desde = actual * FILAS_POR_PAGINA;
  const visibles = filas.slice(desde, desde + FILAS_POR_PAGINA);
  const { recuadro, desborda } = useDesborde();

  return (
    <div className="space-y-3">
      <h3 id={idTitulo} className="titulo-seccion">
        {titulo}
      </h3>
      <div
        ref={recuadro}
        role="region"
        aria-labelledby={idTitulo}
        tabIndex={desborda ? 0 : undefined}
        className="tarjeta overflow-x-auto p-0 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo"
      >
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">{titulo}</caption>
          <thead>
            <tr className="border-b border-separador bg-suave text-noche">
              {columnas.map((columna) => (
                <th
                  key={columna.titulo}
                  scope="col"
                  className={`whitespace-nowrap px-3 py-3 font-semibold ${columna.numerica ? 'text-right' : ''}`}
                >
                  {columna.titulo}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibles.map((fila, posicion) => (
              <tr key={clave(fila, desde + posicion)} className="border-b border-separador last:border-b-0">
                {columnas.map((columna) => (
                  <td
                    key={columna.titulo}
                    className={`px-3 py-2.5 align-middle text-noche ${columna.numerica ? 'whitespace-nowrap text-right tabular-nums' : 'min-w-28'}`}
                  >
                    {columna.celda(fila)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {nota ? <p className="text-sm text-pizarra">{nota}</p> : null}
      {filas.length > FILAS_POR_PAGINA ? (
        <nav aria-label={`Páginas de ${titulo}`} className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={actual === 0}
            onClick={() => setPagina(actual - 1)}
            aria-label={`Página anterior de ${titulo}`}
            className={ESTILO_BOTON.secundario}
          >
            Anterior
          </button>
          <p role="status" className="text-sm tabular-nums text-pizarra">
            Filas {desde + 1} a {desde + visibles.length} de {filas.length}
          </p>
          <button
            type="button"
            disabled={actual === ultima}
            onClick={() => setPagina(actual + 1)}
            aria-label={`Página siguiente de ${titulo}`}
            className={ESTILO_BOTON.secundario}
          >
            Siguiente
          </button>
        </nav>
      ) : null}
    </div>
  );
}

/** Si el recuadro de la tabla se desplaza de lado ahora (por el ancho de la pantalla o de las columnas). */
function useDesborde() {
  const recuadro = useRef<HTMLDivElement>(null);
  const [desborda, setDesborda] = useState(false);
  useEffect(() => {
    const elemento = recuadro.current;
    if (!elemento) return;
    const medir = () => setDesborda(elemento.scrollWidth > elemento.clientWidth + 1);
    medir();
    if (typeof ResizeObserver === 'undefined') return;
    const observador = new ResizeObserver(medir);
    observador.observe(elemento);
    const tabla = elemento.firstElementChild;
    if (tabla) observador.observe(tabla);
    return () => observador.disconnect();
  }, []);
  return { recuadro, desborda };
}
