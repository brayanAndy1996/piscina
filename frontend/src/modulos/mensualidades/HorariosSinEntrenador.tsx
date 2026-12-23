import type { ClaseDeMensualidad } from '@aquagestion/contratos';
import type { ReactNode } from 'react';
import { SIN_ENTRENADOR } from '../../lib/entrenador';
import { textoDeHorario } from './campos';

type Horario = Pick<ClaseDeMensualidad, 'diaSemana' | 'horaInicio' | 'horaFin'>;

/**
 * Los días y horas del horario actual que todavía no tienen clase con entrenador (038a, criterio 12). No se pueden elegir ni viajan en `claseIds`, así que aquí se
 * muestran aparte y `children` dice qué les pasa al guardar: la mensualidad queda solo con las clases marcadas. Sin filas, no dibuja nada.
 */
export function HorariosSinEntrenador({ horarios, children }: { horarios: readonly Horario[]; children: ReactNode }) {
  if (horarios.length === 0) return null;
  return (
    <div
      role="group"
      aria-label={SIN_ENTRENADOR}
      className="rounded-control border border-atencion/30 bg-atencion-fondo p-3 text-sm text-atencion"
    >
      <p className="font-semibold">{SIN_ENTRENADOR}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 font-medium tabular-nums">
        {horarios.map((horario) => (
          <li key={`${horario.diaSemana}-${horario.horaInicio}`}>{textoDeHorario(horario)}</li>
        ))}
      </ul>
      <p className="mt-2">{children}</p>
    </div>
  );
}
