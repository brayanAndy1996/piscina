import { type AlumnoEncontrado, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { Link } from 'react-router';
import { ESTILO_ENLACE, Insignia } from '../../componentes/ui';
import { COLOR_ESTADO_ALUMNO, ETIQUETA_ESTADO_ALUMNO } from '../carnet/etiquetas';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { BuscadorDeAlumnos } from './BuscadorDeAlumnos';

/**
 * `/panel/alumnos`: busca a un alumno por DNI o por nombre para ver su carnet (HU-13, criterio 19 de 008). `ADMIN` y `SECRETARIA`
 * (`VER_CARNET` con alcance `TODO`). El texto va en el cuerpo de un `POST`: nunca en la dirección de la página ni en la de la API.
 */
export function PaginaAlumnos() {
  return (
    <RequierePermiso permiso="VER_CARNET" alcance="TODO">
      <ContenidoAlumnos />
    </RequierePermiso>
  );
}

function ContenidoAlumnos() {
  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <h1 className="titulo-pagina">Alumnos y carnets</h1>
      <p className="max-w-3xl text-pizarra">
        Busca a un alumno por su DNI completo (8 dígitos) o por parte de su nombre o apellido, para ver su carnet,
        descargarlo en PDF o regenerar su QR.
      </p>
      <BuscadorDeAlumnos renderAlumno={(alumno) => <TarjetaAlumno alumno={alumno} />} />
    </div>
  );
}

/**
 * Un alumno encontrado: una tarjeta que es el enlace a su ficha. En PC se ve como una fila de tres columnas (nombre, datos, estado) y en el
 * celular se apila. El `h2` es el nombre; el anillo de foco y la elevación al pasar el cursor son los de la 021a.
 */
function TarjetaAlumno({ alumno }: { alumno: AlumnoEncontrado }) {
  return (
    <Link
      to={`/panel/alumnos/${encodeURIComponent(alumno.id)}`}
      className="tarjeta elevar flex flex-col gap-2 p-4 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo sm:p-5 lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_auto] lg:items-center lg:gap-6"
    >
      <h2 className="titulo-tarjeta min-w-0 break-words">
        {alumno.apellidos}, {alumno.nombres}
      </h2>
      <span className="min-w-0 text-pizarra">
        DNI <span className="tabular-nums">{alumno.dni}</span> · Nivel {NOMBRE_NIVEL[alumno.nivel]}
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <Insignia color={COLOR_ESTADO_ALUMNO[alumno.estado]}>{ETIQUETA_ESTADO_ALUMNO[alumno.estado]}</Insignia>
        <Insignia color={alumno.tieneFoto ? 'azul' : 'gris'}>
          {alumno.tieneFoto ? 'Con foto' : 'Foto pendiente'}
        </Insignia>
      </span>
    </Link>
  );
}
