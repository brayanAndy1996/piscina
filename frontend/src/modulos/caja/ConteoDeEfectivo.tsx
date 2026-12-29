import { DENOMINACIONES, sumarDesglose, type TipoDenominacion } from '@aquagestion/contratos';
import { type KeyboardEvent, useId } from 'react';
import type { UseFormRegisterReturn } from 'react-hook-form';
import { formatearSoles } from '../../lib/dinero';
import {
  type CantidadesEscritas,
  leerCantidad,
  leerDesglose,
  MENSAJE_CANTIDAD_INVALIDA,
  nombreDeDenominacion,
  subtotalDe,
} from './montos';

const GRUPOS: readonly { tipo: TipoDenominacion; titulo: string; que: string }[] = [
  { tipo: 'MONEDA', titulo: 'Monedas', que: 'monedas' },
  { tipo: 'BILLETE', titulo: 'Billetes', que: 'billetes' },
];

/** El atributo que marca los campos de cantidad: con Enter se pasa al siguiente. */
const MARCA_DE_CANTIDAD = 'data-cantidad';

/**
 * Enter en una cantidad pasa a la siguiente (la última, a `siguiente`) y nunca envía el cierre (spec 040, criterio 23). El orden es el del DOM:
 * monedas y después billetes.
 */
function alPulsarEnter(evento: KeyboardEvent<HTMLInputElement>, siguiente: string) {
  if (evento.key !== 'Enter') return;
  evento.preventDefault();
  const formulario = evento.currentTarget.form;
  if (!formulario) return;
  const campos = [...formulario.querySelectorAll<HTMLInputElement>(`[${MARCA_DE_CANTIDAD}]`)];
  const proximo = campos[campos.indexOf(evento.currentTarget) + 1];
  if (proximo) proximo.focus();
  else formulario.querySelector<HTMLElement>(`[name="${siguiente}"]`)?.focus();
}

interface Propiedades {
  cantidades: CantidadesEscritas;
  /** Lo que enlaza cada campo con el formulario (`register`), por su clave. */
  registrar: (clave: keyof CantidadesEscritas) => UseFormRegisterReturn;
  /** El mensaje de una cantidad que la API (o el envío) rechazó. */
  errorDe: (clave: keyof CantidadesEscritas) => string | undefined;
  /** El nombre del campo al que pasa Enter desde la última cantidad. */
  siguienteAlUltimo: string;
}

/**
 * El efectivo contado por monedas y billetes (spec 040, criterios 22 y 23): la cantidad de cada denominación con su subtotal y, abajo, el total,
 * que se llena solo y no se puede escribir. Vacío cuenta como cero. Con una cantidad mal escrita no se inventa un total.
 */
export function ConteoDeEfectivo({ cantidades, registrar, errorDe, siguienteAlUltimo }: Propiedades) {
  const idBase = useId();
  const desglose = leerDesglose(cantidades);
  const idTotal = `${idBase}-total`;
  return (
    <div className="space-y-3">
      <div className="grid gap-4 sm:grid-cols-2">
        {GRUPOS.map(({ tipo, titulo, que }) => (
          <fieldset key={tipo} className="min-w-0">
            <legend className="text-etiqueta font-semibold text-noche">{titulo}</legend>
            <ul className="mt-1 space-y-1.5">
              {DENOMINACIONES.filter((denominacion) => denominacion.tipo === tipo).map(({ clave, centimos }) => {
                const id = `${idBase}-${clave}`;
                const idError = `${id}-error`;
                const cantidad = leerCantidad(cantidades[clave]);
                const error = cantidad === null ? MENSAJE_CANTIDAD_INVALIDA : errorDe(clave);
                return (
                  <li key={clave}>
                    <div className="grid grid-cols-[4.5rem_minmax(0,5.5rem)_minmax(0,1fr)] items-center gap-2">
                      <label htmlFor={id} className="text-cuerpo font-semibold whitespace-nowrap text-noche">
                        <span className="sr-only">Cantidad de {que} de </span>
                        {nombreDeDenominacion(centimos)}
                      </label>
                      <input
                        id={id}
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete="off"
                        enterKeyHint="next"
                        aria-invalid={error ? true : undefined}
                        aria-describedby={error ? idError : undefined}
                        onKeyDown={(evento) => alPulsarEnter(evento, siguienteAlUltimo)}
                        {...{ [MARCA_DE_CANTIDAD]: true }}
                        className="block min-h-[46px] w-full min-w-0 rounded-control border border-borde-campo bg-campo px-3 text-right text-base font-medium tabular-nums text-noche shadow-campo focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo aria-invalid:border-[1.5px] aria-invalid:border-error aria-invalid:bg-error-campo"
                        {...registrar(clave)}
                      />
                      <span className="min-w-0 text-right text-cuerpo break-words tabular-nums text-pizarra">
                        {cantidad === null ? '—' : formatearSoles(subtotalDe(clave, cantidad))}
                      </span>
                    </div>
                    {error ? (
                      <p id={idError} role="alert" className="mt-1 text-etiqueta font-medium text-error">
                        {error}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </fieldset>
        ))}
      </div>
      <div className="hundido flex flex-wrap items-center justify-between gap-x-4 gap-y-1 p-4">
        <label htmlFor={idTotal} className="font-semibold text-noche">
          Efectivo contado
        </label>
        <output id={idTotal} className="text-lg font-extrabold tabular-nums text-noche">
          {desglose ? formatearSoles(sumarDesglose(desglose)) : '—'}
        </output>
      </div>
      {desglose ? null : <p className="text-etiqueta text-error">Revisa las cantidades marcadas para ver el total.</p>}
    </div>
  );
}
