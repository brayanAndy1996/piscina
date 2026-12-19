import { type BandejaCambiosDeNivel, NOMBRE_NIVEL, TOPE_DE_LA_BANDEJA_DE_NIVEL } from '@aquagestion/contratos';
import { useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, ESTILO_ENLACE, Insignia, retrasoEscalonado } from '../../componentes/ui';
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
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="titulo-pagina">Cambios de nivel</h1>
        <button
          type="button"
          onClick={() => void consulta.refetch()}
          disabled={consulta.isFetching}
          className={ESTILO_BOTON.secundario}
        >
          {consulta.isFetching ? 'Actualizando…' : 'Actualizar'}
        </button>
      </div>
      <p className="text-pizarra">
        Recomendaciones de los entrenadores para subir o bajar de nivel a un alumno. Al aprobar, el alumno pasa al nivel
        propuesto; sus clases de este mes no cambian y, si hace falta, las cambias desde su ficha. Al rechazar, el nivel
        sigue igual.
      </p>

      {hecho ? (
        <div
          role="status"
          className="space-y-2 rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito"
        >
          <p>{hecho.texto}</p>
          {hecho.alumnoId ? (
            <Link to={`/panel/alumnos/${encodeURIComponent(hecho.alumnoId)}`} className={ESTILO_ENLACE}>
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
            <p className="tarjeta p-6 text-center text-pizarra">{TEXTO_SIN_PENDIENTES}</p>
          ) : (
            <ul aria-label="Cambios de nivel por resolver" className="space-y-3">
              {bandeja.pendientes.map((pendiente, indice) => (
                <li key={pendiente.id} className="tarjeta animate-entrar p-4 sm:p-5" style={retrasoEscalonado(indice)}>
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
            <p className="text-sm text-pizarra">Se muestran las {TOPE_DE_LA_BANDEJA_DE_NIVEL} más antiguas.</p>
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
        <Cargando texto="Cargando los cambios de nivel…" />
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
  // Recepción pudo cambiar el nivel directamente (lote 029, criterios 2.8 y 2.10): si el nivel de ahora ya no es el de la recomendación, aprobarla daría un 409.
  const nivelCambio = pendiente.alumno.nivel !== pendiente.nivelActual;
  return (
    <article aria-label={`Cambio de nivel de ${nombre}`} className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="titulo-tarjeta min-w-0 break-words">{nombre}</p>
        <Insignia color="ambar" latido>
          Pendiente
        </Insignia>
      </div>
      <p className="text-lg text-noche">
        {NOMBRE_NIVEL[pendiente.nivelActual]} → <strong>{NOMBRE_NIVEL[pendiente.nivelPropuesto]}</strong>
      </p>
      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="font-medium text-pizarra">Recomendado por</dt>
        <dd className="break-words text-noche">
          {pendiente.entrenador.nombres} {pendiente.entrenador.apellidos}
        </dd>
        <dt className="font-medium text-pizarra">Fecha</dt>
        <dd className="tabular-nums text-noche">{formatearFechaHora(pendiente.creadaEn)}</dd>
        <dt className="font-medium text-pizarra">Motivo</dt>
        <dd className="break-words text-noche">{pendiente.motivo}</dd>
      </dl>
      {nivelCambio ? (
        <p
          role="note"
          className="rounded-control border border-atencion/30 bg-atencion-fondo p-3 text-sm text-atencion"
        >
          El nivel ya cambió a <strong>{NOMBRE_NIVEL[pendiente.alumno.nivel]}</strong>: esta recomendación quedó
          desactualizada. Ya no se puede aprobar; recházala para quitarla de la bandeja.
        </p>
      ) : null}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
        <Link
          to={`/panel/alumnos/${encodeURIComponent(pendiente.alumno.id)}`}
          aria-label={`Ver la ficha de ${nombre}`}
          className={ESTILO_BOTON.secundario}
        >
          Ver la ficha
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
        {nivelCambio ? null : (
          <button
            type="button"
            onClick={alAprobar}
            disabled={ocupado}
            aria-label={`Aprobar el cambio de nivel de ${nombre}`}
            className={ESTILO_BOTON.primario}
          >
            {aprobando ? 'Aprobando…' : 'Aprobar'}
          </button>
        )}
      </div>
    </article>
  );
}
