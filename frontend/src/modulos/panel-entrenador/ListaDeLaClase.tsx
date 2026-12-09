import { type ClaseDeMiHorario, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { Link } from 'react-router';
import { Insignia } from '../../componentes/ui';
import { textoDeEdad } from '../panel-alumno/etiquetas';
import { TEXTO_SIN_ALUMNOS } from './etiquetas';

/**
 * Los alumnos de una clase del entrenador (spec 012, criterio 23): nombre (con un enlace a su ficha), edad, nivel y la marca «Aviso médico» cuando la
 * ficha tiene alergias, enfermedades o medicamentos (DR-1). No dice quién llegó hoy (DR-7). Solo lectura.
 */
export function ListaDeLaClase({ clase, id }: { clase: ClaseDeMiHorario; id: string }) {
  if (clase.alumnos.length === 0) {
    return (
      <p id={id} className="px-1 py-3 text-pizarra">
        {TEXTO_SIN_ALUMNOS}
      </p>
    );
  }
  return (
    <ul id={id} aria-label="Alumnos de la clase" className="divide-y divide-separador">
      {clase.alumnos.map((alumno) => (
        <li key={alumno.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <Link
              to={`/panel/mis-alumnos/${encodeURIComponent(alumno.id)}`}
              className="inline-flex min-h-11 items-center rounded-control break-words text-lg font-medium text-aqua-profundo underline underline-offset-2 hover:text-aqua-oscuro focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo"
            >
              {alumno.nombres} {alumno.apellidos}
            </Link>
            <p className="text-sm text-pizarra">
              {textoDeEdad(alumno.edad)} · {NOMBRE_NIVEL[alumno.nivel]}
            </p>
          </div>
          {alumno.avisoMedico ? <Insignia color="ambar">Aviso médico</Insignia> : null}
        </li>
      ))}
    </ul>
  );
}
