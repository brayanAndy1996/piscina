import { mensajeDelRangoDePagosEntrenadores, type PagoEntrenador } from '@aquagestion/contratos';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoSelect, CampoTexto, ESTILO_BOTON, Insignia } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { erroresPorCampo } from '../../lib/errores';
import { formatearFechaCalendario, formatearFechaHora } from '../../lib/fechas';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { DialogoAnularPago } from './DialogoAnularPago';
import { DialogoRegistrarPago } from './DialogoRegistrarPago';
import {
  formatearDiaDeCaja,
  formatearPeriodo,
  nombreCompleto,
  nombreDelEntrenador,
  ordenarEntrenadores,
} from './formato';
import { useEntrenadoresDePagos, useListaDePagos } from './hooks';
import { mensajeDeLaLista, MENSAJE_PAGO_YA_REGISTRADO } from './mensajes';

const PERIODO_CON_FORMA = /^[0-9]{4}-(0[1-9]|1[0-2])$/;

/**
 * `/panel/pagos-entrenadores`: los pagos en efectivo a los entrenadores (HU-39, spec 019). Solo el administrador (sección 2.1). La web no decide nada:
 * la API decide si hay caja abierta, si alcanza el efectivo, si el periodo y la fecha valen y si el entrenador es de la academia.
 */
export function PaginaPagosEntrenadores() {
  return (
    <RequierePermiso permiso="REGISTRAR_PAGOS_ENTRENADORES">
      <ContenidoPagos />
    </RequierePermiso>
  );
}

function ContenidoPagos() {
  const [registrando, setRegistrando] = useState(false);
  const [anulando, setAnulando] = useState<PagoEntrenador | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [problema, setProblema] = useState<string | null>(null);
  // Cada alta empieza con un diálogo nuevo: otra clave de idempotencia y sin los datos del anterior.
  const [altas, setAltas] = useState(0);

  return (
    <div className="space-y-4">
      <Link to="/panel" className="inline-block text-sky-800 underline">
        ← Volver al inicio
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-slate-900">Pagos a entrenadores</h1>
        <button
          type="button"
          onClick={() => {
            setAviso(null);
            setProblema(null);
            setRegistrando(true);
          }}
          className={ESTILO_BOTON.primario}
        >
          Registrar pago
        </button>
      </div>
      <p className="text-slate-700">
        Deja constancia de cada pago en efectivo a un entrenador, desde la caja del día o por fuera de ella. El
        entrenador lo ve como «Cancelado» en su panel. El sistema no calcula sueldos: el monto lo escribes tú.
      </p>

      {aviso ? (
        <p role="status" className="rounded-2xl bg-emerald-50 p-4 text-emerald-900 ring-1 ring-emerald-200">
          {aviso}
        </p>
      ) : null}
      {problema ? <Alerta>{problema}</Alerta> : null}

      {registrando ? (
        <DialogoRegistrarPago
          key={altas}
          alCerrar={() => setRegistrando(false)}
          alRegistrar={(pago) => {
            setAviso(
              `Pago registrado: ${formatearSoles(pago.monto)} a ${nombreCompleto(pago.entrenador)} (periodo ${formatearPeriodo(pago.periodo)}).`,
            );
            setRegistrando(false);
            setAltas((n) => n + 1);
          }}
          alFallar={() => {
            setProblema(MENSAJE_PAGO_YA_REGISTRADO);
            setRegistrando(false);
            setAltas((n) => n + 1);
          }}
        />
      ) : null}

      {anulando ? (
        <DialogoAnularPago
          pago={anulando}
          alCerrar={() => setAnulando(null)}
          alTerminar={(pago) => {
            setAviso(
              `Pago anulado: ${formatearSoles(pago.monto)} a ${nombreCompleto(pago.entrenador)} (periodo ${formatearPeriodo(pago.periodo)}).`,
            );
            setAnulando(null);
          }}
        />
      ) : null}

      <ListaDePagos
        alAnular={(pago) => {
          setAviso(null);
          setProblema(null);
          setAnulando(pago);
        }}
      />
    </div>
  );
}

function ListaDePagos({ alAnular }: { alAnular: (pago: PagoEntrenador) => void }) {
  const [entrenadorId, setEntrenadorId] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const entrenadores = useEntrenadoresDePagos();
  // Un rango que ya se ve mal (los dos meses escritos) no se pide a la API.
  const rangoEscrito = PERIODO_CON_FORMA.test(desde) && PERIODO_CON_FORMA.test(hasta);
  const errorLocalDelRango = rangoEscrito ? mensajeDelRangoDePagosEntrenadores(desde, hasta) : null;
  const consulta = useListaDePagos(
    {
      ...(entrenadorId ? { entrenadorId } : {}),
      ...(PERIODO_CON_FORMA.test(desde) ? { desde } : {}),
      ...(PERIODO_CON_FORMA.test(hasta) ? { hasta } : {}),
    },
    errorLocalDelRango === null,
  );
  useAlPerderSesion(consulta.error);
  const datos = consulta.data;
  const erroresDelRango = consulta.isError ? erroresPorCampo(consulta.error) : [];
  const errorDeCampo = (campo: 'desde' | 'hasta' | 'entrenadorId') =>
    erroresDelRango.find((falla) => falla.campo === campo)?.mensaje;
  const hayFiltro = entrenadorId !== '' || desde !== '' || hasta !== '';

  return (
    <div className="space-y-4">
      <form
        aria-label="Filtros de los pagos"
        onSubmit={(evento) => evento.preventDefault()}
        className="grid gap-3 rounded-2xl bg-white p-4 ring-1 ring-sky-100 sm:grid-cols-3"
      >
        <CampoSelect
          etiqueta="Entrenador"
          value={entrenadorId}
          error={errorDeCampo('entrenadorId')}
          onChange={(evento) => setEntrenadorId(evento.target.value)}
        >
          <option value="">Todos los entrenadores</option>
          {ordenarEntrenadores(entrenadores.data ?? []).map((entrenador) => (
            <option key={entrenador.id} value={entrenador.id}>
              {nombreDelEntrenador(entrenador)}
            </option>
          ))}
        </CampoSelect>
        <CampoTexto
          etiqueta="Desde (periodo)"
          type="month"
          value={desde || datos?.desde || ''}
          max={hasta || datos?.hasta || undefined}
          error={errorLocalDelRango ?? errorDeCampo('desde')}
          onChange={(evento) => setDesde(evento.target.value)}
        />
        <CampoTexto
          etiqueta="Hasta (periodo)"
          type="month"
          value={hasta || datos?.hasta || ''}
          min={desde || datos?.desde || undefined}
          error={errorDeCampo('hasta')}
          onChange={(evento) => setHasta(evento.target.value)}
        />
        {hayFiltro ? (
          <div className="sm:col-span-3">
            <button
              type="button"
              onClick={() => {
                setEntrenadorId('');
                setDesde('');
                setHasta('');
              }}
              className={ESTILO_BOTON.secundario}
            >
              Quitar los filtros
            </button>
          </div>
        ) : null}
      </form>

      {datos ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) && erroresDelRango.length === 0 ? (
            <Alerta>No pudimos actualizar la lista. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          {datos.pagos.length === 0 ? (
            <p className="rounded-2xl bg-white p-6 text-center text-slate-700 ring-1 ring-sky-100">
              {hayFiltro
                ? 'No hay pagos con esos filtros.'
                : 'Todavía no hay pagos en este rango. Registra el primero con «Registrar pago».'}
            </p>
          ) : (
            <ul aria-label="Pagos" className="space-y-3">
              {datos.pagos.map((pago) => (
                <li key={pago.id}>
                  <TarjetaDePago pago={pago} alAnular={() => alAnular(pago)} />
                </li>
              ))}
            </ul>
          )}
        </>
      ) : consulta.isError && erroresDelRango.length === 0 ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) ? null : <Alerta>{mensajeDeLaLista(consulta.error)}</Alerta>}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : consulta.isError || errorLocalDelRango !== null ? null : (
        <p role="status" className="text-slate-700">
          Cargando pagos…
        </p>
      )}
    </div>
  );
}

/** El origen como se lee: «Desde caja · caja del 07/12, N.º 5» o «Externo». */
function describirOrigen(pago: PagoEntrenador): string {
  if (pago.origen === 'EXTERNO' || !pago.movimientoCaja) return 'Externo';
  return `Desde caja · caja del ${formatearDiaDeCaja(pago.movimientoCaja.fecha)}, N.º ${pago.movimientoCaja.numero}`;
}

function TarjetaDePago({ pago, alAnular }: { pago: PagoEntrenador; alAnular: () => void }) {
  const idTitulo = useId();
  const anulado = pago.estado === 'ANULADO';
  const nombre = nombreDelEntrenador(pago.entrenador);
  return (
    <article aria-labelledby={idTitulo} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-sky-100">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={idTitulo} className="break-words text-lg font-semibold text-slate-900">
              {nombre}
            </h2>
            <Insignia color={anulado ? 'gris' : 'verde'}>{anulado ? 'Anulado' : 'Cancelado'}</Insignia>
          </div>
          <p className="text-slate-900">
            <span className={anulado ? 'font-semibold line-through' : 'font-semibold'}>
              {formatearSoles(pago.monto)}
            </span>
            {' · '}Periodo {formatearPeriodo(pago.periodo)} · Pagado el {formatearFechaCalendario(pago.fechaPago)}
          </p>
          <p className="break-words text-slate-800">{pago.concepto}</p>
          <p className="text-sm text-slate-700">{describirOrigen(pago)}</p>
          <p className="break-words text-sm text-slate-700">
            Registró {nombreCompleto(pago.registradoPor)} el {formatearFechaHora(pago.registradoEn)}
          </p>
          {pago.anulacion ? (
            <p className="break-words text-sm text-slate-700">
              Anulado por {nombreCompleto(pago.anulacion.anuladoPor)} el {formatearFechaHora(pago.anulacion.anuladoEn)}:{' '}
              {pago.anulacion.motivo}
            </p>
          ) : null}
        </div>
        {anulado ? null : (
          <button
            type="button"
            onClick={alAnular}
            aria-label={`Anular el pago de ${nombre} del periodo ${formatearPeriodo(pago.periodo)}`}
            className={`${ESTILO_BOTON.secundario} md:shrink-0`}
          >
            Anular
          </button>
        )}
      </div>
    </article>
  );
}
