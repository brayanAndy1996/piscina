import { type ClaseDeMiHorario } from '@aquagestion/contratos';
import { ClaseDesplegable } from './ClaseDesplegable';
import { TEXTO_SIN_CLASES_HOY } from './etiquetas';

interface Propiedades {
  clases: readonly ClaseDeMiHorario[];
  /** El día de la semana de hoy en Lima, que da la API (nunca el reloj del navegador). */
  diaSemanaHoy: number;
  abierta: string | null;
  alAlternar: (id: string) => void;
}

/** «Hoy»: las clases de `diaSemanaHoy`, o «Hoy no tienes clases». */
export function ClasesDelDia({ clases, diaSemanaHoy, abierta, alAlternar }: Propiedades) {
  const deHoy = clases.filter((clase) => clase.diaSemana === diaSemanaHoy);
  if (deHoy.length === 0) {
    return <p className="tarjeta p-4 text-noche">{TEXTO_SIN_CLASES_HOY}</p>;
  }
  return (
    <ul aria-label="Clases de hoy" className="space-y-3">
      {deHoy.map((clase, indice) => (
        <ClaseDesplegable
          key={clase.id}
          clase={clase}
          abierta={abierta === clase.id}
          alAlternar={alAlternar}
          indice={indice}
        />
      ))}
    </ul>
  );
}
