import { RequierePermiso } from '../sesion/RequierePermiso';
import { BuscadorDeMisAlumnos } from './BuscadorDeMisAlumnos';
import { MisPropuestas } from './MisPropuestas';

/**
 * `/panel/mis-alumnos` (spec 041a, criterio 32; D-43): el buscador de cualquier alumno de la academia y «Mis propuestas». Solo para quien tiene
 * `VER_FICHA_ALUMNO` con alcance `DATOS_LIMITADOS`; la API vuelve a comprobarlo.
 */
export function PaginaMisAlumnos() {
  return (
    <RequierePermiso permiso="VER_FICHA_ALUMNO" alcance="DATOS_LIMITADOS">
      <div className="flex flex-col gap-4">
        <h1 className="titulo-pagina">Alumnos</h1>
        <BuscadorDeMisAlumnos />
        <MisPropuestas />
      </div>
    </RequierePermiso>
  );
}
