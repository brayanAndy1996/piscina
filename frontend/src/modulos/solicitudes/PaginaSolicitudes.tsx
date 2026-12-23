import {
  FILTROS_ESTADO_SOLICITUDES,
  type FiltroEstadoSolicitudes,
  NOMBRE_DIA,
  NOMBRE_NIVEL,
  type SolicitudPanel,
  puede,
  TOPE_DE_LA_LISTA,
} from '@aquagestion/contratos';
import { useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { enlaceTelefono } from '../../componentes/Telefono';
import {
  Alerta,
  Cargando,
  ESTILO_BOTON,
  ESTILO_ENLACE,
  ESTILO_SEGMENTADO,
  estiloSegmento,
  Insignia,
  retrasoEscalonado,
} from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { SIN_ENTRENADOR } from '../../lib/entrenador';
import { formatearFechaHora, formatearMesDeInscripcion } from '../../lib/fechas';
import { mensajeGeneral } from '../../lib/errores';
import { ESTADO_DE_PAGO_EN_PALABRAS, ESTADO_EN_PALABRAS } from '../../lib/estado-solicitud';
import { ETIQUETA_METODO } from '../caja/montos';
import { LineasDeDescuento } from '../descuentos/LineasDeDescuento';
import { DialogoFoto } from '../foto/DialogoFoto';
import { useAnchoDePagina } from '../panel/ancho';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { DialogoAjustarMonto } from './DialogoAjustarMonto';
import { DialogoCancelarSolicitud } from './DialogoCancelarSolicitud';
import { DialogoCobrarEfectivo } from './DialogoCobrarEfectivo';
import { BuscadorDeSolicitudes } from './BuscadorDeSolicitudes';
import { DialogoRegistrarComprobante } from './DialogoRegistrarComprobante';
import { DialogoAplicarCodigo, DialogoQuitarCodigo } from './DialogoCodigoDeSolicitud';
import { useSolicitudes } from './hooks';

const TEXTO_DEL_FILTRO: Readonly<Record<FiltroEstadoSolicitudes, string>> = {
  ACTIVAS: 'Activas',
  VENCIDAS: 'Vencidas',
  CANCELADAS: 'Canceladas',
  CONFIRMADAS: 'Confirmadas',
  TODAS: 'Todas',
};

const SIN_SOLICITUDES: Readonly<Record<FiltroEstadoSolicitudes, string>> = {
  ACTIVAS: 'No hay solicitudes activas.',
  VENCIDAS: 'No hay solicitudes vencidas.',
  CANCELADAS: 'No hay solicitudes canceladas.',
  CONFIRMADAS: 'No hay solicitudes confirmadas.',
  TODAS: 'Todavía no hay solicitudes.',
};

/**
 * `/panel/solicitudes`: las solicitudes de inscripción de la academia, para cobrarlas en efectivo o registrar su Yape o transferencia, ajustar su monto (solo el administrador),
 * imprimir el ticket de las pagadas y cancelarlas si hace falta (HU-01, HU-07, HU-34). `ADMIN` y `SECRETARIA`.
 */
export function PaginaSolicitudes() {
  return (
    <RequierePermiso permiso="REGISTRAR_INSCRIPCION_Y_COBRO">
      <ContenidoSolicitudes />
    </RequierePermiso>
  );
}

function ContenidoSolicitudes() {
  useAnchoDePagina('amplio');
  const [filtro, setFiltro] = useState<FiltroEstadoSolicitudes>('ACTIVAS');
  const usuario = useUsuario();
  const puedeAjustar = puede(usuario.rol, 'AJUSTAR_MONTO_COBRO');
  const puedeVerificar = puede(usuario.rol, 'VERIFICAR_PAGOS');
  const [aCancelar, setACancelar] = useState<SolicitudPanel | null>(null);
  const [aCobrar, setACobrar] = useState<SolicitudPanel | null>(null);
  const [aRegistrar, setARegistrar] = useState<SolicitudPanel | null>(null);
  const [aAjustar, setAAjustar] = useState<SolicitudPanel | null>(null);
  const [aFotografiar, setAFotografiar] = useState<SolicitudPanel | null>(null);
  const [aAplicarCodigo, setAAplicarCodigo] = useState<SolicitudPanel | null>(null);
  const [aQuitarCodigo, setAQuitarCodigo] = useState<SolicitudPanel | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const [buscar, setBuscar] = useState('');
  const consulta = useSolicitudes(filtro, buscar);
  useAlPerderSesion(consulta.error);
  const solicitudes = consulta.data;

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <h1 className="titulo-pagina">Solicitudes de inscripción</h1>
      <p className="max-w-4xl text-pizarra">
        Lo que enviaron los clientes desde el formulario. En recepción cobra en efectivo (con tu caja de hoy abierta) o
        registra el comprobante de Yape o transferencia, que queda en «Pagos por verificar» para aprobarlo. Una
        solicitud sin pagar guarda sus cupos hasta que vence su reserva; si el cliente ya no va a venir, cancélala para
        liberar el cupo.
      </p>

      <div role="group" aria-label="Filtrar por estado" className={ESTILO_SEGMENTADO}>
        {FILTROS_ESTADO_SOLICITUDES.map((opcion) => (
          <button
            key={opcion}
            type="button"
            aria-pressed={opcion === filtro}
            onClick={() => {
              setFiltro(opcion);
              setHecho(null);
            }}
            className={estiloSegmento(opcion === filtro)}
          >
            {TEXTO_DEL_FILTRO[opcion]}
          </button>
        ))}
      </div>

      <BuscadorDeSolicitudes
        buscar={buscar}
        alBuscar={(texto) => {
          setBuscar(texto);
          setHecho(null);
        }}
      />

      {hecho ? (
        <p role="status" className="rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito">
          {hecho}
        </p>
      ) : null}

      {solicitudes ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar la lista. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          {solicitudes.length === 0 ? (
            <p className="tarjeta p-6 text-center text-pizarra">
              {buscar ? `No hay solicitudes que coincidan con «${buscar}».` : SIN_SOLICITUDES[filtro]}
            </p>
          ) : (
            <ul aria-label="Solicitudes" className="grid gap-4 lg:grid-cols-2">
              {solicitudes.map((solicitud, indice) => (
                <li key={solicitud.id} className="animate-entrar" style={retrasoEscalonado(indice)}>
                  <TarjetaSolicitud
                    solicitud={solicitud}
                    puedeAjustar={puedeAjustar}
                    puedeVerificar={puedeVerificar}
                    alCancelar={() => {
                      setHecho(null);
                      setACancelar(solicitud);
                    }}
                    alCobrar={() => {
                      setHecho(null);
                      setACobrar(solicitud);
                    }}
                    alRegistrarComprobante={() => {
                      setHecho(null);
                      setARegistrar(solicitud);
                    }}
                    alAjustar={() => {
                      setHecho(null);
                      setAAjustar(solicitud);
                    }}
                    alAgregarFoto={() => {
                      setHecho(null);
                      setAFotografiar(solicitud);
                    }}
                    alAplicarCodigo={() => {
                      setHecho(null);
                      setAAplicarCodigo(solicitud);
                    }}
                    alQuitarCodigo={() => {
                      setHecho(null);
                      setAQuitarCodigo(solicitud);
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
          {solicitudes.length >= TOPE_DE_LA_LISTA ? (
            <p className="text-sm text-pizarra">Se muestran las {TOPE_DE_LA_LISTA} más recientes.</p>
          ) : null}
        </>
      ) : consulta.isError ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) ? null : (
            <Alerta>No se pudieron cargar las solicitudes. {mensajeGeneral(consulta.error)}</Alerta>
          )}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : (
        <Cargando texto="Cargando solicitudes…" />
      )}

      {aCancelar ? (
        <DialogoCancelarSolicitud
          key={aCancelar.id}
          solicitud={aCancelar}
          alCerrar={() => setACancelar(null)}
          alCancelar={(hecha) => {
            setHecho(`Solicitud ${hecha.codigo} cancelada. El cupo quedó libre.`);
            setACancelar(null);
          }}
        />
      ) : null}

      {aCobrar ? (
        <DialogoCobrarEfectivo key={aCobrar.id} solicitud={aCobrar} alCerrar={() => setACobrar(null)} />
      ) : null}

      {aRegistrar ? (
        <DialogoRegistrarComprobante
          key={aRegistrar.id}
          solicitud={aRegistrar}
          puedeVerificar={puedeVerificar}
          alCerrar={() => setARegistrar(null)}
        />
      ) : null}

      {aAjustar ? (
        <DialogoAjustarMonto
          key={aAjustar.id}
          solicitud={aAjustar}
          alCerrar={() => setAAjustar(null)}
          alAjustar={(ajustada) => {
            setHecho(`Monto de la solicitud ${ajustada.codigo} ajustado a ${formatearSoles(ajustada.monto)}.`);
            setAAjustar(null);
          }}
        />
      ) : null}

      {aAplicarCodigo ? (
        <DialogoAplicarCodigo
          key={aAplicarCodigo.id}
          solicitud={aAplicarCodigo}
          alCerrar={() => setAAplicarCodigo(null)}
          alCambiar={(cambiada) => {
            setHecho(
              `Código ${cambiada.descuento?.codigo ?? ''} aplicado a la solicitud ${cambiada.codigo}. El total es ${formatearSoles(cambiada.monto)}.`,
            );
            setAAplicarCodigo(null);
          }}
        />
      ) : null}

      {aQuitarCodigo ? (
        <DialogoQuitarCodigo
          key={aQuitarCodigo.id}
          solicitud={aQuitarCodigo}
          alCerrar={() => setAQuitarCodigo(null)}
          alCambiar={(cambiada) => {
            setHecho(
              `Se quitó el código de la solicitud ${cambiada.codigo}. El total es ${formatearSoles(cambiada.monto)}.`,
            );
            setAQuitarCodigo(null);
          }}
        />
      ) : null}

      {aFotografiar ? (
        <DialogoFoto
          key={aFotografiar.id}
          titulo="Agregar foto"
          destino={{ tipo: 'solicitud', id: aFotografiar.id }}
          nombre={`${aFotografiar.nombres} ${aFotografiar.apellidos}`}
          alCerrar={() => setAFotografiar(null)}
          alGuardar={() => {
            setHecho(`Se guardó la foto de la solicitud ${aFotografiar.codigo}.`);
            setAFotografiar(null);
          }}
        />
      ) : null}
    </div>
  );
}

interface PropiedadesTarjeta {
  solicitud: SolicitudPanel;
  puedeAjustar: boolean;
  puedeVerificar: boolean;
  alCancelar: () => void;
  alCobrar: () => void;
  alRegistrarComprobante: () => void;
  alAjustar: () => void;
  alAgregarFoto: () => void;
  alAplicarCodigo: () => void;
  alQuitarCodigo: () => void;
}

function TarjetaSolicitud({
  solicitud,
  puedeAjustar,
  puedeVerificar,
  alCancelar,
  alCobrar,
  alRegistrarComprobante,
  alAjustar,
  alAgregarFoto,
  alAplicarCodigo,
  alQuitarCodigo,
}: PropiedadesTarjeta) {
  const estado = ESTADO_EN_PALABRAS[solicitud.estado];
  const sePuedeCancelar = solicitud.estado === 'PENDIENTE_PAGO' || solicitud.estado === 'VENCIDA';
  // Una `PAGO_RECHAZADO` también se cobra en efectivo (criterio 54, 007b): la persona viene a pagar en recepción.
  const sePuedeCobrar = solicitud.estado === 'PENDIENTE_PAGO' || solicitud.estado === 'PAGO_RECHAZADO';
  // Con un comprobante en revisión no se cobra ni se cancela: se aprueba o se rechaza en la bandeja de pagos.
  const enRevision = solicitud.estado === 'EN_VERIFICACION';
  const sePuedeAjustar = solicitud.estado === 'PENDIENTE_PAGO';
  // La foto se agrega mientras la solicitud está activa o ya confirmada (criterio 23 de 008b); una vencida o cancelada ya no la admite.
  const sePuedeFotografiar = sePuedeCobrar || enRevision || solicitud.estado === 'CONFIRMADA';
  const ticket = solicitud.estado === 'CONFIRMADA' && solicitud.pago?.estado === 'CONFIRMADO' ? solicitud.pago : null;
  return (
    <article aria-label={`Solicitud ${solicitud.codigo}`} className="tarjeta h-full space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="titulo-tarjeta break-words font-mono tracking-wider tabular-nums">{solicitud.codigo}</p>
          <p className="break-words font-semibold text-noche">
            {solicitud.nombres} {solicitud.apellidos}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {solicitud.menorDeEdad ? <Insignia color="azul">Menor de edad</Insignia> : null}
          <Insignia color={estado.color} latido={solicitud.estado === 'EN_VERIFICACION'}>
            {estado.titulo}
          </Insignia>
        </div>
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="font-semibold text-pizarra">DNI</dt>
        <dd className="tabular-nums text-noche">{solicitud.dni}</dd>
        <dt className="font-semibold text-pizarra">Teléfono</dt>
        <dd className="text-noche">
          <a
            href={enlaceTelefono(solicitud.telefono)}
            className="inline-flex min-h-11 items-center rounded-control tabular-nums text-aqua-profundo underline hover:text-aqua-oscuro"
          >
            {solicitud.telefono}
          </a>
        </dd>
        <dt className="font-semibold text-pizarra">Plan</dt>
        <dd className="break-words text-noche">{solicitud.plan.nombre}</dd>
        <dt className="font-semibold text-pizarra">Mes</dt>
        <dd className="text-noche">
          {formatearMesDeInscripcion(solicitud.mes)} ({solicitud.clasesTotales} clases)
        </dd>
        <dt className="font-semibold text-pizarra">Días y horas</dt>
        <dd className="tabular-nums text-noche">
          <ul>
            {solicitud.clases.map((clase) => (
              <li key={`${clase.diaSemana}-${clase.horaInicio}`}>
                {NOMBRE_DIA[clase.diaSemana]} de {clase.horaInicio} a {clase.horaFin} ({NOMBRE_NIVEL[clase.nivel]})
                {clase.id === null ? <span className="font-medium text-atencion"> · {SIN_ENTRENADOR}</span> : null}
              </li>
            ))}
          </ul>
        </dd>
        <dt className="font-semibold text-pizarra">Total</dt>
        <dd className="text-lg font-extrabold tabular-nums text-noche">{formatearSoles(solicitud.monto)}</dd>
        {solicitud.reservaVenceEn ? (
          <>
            <dt className="font-semibold text-pizarra">Reserva hasta</dt>
            <dd className="tabular-nums text-noche">{formatearFechaHora(solicitud.reservaVenceEn)}</dd>
          </>
        ) : null}
        {solicitud.descuento ? (
          <>
            <dt className="font-semibold text-pizarra">Descuento</dt>
            <dd>
              <LineasDeDescuento descuento={solicitud.descuento} className="max-w-xs" />
            </dd>
          </>
        ) : null}
        {solicitud.ajuste ? (
          <>
            <dt className="font-semibold text-pizarra">Ajuste</dt>
            <dd className="break-words text-noche">
              Monto ajustado por el administrador (calculado: {formatearSoles(solicitud.ajuste.montoCalculado)}).
              Motivo: {solicitud.ajuste.motivo}
            </dd>
          </>
        ) : null}
        {solicitud.pago ? (
          <>
            <dt className="font-semibold text-pizarra">Pago</dt>
            <dd className="break-words tabular-nums text-noche">
              <ResumenDelPago pago={solicitud.pago} />
            </dd>
          </>
        ) : null}
        <dt className="font-semibold text-pizarra">Creada</dt>
        <dd className="tabular-nums text-noche">{formatearFechaHora(solicitud.creadaEn)}</dd>
      </dl>

      {sePuedeCobrar || sePuedeCancelar || sePuedeFotografiar || ticket || (enRevision && puedeVerificar) ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
          {sePuedeCancelar ? (
            <button
              type="button"
              onClick={alCancelar}
              aria-label={`Cancelar la solicitud ${solicitud.codigo}`}
              className={ESTILO_BOTON.secundario}
            >
              Cancelar
            </button>
          ) : null}
          {sePuedeFotografiar ? (
            <button
              type="button"
              onClick={alAgregarFoto}
              aria-label={`Agregar la foto de la solicitud ${solicitud.codigo}`}
              className={ESTILO_BOTON.secundario}
            >
              Agregar la foto
            </button>
          ) : null}
          {sePuedeCobrar && solicitud.descuento ? (
            <button
              type="button"
              onClick={alQuitarCodigo}
              aria-label={`Quitar el código de la solicitud ${solicitud.codigo}`}
              className={ESTILO_BOTON.secundario}
            >
              Quitar el código
            </button>
          ) : null}
          {sePuedeCobrar ? (
            <button
              type="button"
              onClick={alAplicarCodigo}
              aria-label={`Aplicar un código a la solicitud ${solicitud.codigo}`}
              className={ESTILO_BOTON.secundario}
            >
              Aplicar un código
            </button>
          ) : null}
          {sePuedeAjustar && puedeAjustar ? (
            <button
              type="button"
              onClick={alAjustar}
              aria-label={`Ajustar el monto de la solicitud ${solicitud.codigo}`}
              className={ESTILO_BOTON.secundario}
            >
              Ajustar el monto
            </button>
          ) : null}
          {sePuedeCobrar ? (
            <button
              type="button"
              onClick={alRegistrarComprobante}
              aria-label={`Registrar el Yape o la transferencia de la solicitud ${solicitud.codigo}`}
              className={ESTILO_BOTON.secundario}
            >
              Registrar el Yape o la transferencia
            </button>
          ) : null}
          {sePuedeCobrar ? (
            <button
              type="button"
              onClick={alCobrar}
              aria-label={`Cobrar en efectivo la solicitud ${solicitud.codigo}`}
              className={ESTILO_BOTON.primario}
            >
              Cobrar en efectivo
            </button>
          ) : null}
          {enRevision && puedeVerificar ? (
            <Link
              to="/panel/pagos"
              aria-label={`Verificar el comprobante de la solicitud ${solicitud.codigo}`}
              className={ESTILO_BOTON.primario}
            >
              Verificar el comprobante
            </Link>
          ) : null}
          {ticket ? (
            <Link
              to={`/panel/pagos/${encodeURIComponent(ticket.id)}/ticket`}
              aria-label={`Imprimir el ticket de la solicitud ${solicitud.codigo}`}
              className={ESTILO_BOTON.secundario}
            >
              Imprimir el ticket
            </Link>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

/** El último pago de la matrícula en una línea: método, estado, cuándo y, si lo hay, el número de operación, el motivo del rechazo y el ticket. */
function ResumenDelPago({ pago }: { pago: NonNullable<SolicitudPanel['pago']> }) {
  const cuando = pago.verificadoEn ?? pago.registradoEn;
  return (
    <>
      {ETIQUETA_METODO[pago.metodo]} · {ESTADO_DE_PAGO_EN_PALABRAS[pago.estado]} el {formatearFechaHora(cuando)}
      {pago.numeroTicket !== null ? ` · Ticket N.º ${pago.numeroTicket}` : ''}
      {pago.numeroOperacion ? ` · Operación ${pago.numeroOperacion}` : ''}
      {pago.motivoRechazo ? ` · Motivo del rechazo: ${pago.motivoRechazo}` : ''}
    </>
  );
}
