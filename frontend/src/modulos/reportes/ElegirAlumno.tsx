import { type AlumnoEncontrado, type NivelNatacion, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { useId } from 'react';
import { ESTILO_BOTON } from '../../componentes/ui';
import { BuscadorDeAlumnos } from '../alumnos/BuscadorDeAlumnos';
import { nombreCompleto } from './formato';

/** Del alumno encontrado solo se guarda lo que se muestra y su id: ni el DNI ni nada más (criterio 37). */
export interface AlumnoElegido {
  id: string;
  nombres: string;
  apellidos: string;
  nivel: NivelNatacion;
}

/**
 * El alumno de R5 (034, criterio 37) y el filtro por alumno de «Auditoría» (036, criterio 19): se busca por DNI o nombre con la búsqueda que ya existe y se elige por sus nombres, apellidos y nivel. El DNI escrito va solo en
 * el cuerpo de la búsqueda: no se guarda en la dirección, ni en el pedido del reporte, ni en el nombre del archivo; el reporte lleva solo el id del alumno.
 */
export function ElegirAlumno({
  alumno,
  alElegir,
  error,
}: {
  alumno: AlumnoElegido | null;
  alElegir: (alumno: AlumnoEncontrado | null) => void;
  error: string | undefined;
}) {
  const idTitulo = useId();
  return (
    <section aria-labelledby={idTitulo} className="seccion space-y-3 p-4 sm:p-6">
      <h2 id={idTitulo} className="titulo-seccion">
        Alumno
      </h2>
      {alumno === null ? (
        <>
          <p className="text-pizarra">Busca al alumno por su DNI o su nombre y elígelo.</p>
          <BuscadorDeAlumnos
            renderAlumno={(encontrado) => (
              <button
                type="button"
                onClick={() => alElegir(encontrado)}
                className="tarjeta flex min-h-11 w-full flex-col gap-0.5 p-4 text-left hover:bg-menu-hover focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo"
              >
                <span className="titulo-tarjeta break-words">{nombreCompleto(encontrado)}</span>
                <span className="text-pizarra">Nivel {NOMBRE_NIVEL[encontrado.nivel]}</span>
              </button>
            )}
          />
          {error ? (
            <p role="alert" className="text-etiqueta font-medium text-error">
              {error}
            </p>
          ) : null}
        </>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0">
            <span className="titulo-tarjeta block break-words">{nombreCompleto(alumno)}</span>
            <span className="text-pizarra">Nivel {NOMBRE_NIVEL[alumno.nivel]}</span>
          </p>
          <button
            type="button"
            onClick={() => alElegir(null)}
            aria-label={`Cambiar de alumno (ahora ${nombreCompleto(alumno)})`}
            className={ESTILO_BOTON.secundario}
          >
            Cambiar de alumno
          </button>
        </div>
      )}
    </section>
  );
}
