import type { ClaseParticular } from '@aquagestion/contratos';
import type { ReactNode } from 'react';
import { Insignia } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { formatearFechaCalendario, formatearFechaHora } from '../../lib/fechas';
import { insigniaDeEstado, motivoDeRechazo, nombreDeLaPersona, nombreDelEntrenador } from './etiquetas';

interface Propiedades {
  clase: ClaseParticular;
  /** Los botones de la clase según su estado y el rol (quien llama decide cuáles). */
  acciones: ReactNode;
  /** El día de hoy en Lima: una clase autorizada cuya fecha ya pasó sigue en «Por cobrar» y se avisa. */
  hoy: string;
  /** Una línea de contexto debajo del precio (por ejemplo, en «Por registrar», dónde está la clase respecto de ahora). */
  nota?: ReactNode;
}

/** Una clase particular en la lista del administrador y en «Por cobrar»: la persona, el horario, el precio, su estado y sus botones. */
export function TarjetaDeClase({ clase, acciones, hoy, nota }: Propiedades) {
  const insignia = insigniaDeEstado(clase);
  const rechazo = motivoDeRechazo(clase);
  const fechaPasada = clase.estado === 'AUTORIZADA' && clase.fecha < hoy;
  return (
    <article
      aria-label={`Clase particular de ${nombreDeLaPersona(clase)} el ${formatearFechaCalendario(clase.fecha)} a las ${clase.horaInicio}`}
      className="tarjeta space-y-3 p-4 sm:p-5"
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="titulo-tarjeta min-w-0 break-words">{nombreDeLaPersona(clase)}</h2>
            <Insignia color={insignia.color}>{insignia.texto}</Insignia>
            {fechaPasada ? <Insignia color="ambar">Fecha pasada</Insignia> : null}
          </div>
          <p className="text-noche">
            <span className="font-medium tabular-nums">{formatearFechaCalendario(clase.fecha)}</span>,{' '}
            {clase.horaInicio} a {clase.horaFin}
            <span className="text-sm text-pizarra"> · {clase.duracionMinutos} minutos</span>
          </p>
          <p className="break-words text-sm text-pizarra">Entrenador: {nombreDelEntrenador(clase)}</p>
          <p className="text-noche">
            <span className="text-xl font-extrabold tabular-nums">{formatearSoles(clase.precio)}</span>
          </p>
          {clase.ultimoPago?.estado === 'CONFIRMADO' ? (
            <p className="text-sm text-pizarra">
              Pagada con {clase.ultimoPago.metodo === 'EFECTIVO' ? 'efectivo' : 'comprobante'}
              {clase.ultimoPago.numeroTicket !== null ? ` · ticket N.º ${clase.ultimoPago.numeroTicket}` : ''}.
            </p>
          ) : null}
          {nota ? <p className="text-sm text-pizarra">{nota}</p> : null}
          {rechazo ? (
            <p
              role="status"
              className="rounded-control border border-atencion/30 bg-atencion-fondo px-3 py-2 text-sm text-atencion"
            >
              El último comprobante se rechazó: {rechazo}
            </p>
          ) : null}
          {clase.cancelacion ? (
            <p className="break-words text-sm text-pizarra">
              Cancelada el {formatearFechaHora(clase.cancelacion.en)}: {clase.cancelacion.motivo}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap md:shrink-0 md:justify-end">{acciones}</div>
      </div>
    </article>
  );
}
