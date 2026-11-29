import { type ClaseDeMiHorario, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { ListaDeLaClase } from './ListaDeLaClase';
import { TEXTO_SIN_CLASES_HOY, textoDeAlumnos } from './etiquetas';

interface PropiedadesClase {
  clase: ClaseDeMiHorario;
  abierta: boolean;
  alAlternar: (id: string) => void;
}

/** Una clase con su hora, nivel y «N alumnos»; al tocarla se despliega la lista de sus alumnos (spec 012, criterio 23). */
export function ClaseDesplegable({ clase, abierta, alAlternar }: PropiedadesClase) {
  const idLista = `lista-${clase.id}`;
  return (
    <li className="rounded-xl bg-white shadow-sm ring-1 ring-sky-100">
      <button
        type="button"
        aria-expanded={abierta}
        aria-controls={abierta ? idLista : undefined}
        onClick={() => alAlternar(clase.id)}
        className="flex min-h-14 w-full flex-col gap-1 rounded-xl p-4 text-left hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 sm:flex-row sm:items-center sm:justify-between"
      >
        <span className="text-lg font-semibold text-slate-900">
          {clase.horaInicio} a {clase.horaFin}
        </span>
        <span className="flex flex-wrap items-center gap-x-3 text-slate-800">
          <span>{NOMBRE_NIVEL[clase.nivel]}</span>
          <span className="font-medium">{textoDeAlumnos(clase.inscritos)}</span>
          <span aria-hidden="true" className="text-sky-800">
            {abierta ? '▲' : '▼'}
          </span>
        </span>
      </button>
      {abierta ? (
        <div className="border-t border-slate-200 px-4">
          <ListaDeLaClase clase={clase} id={idLista} />
        </div>
      ) : null}
    </li>
  );
}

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
    return (
      <p className="rounded-xl bg-white p-4 text-slate-800 shadow-sm ring-1 ring-sky-100">{TEXTO_SIN_CLASES_HOY}</p>
    );
  }
  return (
    <ul aria-label="Clases de hoy" className="space-y-3">
      {deHoy.map((clase) => (
        <ClaseDesplegable key={clase.id} clase={clase} abierta={abierta === clase.id} alAlternar={alAlternar} />
      ))}
    </ul>
  );
}
