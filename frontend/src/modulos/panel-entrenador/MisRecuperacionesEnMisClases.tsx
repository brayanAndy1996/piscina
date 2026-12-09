import { NOMBRE_NIVEL, type RecuperacionDelEntrenador } from '@aquagestion/contratos';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON, Insignia, retrasoEscalonado } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { recuperacionEnTexto } from '../cierres/etiquetas';
import { useAlPerderSesion } from '../sesion/hooks';
import { useMisRecuperacionesEnMisClases } from './hooks';

function RecuperacionEnMiClase({
  recuperacion,
  hoy,
  indice,
}: {
  recuperacion: RecuperacionDelEntrenador;
  hoy: string;
  indice: number;
}) {
  const { alumno, clase } = recuperacion;
  return (
    <li data-testid="recuperacion-en-mi-clase" className="tarjeta animate-entrar p-4" style={retrasoEscalonado(indice)}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="font-medium text-noche">
            {recuperacionEnTexto({ fecha: recuperacion.fecha, horaInicio: clase.horaInicio, horaFin: clase.horaFin })}
          </p>
          <p className="titulo-tarjeta break-words">
            {alumno.nombres} {alumno.apellidos}
          </p>
          <p className="text-sm text-pizarra">Nivel {NOMBRE_NIVEL[clase.nivel]}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {recuperacion.fecha === hoy ? <Insignia color="ambar">Hoy</Insignia> : null}
          <Insignia color="azul">Recuperación</Insignia>
        </div>
      </div>
    </li>
  );
}

/**
 * «Recuperaciones en mis clases» de «Mi horario» (018b, criterio 37): los alumnos que recuperan una clase en una clase suya desde hoy, con el día, el
 * horario y el nombre de quien recupera. Sin DNI, ficha médica ni apoderado, y sin enlace a la ficha: no es alumno suyo. Solo lectura. No se muestra si
 * no hay ninguna.
 */
export function MisRecuperacionesEnMisClases() {
  const consulta = useMisRecuperacionesEnMisClases();
  useAlPerderSesion(consulta.error);
  const datos = consulta.data;

  if (!datos) {
    if (!consulta.isError || esErrorDeApi(consulta.error, 401)) return null;
    return (
      <section aria-labelledby="titulo-mis-recuperaciones" className="space-y-3">
        <h2 id="titulo-mis-recuperaciones" className="titulo-seccion">
          Recuperaciones en mis clases
        </h2>
        <Alerta>No pudimos cargar las recuperaciones de tus clases. {mensajeGeneral(consulta.error)}</Alerta>
        <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
          Volver a intentar
        </button>
      </section>
    );
  }
  if (datos.recuperaciones.length === 0) return null;

  return (
    <section aria-labelledby="titulo-mis-recuperaciones" className="space-y-3">
      <h2 id="titulo-mis-recuperaciones" className="titulo-seccion">
        Recuperaciones en mis clases
      </h2>
      <ul aria-label="Recuperaciones en tus clases" className="space-y-3">
        {datos.recuperaciones.map((recuperacion, indice) => (
          <RecuperacionEnMiClase
            key={`${recuperacion.fecha}-${recuperacion.clase.horaInicio}-${recuperacion.alumno.nombres}-${recuperacion.alumno.apellidos}`}
            recuperacion={recuperacion}
            hoy={datos.hoy}
            indice={indice}
          />
        ))}
      </ul>
    </section>
  );
}
