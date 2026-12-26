import type { Pago, PagoPendiente } from '@aquagestion/contratos';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, IconoResultado, Modal } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario, formatearPeriodo } from '../../lib/fechas';
import { ETIQUETA_METODO } from '../caja/montos';
import { CuentaTrasAprobar } from '../cuenta/CuentaTrasElPago';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useAprobarPago, useCajaDeHoyAbierta } from './hooks';
import {
  esAprobacionSinSalida,
  esClaseParticular,
  esErrorDeCajaAlAprobar,
  esRenovacion,
  mensajeDeAprobacion,
  rotuloDelPago,
} from './mensajes';

interface Propiedades {
  pago: PagoPendiente;
  alCerrar: () => void;
}

/**
 * Aprobar un comprobante (HU-09, D-04, criterio 47 de 007b). Confirma el pago: la persona pasa a alumno, se le crea su usuario y su ingreso
 * entra a la caja abierta de hoy. Sin la caja de hoy abierta avisa «Abre tu caja antes de aprobar» y no deja confirmar (la API vuelve a
 * comprobarlo). El cuerpo es `{}`: no hay clave de idempotencia que mandar porque aprobar es idempotente en la API (un pago ya
 * confirmado responde 200 con el mismo pago), y mientras la aprobación va en camino no se envía otra: un doble clic no aprueba dos veces.
 */
export function DialogoAprobarPago({ pago, alCerrar }: Propiedades) {
  const [aprobado, setAprobado] = useState<Pago | null>(null);
  const enCurso = useRef(false);
  const aprobar = useAprobarPago();
  const { consulta: consultaCaja, caja, revisada, abierta, fallo } = useCajaDeHoyAbierta();
  useAlPerderSesion(aprobar.error, consultaCaja.error);
  const pendiente = aprobar.isPending;
  const sinSalida = aprobar.isError && esAprobacionSinSalida(aprobar.error);
  const errorDeCaja = aprobar.isError && esErrorDeCajaAlAprobar(aprobar.error);
  const errorGeneral =
    aprobar.isError && !errorDeCaja && !esErrorDeApi(aprobar.error, 401) && !esErrorDeCambioDeSesion(aprobar.error);
  const nombre = `${pago.cliente.nombres} ${pago.cliente.apellidos}`;
  // Una renovación (010a, criterio 22) no es un alumno nuevo: no se crea usuario, solo queda vigente la mensualidad.
  const renovacion = esRenovacion(pago);
  // Una clase particular (016, criterio 23) tampoco crea usuario ni carnet: la clase queda pagada y la persona sigue como estaba.
  const clase = esClaseParticular(pago);

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  const confirmar = () => {
    // Dos clics en el mismo paso, antes de que el botón se pinte desactivado: el segundo no envía nada.
    if (enCurso.current || pendiente || !abierta) return;
    enCurso.current = true;
    aprobar.mutate(pago.id, {
      onSuccess: setAprobado,
      onSettled: () => {
        enCurso.current = false;
      },
    });
  };

  if (aprobado) {
    return (
      <Modal titulo={`Pago aprobado: ${rotuloDelPago(pago)}`} alCerrar={cerrar}>
        <div className="mt-2 space-y-4">
          <div className="flex items-center gap-4 rounded-tarjeta border border-exito/30 bg-exito-fondo p-4">
            <IconoResultado tipo="exito" className="size-14 shrink-0" />
            <p role="status" className="min-w-0 flex-1 break-words font-semibold tabular-nums text-exito">
              Se aprobó el pago de {formatearSoles(aprobado.monto)} de {nombre}.
              {aprobado.numeroTicket !== null ? ` Ticket N.º ${aprobado.numeroTicket}.` : ''}
            </p>
          </div>
          <p className="text-sm text-pizarra">
            {clase
              ? 'La clase quedó pagada y el ingreso quedó en tu caja de hoy. La persona sigue como estaba: no se crea ningún usuario.'
              : renovacion
                ? pago.periodo.cantidad > 1
                  ? `Las mensualidades de ${formatearPeriodo(pago.periodo)} ya están vigentes y el ingreso quedó en tu caja de hoy.`
                  : `La mensualidad de ${formatearPeriodo(pago.periodo)} ya está vigente y el ingreso quedó en tu caja de hoy.`
                : 'Ya es alumno de la academia y el ingreso quedó en tu caja de hoy. Entra con su DNI como usuario y contraseña inicial, y el sistema le pide cambiarla al ingresar.'}
          </p>
          {/* Pagar no reactiva una cuenta bloqueada (043a, criterio 20 b). Solo una renovación tiene cuenta desde antes. */}
          {renovacion && !clase ? <CuentaTrasAprobar pagoId={pago.id} dni={pago.cliente.dni} /> : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={alCerrar} className={ESTILO_BOTON.secundario}>
              Cerrar
            </button>
            <Link to={`/panel/pagos/${encodeURIComponent(aprobado.id)}/ticket`} className={ESTILO_BOTON.primario}>
              Imprimir ticket
            </Link>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal titulo={`Aprobar el pago: ${rotuloDelPago(pago)}`} alCerrar={cerrar}>
      <div className="mt-2 space-y-4">
        <div className="space-y-1 text-pizarra">
          <p>
            {clase ? 'Persona' : renovacion ? 'Alumno' : 'Cliente'}:{' '}
            <strong className="break-words text-noche">{nombre}</strong>
          </p>
          <p>
            {ETIQUETA_METODO[pago.metodo]} · Operación{' '}
            <span className="break-all font-mono tabular-nums text-noche">{pago.numeroOperacion}</span> del{' '}
            {formatearFechaCalendario(pago.fechaOperacion)}
          </p>
        </div>
        <p className="hundido p-4 text-center">
          <span className="block text-sm text-pizarra">Monto a confirmar</span>
          <span className="block text-3xl font-extrabold tabular-nums text-noche">{formatearSoles(pago.monto)}</span>
          <span className="block text-sm text-pizarra">
            Entra a tu caja de hoy como {ETIQUETA_METODO[pago.metodo]}.
          </span>
        </p>
        <p className="text-sm text-pizarra">
          {clase
            ? 'Antes de aprobar, comprueba en tu Yape o en el estado de cuenta que el dinero llegó. Al aprobar, la clase particular queda pagada. No se crea ningún usuario ni se cambia el estado de la persona.'
            : renovacion
              ? `Antes de aprobar, comprueba en tu Yape o en el estado de cuenta que el dinero llegó. Al aprobar, la renovación de ${formatearPeriodo(pago.periodo)} queda vigente. El usuario y el carnet del alumno no cambian.`
              : 'Antes de aprobar, comprueba en tu Yape o en el estado de cuenta que el dinero llegó. Al aprobar, la persona pasa a alumno y se le crea su usuario.'}
        </p>
        {pago.mesTerminado ? (
          <p
            role="status"
            className="rounded-control border border-atencion/30 bg-atencion-fondo px-3 py-2 text-sm text-atencion"
          >
            {pago.periodo.cantidad > 1
              ? `Este pago es de ${formatearPeriodo(pago.periodo)} y el primer mes ya terminó. Se puede aprobar: la ${renovacion ? 'renovación' : 'inscripción'} queda en esos meses.`
              : `Este pago es de ${formatearPeriodo(pago.periodo)}, un mes que ya terminó. Se puede aprobar: la ${renovacion ? 'mensualidad' : 'inscripción'} queda en ese mes.`}
          </p>
        ) : null}

        {!revisada && !fallo ? <Cargando texto="Revisando la caja…" variante="linea" textoVisible /> : null}
        {fallo ? (
          <div className="space-y-2">
            <Alerta>No pudimos revisar la caja. {mensajeGeneral(consultaCaja.error)}</Alerta>
            <button type="button" onClick={() => void consultaCaja.refetch()} className={ESTILO_BOTON.secundario}>
              Reintentar
            </button>
          </div>
        ) : null}
        {revisada && !abierta ? (
          <div className="space-y-2">
            <Alerta>
              {caja != null && caja.estado === 'ABIERTA'
                ? `Tu caja abierta es del ${formatearFechaCalendario(caja.fecha)}. Ciérrala y abre la de hoy antes de aprobar el pago.`
                : caja != null
                  ? 'Abre tu caja antes de aprobar el pago. Tu caja de hoy ya se cerró: abre una caja nueva para seguir.'
                  : 'Abre tu caja antes de aprobar el pago.'}
            </Alerta>
            <Link to="/panel/caja" className={ESTILO_BOTON.secundario}>
              Ir a tu caja
            </Link>
          </div>
        ) : null}

        {errorDeCaja ? (
          <div className="space-y-2">
            <Alerta>{mensajeDeAprobacion(aprobar.error)}</Alerta>
            <Link to="/panel/caja" className={ESTILO_BOTON.secundario}>
              Ir a tu caja
            </Link>
          </div>
        ) : null}
        {errorGeneral ? <Alerta>{mensajeDeAprobacion(aprobar.error)}</Alerta> : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button
            type="button"
            onClick={confirmar}
            disabled={pendiente || sinSalida || !abierta}
            className={ESTILO_BOTON.primario}
          >
            {pendiente ? 'Aprobando…' : `Aprobar ${formatearSoles(pago.monto)}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
