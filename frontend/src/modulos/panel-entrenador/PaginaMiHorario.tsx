import { NOMBRE_DIA } from '@aquagestion/contratos';
import { useMemo, useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, ESTILO_SEGMENTADO, estiloSegmento } from '../../componentes/ui';
import { formatearFechaCalendario, formatearMes } from '../../lib/fechas';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { ClasesDelDia } from './ClasesDelDia';
import {
  asistenciaPorClase,
  TEXTO_ASISTENCIA_DE_HOY_NO_CARGO,
  TEXTO_SIN_CLASES_ASIGNADAS,
  TEXTO_SOLO_LECTURA,
  mensajeDelHorario,
} from './etiquetas';
import { useAsistenciaDeHoy, useMiHorario } from './hooks';
import { MisCierresDelEntrenador } from './MisCierresDelEntrenador';
import { MisClasesParticulares } from './MisClasesParticulares';
import { MisRecuperacionesEnMisClases } from './MisRecuperacionesEnMisClases';
import { SemanaDelEntrenador } from './SemanaDelEntrenador';

type Vista = 'hoy' | 'semana';

const VISTAS: readonly { vista: Vista; texto: string }[] = [
  { vista: 'hoy', texto: 'Hoy' },
  { vista: 'semana', texto: 'Semana' },
];

/**
 * `/panel/mi-horario`: las clases del entrenador, con «Hoy» (por defecto) y «Semana», y la lista de alumnos de cada clase (spec 012, criterio 23;
 * HU-18). Solo para quien tiene `VER_FICHA_ALUMNO` con alcance `DATOS_LIMITADOS` (el entrenador). Solo lectura. El día, el mes y la semana salen de la API (`hoy`,
 * `diaSemanaHoy`, `mes`): la página no usa el reloj del navegador. Las listas de las clases de hoy muestran quién llegó (025b, criterio 38; P16).
 */
export function PaginaMiHorario() {
  return (
    <RequierePermiso permiso="VER_FICHA_ALUMNO" alcance="DATOS_LIMITADOS">
      <ContenidoMiHorario />
    </RequierePermiso>
  );
}

function ContenidoMiHorario() {
  const consulta = useMiHorario();
  const asistenciaConsulta = useAsistenciaDeHoy();
  useAlPerderSesion(consulta.error, asistenciaConsulta.error);
  const [vista, setVista] = useState<Vista>('hoy');
  const [abierta, setAbierta] = useState<string | null>(null);
  const horario = consulta.data;
  // La asistencia solo se junta con el horario si es del mismo día (cerca de la medianoche las dos lecturas podrían ser de días distintos).
  const asistencia = useMemo(
    () =>
      asistenciaConsulta.data &&
      horario &&
      asistenciaConsulta.data.hoy === horario.hoy &&
      asistenciaConsulta.data.diaSemanaHoy === horario.diaSemanaHoy
        ? asistenciaPorClase(asistenciaConsulta.data)
        : undefined,
    [asistenciaConsulta.data, horario],
  );
  const hayClasesHoy = horario?.clases.some((clase) => clase.diaSemana === horario.diaSemanaHoy) ?? false;
  const alternar = (id: string) => setAbierta((actual) => (actual === id ? null : id));

  return (
    <div className="flex flex-col gap-4">
      <h1 className="titulo-pagina">Mi horario</h1>

      {horario ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar tu horario. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          <p className="text-noche">
            Hoy es {NOMBRE_DIA[horario.diaSemanaHoy].toLowerCase()} {formatearFechaCalendario(horario.hoy)}. Alumnos de{' '}
            {formatearMes(horario.mes)}.
          </p>
          {horario.clases.length === 0 ? (
            <p className="tarjeta p-4 text-noche">{TEXTO_SIN_CLASES_ASIGNADAS}</p>
          ) : (
            <>
              <div role="tablist" aria-label="Vista del horario" className={ESTILO_SEGMENTADO}>
                {VISTAS.map(({ vista: valor, texto }) => (
                  <button
                    key={valor}
                    type="button"
                    role="tab"
                    aria-selected={vista === valor}
                    onClick={() => setVista(valor)}
                    className={estiloSegmento(vista === valor)}
                  >
                    {texto}
                  </button>
                ))}
              </div>
              {hayClasesHoy ? (
                <section aria-label="Asistencia de hoy" className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="font-semibold text-noche">Asistencia de hoy</p>
                    <button
                      type="button"
                      onClick={() => void asistenciaConsulta.refetch()}
                      disabled={asistenciaConsulta.isFetching}
                      className={ESTILO_BOTON.secundario}
                    >
                      Actualizar
                    </button>
                  </div>
                  {asistenciaConsulta.isError && !esErrorDeApi(asistenciaConsulta.error, 401) ? (
                    <Alerta>{TEXTO_ASISTENCIA_DE_HOY_NO_CARGO}</Alerta>
                  ) : null}
                </section>
              ) : null}
              {vista === 'hoy' ? (
                <ClasesDelDia
                  clases={horario.clases}
                  diaSemanaHoy={horario.diaSemanaHoy}
                  abierta={abierta}
                  alAlternar={alternar}
                  asistencia={asistencia}
                />
              ) : (
                <SemanaDelEntrenador
                  clases={horario.clases}
                  diaSemanaHoy={horario.diaSemanaHoy}
                  abierta={abierta}
                  alAlternar={alternar}
                  asistencia={asistencia}
                />
              )}
            </>
          )}
          <p className="text-sm text-pizarra">{TEXTO_SOLO_LECTURA}</p>
        </>
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-3">
            <Alerta>{mensajeDelHorario(consulta.error)}</Alerta>
            <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
              Volver a intentar
            </button>
          </div>
        )
      ) : (
        <Cargando texto="Cargando tu horario…" />
      )}

      <MisCierresDelEntrenador />

      <MisRecuperacionesEnMisClases />

      <MisClasesParticulares />
    </div>
  );
}
