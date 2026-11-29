import { useId, useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoSelect, ESTILO_BOTON } from '../../componentes/ui';
import { formatearMes } from '../../lib/fechas';
import { ListaDeAsistencia } from '../asistencia/ListaDeAsistencia';
import { useAlPerderSesion } from '../sesion/hooks';
import { mensajeDeLaFicha } from './etiquetas';
import { useAsistenciaDelEntrenador } from './hooks';

interface Propiedades {
  alumnoId: string;
  /** Los meses que se pueden consultar, del más nuevo al más viejo: los da la API (nunca el reloj del navegador). */
  mesesDeAsistencia: readonly string[];
}

/** La asistencia de un alumno en las clases del entrenador, con un selector de mes (spec 012, criterio 24; DR-2 y DR-3). Solo lectura. */
export function AsistenciaDelAlumno({ alumnoId, mesesDeAsistencia }: Propiedades) {
  const idTitulo = useId();
  const masNuevo = mesesDeAsistencia[0] ?? '';
  const [elegido, setElegido] = useState(masNuevo);
  const mes = mesesDeAsistencia.includes(elegido) ? elegido : masNuevo;
  const consulta = useAsistenciaDelEntrenador(alumnoId, mes);
  useAlPerderSesion(consulta.error);
  const datos = consulta.data;

  return (
    <section
      aria-labelledby={idTitulo}
      className="space-y-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-sky-100 sm:p-6"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <h2 id={idTitulo} className="text-xl font-semibold text-slate-900">
          Asistencia en tus clases
        </h2>
        <div className="sm:w-56">
          <CampoSelect etiqueta="Mes" value={mes} onChange={(evento) => setElegido(evento.target.value)}>
            {mesesDeAsistencia.map((m) => (
              <option key={m} value={m}>
                {formatearMes(m)}
              </option>
            ))}
          </CampoSelect>
        </div>
      </div>

      {datos ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar la asistencia. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          <ListaDeAsistencia datos={datos} mes={mes} mostrarOrigen={false} />
        </>
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-3">
            <Alerta>{mensajeDeLaFicha(consulta.error)}</Alerta>
            {esErrorDeApi(consulta.error, 404) ? null : (
              <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
                Volver a intentar
              </button>
            )}
          </div>
        )
      ) : (
        <p role="status" className="text-slate-700">
          Cargando la asistencia…
        </p>
      )}
    </section>
  );
}
