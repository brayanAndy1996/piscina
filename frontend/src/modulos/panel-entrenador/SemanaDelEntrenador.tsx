import { type ClaseDeMiHorario, DIAS_SEMANA, NOMBRE_DIA } from '@aquagestion/contratos';
import { Insignia } from '../../componentes/ui';
import { ClaseDesplegable } from './ClaseDesplegable';

interface Propiedades {
  clases: readonly ClaseDeMiHorario[];
  /** El día de la semana de hoy en Lima, que da la API (nunca el reloj del navegador). */
  diaSemanaHoy: number;
  abierta: string | null;
  alAlternar: (id: string) => void;
}

/** «Semana»: las clases de lunes a domingo, con los mismos datos que «Hoy». Los días sin clases se dicen en una línea. */
export function SemanaDelEntrenador({ clases, diaSemanaHoy, abierta, alAlternar }: Propiedades) {
  return (
    <div className="space-y-5">
      {DIAS_SEMANA.map((dia) => {
        const delDia = clases.filter((clase) => clase.diaSemana === dia);
        return (
          <section key={dia} aria-label={NOMBRE_DIA[dia]} className="space-y-2">
            <h3 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
              {NOMBRE_DIA[dia]}
              {dia === diaSemanaHoy ? <Insignia color="azul">Hoy</Insignia> : null}
            </h3>
            {delDia.length === 0 ? (
              <p className="text-slate-700">Sin clases</p>
            ) : (
              <ul className="space-y-3">
                {delDia.map((clase) => (
                  <ClaseDesplegable
                    key={clase.id}
                    clase={clase}
                    abierta={abierta === clase.id}
                    alAlternar={alAlternar}
                  />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
