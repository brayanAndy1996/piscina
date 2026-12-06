import type { ClaseRecuperable, RecuperacionAgendada, RecuperablesDelAlumno } from '@aquagestion/contratos';
import { useId, useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON, Insignia } from '../../componentes/ui';
import { formatearFechaCalendario, formatearFechaHora, formatearMes } from '../../lib/fechas';
import { recuperacionEnTexto } from '../cierres/etiquetas';
import { useAlPerderSesion } from '../sesion/hooks';
import { DialogoAgendar } from './DialogoAgendar';
import { DialogoAnular } from './DialogoAnular';
import { DialogoCancelar } from './DialogoCancelar';
import { DialogoHabilitar } from './DialogoHabilitar';
import { clasesEnTexto, INSIGNIA_ESTADO_AGENDADA, INSIGNIA_ESTADO_RECUPERABLE, textoDelVencimiento } from './etiquetas';
import { useDetalleRecuperable, useRecuperablesDelAlumno } from './hooks';
import { mensajeDeLaSeccion } from './mensajes';

interface Propiedades {
  alumnoId: string;
  nombre: string;
  /** `HABILITAR_CLASES_RECUPERABLES` (solo el administrador): sin él la sección es de solo consulta y no ofrece «Habilitar» ni «Anular». */
  puedeHabilitar: boolean;
}

const ESTILO_SECCION = 'space-y-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-sky-100 sm:p-6';

function TextoDelMesAnterior({ mesAnterior }: { mesAnterior: RecuperablesDelAlumno['mesAnterior'] }) {
  if (mesAnterior === null) {
    return <p className="text-slate-800">No tuvo una mensualidad el mes anterior.</p>;
  }
  const mes = formatearMes(mesAnterior.mes);
  return (
    <p className="text-slate-800">
      <span className="font-medium text-slate-900">Mes anterior ({mes}):</span> usó {mesAnterior.clasesUsadas} de{' '}
      {mesAnterior.clasesTotales} clases · no usó {mesAnterior.noUsadas}.
    </p>
  );
}

/**
 * Las recuperaciones agendadas de una habilitación (018b, criterio 24), por fecha y hora, con su estado. «Cancelar» solo en las pendientes; si todavía se
 * puede o no lo decide la API. Una habilitación anulada nunca tiene agendadas: no se piden.
 */
function AgendadasDeLaHabilitacion({
  alumnoId,
  habilitacion,
  alCancelar,
}: {
  alumnoId: string;
  habilitacion: ClaseRecuperable;
  alCancelar: (recuperacion: RecuperacionAgendada) => void;
}) {
  const consulta = useDetalleRecuperable(alumnoId, habilitacion.id, habilitacion.estadoVisible !== 'ANULADA');
  useAlPerderSesion(consulta.error);
  const mes = formatearMes(habilitacion.mesOrigen);
  if (habilitacion.estadoVisible === 'ANULADA') return null;
  if (!consulta.data) {
    if (!consulta.isError || esErrorDeApi(consulta.error, 401)) {
      return <p className="text-sm text-slate-700">Cargando las recuperaciones agendadas…</p>;
    }
    return (
      <div className="space-y-2">
        <Alerta>No pudimos cargar las recuperaciones agendadas de {mes}.</Alerta>
        <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
          Volver a intentar
        </button>
      </div>
    );
  }
  const { agendadas } = consulta.data;
  if (agendadas.length === 0) return null;
  return (
    <div className="space-y-2 pt-1">
      <p className="text-sm font-medium text-slate-900">Recuperaciones agendadas</p>
      <ul aria-label={`Recuperaciones agendadas de ${mes}`} className="space-y-2">
        {agendadas.map((agendada) => {
          const estado = INSIGNIA_ESTADO_AGENDADA[agendada.estadoVisible];
          return (
            <li
              key={agendada.id}
              data-testid="recuperacion-agendada"
              data-estado={agendada.estadoVisible}
              className="flex flex-col gap-2 rounded-lg bg-white p-3 ring-1 ring-sky-100 sm:flex-row sm:items-center sm:justify-between"
            >
              <p className="flex flex-wrap items-center gap-2 text-slate-900">
                <span className="font-medium">{recuperacionEnTexto(agendada)}</span>
                <Insignia color={estado.color}>{estado.texto}</Insignia>
              </p>
              {agendada.estadoVisible === 'PENDIENTE' ? (
                <button
                  type="button"
                  onClick={() => alCancelar(agendada)}
                  aria-label={`Cancelar la recuperación del ${recuperacionEnTexto(agendada)}`}
                  className={ESTILO_BOTON.secundario}
                >
                  Cancelar
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Habilitacion({
  alumnoId,
  habilitacion,
  puedeAnular,
  alAnular,
  alAgendar,
  alCancelar,
}: {
  alumnoId: string;
  habilitacion: ClaseRecuperable;
  puedeAnular: boolean;
  alAnular: () => void;
  alAgendar: () => void;
  alCancelar: (recuperacion: RecuperacionAgendada) => void;
}) {
  const estado = INSIGNIA_ESTADO_RECUPERABLE[habilitacion.estadoVisible];
  const mes = formatearMes(habilitacion.mesOrigen);
  const { autorizadoPor, anulacion } = habilitacion;
  return (
    <li
      data-testid="clase-recuperable"
      data-estado={habilitacion.estadoVisible}
      className="space-y-1 rounded-xl bg-sky-50 p-3 ring-1 ring-sky-100"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
          <span>
            {clasesEnTexto(habilitacion.cantidad)} de {mes}
          </span>
          <Insignia color={estado.color}>{estado.texto}</Insignia>
        </p>
        <div className="flex flex-wrap gap-2">
          {habilitacion.estadoVisible === 'VIGENTE' && habilitacion.disponibles > 0 ? (
            <button
              type="button"
              onClick={alAgendar}
              aria-label={`Agendar una recuperación de ${mes}`}
              className={ESTILO_BOTON.primario}
            >
              Agendar
            </button>
          ) : null}
          {puedeAnular && habilitacion.estadoVisible !== 'ANULADA' ? (
            <button
              type="button"
              onClick={alAnular}
              aria-label={`Anular las clases recuperables de ${mes}`}
              className={ESTILO_BOTON.secundario}
            >
              Anular
            </button>
          ) : null}
        </div>
      </div>
      <p className="text-slate-800">
        Usadas: {habilitacion.usadas} · Disponibles: {habilitacion.disponibles}
      </p>
      <p className="text-slate-800">
        {textoDelVencimiento(habilitacion.estadoVisible, formatearFechaCalendario(habilitacion.fechaLimite))}
      </p>
      <p className="break-words text-slate-800">Motivo: {habilitacion.motivo}</p>
      <p className="break-words text-sm text-slate-700">
        Autorizó {autorizadoPor.nombres} {autorizadoPor.apellidos} el {formatearFechaHora(habilitacion.autorizadoEn)}.
      </p>
      {anulacion ? (
        <p className="break-words text-sm text-slate-700">
          Anulada el {formatearFechaHora(anulacion.en)}. Motivo de la anulación: {anulacion.motivo}
        </p>
      ) : null}
      <AgendadasDeLaHabilitacion alumnoId={alumnoId} habilitacion={habilitacion} alCancelar={alCancelar} />
    </li>
  );
}

/**
 * La sección «Clases recuperables» de `/panel/alumnos/{id}` (HU-35, criterio 15 de 018a; `AGENDAR_RECUPERACION`): el mes anterior con sus clases
 * no usadas y las habilitaciones de los últimos 12 meses con su estado. «Habilitar» y «Anular» solo con `HABILITAR_CLASES_RECUPERABLES` (el
 * administrador). «Agendar» y «Cancelar» (018b, criterio 39) con `AGENDAR_RECUPERACION`, que ya es la condición de ver la sección. La web no decide nada: si se puede habilitar, el estado de cada habilitación, sus disponibles y el vencimiento los da la API.
 */
export function SeccionRecuperables({ alumnoId, nombre, puedeHabilitar }: Propiedades) {
  const idTitulo = useId();
  const consulta = useRecuperablesDelAlumno(alumnoId);
  useAlPerderSesion(consulta.error);
  const [habilitando, setHabilitando] = useState(false);
  const [anulando, setAnulando] = useState<ClaseRecuperable | null>(null);
  const [agendando, setAgendando] = useState<ClaseRecuperable | null>(null);
  const [cancelando, setCancelando] = useState<{
    habilitacion: ClaseRecuperable;
    recuperacion: RecuperacionAgendada;
  } | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const datos = consulta.data;
  const mesAnterior = datos?.mesAnterior ?? null;

  return (
    <section aria-labelledby={idTitulo} className={ESTILO_SECCION}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 id={idTitulo} className="text-xl font-semibold text-slate-900">
          Clases recuperables
        </h2>
        {puedeHabilitar && datos && mesAnterior?.habilitable ? (
          <button
            type="button"
            onClick={() => {
              setHecho(null);
              setHabilitando(true);
            }}
            className={ESTILO_BOTON.primario}
          >
            Habilitar
          </button>
        ) : null}
      </div>

      {hecho ? (
        <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-900 ring-1 ring-emerald-200">
          {hecho}
        </p>
      ) : null}

      {datos ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar las clases recuperables. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          <TextoDelMesAnterior mesAnterior={mesAnterior} />
          {datos.claseRecuperables.length === 0 ? (
            <p className="text-slate-800">Todavía no hay clases recuperables habilitadas.</p>
          ) : (
            <ul aria-label="Clases recuperables habilitadas" className="space-y-3">
              {datos.claseRecuperables.map((habilitacion) => (
                <Habilitacion
                  key={habilitacion.id}
                  alumnoId={alumnoId}
                  habilitacion={habilitacion}
                  puedeAnular={puedeHabilitar}
                  alAnular={() => {
                    setHecho(null);
                    setAnulando(habilitacion);
                  }}
                  alAgendar={() => {
                    setHecho(null);
                    setAgendando(habilitacion);
                  }}
                  alCancelar={(recuperacion) => {
                    setHecho(null);
                    setCancelando({ habilitacion, recuperacion });
                  }}
                />
              ))}
            </ul>
          )}
        </>
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-3">
            <Alerta>{mensajeDeLaSeccion(consulta.error)}</Alerta>
            {esErrorDeApi(consulta.error, 404) || esErrorDeApi(consulta.error, 403) ? null : (
              <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
                Volver a intentar
              </button>
            )}
          </div>
        )
      ) : (
        <p role="status" className="text-slate-700">
          Cargando las clases recuperables…
        </p>
      )}

      {habilitando && datos && mesAnterior ? (
        <DialogoHabilitar
          alumnoId={alumnoId}
          nombre={nombre}
          hoy={datos.hoy}
          mesAnterior={mesAnterior}
          alCerrar={() => setHabilitando(false)}
          alTerminar={(creada) => {
            setHabilitando(false);
            setHecho(
              `Se habilitaron ${clasesEnTexto(creada.cantidad)} recuperables, hasta el ${formatearFechaCalendario(creada.fechaLimite)}. El alumno y su apoderado ya las ven en su panel.`,
            );
          }}
        />
      ) : null}
      {agendando && datos ? (
        <DialogoAgendar
          alumnoId={alumnoId}
          nombre={nombre}
          hoy={datos.hoy}
          habilitacion={agendando}
          alCerrar={() => setAgendando(null)}
          alTerminar={(agendada) => {
            setAgendando(null);
            setHecho(`Recuperación agendada: ${recuperacionEnTexto(agendada)}. El alumno ya la ve en su panel.`);
          }}
        />
      ) : null}
      {cancelando ? (
        <DialogoCancelar
          alumnoId={alumnoId}
          nombre={nombre}
          habilitacion={cancelando.habilitacion}
          recuperacion={cancelando.recuperacion}
          alCerrar={() => setCancelando(null)}
          alTerminar={(cancelada) => {
            setCancelando(null);
            setHecho(
              `Se canceló la recuperación del ${recuperacionEnTexto(cancelada)}. La clase quedó disponible otra vez.`,
            );
          }}
        />
      ) : null}
      {anulando ? (
        <DialogoAnular
          alumnoId={alumnoId}
          nombre={nombre}
          habilitacion={anulando}
          alCerrar={() => setAnulando(null)}
          alTerminar={(anulada) => {
            setAnulando(null);
            setHecho(
              `Se anularon las ${clasesEnTexto(anulada.cantidad)} recuperables de ${formatearMes(anulada.mesOrigen)}.`,
            );
          }}
        />
      ) : null}
    </section>
  );
}
