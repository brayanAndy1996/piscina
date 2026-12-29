import {
  type Cierre,
  type ClaseAfectada,
  type ClaseParticularAfectada,
  type HorarioSinClaseAfectado,
  NOMBRE_NIVEL,
} from '@aquagestion/contratos';
import { useId, useState } from 'react';
import { Link, useParams } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, ESTILO_ENLACE, Insignia } from '../../componentes/ui';
import { SIN_ENTRENADOR } from '../../lib/entrenador';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario, formatearFechaHora } from '../../lib/fechas';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { DialogoAnularCierre } from './DialogoAnularCierre';
import { DialogoRecuperacion } from './DialogoRecuperacion';
import { ETIQUETA_MOTIVO, horarioDelCierre, INSIGNIA_ESTADO, nombreDelDia, recuperacionEnTexto } from './etiquetas';
import { ETIQUETA_ESTADO as ETIQUETA_ESTADO_PARTICULAR } from '../clases-particulares/etiquetas';
import { useDetalleDelCierre } from './hooks';

/** `/panel/cierres/:id`: un cierre con las clases y los alumnos que afecta, y su anulación (HU-41, criterios 9 y 12 de 017a). Solo el administrador. */
export function DetalleCierre() {
  return (
    <RequierePermiso permiso="REGISTRAR_DIAS_CIERRE">
      <ContenidoDelDetalle />
    </RequierePermiso>
  );
}

const VOLVER = (
  <Link to="/panel/cierres" className={ESTILO_ENLACE}>
    ← Volver a los días de cierre
  </Link>
);

function ContenidoDelDetalle() {
  const { id = '' } = useParams();
  const consulta = useDetalleDelCierre(id);
  useAlPerderSesion(consulta.error);
  const [anulando, setAnulando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const datos = consulta.data;

  if (!datos) {
    if (consulta.isError && !esErrorDeApi(consulta.error, 401)) {
      return (
        <div className="flex flex-col gap-3">
          {VOLVER}
          <Alerta>
            {esErrorDeApi(consulta.error, 404)
              ? 'El cierre no existe o no es de tu academia.'
              : `No se pudo cargar el cierre. ${mensajeGeneral(consulta.error)}`}
          </Alerta>
          {esErrorDeApi(consulta.error, 404) ? null : (
            <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
              Reintentar
            </button>
          )}
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-3">
        {VOLVER}
        <Cargando texto="Cargando el cierre…" />
      </div>
    );
  }

  const { cierre, clases, clasesParticulares, horariosSinClase = [] } = datos;
  const vigente = cierre.estado === 'VIGENTE';

  return (
    <div className="flex flex-col gap-4">
      {VOLVER}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="titulo-pagina tabular-nums">Cierre del {formatearFechaCalendario(cierre.fecha)}</h1>
        {vigente ? (
          <button
            type="button"
            onClick={() => {
              setAviso(null);
              setAnulando(true);
            }}
            className={ESTILO_BOTON.peligro}
          >
            Anular cierre
          </button>
        ) : null}
      </div>

      {aviso ? (
        <p role="status" className="rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito">
          {aviso}
        </p>
      ) : null}
      {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
        <Alerta>No pudimos actualizar el cierre. Lo que ves puede estar desactualizado.</Alerta>
      ) : null}

      <ResumenDelCierre cierre={cierre} />

      {vigente ? (
        <>
          <ClasesAfectadas
            cierre={cierre}
            clases={clases}
            hayHorariosSinClase={horariosSinClase.length > 0}
            alAsignar={setAviso}
          />
          <HorariosSinClase horarios={horariosSinClase} />
          <ParticularesAfectadas clases={clasesParticulares} />
        </>
      ) : (
        <p className="tarjeta p-4 text-pizarra">
          Un cierre anulado no afecta a ninguna clase: las clases de ese horario son normales.
        </p>
      )}

      {anulando && vigente ? (
        <DialogoAnularCierre
          cierre={cierre}
          alCerrar={() => setAnulando(false)}
          alTerminar={() => {
            setAviso('Cierre anulado. Sus clases vuelven a ser normales.');
            setAnulando(false);
          }}
        />
      ) : null}
    </div>
  );
}

function ResumenDelCierre({ cierre }: { cierre: Cierre }) {
  const estado = INSIGNIA_ESTADO[cierre.estado];
  return (
    <section aria-label="Datos del cierre" className="seccion space-y-2 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Insignia color={estado.color}>{estado.texto}</Insignia>
        <p className="font-medium tabular-nums text-noche">{horarioDelCierre(cierre)}</p>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-pizarra">
        <dt className="font-medium">Motivo</dt>
        <dd>{ETIQUETA_MOTIVO[cierre.motivo]}</dd>
        {cierre.detalle ? (
          <>
            <dt className="font-medium">Detalle</dt>
            <dd className="break-words">{cierre.detalle}</dd>
          </>
        ) : null}
        <dt className="font-medium">Registrado</dt>
        <dd className="tabular-nums">{formatearFechaHora(cierre.registradoEn)}</dd>
        {cierre.anulacion ? (
          <>
            <dt className="font-medium">Anulado</dt>
            <dd className="break-words tabular-nums">
              {formatearFechaHora(cierre.anulacion.en)}: {cierre.anulacion.motivo}
            </dd>
          </>
        ) : null}
      </dl>
    </section>
  );
}

function ClasesAfectadas({
  cierre,
  clases,
  hayHorariosSinClase,
  alAsignar,
}: {
  cierre: Cierre;
  clases: readonly ClaseAfectada[];
  hayHorariosSinClase: boolean;
  /** Se llama con el aviso que se muestra cuando la recuperación quedó guardada. */
  alAsignar: (aviso: string) => void;
}) {
  const idTitulo = useId();
  const [asignandoId, setAsignandoId] = useState<string | null>(null);
  // La clase se busca en lo último que respondió la API: tras un 409 la página se actualiza y el diálogo ve el estado de ahora.
  const asignando = clases.find((clase) => clase.id === asignandoId) ?? null;
  return (
    <section aria-labelledby={idTitulo} className="seccion space-y-3 p-4 sm:p-5">
      <h2 id={idTitulo} className="titulo-seccion">
        Clases afectadas
      </h2>
      {clases.length === 0 ? (
        <p className="text-pizarra">
          {hayHorariosSinClase
            ? 'Este cierre no afecta a ninguna clase con entrenador.'
            : 'Este cierre no afecta a ninguna clase.'}
        </p>
      ) : (
        <ul className="space-y-3">
          {clases.map((clase) => {
            const recuperacion = clase.recuperacion ?? null;
            return (
              <li key={clase.id} className="hundido p-3">
                <p className="font-semibold tabular-nums text-noche">
                  {clase.horaInicio} a {clase.horaFin}
                  <span className="font-normal text-pizarra">
                    {' '}
                    · {NOMBRE_NIVEL[clase.nivel]} · {nombreDelDia(clase.diaSemana)}
                  </span>
                </p>
                <p className="text-pizarra">
                  Entrenador: {clase.entrenador.nombres} {clase.entrenador.apellidos}
                </p>
                {clase.alumnos.length === 0 ? (
                  <p className="mt-1 text-sm text-pizarra">Sin alumnos inscritos.</p>
                ) : (
                  <AlumnosAfectados alumnos={clase.alumnos} />
                )}
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  {recuperacion ? (
                    <p className="font-medium text-exito">Recuperación: {recuperacionEnTexto(recuperacion)}</p>
                  ) : (
                    <p className="font-medium text-atencion">Recuperación por definir</p>
                  )}
                  <button
                    type="button"
                    aria-label={`${recuperacion ? 'Cambiar' : 'Asignar'} recuperación de ${nombreDelClase(clase)}`}
                    onClick={() => {
                      alAsignar('');
                      setAsignandoId(clase.id);
                    }}
                    className={`${ESTILO_BOTON.secundario} sm:shrink-0`}
                  >
                    {recuperacion ? 'Cambiar recuperación' : 'Asignar recuperación'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {asignando ? (
        <DialogoRecuperacion
          cierre={cierre}
          clase={asignando}
          alCerrar={() => setAsignandoId(null)}
          alTerminar={(cambio) => {
            alAsignar(
              cambio
                ? `Recuperación cambiada para ${nombreDelClase(asignando)}.`
                : `Recuperación asignada para ${nombreDelClase(asignando)}.`,
            );
            setAsignandoId(null);
          }}
        />
      ) : null}
    </section>
  );
}

function AlumnosAfectados({ alumnos }: { alumnos: ClaseAfectada['alumnos'] }) {
  return (
    <ul className="mt-2 space-y-1">
      {alumnos.map((alumno) => (
        <li key={alumno.id} className="flex flex-wrap items-center gap-2 text-noche">
          <span className="break-words">
            {alumno.nombres} {alumno.apellidos}
          </span>
          {alumno.pagoPendiente ? <Insignia color="ambar">Pago por verificar</Insignia> : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * Los días y horas sin entrenador que el cierre afecta (038a, criterio 10): se ven con sus alumnos, pero no llevan recuperación hasta que exista su clase (entonces
 * pasan a «Clases afectadas»). Sin ninguno, la sección no aparece.
 */
function HorariosSinClase({ horarios }: { horarios: readonly HorarioSinClaseAfectado[] }) {
  const idTitulo = useId();
  if (horarios.length === 0) return null;
  return (
    <section aria-labelledby={idTitulo} className="seccion space-y-3 p-4 sm:p-5">
      <h2 id={idTitulo} className="titulo-seccion">
        Horarios sin entrenador asignado
      </h2>
      <p className="text-sm text-pizarra">
        Estos horarios no llevan recuperación hasta que exista su clase. Créala en «Clases y horarios»: el horario
        pasará a «Clases afectadas» y podrás asignarle la recuperación.
      </p>
      <ul className="space-y-3">
        {horarios.map((horario) => (
          <li key={`${horario.nivel}-${horario.diaSemana}-${horario.horaInicio}`} className="hundido p-3">
            <p className="font-semibold tabular-nums text-noche">
              {horario.horaInicio} a {horario.horaFin}
              <span className="font-normal text-pizarra">
                {' '}
                · {NOMBRE_NIVEL[horario.nivel]} · {nombreDelDia(horario.diaSemana)}
              </span>
            </p>
            <p className="font-medium text-atencion">{SIN_ENTRENADOR}</p>
            <AlumnosAfectados alumnos={horario.alumnos} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** «la clase del martes de 18:00 a 19:00», para los avisos. */
function nombreDelClase(clase: ClaseAfectada): string {
  return `la clase del ${nombreDelDia(clase.diaSemana).toLowerCase()} de ${clase.horaInicio} a ${clase.horaFin}`;
}

function ParticularesAfectadas({ clases }: { clases: readonly ClaseParticularAfectada[] }) {
  const idTitulo = useId();
  return (
    <section aria-labelledby={idTitulo} className="seccion space-y-3 p-4 sm:p-5">
      <h2 id={idTitulo} className="titulo-seccion">
        Particulares que se cruzan
      </h2>
      {clases.length === 0 ? (
        <p className="text-pizarra">Ninguna clase particular se cruza con este cierre.</p>
      ) : (
        <>
          <p className="text-sm text-pizarra">
            Las clases particulares no cambian solas. Reprograma cada una desde «Clases particulares», con el botón
            «Reprogramar».
          </p>
          <ul className="space-y-3">
            {clases.map((clase) => (
              <li key={clase.id} className="rounded-control border border-atencion/30 bg-atencion-fondo p-3">
                <p className="font-semibold tabular-nums text-noche">
                  {formatearFechaCalendario(clase.fecha)}, {clase.horaInicio} a {clase.horaFin}
                </p>
                <p className="break-words text-noche">
                  {clase.alumno.nombres} {clase.alumno.apellidos} · Entrenador: {clase.entrenador.nombres}{' '}
                  {clase.entrenador.apellidos} · {ETIQUETA_ESTADO_PARTICULAR[clase.estado]}
                </p>
              </li>
            ))}
          </ul>
          <Link to="/panel/clases-particulares" className={ESTILO_BOTON.secundario}>
            Ir a clases particulares
          </Link>
        </>
      )}
    </section>
  );
}
