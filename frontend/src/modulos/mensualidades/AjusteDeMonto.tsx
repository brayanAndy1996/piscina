import { restarMontos } from '@aquagestion/contratos';
import { CampoTexto, ESTILO_ENLACE } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';

/** «Cambiar el monto» de una renovación (039, criterios 10 y 14): monto y motivo. La API decide quién puede y lo deja en la auditoría. */

export interface ErroresDeAjuste {
  montoAjustado?: string | undefined;
  motivo?: string | undefined;
}

interface Propiedades {
  abierto: boolean;
  montoAjustado: string;
  motivo: string;
  errores: ErroresDeAjuste;
  alAbrir: () => void;
  alQuitar: () => void;
  alCambiarMonto: (valor: string) => void;
  alCambiarMotivo: (valor: string) => void;
}

export function AjusteDeMonto({
  abierto,
  montoAjustado,
  motivo,
  errores,
  alAbrir,
  alQuitar,
  alCambiarMonto,
  alCambiarMotivo,
}: Propiedades) {
  if (!abierto) {
    return (
      <button type="button" onClick={alAbrir} className={ESTILO_ENLACE}>
        Cambiar el monto
      </button>
    );
  }
  return (
    <fieldset className="tarjeta min-w-0 space-y-3 p-4">
      <legend className="sr-only">Cambiar el monto</legend>
      <p className="font-semibold text-noche">Cambiar el monto</p>
      <CampoTexto
        etiqueta="Monto a cobrar (S/)"
        inputMode="numeric"
        autoComplete="off"
        ayuda="En soles enteros, de 1 a 99999."
        value={montoAjustado}
        onChange={(evento) => alCambiarMonto(evento.target.value)}
        error={errores.montoAjustado}
      />
      <CampoTexto
        etiqueta="Motivo del cambio"
        autoComplete="off"
        ayuda="De 3 a 200 caracteres."
        value={motivo}
        onChange={(evento) => alCambiarMotivo(evento.target.value)}
        error={errores.motivo}
      />
      <button type="button" onClick={alQuitar} className={ESTILO_ENLACE}>
        No cambiar el monto
      </button>
    </fieldset>
  );
}

/** «Precio S/ 210.00 · Rebaja S/ 30.00 · Total S/ 180.00». La resta es la de los contratos, sobre el texto y sin coma flotante. */
export function ResumenDelAjuste({ precio, total }: { precio: string; total: string }) {
  const diferencia = restarMontos(total, precio);
  const rebaja = diferencia.startsWith('-');
  return (
    <span className="mt-1 block text-sm tabular-nums text-noche">
      <span className="whitespace-nowrap">Precio {formatearSoles(precio)}</span> ·{' '}
      <span className="whitespace-nowrap">
        {diferencia === '0.00'
          ? 'Sin cambio'
          : `${rebaja ? 'Rebaja' : 'Recargo'} ${formatearSoles(rebaja ? diferencia.slice(1) : diferencia)}`}
      </span>{' '}
      · <span className="whitespace-nowrap">Total {formatearSoles(total)}</span>
    </span>
  );
}
