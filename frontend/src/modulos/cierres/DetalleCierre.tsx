import { type Cierre, type ClaseAfectada, type ClaseParticularAfectada, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { useId, useState } from 'react';
import { Link, useParams } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON, Insignia } from '../../componentes/ui';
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
  <Link to="/panel/cierres" className="inline-block text-sky-800 underline">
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
        <div className="space-y-3">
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
      <div className="space-y-3">
        {VOLVER}
        <p role="status" className="text-slate-700">
          Cargando el cierre…
        </p>
      </div>
    );
  }

  const { cierre, clases, clasesParticulares } = datos;
  const vigente = cierre.estado === 'VIGENTE';

  return (
    <div className="space-y-4">
      {VOLVER}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-slate-900">Cierre del {formatearFechaCalendario(cierre.fecha)}</h1>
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
        <p role="status" className="rounded-2xl bg-emerald-50 p-4 text-emerald-900 ring-1 ring-emerald-200">
          {aviso}
        </p>
      ) : null}
      {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
        <Alerta>No pudimos actualizar el cierre. Lo que ves puede estar desactualizado.</Alerta>
      ) : null}

      <ResumenDelCierre cierre={cierre} />

      {vigente ? (
        <>
          <ClasesAfectadas cierre={cierre} clases={clases} alAsignar={setAviso} />
          <ParticularesAfectadas clases={clasesParticulares} />
        </>
      ) : (
        <p className="rounded-2xl bg-white p-4 text-slate-700 ring-1 ring-sky-100">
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
    <section aria-label="Datos del cierre" className="space-y-2 rounded-2xl bg-white p-4 ring-1 ring-sky-100 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Insignia color={estado.color}>{estado.texto}</Insignia>
        <p className="font-medium text-slate-900">{horarioDelCierre(cierre)}</p>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-slate-700">
        <dt className="font-medium">Motivo</dt>
        <dd>{ETIQUETA_MOTIVO[cierre.motivo]}</dd>
        {cierre.detalle ? (
          <>
            <dt className="font-medium">Detalle</dt>
            <dd className="break-words">{cierre.detalle}</dd>
          </>
        ) : null}
        <dt className="font-medium">Registrado</dt>
        <dd>{formatearFechaHora(cierre.registradoEn)}</dd>
        {cierre.anulacion ? (
          <>
            <dt className="font-medium">Anulado</dt>
            <dd className="break-words">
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
  alAsignar,
}: {
  cierre: Cierre;
  clases: readonly ClaseAfectada[];
  /** Se llama con el aviso que se muestra cuando la recuperación quedó guardada. */
  alAsignar: (aviso: string) => void;
}) {
  const idTitulo = useId();
  const [asignandoId, setAsignandoId] = useState<string | null>(null);
  // La clase se busca en lo último que respondió la API: tras un 409 la página se actualiza y el diálogo ve el estado de ahora.
  const asignando = clases.find((clase) => clase.id === asignandoId) ?? null;
  return (
    <section aria-labelledby={idTitulo} className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-sky-100 sm:p-5">
      <h2 id={idTitulo} className="text-lg font-semibold text-slate-900">
        Clases afectadas
      </h2>
      {clases.length === 0 ? (
        <p className="text-slate-700">Este cierre no afecta a ninguna clase.</p>
      ) : (
        <ul className="space-y-3">
          {clases.map((clase) => {
            const recuperacion = clase.recuperacion ?? null;
            return (
              <li key={clase.id} className="rounded-xl bg-sky-50 p-3 ring-1 ring-sky-100">
                <p className="font-semibold text-slate-900">
                  {clase.horaInicio} a {clase.horaFin}
                  <span className="font-normal text-slate-700">
                    {' '}
                    · {NOMBRE_NIVEL[clase.nivel]} · {nombreDelDia(clase.diaSemana)}
                  </span>
                </p>
                <p className="text-slate-700">
                  Entrenador: {clase.entrenador.nombres} {clase.entrenador.apellidos}
                </p>
                {clase.alumnos.length === 0 ? (
                  <p className="mt-1 text-sm text-slate-700">Sin alumnos inscritos.</p>
                ) : (
                  <ul className="mt-2 space-y-1">
                    {clase.alumnos.map((alumno) => (
                      <li key={alumno.id} className="flex flex-wrap items-center gap-2 text-slate-900">
                        <span className="break-words">
                          {alumno.nombres} {alumno.apellidos}
                        </span>
                        {alumno.pagoPendiente ? <Insignia color="ambar">Pago por verificar</Insignia> : null}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  {recuperacion ? (
                    <p className="font-medium text-emerald-900">Recuperación: {recuperacionEnTexto(recuperacion)}</p>
                  ) : (
                    <p className="font-medium text-amber-900">Recuperación por definir</p>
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

/** «la clase del martes de 18:00 a 19:00», para los avisos. */
function nombreDelClase(clase: ClaseAfectada): string {
  return `la clase del ${nombreDelDia(clase.diaSemana).toLowerCase()} de ${clase.horaInicio} a ${clase.horaFin}`;
}

function ParticularesAfectadas({ clases }: { clases: readonly ClaseParticularAfectada[] }) {
  const idTitulo = useId();
  return (
    <section aria-labelledby={idTitulo} className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-sky-100 sm:p-5">
      <h2 id={idTitulo} className="text-lg font-semibold text-slate-900">
        Particulares que se cruzan
      </h2>
      {clases.length === 0 ? (
        <p className="text-slate-700">Ninguna clase particular se cruza con este cierre.</p>
      ) : (
        <>
          <p className="text-sm text-slate-700">
            Las clases particulares no cambian solas. Reprograma cada una desde «Clases particulares», con el botón
            «Reprogramar».
          </p>
          <ul className="space-y-3">
            {clases.map((clase) => (
              <li key={clase.id} className="rounded-xl bg-amber-50 p-3 ring-1 ring-amber-200">
                <p className="font-semibold text-slate-900">
                  {formatearFechaCalendario(clase.fecha)}, {clase.horaInicio} a {clase.horaFin}
                </p>
                <p className="break-words text-slate-800">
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
