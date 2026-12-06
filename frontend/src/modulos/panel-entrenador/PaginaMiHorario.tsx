import { NOMBRE_DIA } from '@aquagestion/contratos';
import { useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON } from '../../componentes/ui';
import { formatearFechaCalendario, formatearMes } from '../../lib/fechas';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { ClasesDelDia } from './ClasesDelDia';
import { TEXTO_SIN_CLASES_ASIGNADAS, TEXTO_SOLO_LECTURA, mensajeDelHorario } from './etiquetas';
import { useMiHorario } from './hooks';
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
 * HU-18). Solo para quien tiene `VER_FICHA_ALUMNO` con alcance `SUS_ALUMNOS`. Solo lectura. El día, el mes y la semana salen de la API (`hoy`,
 * `diaSemanaHoy`, `mes`): la página no usa el reloj del navegador.
 */
export function PaginaMiHorario() {
  return (
    <RequierePermiso permiso="VER_FICHA_ALUMNO" alcance="SUS_ALUMNOS">
      <ContenidoMiHorario />
    </RequierePermiso>
  );
}

function ContenidoMiHorario() {
  const consulta = useMiHorario();
  useAlPerderSesion(consulta.error);
  const [vista, setVista] = useState<Vista>('hoy');
  const [abierta, setAbierta] = useState<string | null>(null);
  const horario = consulta.data;
  const alternar = (id: string) => setAbierta((actual) => (actual === id ? null : id));

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold text-slate-900">Mi horario</h1>

      {horario ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar tu horario. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          <p className="text-slate-800">
            Hoy es {NOMBRE_DIA[horario.diaSemanaHoy].toLowerCase()} {formatearFechaCalendario(horario.hoy)}. Alumnos de{' '}
            {formatearMes(horario.mes)}.
          </p>
          {horario.clases.length === 0 ? (
            <p className="rounded-xl bg-white p-4 text-slate-800 shadow-sm ring-1 ring-sky-100">
              {TEXTO_SIN_CLASES_ASIGNADAS}
            </p>
          ) : (
            <>
              <div role="tablist" aria-label="Vista del horario" className="grid grid-cols-2 gap-2 sm:max-w-sm">
                {VISTAS.map(({ vista: valor, texto }) => (
                  <button
                    key={valor}
                    type="button"
                    role="tab"
                    aria-selected={vista === valor}
                    onClick={() => setVista(valor)}
                    className={vista === valor ? ESTILO_BOTON.primario : ESTILO_BOTON.secundario}
                  >
                    {texto}
                  </button>
                ))}
              </div>
              {vista === 'hoy' ? (
                <ClasesDelDia
                  clases={horario.clases}
                  diaSemanaHoy={horario.diaSemanaHoy}
                  abierta={abierta}
                  alAlternar={alternar}
                />
              ) : (
                <SemanaDelEntrenador
                  clases={horario.clases}
                  diaSemanaHoy={horario.diaSemanaHoy}
                  abierta={abierta}
                  alAlternar={alternar}
                />
              )}
            </>
          )}
          <p className="text-sm text-slate-700">{TEXTO_SOLO_LECTURA}</p>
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
        <p role="status" className="text-slate-700">
          Cargando tu horario…
        </p>
      )}

      <MisCierresDelEntrenador />

      <MisRecuperacionesEnMisClases />

      <MisClasesParticulares />
    </div>
  );
}
