import type { ClaseRecuperable, RecuperablesDelAlumno } from '@aquagestion/contratos';
import { useId, useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON, Insignia } from '../../componentes/ui';
import { formatearFechaCalendario, formatearFechaHora, formatearMes } from '../../lib/fechas';
import { useAlPerderSesion } from '../sesion/hooks';
import { DialogoAnular } from './DialogoAnular';
import { DialogoHabilitar } from './DialogoHabilitar';
import { clasesEnTexto, INSIGNIA_ESTADO_RECUPERABLE, textoDelVencimiento } from './etiquetas';
import { useRecuperablesDelAlumno } from './hooks';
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

function Habilitacion({
  habilitacion,
  puedeAnular,
  alAnular,
}: {
  habilitacion: ClaseRecuperable;
  puedeAnular: boolean;
  alAnular: () => void;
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
    </li>
  );
}

/**
 * La sección «Clases recuperables» de `/panel/alumnos/{id}` (HU-35, criterio 15 de 018a; `AGENDAR_RECUPERACION`): el mes anterior con sus clases
 * no usadas y las habilitaciones de los últimos 12 meses con su estado. «Habilitar» y «Anular» solo con `HABILITAR_CLASES_RECUPERABLES` (el
 * administrador). La web no decide nada: si se puede habilitar, el estado de cada habilitación, sus disponibles y el vencimiento los da la API.
 */
export function SeccionRecuperables({ alumnoId, nombre, puedeHabilitar }: Propiedades) {
  const idTitulo = useId();
  const consulta = useRecuperablesDelAlumno(alumnoId);
  useAlPerderSesion(consulta.error);
  const [habilitando, setHabilitando] = useState(false);
  const [anulando, setAnulando] = useState<ClaseRecuperable | null>(null);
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
                  habilitacion={habilitacion}
                  puedeAnular={puedeHabilitar}
                  alAnular={() => {
                    setHecho(null);
                    setAnulando(habilitacion);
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
