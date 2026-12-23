import { type DescuentoAplicado, puede, type RespuestaInscripcionCreada } from '@aquagestion/contratos';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Alerta, Aviso, ESTILO_BOTON, IconoResultado } from '../../componentes/ui';
import { formatearFechaHora, formatearMesDesde } from '../../lib/fechas';
import { formatearSoles } from '../../lib/dinero';
import { frasePorTelefono } from '../../componentes/Telefono';
import { useQrDeSolicitud } from '../qr-yape/hooks';
import { DatosDePago, hayDatosDePago } from '../seguimiento/DatosDePago';
import { BloqueWhatsApp } from '../seguimiento/EnlaceWhatsApp';
import { useSolicitudPorToken } from '../seguimiento/hooks';
import { useSesionAcademia } from '../sesion/hooks';
import { CuadroDeMonto } from './pasos/PasoResumen';

type Solicitud = RespuestaInscripcionCreada['solicitud'];

function BotonCopiar({ texto, etiqueta }: { texto: string; etiqueta: string }) {
  const [estado, setEstado] = useState<'inicial' | 'copiado' | 'fallo'>('inicial');
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setEstado('copiado');
    } catch {
      setEstado('fallo');
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => void copiar()} className={ESTILO_BOTON.secundario}>
        {etiqueta}
      </button>
      {estado === 'copiado' ? (
        <span role="status" className="text-sm font-medium text-exito">
          Copiado
        </span>
      ) : null}
      {estado === 'fallo' ? (
        <span role="status" className="text-sm font-medium text-error">
          No se pudo copiar. Selecciona el texto y cópialo.
        </span>
      ) : null}
    </div>
  );
}

/**
 * Para quien inscribe desde recepción (hay una sesión de `ADMIN` o `SECRETARIA` de esta academia, spec 007a, criterio 34): un enlace a las
 * solicitudes, donde se cobra en efectivo o se registra el Yape o la transferencia. Un cliente sin sesión no ve nada de esto.
 */
function EnlaceDeRecepcion() {
  const { nombreCorto = '' } = useParams();
  const sesion = useSesionAcademia();
  const usuario = sesion.data?.usuario;
  if (
    !usuario ||
    usuario.academia.nombreCorto !== nombreCorto ||
    usuario.debeCambiarClave ||
    !puede(usuario.rol, 'REGISTRAR_INSCRIPCION_Y_COBRO')
  ) {
    return null;
  }
  return (
    <section aria-label="Recepción" className="tarjeta space-y-3 p-4">
      <p className="text-noche">
        Inscribiste desde recepción. En las solicitudes del panel cobras en efectivo (con tu caja de hoy abierta) o
        registras el Yape o la transferencia.
      </p>
      <Link to="/panel/solicitudes" className={ESTILO_BOTON.primario}>
        Ir a cobrar en las solicitudes
      </Link>
    </section>
  );
}

/**
 * Cómo pagar (criterio 29 de 023, D-34 P8; lote 037b, criterio 5.1): arriba el WhatsApp de la academia y después el Yape, con su QR, y la
 * cuenta bancaria. Pide la consulta del seguimiento con el token que la página ya tiene en memoria (DT-8): no lo guarda en el navegador ni
 * en la dirección. Mientras carga, o si la consulta falla, no muestra nada: la confirmación se ve sin estos bloques.
 */
function DatosParaPagar({ token }: { token: string }) {
  const { nombreCorto = '' } = useParams();
  const consulta = useSolicitudPorToken(nombreCorto, token);
  const respuesta = consulta.data;
  const datos = respuesta?.academia.datosDePago;
  const qr = useQrDeSolicitud(nombreCorto, token, datos?.qrYape === true, consulta.dataUpdatedAt);
  if (!respuesta) return null;
  const { solicitud, academia } = respuesta;
  if (solicitud.estado !== 'PENDIENTE_PAGO' && solicitud.estado !== 'PAGO_RECHAZADO') return null;
  return (
    <>
      <BloqueWhatsApp
        whatsappComprobantes={datos?.whatsappComprobantes}
        telefono={academia.telefono}
        mensaje={{ codigo: solicitud.codigo, nombre: solicitud.nombres, monto: solicitud.monto }}
        className="tarjeta"
      />
      {hayDatosDePago(datos, qr) ? (
        <section aria-label="Cómo pagar" className="tarjeta space-y-3 p-4">
          <h2 className="titulo-seccion">Paga con Yape o transferencia</h2>
          <p className="text-sm text-noche">Cuando pagues, envía el comprobante desde el enlace de seguimiento.</p>
          <DatosDePago datos={datos} qr={qr} academia={academia.nombre} nivel="h3" />
        </section>
      ) : datos?.qrYape ? (
        // El QR era el único dato de pago y su imagen falló. Aquí no hay «Actualizar»: se pide de nuevo al abrir el seguimiento.
        <p className="text-sm break-words text-pizarra">
          No pudimos mostrar el QR de Yape. Ábrelo desde tu enlace de seguimiento
          {academia.telefono ? ` o llama a la academia al ${academia.telefono}` : ''}.
        </p>
      ) : null}
    </>
  );
}

/** Cómo va la foto que se subió con la solicitud: `null` si no se eligió ninguna. */
export type EstadoDeLaFoto = 'subiendo' | 'cargada' | 'fallo' | null;

/**
 * Al terminar (201): el código y el enlace de seguimiento, con un aviso para guardarlos y un botón para copiarlos (criterio 43, D-05). El
 * enlace lleva el token, que solo se ve aquí y en el correo: no se guarda en ninguna parte del navegador. Si la foto falla, la solicitud
 * sigue creada y el código y el enlace se ven igual: la foto se puede subir desde el seguimiento (criterio 43).
 */
export function ConfirmacionInscripcion({
  solicitud,
  descuento = null,
  telefono,
  foto = null,
}: {
  solicitud: Solicitud;
  /** El descuento del código que usó la persona, si usó uno (015, DT-22): el 201 lo trae junto a la solicitud. */
  descuento?: DescuentoAplicado | null;
  telefono: string | null;
  foto?: EstadoDeLaFoto;
}) {
  const enlaceCompleto = `${window.location.origin}${solicitud.enlace}`;
  return (
    <div className="space-y-5">
      <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:text-left">
        <IconoResultado tipo="exito" className="size-16 shrink-0" />
        <h1 className="titulo-pagina">Tu solicitud quedó registrada</h1>
      </div>
      {foto === 'subiendo' ? (
        <p role="status" className="text-noche">
          Subiendo tu foto…
        </p>
      ) : null}
      {foto === 'cargada' ? (
        <p role="status" className="font-medium text-exito">
          Foto cargada.
        </p>
      ) : null}
      {foto === 'fallo' ? (
        <Alerta>
          Tu solicitud quedó creada, pero no pudimos subir la foto. Puedes subirla desde el enlace de seguimiento.
          {frasePorTelefono(telefono)}
        </Alerta>
      ) : null}

      <EnlaceDeRecepcion />

      <DatosParaPagar token={solicitud.token} />

      <CuadroDeMonto cotizacion={solicitud.cotizacion} descuento={descuento} />

      <p className="text-noche">
        Tu inscripción es para:{' '}
        <strong>{formatearMesDesde(solicitud.cotizacion.mes, solicitud.cotizacion.fechaInicio)}</strong>.
      </p>

      <p className="text-noche">
        Tu cupo queda reservado 24 horas o hasta fin de mes, lo que ocurra primero: hasta el{' '}
        {formatearFechaHora(solicitud.reservaVenceEn)} (hora de Lima).
      </p>
      <p className="text-noche">
        Paga {formatearSoles(descuento ? descuento.total : solicitud.cotizacion.monto)} en recepción o por Yape o
        transferencia antes de esa hora para confirmar tu inscripción; si no, el cupo se libera.
        {frasePorTelefono(telefono)}
      </p>

      <Aviso>
        <strong>Guarda tu código y tu enlace.</strong> Son la única forma de seguir tu solicitud. No compartas el
        enlace: da acceso a tu información.
      </Aviso>

      <section aria-label="Tu código" className="tarjeta destacada space-y-2 p-4">
        <p className="text-sm text-pizarra">Código de la solicitud</p>
        <p className="font-mono text-3xl font-bold tracking-wider text-noche tabular-nums">{solicitud.codigo}</p>
        <BotonCopiar texto={solicitud.codigo} etiqueta="Copiar código" />
      </section>

      <section aria-label="Tu enlace" className="tarjeta space-y-3 p-4">
        <p className="text-sm text-pizarra">Enlace de seguimiento</p>
        <p className="hundido p-3 font-mono text-sm break-all text-noche">{enlaceCompleto}</p>
        <BotonCopiar texto={enlaceCompleto} etiqueta="Copiar enlace" />
        <Link to={solicitud.enlace} className={ESTILO_BOTON.secundario}>
          Ver el seguimiento de mi solicitud
        </Link>
      </section>
    </div>
  );
}
