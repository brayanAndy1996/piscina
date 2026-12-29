import type { ClaseDeMensualidad, MatriculaDelHorario } from '@aquagestion/contratos';
import { useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, Insignia } from '../../componentes/ui';
import { SIN_ENTRENADOR } from '../../lib/entrenador';
import { formatearMes } from '../../lib/fechas';
import { useAlPerderSesion } from '../sesion/hooks';
import { textoDeHorario } from './campos';
import { DialogoCambiarHorario } from './DialogoCambiarHorario';
import { useHorarioDelAlumno } from './hooks';
import { mensajeDeHorario } from './mensajes';

export function TextoDeClases({ clases }: { clases: readonly ClaseDeMensualidad[] }) {
  return (
    <ul aria-label="Clases de la mensualidad" className="mt-1 flex flex-wrap gap-2">
      {clases.map((clase) => (
        <li
          key={`${clase.diaSemana}-${clase.horaInicio}`}
          className="rounded-control border border-separador bg-suave px-3 py-1 text-sm tabular-nums text-noche"
        >
          {textoDeHorario(clase)}
          {clase.id === null ? <span className="font-medium text-atencion"> · {SIN_ENTRENADOR}</span> : null}
        </li>
      ))}
    </ul>
  );
}

interface Propiedades {
  alumnoId: string;
  /** Lo que dice cuando no hay matrículas; la sección de la ficha y el menú de la lista de alumnos lo dicen distinto. */
  textoSinMatriculas?: string;
  /**
   * Con esta función, «Cambiar horario de {mes}» no abre el diálogo aquí: se la pasa a quien lo usa (la lista de alumnos, que ya está dentro de
   * otro diálogo y no puede anidar uno). Sin ella, el diálogo se abre debajo, como en la ficha.
   */
  alElegir?: (matricula: MatriculaDelHorario) => void;
}

/**
 * «Cambiar horario» (010c, criterio 42; 025a, criterio 19; 039, criterio 51): una fila por cada matrícula que devuelve `GET /api/alumnos/{id}/horario` (todos los meses registrados desde el mes en curso) con su plan,
 * sus clases y el botón. Solo para `MODIFICAR_HORARIO_ALUMNO`; quien lo usa decide si lo muestra. Las matrículas y los cupos los da la API.
 */
export function HorarioDeLasMatriculas({
  alumnoId,
  textoSinMatriculas = 'El alumno no tiene una mensualidad cuyo horario se pueda cambiar.',
  alElegir,
}: Propiedades) {
  const consulta = useHorarioDelAlumno(alumnoId);
  useAlPerderSesion(consulta.error);
  // Se guarda la matrícula tal como estaba al abrir: si la lectura se renueva y ya no la trae (un 409), el diálogo sigue mostrando su error.
  const [dialogo, setDialogo] = useState<MatriculaDelHorario | null>(null);
  const matriculas = consulta.data?.matriculas ?? [];

  return (
    <div className="space-y-2" aria-label="Horario de las mensualidades" role="group">
      <p className="text-etiqueta font-semibold text-pizarra">Horario</p>
      {consulta.data ? (
        matriculas.length > 0 ? (
          <ul className="space-y-3">
            {matriculas.map((matricula) => (
              <li
                key={matricula.id}
                className="flex flex-col gap-2 rounded-control border border-separador bg-superficie p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-noche">
                    {formatearMes(matricula.mes)} · <strong>{matricula.plan.nombre}</strong>
                    {matricula.estado === 'EN_VERIFICACION' ? (
                      <>
                        {' '}
                        <Insignia color="ambar">Pago por verificar</Insignia>
                      </>
                    ) : null}
                  </p>
                  <TextoDeClases clases={matricula.clases} />
                </div>
                <button
                  type="button"
                  onClick={() => (alElegir ? alElegir(matricula) : setDialogo(matricula))}
                  aria-label={`Cambiar horario de ${formatearMes(matricula.mes)}`}
                  className={ESTILO_BOTON.secundario}
                >
                  Cambiar horario
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-pizarra">{textoSinMatriculas}</p>
        )
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <Alerta>{mensajeDeHorario(consulta.error)}</Alerta>
        )
      ) : (
        <Cargando texto="Consultando el horario…" variante="linea" textoVisible />
      )}
      {dialogo ? (
        <DialogoCambiarHorario alumnoId={alumnoId} matricula={dialogo} alCerrar={() => setDialogo(null)} />
      ) : null}
    </div>
  );
}
