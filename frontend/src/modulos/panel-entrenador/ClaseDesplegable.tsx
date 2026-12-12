import { type ClaseDeMiHorario, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { retrasoEscalonado } from '../../componentes/ui';
import { ListaDeLaClase } from './ListaDeLaClase';
import { type AsistenciaDeLaClase, textoDeAlumnos } from './etiquetas';

interface PropiedadesClase {
  clase: ClaseDeMiHorario;
  abierta: boolean;
  alAlternar: (id: string) => void;
  /** Su posición en la lista: de ella sale el retraso de la entrada escalonada. */
  indice?: number;
  /** La asistencia de hoy de esta clase, solo si es de hoy y ya llegó (criterio 38). */
  asistencia?: AsistenciaDeLaClase | undefined;
}

/** Una clase con su hora, nivel y «N alumnos»; al tocarla se despliega la lista de sus alumnos (spec 012, criterio 23). */
export function ClaseDesplegable({ clase, abierta, alAlternar, indice = 0, asistencia }: PropiedadesClase) {
  const idLista = `lista-${clase.id}`;
  return (
    <li className="tarjeta animate-entrar" style={retrasoEscalonado(indice)}>
      <button
        type="button"
        aria-expanded={abierta}
        aria-controls={abierta ? idLista : undefined}
        onClick={() => alAlternar(clase.id)}
        className="flex min-h-14 w-full flex-col gap-1 rounded-tarjeta p-4 text-left hover:bg-suave sm:flex-row sm:items-center sm:justify-between"
      >
        <span className="titulo-tarjeta tabular-nums">
          {clase.horaInicio} a {clase.horaFin}
        </span>
        <span className="flex flex-wrap items-center gap-x-3 text-noche">
          <span>{NOMBRE_NIVEL[clase.nivel]}</span>
          <span className="font-medium tabular-nums">{textoDeAlumnos(clase.inscritos)}</span>
          <span aria-hidden="true" className="text-aqua-profundo">
            {abierta ? '▲' : '▼'}
          </span>
        </span>
      </button>
      {abierta ? (
        <div className="border-t border-separador px-4">
          <ListaDeLaClase clase={clase} id={idLista} asistencia={asistencia} />
        </div>
      ) : null}
    </li>
  );
}
