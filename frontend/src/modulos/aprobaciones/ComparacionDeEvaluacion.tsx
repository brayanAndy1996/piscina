import type { ContenidoDeEvaluacion } from '@aquagestion/contratos';
import { filasDeLaEvaluacion } from '../evaluaciones/etiquetas';

const SIN_DATO = 'Sin evaluar';

/**
 * Los nueve campos de una evaluación por confirmar (spec 041a, criterios 14 y 33): todo lo que se va a guardar, también lo que queda «Sin evaluar». Si es una
 * corrección, al lado lo que hoy ve la familia, y cada campo distinto se marca con la palabra «cambia» (no solo con color).
 */
export function ComparacionDeEvaluacion({
  nueva,
  actual,
}: {
  nueva: ContenidoDeEvaluacion;
  actual: ContenidoDeEvaluacion | null;
}) {
  const deHoy = actual ? filasDeLaEvaluacion(actual) : null;
  return (
    <table className="w-full table-fixed border-collapse text-left text-sm">
      <thead>
        <tr className="border-b border-separador text-pizarra">
          <th scope="col" className={`py-1 pr-2 font-semibold ${actual ? 'w-[34%]' : 'w-[45%]'}`}>
            Dato
          </th>
          <th scope="col" className="py-1 pr-2 font-semibold">
            {actual ? 'Se va a confirmar' : 'Valor'}
          </th>
          {actual ? (
            <th scope="col" className="py-1 font-semibold">
              Hoy ve la familia
            </th>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {filasDeLaEvaluacion(nueva).map((fila, indice) => {
          const anterior = deHoy?.[indice];
          const cambia = anterior !== undefined && anterior.valor !== fila.valor;
          return (
            <tr key={fila.campo} className="border-b border-separador align-top">
              <th scope="row" className="py-1.5 pr-2 font-medium break-words text-pizarra">
                {fila.nombre}
              </th>
              <td className={`py-1.5 pr-2 break-words whitespace-pre-line text-noche ${cambia ? 'font-bold' : ''}`}>
                {fila.valor ?? SIN_DATO}
                {cambia ? (
                  <span className="ml-1 inline-block rounded-full bg-atencion-fondo px-1.5 text-xs font-semibold text-atencion">
                    cambia
                  </span>
                ) : null}
              </td>
              {anterior ? (
                <td className="py-1.5 break-words whitespace-pre-line text-noche">{anterior.valor ?? SIN_DATO}</td>
              ) : null}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
