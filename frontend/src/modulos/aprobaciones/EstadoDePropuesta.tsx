import { Insignia } from '../../componentes/ui';

/** Los estados que se le muestran al entrenador de lo que él envió (spec 041a, criterio 32). La recomendación de nivel aprobada se muestra «Confirmada». */
export type EstadoVisibleDePropuesta = 'PENDIENTE' | 'CONFIRMADA' | 'RECHAZADA' | 'ANULADA';

interface Propiedades {
  estado: EstadoVisibleDePropuesta;
  /** El motivo del rechazo o de la anulación, si lo hay. */
  motivo?: string | null | undefined;
}

/**
 * «Pendiente», «Confirmada», «Rechazada: {motivo}» o «Anulado: {motivo}» (spec 041a, criterios 21 y 32). El texto lleva el significado y el color solo lo refuerza.
 * El motivo va en un bloque y no en una etiqueta redonda: puede tener hasta 200 caracteres.
 */
export function EstadoDePropuesta({ estado, motivo }: Propiedades) {
  if (estado === 'RECHAZADA' || estado === 'ANULADA') {
    const palabra = estado === 'RECHAZADA' ? 'Rechazada' : 'Anulado';
    return (
      <p className="max-w-full rounded-control border border-error/30 bg-error-fondo px-3 py-2 text-sm font-semibold break-words text-error">
        {motivo ? `${palabra}: ${motivo}` : palabra}
      </p>
    );
  }
  return estado === 'PENDIENTE' ? (
    <Insignia color="ambar">Pendiente</Insignia>
  ) : (
    <Insignia color="verde">Confirmada</Insignia>
  );
}

/** Lo que se avisa antes de enviar algo que queda pendiente (spec 041a, criterio 32). */
export const TEXTO_LO_VERA_LA_FAMILIA = 'Lo verá la familia cuando recepción lo confirme.';
