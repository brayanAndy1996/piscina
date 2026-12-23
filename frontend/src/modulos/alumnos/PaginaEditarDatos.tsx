import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, ESTILO_ENLACE } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { FormularioDatosAlumno } from './FormularioDatosAlumno';
import { useDatosDelAlumno, useDejarAvisoDeDatos } from './hooks';

/**
 * `/panel/alumnos/{id}/editar`: la secretaria o el administrador corrigen los datos personales, médicos y del apoderado de un alumno (spec 042,
 * criterios 31 a 33). La API decide quién puede y a quién; esconderlo aquí es comodidad.
 */
export function PaginaEditarDatos() {
  return (
    <RequierePermiso permiso="REGISTRAR_INSCRIPCION_Y_COBRO">
      <ContenidoEditarDatos />
    </RequierePermiso>
  );
}

function ContenidoEditarDatos() {
  const { id = '' } = useParams();
  // La `key` evita que lo escrito de un alumno quede en el formulario de otro.
  return <Editor key={id} alumnoId={id} />;
}

function Editor({ alumnoId }: { alumnoId: string }) {
  const navegar = useNavigate();
  const ubicacion = useLocation();
  const consulta = useDatosDelAlumno(alumnoId);
  const dejarAviso = useDejarAvisoDeDatos(alumnoId);
  useAlPerderSesion(consulta.error);
  // Cambia al pedir «Ver los datos de ahora»: el formulario arranca de nuevo con lo que llegó.
  const [vuelta, setVuelta] = useState(0);
  const datos = consulta.data;
  const rutaFicha = `/panel/alumnos/${encodeURIComponent(alumnoId)}#ficha`;

  const volverALaFicha = () => {
    // Desde la ficha se retrocede en el historial: así «Volver a la lista» sigue funcionando como antes.
    if ((ubicacion.state as { desdeFicha?: unknown } | null)?.desdeFicha === true) void navegar(-1);
    else void navegar(rutaFicha, { replace: true });
  };

  if (datos) {
    return (
      <FormularioDatosAlumno
        key={vuelta}
        datos={datos}
        alRecargar={async () => {
          const resultado = await consulta.refetch();
          if (resultado.isError) return resultado.error;
          setVuelta((n) => n + 1);
          return null;
        }}
        alSalir={volverALaFicha}
        alGuardar={(aviso) => {
          dejarAviso(aviso);
          volverALaFicha();
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Link to={rutaFicha} className={ESTILO_ENLACE}>
        ← Volver a la ficha
      </Link>
      <h1 className="titulo-pagina">Editar datos</h1>
      {consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-3">
            <Alerta>
              {esErrorDeApi(consulta.error, 404)
                ? 'No encontramos la ficha de este alumno.'
                : mensajeGeneral(consulta.error)}
            </Alerta>
            {esErrorDeApi(consulta.error, 404) ? null : (
              <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
                Volver a intentar
              </button>
            )}
          </div>
        )
      ) : (
        <Cargando texto="Cargando los datos…" />
      )}
    </div>
  );
}
