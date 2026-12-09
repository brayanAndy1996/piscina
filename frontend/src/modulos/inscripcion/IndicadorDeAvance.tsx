import { Check, Icono } from '../../componentes/iconos';
import { ETIQUETA_PASO, type Paso } from './campos';

/**
 * El avance de la inscripción (spec 021d, criterio 130; DT-58, DT-59): «Paso N de M» y una barra decorativa que se llena; desde 640 px,
 * además, la lista de pasos con un círculo decorativo cada uno (hecho con un check, el actual con un punto y el que falta vacío) unidos por
 * una línea. Sin lógica: solo dibuja el paso en el que va. El texto de cada paso sigue siendo «{n}. {Etiqueta}» y el círculo no tiene texto.
 */
export function IndicadorDeAvance({ pasos, paso }: { pasos: readonly Paso[]; paso: Paso }) {
  const indice = Math.max(0, pasos.indexOf(paso));
  return (
    <nav aria-label="Avance de la inscripción" className="space-y-3">
      <p className="text-etiqueta font-semibold text-noche tabular-nums">
        Paso {indice + 1} de {pasos.length}
      </p>
      <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-hundido">
        <div
          className="h-full rounded-full bg-aqua-profundo transition-[width] duration-500 ease-suave"
          style={{ width: `${((indice + 1) / pasos.length) * 100}%` }}
        />
      </div>
      <ol
        className="hidden gap-x-1 text-etiqueta sm:grid"
        style={{ gridTemplateColumns: `repeat(${pasos.length}, minmax(0, 1fr))` }}
      >
        {pasos.map((nombre, posicion) => {
          const actual = nombre === paso;
          const hecho = posicion < indice;
          return (
            <li
              key={nombre}
              aria-current={actual ? 'step' : undefined}
              className={`relative flex flex-col items-center gap-1.5 px-0.5 text-center break-words ${
                actual ? 'font-bold text-noche' : 'text-pizarra'
              } ${
                posicion > 0
                  ? `before:absolute before:top-3 before:right-1/2 before:h-0.5 before:w-full before:-translate-y-1/2 ${
                      posicion <= indice ? 'before:bg-aqua-profundo' : 'before:bg-borde-suave'
                    }`
                  : ''
              }`}
            >
              <span
                aria-hidden="true"
                className={`relative grid size-6 shrink-0 place-items-center rounded-full ${
                  hecho
                    ? 'bg-aqua-profundo text-sobre-aqua'
                    : actual
                      ? 'bg-superficie ring-2 ring-aqua-profundo'
                      : 'bg-hundido'
                }`}
              >
                {hecho ? <Icono icono={Check} strokeWidth={3} className="size-3.5" /> : null}
                {actual ? <span className="size-2.5 rounded-full bg-aqua-profundo" /> : null}
              </span>
              <span>
                {posicion + 1}. {ETIQUETA_PASO[nombre]}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
