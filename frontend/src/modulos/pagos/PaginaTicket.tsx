import { type Ticket } from '@aquagestion/contratos';
import { Link, useParams } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { LogoDeAcademia } from '../../componentes/Distintivo';
import { Alerta, BarraDeAcciones, Cargando, ESTILO_BOTON, ESTILO_ENLACE } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario, formatearFechaHora, formatearMes } from '../../lib/fechas';
import { ETIQUETA_METODO } from '../caja/montos';
import { formatearValorDeDescuento } from '../descuentos/formato';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { useTicket } from './hooks';

const ETIQUETA_CONCEPTO: Readonly<Record<Ticket['concepto'], string>> = {
  INSCRIPCION: 'Inscripción',
  MENSUALIDAD: 'Mensualidad',
  CLASE_PARTICULAR: 'Clase particular',
  EGRESO_MENOR: 'Egreso menor',
  // Un ticket es de un cobro a un alumno: los egresos nunca llegan aquí, pero `ticketSchema.concepto` acepta todos los conceptos de la caja.
  PAGO_ENTRENADOR: 'Pago a entrenador',
  AJUSTE: 'Ajuste',
};

/**
 * El concepto como se imprime. El ticket de una clase particular (016, criterio 27) no lleva plan ni mes: dice «Clase particular · 15/12/2026,
 * 10:00 a 11:00 · Entrenador Nombre Apellido».
 */
function conceptoDelTicket(ticket: Ticket): string {
  const clase = ticket.claseParticular;
  if (!clase) return ETIQUETA_CONCEPTO[ticket.concepto];
  return `${ETIQUETA_CONCEPTO[ticket.concepto]} · ${formatearFechaCalendario(clase.fecha)}, ${clase.horaInicio} a ${clase.horaFin} · Entrenador ${clase.entrenador.nombres} ${clase.entrenador.apellidos}`;
}

/**
 * `/panel/pagos/{id}/ticket`: el ticket interno de un pago confirmado, para imprimir (HU-07, criterios 26 y 27 de 007; DR-4, DT-14). Es una
 * página: no genera archivos. Al imprimir se ocultan el marco del panel y los botones (ver `estilos.css`), y el ticket queda en una
 * columna angosta para papel de 80 mm o centrado en una hoja A4. `ADMIN` y `SECRETARIA`.
 */
export function PaginaTicket() {
  return (
    <RequierePermiso permiso="REGISTRAR_INSCRIPCION_Y_COBRO">
      <ContenidoTicket />
    </RequierePermiso>
  );
}

function ContenidoTicket() {
  const { id = '' } = useParams();
  const consulta = useTicket(id);
  useAlPerderSesion(consulta.error);
  const ticket = consulta.data;

  return (
    <div className="flex flex-col gap-4 print:block">
      {ticket?.claseParticular ? (
        <Link to="/panel/clases-particulares" className={`${ESTILO_ENLACE} print:hidden`}>
          ← Volver a las clases particulares
        </Link>
      ) : (
        // Mientras carga o si falla no se sabe de qué es el ticket: el texto es neutro hasta que llegue.
        <Link to="/panel/solicitudes" className={`${ESTILO_ENLACE} print:hidden`}>
          {ticket ? '← Volver a las solicitudes' : '← Volver'}
        </Link>
      )}

      {ticket ? (
        <>
          <h1 className="titulo-pagina tabular-nums print:hidden">Ticket N.º {ticket.numero}</h1>
          {/* En el celular la barra se ve al final, pegada sobre la barra inferior (DT-27); no se imprime. */}
          <BarraDeAcciones className="max-sm:order-last">
            <button type="button" onClick={() => window.print()} className={`${ESTILO_BOTON.primario} max-sm:flex-1`}>
              Imprimir
            </button>
          </BarraDeAcciones>
          <TicketImpreso ticket={ticket} />
        </>
      ) : consulta.isError ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) ? null : (
            <>
              <h1 className="titulo-pagina">Ticket</h1>
              <Alerta>
                {esErrorDeApi(consulta.error, 404)
                  ? 'No encontramos ese ticket. Solo los pagos confirmados de tu academia tienen ticket.'
                  : `No se pudo cargar el ticket. ${mensajeGeneral(consulta.error)}`}
              </Alerta>
            </>
          )}
          {esErrorDeApi(consulta.error, 404) ? null : (
            <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
              Reintentar
            </button>
          )}
        </div>
      ) : (
        <Cargando texto="Cargando el ticket…" />
      )}
    </div>
  );
}

/** El ticket tal como se imprime (criterio 26; el logo de la academia, criterio 33 de 022): sin DNI y con la leyenda fija de que no es un comprobante electrónico SUNAT. */
function TicketImpreso({ ticket }: { ticket: Ticket }) {
  const { nombreCorto } = useUsuario().academia;
  return (
    <article
      aria-label="Ticket de pago"
      className="ticket mx-auto w-full max-w-sm space-y-3 rounded-tarjeta bg-superficie p-5 text-noche shadow-tarjeta ring-1 ring-borde-suave"
    >
      <header className="flex flex-col items-center space-y-1 text-center">
        {/* El logo encima del nombre (spec 022b, criterio 33; cambia DR-8 de 021): también al imprimir. Sin logo no hay nada. */}
        <LogoDeAcademia nombreCorto={nombreCorto} className="print:shadow-none" />
        <p className="break-words text-lg font-semibold">{ticket.academia.nombre}</p>
        {ticket.academia.telefono ? <p className="text-sm">Teléfono: {ticket.academia.telefono}</p> : null}
        <p className="text-base font-semibold">Ticket N.º {ticket.numero}</p>
        <p className="text-sm">{formatearFechaHora(ticket.fechaHora)} (hora de Lima)</p>
      </header>

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-y border-dashed border-borde-ticket py-3 text-sm">
        <dt className="font-medium">Alumno</dt>
        <dd className="break-words text-right">
          {ticket.alumno.nombres} {ticket.alumno.apellidos}
        </dd>
        <dt className="font-medium">Concepto</dt>
        <dd className="break-words text-right">{conceptoDelTicket(ticket)}</dd>
        {ticket.plan ? (
          <>
            <dt className="font-medium">Plan</dt>
            <dd className="break-words text-right">{ticket.plan.nombre}</dd>
          </>
        ) : null}
        {ticket.mes ? (
          <>
            <dt className="font-medium">Mes</dt>
            <dd className="text-right">{formatearMes(ticket.mes)}</dd>
          </>
        ) : null}
        <dt className="font-medium">Método</dt>
        <dd className="text-right">{ETIQUETA_METODO[ticket.metodo]}</dd>
        {ticket.numeroOperacion ? (
          <>
            <dt className="font-medium">N.º de operación</dt>
            <dd className="break-all text-right">{ticket.numeroOperacion}</dd>
          </>
        ) : null}
        <dt className="font-medium">Atendido por</dt>
        <dd className="break-words text-right">
          {ticket.cobradoPor.nombres} {ticket.cobradoPor.apellidos}
        </dd>
      </dl>

      {ticket.descuento ? (
        <dl aria-label="Descuento aplicado" className="space-y-0.5 text-sm">
          <div className="flex justify-between gap-3">
            <dt>Precio</dt>
            <dd>{formatearSoles(ticket.descuento.totalSinDescuento)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="break-all">
              Descuento {ticket.descuento.codigo} (
              {formatearValorDeDescuento(ticket.descuento.tipo, ticket.descuento.valor)})
            </dt>
            <dd className="shrink-0">−{formatearSoles(ticket.descuento.montoDescontado)}</dd>
          </div>
        </dl>
      ) : null}
      <p className="flex items-baseline justify-between text-lg font-semibold">
        <span>Total</span>
        <span>{formatearSoles(ticket.monto)}</span>
      </p>
      <p className="text-center text-xs">El precio ya incluye IGV.</p>
      <p className="text-center text-xs">{ticket.leyenda}</p>
    </article>
  );
}
