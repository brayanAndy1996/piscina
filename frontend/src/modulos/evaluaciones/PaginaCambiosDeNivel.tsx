import { type BandejaCambiosDeNivel, NOMBRE_NIVEL, TOPE_DE_LA_BANDEJA_DE_NIVEL } from '@aquagestion/contratos';
import { useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON, Insignia } from '../../componentes/ui';
import { formatearFechaHora } from '../../lib/fechas';
import { mensajeGeneral } from '../../lib/errores';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { DialogoRechazarCambioDeNivel } from './DialogoRechazarCambioDeNivel';
import { avisoDeAprobacion, mensajeDeResolver, TEXTO_SIN_PENDIENTES, TEXTO_YA_RESUELTA } from './etiquetas';
import { useAprobarCambioDeNivel, useCambiosDeNivel } from './hooks';

type Pendiente = BandejaCambiosDeNivel['pendientes'][number];

const nombreDe = (pendiente: Pendiente) => `${pendiente.alumno.nombres} ${pendiente.alumno.apellidos}`;

/**
 * `/panel/cambios-de-nivel`: la bandeja de recomendaciones de cambio de nivel que hicieron los entrenadores (spec 013, criterios 16 a 19 y 29; HU-21,
 * D-07, DR-6, DR-7). Lista las pendientes de la más antigua a la más nueva, para aprobarlas (el alumno pasa al nivel propuesto, pero sus clases de este
 * mes no cambian) o rechazarlas con un motivo. `ADMIN` y `SECRETARIA` (`MODIFICAR_HORARIO_ALUMNO`); la API vuelve a comprobarlo.
 */
export function PaginaCambiosDeNivel() {
  return (
    <RequierePermiso permiso="MODIFICAR_HORARIO_ALUMNO">
      <ContenidoCambiosDeNivel />
    </RequierePermiso>
  );
}

function ContenidoCambiosDeNivel() {
  const consulta = useCambiosDeNivel();
  const aprobar = useAprobarCambioDeNivel();
  useAlPerderSesion(consulta.error, aprobar.error);
  const [rechazando, setRechazando] = useState<Pendiente | null>(null);
  const [hecho, setHecho] = useState<{ texto: string; alumnoId: string | null } | null>(null);
  const [nombreAprobando, setNombreAprobando] = useState<string | null>(null);
  const bandeja = consulta.data;

  const alAprobar = (pendiente: Pendiente) => {
    if (aprobar.isPending) return;
    setHecho(null);
    // El nombre se guarda al hacer clic: si la bandeja se recarga y la tarjeta desaparece, el aviso de error lo conserva.
    setNombreAprobando(nombreDe(pendiente));
    aprobar.mutate(pendiente.id, {
      onSuccess: (resultado) =>
        setHecho({
          texto: avisoDeAprobacion(nombreDe(pendiente), resultado.alumno.nivel),
          alumnoId: resultado.alumno.id,
        }),
    });
  };

  const falloAlAprobar =
    aprobar.isError && !esErrorDeApi(aprobar.error, 401) && !esErrorDeCambioDeSesion(aprobar.error);

  return (
    <div className="space-y-4">
      <Link to="/panel" className="inline-flex min-h-11 items-center text-sky-800 underline">
        ← Volver al inicio
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold text-slate-900">Cambios de nivel</h1>
        <button
          type="button"
          onClick={() => void consulta.refetch()}
          disabled={consulta.isFetching}
          className={ESTILO_BOTON.secundario}
        >
          {consulta.isFetching ? 'Actualizando…' : 'Actualizar'}
        </button>
      </div>
      <p className="text-slate-700">
        Recomendaciones de los entrenadores para subir o bajar de nivel a un alumno. Al aprobar, el alumno pasa al nivel
        propuesto; sus clases de este mes no cambian y, si hace falta, las cambias desde su ficha. Al rechazar, el nivel
        sigue igual.
      </p>

      {hecho ? (
        <div role="status" className="space-y-2 rounded-2xl bg-emerald-50 p-4 text-emerald-900 ring-1 ring-emerald-200">
          <p>{hecho.texto}</p>
          {hecho.alumnoId ? (
            <Link
              to={`/panel/alumnos/${encodeURIComponent(hecho.alumnoId)}`}
              className="inline-flex min-h-11 items-center text-sky-800 underline"
            >
              Ir a la ficha del alumno
            </Link>
          ) : null}
        </div>
      ) : null}
      {falloAlAprobar ? (
        <Alerta>
          {esErrorDeApi(aprobar.error, 409, 'SOLICITUD_YA_RESUELTA')
            ? TEXTO_YA_RESUELTA
            : `${nombreAprobando ? `${nombreAprobando}: ` : ''}${mensajeDeResolver(aprobar.error)}`}
        </Alerta>
      ) : null}

      {bandeja ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar la lista. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          {bandeja.pendientes.length === 0 ? (
            <p className="rounded-2xl bg-white p-6 text-center text-slate-700 ring-1 ring-sky-100">
              {TEXTO_SIN_PENDIENTES}
            </p>
          ) : (
            <ul aria-label="Cambios de nivel por resolver" className="space-y-3">
              {bandeja.pendientes.map((pendiente) => (
                <li key={pendiente.id}>
                  <Tarjeta
                    pendiente={pendiente}
                    ocupado={aprobar.isPending}
                    aprobando={aprobar.isPending && aprobar.variables === pendiente.id}
                    alAprobar={() => alAprobar(pendiente)}
                    alRechazar={() => {
                      setHecho(null);
                      aprobar.reset();
                      setRechazando(pendiente);
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
          {bandeja.hayMas ? (
            <p className="text-sm text-slate-700">Se muestran las {TOPE_DE_LA_BANDEJA_DE_NIVEL} más antiguas.</p>
          ) : null}
        </>
      ) : consulta.isError ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) ? null : (
            <Alerta>No se pudieron cargar los cambios de nivel. {mensajeGeneral(consulta.error)}</Alerta>
          )}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : (
        <p role="status" className="text-slate-700">
          Cargando los cambios de nivel…
        </p>
      )}

      {rechazando ? (
        <DialogoRechazarCambioDeNivel
          key={rechazando.id}
          pendiente={rechazando}
          alCerrar={() => setRechazando(null)}
          alRechazar={(rechazada) => {
            setHecho({
              texto: `Rechazaste la recomendación de cambio de nivel de ${nombreDe(rechazada)}. Su nivel sigue siendo ${NOMBRE_NIVEL[rechazada.nivelActual]}.`,
              alumnoId: null,
            });
            setRechazando(null);
          }}
        />
      ) : null}
    </div>
  );
}

interface PropiedadesTarjeta {
  pendiente: Pendiente;
  /** Hay una aprobación en camino (de cualquier tarjeta): no se envía otra. */
  ocupado: boolean;
  /** La aprobación en camino es de esta tarjeta. */
  aprobando: boolean;
  alAprobar: () => void;
  alRechazar: () => void;
}

function Tarjeta({ pendiente, ocupado, aprobando, alAprobar, alRechazar }: PropiedadesTarjeta) {
  const nombre = nombreDe(pendiente);
  return (
    <article
      aria-label={`Cambio de nivel de ${nombre}`}
      className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-sky-100 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 break-words text-lg font-semibold text-slate-900">{nombre}</p>
        <Insignia color="ambar">Pendiente</Insignia>
      </div>
      <p className="text-lg text-slate-900">
        {NOMBRE_NIVEL[pendiente.nivelActual]} → <strong>{NOMBRE_NIVEL[pendiente.nivelPropuesto]}</strong>
      </p>
      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="font-medium text-slate-700">Recomendado por</dt>
        <dd className="break-words text-slate-900">
          {pendiente.entrenador.nombres} {pendiente.entrenador.apellidos}
        </dd>
        <dt className="font-medium text-slate-700">Fecha</dt>
        <dd className="text-slate-900">{formatearFechaHora(pendiente.creadaEn)}</dd>
        <dt className="font-medium text-slate-700">Motivo</dt>
        <dd className="break-words text-slate-900">{pendiente.motivo}</dd>
      </dl>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
        <Link
          to={`/panel/alumnos/${encodeURIComponent(pendiente.alumno.id)}`}
          aria-label={`Ver la ficha de ${nombre}`}
          className={ESTILO_BOTON.secundario}
        >
          Ver ficha
        </Link>
        <button
          type="button"
          onClick={alRechazar}
          disabled={ocupado}
          aria-label={`Rechazar el cambio de nivel de ${nombre}`}
          className={ESTILO_BOTON.secundario}
        >
          Rechazar
        </button>
        <button
          type="button"
          onClick={alAprobar}
          disabled={ocupado}
          aria-label={`Aprobar el cambio de nivel de ${nombre}`}
          className={ESTILO_BOTON.primario}
        >
          {aprobando ? 'Aprobando…' : 'Aprobar'}
        </button>
      </div>
    </article>
  );
}
