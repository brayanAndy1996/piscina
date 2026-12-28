import type { FilaDeAuditoria } from '@aquagestion/contratos';
import { useEffect, useRef } from 'react';
import { ESTILO_BOTON } from '../../componentes/ui';
import { formatearFechaHora } from '../../lib/fechas';
import { textoDelAlumno, textoDeQuien } from './formato';

/** En PC, las filas se alinean en columnas; en el celular, cada una es una tarjeta con sus datos uno debajo del otro. */
const COLUMNAS = 'lg:grid-cols-[9.5rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.3fr)] lg:gap-x-4';

interface Propiedades {
  operaciones: readonly FilaDeAuditoria[];
  hayMas: boolean;
  cargandoMas: boolean;
  alVerMas: () => void;
  alAbrir: (operacion: FilaDeAuditoria) => void;
}

/**
 * La lista de operaciones (spec 036, criterios 6 y 19 b): fecha y hora de Lima, qué se hizo y de qué tipo, quién y sobre qué. Cada fila es un botón que abre el
 * detalle. Lleva solo lo que manda la API: ni valores, ni motivos, ni códigos.
 */
export function ListaDeOperaciones({ operaciones, hayMas, cargandoMas, alVerMas, alAbrir }: Propiedades) {
  const lista = useRef<HTMLUListElement>(null);
  const botonDeMas = useRef<HTMLButtonElement>(null);

  // La posición de la primera fila que va a llegar, si «Ver más» se pulsó teniendo el foco.
  const filaPorEnfocar = useRef<number | null>(null);

  // Con la última página el botón desaparece y el foco del teclado se perdería: pasa a la primera fila nueva.
  useEffect(() => {
    const desde = filaPorEnfocar.current;
    if (desde === null || operaciones.length <= desde) return;
    filaPorEnfocar.current = null;
    if (!hayMas && document.activeElement === document.body) {
      lista.current?.querySelectorAll('button')[desde]?.focus();
    }
  }, [operaciones.length, hayMas]);

  const verMas = () => {
    if (cargandoMas) return;
    filaPorEnfocar.current = document.activeElement === botonDeMas.current ? operaciones.length : null;
    alVerMas();
  };

  return (
    <div className="flex flex-col gap-3">
      <div aria-hidden="true" className={`hidden px-4 text-etiqueta font-semibold text-pizarra lg:grid ${COLUMNAS}`}>
        <span>Fecha y hora</span>
        <span>Qué se hizo</span>
        <span>Quién</span>
        <span>Sobre qué</span>
      </div>
      <ul ref={lista} aria-label="Operaciones" className="flex flex-col gap-3">
        {operaciones.map((operacion) => (
          <li key={operacion.id}>
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => alAbrir(operacion)}
              className={`tarjeta grid min-h-11 w-full grid-cols-1 items-start gap-y-1 p-4 text-left [overflow-wrap:anywhere] hover:bg-menu-hover focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo ${COLUMNAS}`}
            >
              <span className="block text-etiqueta font-medium tabular-nums text-pizarra">
                {formatearFechaHora(operacion.fechaHora)}
              </span>
              <span className="block min-w-0">
                <span className="block font-semibold text-noche">{operacion.operacion}</span>
                <span className="block text-etiqueta text-pizarra">{operacion.tipo}</span>
              </span>
              <span className="block min-w-0 text-noche">{textoDeQuien(operacion.quien)}</span>
              <span className="block min-w-0 text-noche">
                {operacion.sobre === null ? null : <span className="block">{operacion.sobre}</span>}
                {operacion.alumno === null ? null : (
                  <span className="block text-pizarra">Alumno: {textoDelAlumno(operacion.alumno)}</span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p role="status" className="text-center text-sm text-pizarra">
        {cargandoMas
          ? 'Cargando más operaciones…'
          : `${operaciones.length === 1 ? 'Se muestra 1 operación' : `Se muestran ${operaciones.length} operaciones`}${hayMas ? '; hay más' : ''}.`}
      </p>
      {hayMas ? (
        // `aria-disabled` y no `disabled`: el foco del teclado se queda en el botón mientras llegan las filas.
        <button
          ref={botonDeMas}
          type="button"
          aria-disabled={cargandoMas}
          onClick={verMas}
          className={`${ESTILO_BOTON.secundario} self-center aria-disabled:cursor-progress max-sm:self-stretch`}
        >
          Ver más
        </button>
      ) : null}
    </div>
  );
}
