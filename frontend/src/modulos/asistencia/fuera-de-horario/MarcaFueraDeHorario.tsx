import type { ResultadoAsistencia } from '@aquagestion/contratos';
import { Insignia } from '../../../componentes/ui';
import { ETIQUETA_FUERA_DE_HORARIO } from './mensajes';

/**
 * La marca de una asistencia autorizada en otro horario, dentro de la tarjeta verde (spec 020, criterio 33): la insignia, quién la autorizó y, si
 * la clase es de otro nivel que el del alumno, el aviso. Todo sale de la respuesta; aquí no se calcula nada.
 */
export function MarcaFueraDeHorario({
  fueraDeHorario,
}: {
  fueraDeHorario: NonNullable<ResultadoAsistencia['fueraDeHorario']>;
}) {
  const { autorizadoPor, nivelDistinto } = fueraDeHorario;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Insignia color="ambar">{ETIQUETA_FUERA_DE_HORARIO}</Insignia>
      <span className="break-words">
        Autorizada por {autorizadoPor.nombres} {autorizadoPor.apellidos}.
      </span>
      {nivelDistinto ? <span>Clase de otro nivel.</span> : null}
    </div>
  );
}
