import { type PagoPendiente, TOPE_DE_LA_BANDEJA } from '@aquagestion/contratos';
import { useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import {
  Alerta,
  Cargando,
  ESTILO_BOTON,
  ESTILO_ENLACE,
  IconoResultado,
  Insignia,
  retrasoEscalonado,
} from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { mensajeGeneral } from '../../lib/errores';
import {
  formatearFechaCalendario,
  formatearFechaHora,
  formatearPeriodo,
  formatearPeriodoDeInscripcion,
  rotuloDeMeses,
} from '../../lib/fechas';
import { ETIQUETA_METODO } from '../caja/montos';
import { useAnchoDePagina } from '../panel/ancho';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { DialogoAprobarPago } from './DialogoAprobarPago';
import { DialogoRechazarPago } from './DialogoRechazarPago';
import { usePagosPendientes } from './hooks';
import { descripcionDelPago, esClaseParticular, esRenovacion, rotuloDelPago } from './mensajes';
import { VisorComprobante } from './VisorComprobante';

/**
 * `/panel/pagos`: la bandeja de verificación de pagos por Yape o transferencia (HU-09, criterio 56 de 007b). Lista los comprobantes pendientes
 * del más antiguo al más nuevo, con su imagen ampliable, para aprobarlos (entran a la caja abierta) o rechazarlos con un motivo. `ADMIN` y
 * `SECRETARIA`.
 */
export function PaginaPagos() {
  return (
    <RequierePermiso permiso="VERIFICAR_PAGOS">
      <ContenidoPagos />
    </RequierePermiso>
  );
}

/** `mesTerminado` es del primer mes del cobro: con varios, los demás pueden no haber terminado (039, criterios 18 y 20). */
function textoDelMesTerminado(periodo: PagoPendiente['periodo']): string {
  return periodo.cantidad > 1
    ? `Es de ${formatearPeriodo(periodo)} y el primer mes ya terminó.`
    : `Es de ${formatearPeriodo(periodo)}, un mes que ya terminó.`;
}

type Accion = { tipo: 'ver' | 'aprobar' | 'rechazar'; pago: PagoPendiente };

function ContenidoPagos() {
  useAnchoDePagina('amplio');
  const consulta = usePagosPendientes();
  useAlPerderSesion(consulta.error);
  const [accion, setAccion] = useState<Accion | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const pagos = consulta.data;

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="titulo-pagina">Pagos por verificar</h1>
        <button
          type="button"
          onClick={() => void consulta.refetch()}
          disabled={consulta.isFetching}
          className={ESTILO_BOTON.secundario}
        >
          {consulta.isFetching ? 'Actualizando…' : 'Actualizar'}
        </button>
      </div>
      <p className="max-w-4xl text-pizarra">
        Comprobantes de Yape y transferencia que enviaron los clientes y los que registró recepción (renovaciones y
        clases particulares). Compara la imagen y el número de operación con tu Yape o tu estado de cuenta y apruébalos
        (el ingreso entra a tu caja abierta de hoy) o recházalos con un motivo. Mientras un comprobante está en
        revisión, su cupo sigue reservado.
      </p>

      {hecho ? (
        <div className="flex items-center gap-3 rounded-tarjeta border border-error/30 bg-error-fondo p-4">
          <IconoResultado tipo="error" className="size-9 shrink-0" />
          <p role="status" className="min-w-0 flex-1 break-words font-medium text-error">
            {hecho}
          </p>
        </div>
      ) : null}

      {pagos ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar la lista. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          {pagos.length === 0 ? (
            <p className="tarjeta p-6 text-center text-pizarra">No hay comprobantes por verificar.</p>
          ) : (
            <ul aria-label="Pagos por verificar" className="grid gap-4 lg:grid-cols-2">
              {pagos.map((pago, indice) => (
                <li key={pago.id} className="animate-entrar" style={retrasoEscalonado(indice)}>
                  <TarjetaPago
                    pago={pago}
                    alVer={() => setAccion({ tipo: 'ver', pago })}
                    alAprobar={() => {
                      setHecho(null);
                      setAccion({ tipo: 'aprobar', pago });
                    }}
                    alRechazar={() => {
                      setHecho(null);
                      setAccion({ tipo: 'rechazar', pago });
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
          {pagos.length >= TOPE_DE_LA_BANDEJA ? (
            <p className="text-sm text-pizarra">Se muestran los {TOPE_DE_LA_BANDEJA} más antiguos.</p>
          ) : null}
        </>
      ) : consulta.isError ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) ? null : (
            <Alerta>No se pudieron cargar los pagos. {mensajeGeneral(consulta.error)}</Alerta>
          )}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : (
        <Cargando texto="Cargando pagos…" />
      )}

      {accion?.tipo === 'ver' ? (
        <VisorComprobante key={accion.pago.id} pago={accion.pago} alCerrar={() => setAccion(null)} />
      ) : null}
      {accion?.tipo === 'aprobar' ? (
        <DialogoAprobarPago key={accion.pago.id} pago={accion.pago} alCerrar={() => setAccion(null)} />
      ) : null}
      {accion?.tipo === 'rechazar' ? (
        <DialogoRechazarPago
          key={accion.pago.id}
          pago={accion.pago}
          alCerrar={() => setAccion(null)}
          alRechazar={(rechazado) => {
            const nombre = `${rechazado.cliente.nombres} ${rechazado.cliente.apellidos}`;
            setHecho(
              esClaseParticular(rechazado)
                ? `Pago de ${nombre} (${rotuloDelPago(rechazado).toLowerCase()}) rechazado. La clase vuelve a «Por cobrar» con el motivo.`
                : esRenovacion(rechazado)
                  ? `Pago de ${nombre} (${rotuloDelPago(rechazado).toLowerCase()}) rechazado. Se liberó el cupo y el alumno puede renovar de nuevo ${rechazado.periodo.cantidad > 1 ? 'esos meses' : 'ese mes'}.`
                  : `Pago de ${nombre} (${rechazado.solicitud?.codigo ?? ''}) rechazado. El cliente verá el motivo en su seguimiento.`,
            );
            setAccion(null);
          }}
        />
      ) : null}
    </div>
  );
}

interface PropiedadesTarjeta {
  pago: PagoPendiente;
  alVer: () => void;
  alAprobar: () => void;
  alRechazar: () => void;
}

function TarjetaPago({ pago, alVer, alAprobar, alRechazar }: PropiedadesTarjeta) {
  const nombre = `${pago.cliente.nombres} ${pago.cliente.apellidos}`;
  const renovacion = esRenovacion(pago);
  const clase = pago.claseParticular;
  return (
    <article
      aria-label={`Pago de ${descripcionDelPago(pago)}`}
      className={`tarjeta h-full space-y-3 p-4 sm:p-5 ${pago.mesTerminado ? 'tarjeta-atencion' : ''}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p
            className={`titulo-tarjeta break-words ${renovacion || clase ? '' : 'font-mono tracking-wider tabular-nums'}`}
          >
            {rotuloDelPago(pago)}
          </p>
          <p className="break-words font-semibold text-noche">{nombre}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {pago.mesTerminado ? <Insignia color="ambar">Mes terminado</Insignia> : null}
          <Insignia color="azul">{ETIQUETA_METODO[pago.metodo]}</Insignia>
        </div>
      </div>

      {pago.mesTerminado ? (
        <p className="rounded-control border border-atencion/30 bg-atencion-fondo px-3 py-2 text-sm text-atencion">
          {textoDelMesTerminado(pago.periodo)} Se puede aprobar o rechazar
          {renovacion ? '.' : '; si lo rechazas, el cliente ya no podrá volver a pagar.'}
        </p>
      ) : null}

      <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-2 text-sm">
        <dt className="font-semibold text-pizarra">Monto</dt>
        <dd className="text-2xl font-extrabold tabular-nums text-noche">{formatearSoles(pago.monto)}</dd>
        <dt className="font-semibold text-pizarra">N.º de operación</dt>
        <dd className="break-all font-mono tabular-nums text-noche">{pago.numeroOperacion}</dd>
        <dt className="font-semibold text-pizarra">DNI</dt>
        <dd className="tabular-nums text-noche">{pago.cliente.dni}</dd>
        {clase ? (
          <>
            <dt className="font-semibold text-pizarra">Clase</dt>
            <dd className="tabular-nums text-noche">
              {formatearFechaCalendario(clase.fecha)}, {clase.horaInicio} a {clase.horaFin}
            </dd>
            <dt className="font-semibold text-pizarra">Entrenador</dt>
            <dd className="break-words text-noche">
              {clase.entrenador.nombres} {clase.entrenador.apellidos}
            </dd>
          </>
        ) : (
          <>
            <dt className="font-semibold text-pizarra">{rotuloDeMeses(pago.periodo)}</dt>
            <dd className="tabular-nums text-noche">{formatearPeriodoDeInscripcion(pago.periodo)}</dd>
          </>
        )}
        <dt className="font-semibold text-pizarra">Fecha de la operación</dt>
        <dd className="tabular-nums text-noche">{formatearFechaCalendario(pago.fechaOperacion)}</dd>
        <dt className="font-semibold text-pizarra">Enviado</dt>
        <dd className="tabular-nums text-noche">{formatearFechaHora(pago.enviadoEn)}</dd>
      </dl>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
        <button
          type="button"
          onClick={alVer}
          aria-label={`Ver el comprobante de ${descripcionDelPago(pago)}`}
          className={ESTILO_BOTON.secundario}
        >
          Ver el comprobante
        </button>
        <button
          type="button"
          onClick={alRechazar}
          aria-label={`Rechazar el pago de ${descripcionDelPago(pago)}`}
          className={ESTILO_BOTON.peligro}
        >
          Rechazar
        </button>
        <button
          type="button"
          onClick={alAprobar}
          aria-label={`Aprobar el pago de ${descripcionDelPago(pago)}`}
          className={ESTILO_BOTON.primario}
        >
          Aprobar
        </button>
      </div>
    </article>
  );
}
