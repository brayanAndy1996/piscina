import type { MiPropuesta, TipoDeAprobacion } from '@aquagestion/contratos';
import { useId } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, ESTILO_ENLACE } from '../../componentes/ui';
import { formatearFecha } from '../../lib/fechas';
import { EstadoDePropuesta } from '../aprobaciones/EstadoDePropuesta';
import { useAlPerderSesion } from '../sesion/hooks';
import { DESDE_MIS_ALUMNOS, TEXTO_SIN_PROPUESTAS } from './etiquetas';
import { useMisPropuestas } from './hooks';

const NOMBRE_TIPO: Readonly<Record<TipoDeAprobacion, string>> = {
  NIVEL: 'Cambio de nivel',
  EVALUACION: 'Evaluación',
  COMENTARIO: 'Comentario',
  FOTO: 'Foto',
};

function Propuesta({ propuesta }: { propuesta: MiPropuesta }) {
  const nombre = `${propuesta.alumno.nombres} ${propuesta.alumno.apellidos}`;
  return (
    <li className="space-y-2 rounded-control border border-separador bg-suave p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-noche">{NOMBRE_TIPO[propuesta.tipo]}</p>
          <Link
            to={`/panel/mis-alumnos/${encodeURIComponent(propuesta.alumno.id)}`}
            state={DESDE_MIS_ALUMNOS}
            className={`${ESTILO_ENLACE} break-words`}
          >
            {nombre}
          </Link>
        </div>
        <EstadoDePropuesta estado={propuesta.estado} motivo={propuesta.motivoRechazo} />
      </div>
      <p className="text-sm text-pizarra">
        Enviada el {formatearFecha(propuesta.creadaEn)}
        {propuesta.resueltaEn ? ` · Rechazada el ${formatearFecha(propuesta.resueltaEn)}` : ''}
      </p>
    </li>
  );
}

/** «Mis propuestas» (spec 041a, criterios 29 y 32): lo pendiente y lo rechazado hace poco, de cualquier alumno. */
export function MisPropuestas() {
  const id = useId();
  const consulta = useMisPropuestas();
  useAlPerderSesion(consulta.error);
  const datos = consulta.data;
  if (!datos && consulta.isError && esErrorDeApi(consulta.error, 401)) return null;

  return (
    <section aria-labelledby={id} className="seccion space-y-3 p-4 sm:p-6">
      <h2 id={id} className="titulo-seccion">
        Mis propuestas
      </h2>
      {datos ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar tus propuestas. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          {datos.propuestas.length === 0 ? (
            <p className="text-noche">{TEXTO_SIN_PROPUESTAS}</p>
          ) : (
            <ul aria-label="Mis propuestas" className="space-y-2">
              {datos.propuestas.map((propuesta) => (
                <Propuesta key={propuesta.id} propuesta={propuesta} />
              ))}
            </ul>
          )}
        </>
      ) : consulta.isError ? (
        <>
          <Alerta>No pudimos cargar tus propuestas.</Alerta>
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Volver a intentar
          </button>
        </>
      ) : (
        <Cargando texto="Cargando tus propuestas…" />
      )}
    </section>
  );
}
