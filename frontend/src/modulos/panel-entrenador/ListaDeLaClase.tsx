import { type ClaseDeMiHorario, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { Link } from 'react-router';
import { Insignia } from '../../componentes/ui';
import { textoDeEdad } from '../panel-alumno/etiquetas';
import {
  type AsistenciaDeLaClase,
  COLOR_ASISTENCIA_DE_HOY,
  TEXTO_SIN_ALUMNOS,
  textoDeLaAsistenciaDeHoy,
} from './etiquetas';

/**
 * Los alumnos de una clase del entrenador (spec 012, criterio 23): nombre (con un enlace a su ficha), edad, nivel y la marca «Aviso médico» cuando la
 * ficha tiene alergias, enfermedades o medicamentos (DR-1). Solo lectura. En una clase de hoy, con `asistencia` (spec 025b, criterio 38; P16, que cambió la DR-7:
 * antes no decía quién llegó hoy), cada alumno lleva junto a su nivel «Puntual · 18:04», «Tarde · 18:15», «Falta» o «Sin registro»; un alumno que no está en
 * la asistencia sale sin estado. La asistencia no lleva ningún dato médico: «Aviso médico» sigue siendo solo la marca de la 012 (P-5).
 */
export function ListaDeLaClase({
  clase,
  id,
  asistencia,
}: {
  clase: ClaseDeMiHorario;
  id: string;
  /** La asistencia de hoy de esta clase por alumno; ausente en las clases de otros días y mientras no llega. */
  asistencia?: AsistenciaDeLaClase | undefined;
}) {
  if (clase.alumnos.length === 0) {
    return (
      <p id={id} className="px-1 py-3 text-pizarra">
        {TEXTO_SIN_ALUMNOS}
      </p>
    );
  }
  return (
    <ul id={id} aria-label="Alumnos de la clase" className="divide-y divide-separador">
      {clase.alumnos.map((alumno) => {
        const deHoy = asistencia?.get(alumno.id);
        return (
          <li key={alumno.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <Link
                to={`/panel/mis-alumnos/${encodeURIComponent(alumno.id)}`}
                className="inline-flex min-h-11 items-center rounded-control break-words text-lg font-medium text-aqua-profundo underline underline-offset-2 hover:text-aqua-oscuro"
              >
                {alumno.nombres} {alumno.apellidos}
              </Link>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <p className="text-sm text-pizarra">
                  {textoDeEdad(alumno.edad)} · {NOMBRE_NIVEL[alumno.nivel]}
                </p>
                {deHoy ? (
                  <Insignia color={COLOR_ASISTENCIA_DE_HOY[deHoy.estado]}>
                    {textoDeLaAsistenciaDeHoy(deHoy.estado, deHoy.horaLlegada)}
                  </Insignia>
                ) : null}
              </div>
            </div>
            {alumno.avisoMedico ? <Insignia color="ambar">Aviso médico</Insignia> : null}
          </li>
        );
      })}
    </ul>
  );
}
