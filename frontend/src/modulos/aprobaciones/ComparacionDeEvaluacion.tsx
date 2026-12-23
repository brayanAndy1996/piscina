import type { ContenidoDeEvaluacion } from '@aquagestion/contratos';
import { filasDeLaEvaluacion, type FilaDeLaEvaluacion } from '../evaluaciones/etiquetas';

const SIN_DATO = 'Sin evaluar';
const SIN_OBSERVACIONES = 'Sin observaciones';

function Cambia() {
  return (
    <span className="ml-1 inline-block rounded-full bg-atencion-fondo px-1.5 text-xs font-semibold text-atencion">
      cambia
    </span>
  );
}

/**
 * Los nueve campos de una evaluación por confirmar (spec 041a, criterios 14 y 33): todo lo que se va a guardar, también lo que queda «Sin evaluar». Si es una
 * corrección, al lado lo que hoy ve la familia, y cada campo distinto se marca con la palabra «cambia» (no solo con color). Las observaciones van debajo de la
 * tabla, a todo el ancho: pueden tener hasta 1 000 caracteres y en una columna no se leerían en una pantalla angosta.
 */
export function ComparacionDeEvaluacion({
  nueva,
  actual,
}: {
  nueva: ContenidoDeEvaluacion;
  actual: ContenidoDeEvaluacion | null;
}) {
  const deHoy = actual ? filasDeLaEvaluacion(actual) : null;
  const filas = filasDeLaEvaluacion(nueva).map((fila, indice) => ({
    ...fila,
    anterior: deHoy?.[indice] ?? null,
  }));
  const observaciones = filas.find((fila) => fila.campo === 'observaciones');

  return (
    <div className="space-y-3">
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
          {filas
            .filter((fila) => fila.campo !== 'observaciones')
            .map((fila) => (
              <Fila key={fila.campo} fila={fila} anterior={fila.anterior} />
            ))}
        </tbody>
      </table>
      {observaciones ? <Observaciones fila={observaciones} anterior={observaciones.anterior} /> : null}
    </div>
  );
}

function Fila({ fila, anterior }: { fila: FilaDeLaEvaluacion; anterior: FilaDeLaEvaluacion | null }) {
  const cambia = anterior !== null && anterior.valor !== fila.valor;
  return (
    <tr className="border-b border-separador align-top">
      <th scope="row" className="py-1.5 pr-2 font-medium break-words text-pizarra">
        {fila.nombre}
      </th>
      <td className={`py-1.5 pr-2 break-words text-noche ${cambia ? 'font-bold' : ''}`}>
        {fila.valor ?? SIN_DATO}
        {cambia ? <Cambia /> : null}
      </td>
      {anterior ? <td className="py-1.5 break-words text-noche">{anterior.valor ?? SIN_DATO}</td> : null}
    </tr>
  );
}

function Observaciones({ fila, anterior }: { fila: FilaDeLaEvaluacion; anterior: FilaDeLaEvaluacion | null }) {
  const cambia = anterior !== null && anterior.valor !== fila.valor;
  return (
    <dl className={`grid gap-3 text-sm ${anterior ? 'sm:grid-cols-2' : ''}`}>
      <div className="min-w-0">
        <dt className="font-semibold text-pizarra">
          {anterior ? 'Observaciones que se van a confirmar' : 'Observaciones'}
          {cambia ? <Cambia /> : null}
        </dt>
        <dd className="break-words whitespace-pre-line text-noche">{fila.valor ?? SIN_OBSERVACIONES}</dd>
      </div>
      {anterior ? (
        <div className="min-w-0">
          <dt className="font-semibold text-pizarra">Observaciones que hoy ve la familia</dt>
          <dd className="break-words whitespace-pre-line text-noche">{anterior.valor ?? SIN_OBSERVACIONES}</dd>
        </div>
      ) : null}
    </dl>
  );
}
