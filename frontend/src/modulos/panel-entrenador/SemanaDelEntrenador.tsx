import { type ClaseDeMiHorario, DIAS_SEMANA, type DiaSemana, NOMBRE_DIA } from '@aquagestion/contratos';
import { Insignia } from '../../componentes/ui';
import { ClaseDesplegable } from './ClaseDesplegable';
import type { AsistenciaPorClase } from './etiquetas';

interface Propiedades {
  clases: readonly ClaseDeMiHorario[];
  /** El día de la semana de hoy en Lima, que da la API (nunca el reloj del navegador). */
  diaSemanaHoy: number;
  abierta: string | null;
  alAlternar: (id: string) => void;
  /** La asistencia de hoy por clase (025b): solo las clases de hoy la muestran; las de otros días, nunca. */
  asistencia?: AsistenciaPorClase | undefined;
}

/** La semana completa: el domingo no tiene clases (038a, P3) pero conserva su encabezado, para que la semana se lea entera. */
const DIAS_DE_LA_SEMANA: readonly DiaSemana[] = [...DIAS_SEMANA, 7];

/** «Semana»: las clases de lunes a domingo, con los mismos datos que «Hoy». Los días sin clases se dicen en una línea. */
export function SemanaDelEntrenador({ clases, diaSemanaHoy, abierta, alAlternar, asistencia }: Propiedades) {
  return (
    <div className="space-y-5">
      {/* El título de la vista: los días son `h3` y bajo el `h1` de la página no puede faltar un nivel (DT-53 de 021c). */}
      <h2 className="sr-only">Tu semana</h2>
      {DIAS_DE_LA_SEMANA.map((dia) => {
        const delDia = clases.filter((clase) => clase.diaSemana === dia);
        return (
          <section key={dia} aria-label={NOMBRE_DIA[dia]} className="space-y-2">
            <h3 className="titulo-tarjeta flex items-center gap-2">
              {NOMBRE_DIA[dia]}
              {dia === diaSemanaHoy ? <Insignia color="azul">Hoy</Insignia> : null}
            </h3>
            {delDia.length === 0 ? (
              <p className="text-pizarra">Sin clases</p>
            ) : (
              <ul className="space-y-3">
                {delDia.map((clase, indice) => (
                  <ClaseDesplegable
                    key={clase.id}
                    indice={indice}
                    clase={clase}
                    abierta={abierta === clase.id}
                    alAlternar={alAlternar}
                    asistencia={dia === diaSemanaHoy ? asistencia?.get(clase.id) : undefined}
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
