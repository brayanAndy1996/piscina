import { datosComprobanteSchema, type Pago, type SolicitudPanel } from '@aquagestion/contratos';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Aviso, CampoSelect, CampoTexto, ESTILO_BOTON, IconoResultado, Modal } from '../../componentes/ui';
import { formatearSoles, sonMismoMonto } from '../../lib/dinero';
import { erroresPorCampo } from '../../lib/errores';
import { formatearFechaCalendario, hoyEnLima } from '../../lib/fechas';
import { nuevaClaveUuid } from '../../lib/uuid';
import { LineasDeDescuento } from '../descuentos/LineasDeDescuento';
import { CampoFoto } from '../foto/CampoFoto';
import { useFotoElegida } from '../foto/hooks';
import { FOTO_MEGABYTES_MAXIMOS } from '../foto/validacion';
import { BotonQrDeRecepcion } from '../qr-yape/BotonQrDeRecepcion';
import { useQrDeRecepcion } from '../qr-yape/hooks';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useRegistrarComprobante } from './hooks';
import {
  campoDelErrorDeRegistro,
  detallesDeError,
  esRegistroSinSalida,
  mensajeDeRegistroDeComprobante,
} from './mensajes';

type Metodo = 'YAPE' | 'TRANSFERENCIA';
type CampoComprobante = 'numeroOperacion' | 'monto' | 'fechaOperacion';

const METODOS: readonly { valor: Metodo; etiqueta: string }[] = [
  { valor: 'YAPE', etiqueta: 'Yape' },
  { valor: 'TRANSFERENCIA', etiqueta: 'Transferencia bancaria' },
];

const NOMBRE_COMPROBANTE = {
  vistaPrevia: 'Vista previa de la imagen del comprobante',
  cambiar: 'Cambiar la imagen',
  quitar: 'Quitar la imagen',
};

/** Lo que queda a la vista cuando el registro terminó: el pago por verificar y la solicitud ya en `EN_VERIFICACION`. */
interface Registro {
  pago: Pago;
  solicitud: SolicitudPanel;
  repetida: boolean;
}

interface Propiedades {
  solicitud: SolicitudPanel;
  /** Con `VERIFICAR_PAGOS`, el resultado ofrece ir a «Pagos por verificar». */
  puedeVerificar: boolean;
  alCerrar: () => void;
}

/**
 * «Registrar Yape o transferencia» de una solicitud (023a, criterio 20, HU-07 a HU-09, D-34): quien atiende en recepción sube la foto del
 * comprobante con el número de operación, el monto y la fecha; el pago queda en «Pagos por verificar» como cualquier otro y el ingreso entra a
 * la caja al aprobarlo, así que aquí no se pide la caja abierta. El total es el de la solicitud: la web lo muestra y lo escribe en el monto, pero
 * lo decide la API (`MONTO_DISTINTO` trae el total actual). La clave de idempotencia se genera al abrir y no cambia entre intentos; mientras el
 * envío va en camino no se manda otro, así que un doble clic no registra dos pagos.
 */
export function DialogoRegistrarComprobante({ solicitud, puedeVerificar, alCerrar }: Propiedades) {
  const [clave] = useState(nuevaClaveUuid);
  const [metodo, setMetodo] = useState<Metodo>('YAPE');
  // El total que se ve: el de la solicitud, o el nuevo si la API avisa que cambió (nunca se registra un monto que quien atiende no vio).
  const [total, setTotal] = useState(solicitud.monto);
  const [montoEscrito, setMontoEscrito] = useState<string | null>(null);
  const [numeroOperacion, setNumeroOperacion] = useState('');
  const [fechaOperacion, setFechaOperacion] = useState(hoyEnLima());
  const [errores, setErrores] = useState<Partial<Record<CampoComprobante, string>>>({});
  const [faltaImagen, setFaltaImagen] = useState(false);
  const [hecho, setHecho] = useState<Registro | null>(null);
  const elegida = useFotoElegida();
  const enCurso = useRef(false);
  const registrar = useRegistrarComprobante();
  useAlPerderSesion(registrar.error);
  const urlDelQr = useQrDeRecepcion(metodo === 'YAPE');

  const pendiente = registrar.isPending;
  const falla: unknown = registrar.isError ? registrar.error : null;
  const sinSalida = registrar.isError && esRegistroSinSalida(registrar.error);
  const hoy = hoyEnLima();
  // La fecha de la operación no puede ser anterior al día de Lima en que se creó la solicitud (criterio 9).
  const fechaMinima = hoyEnLima(new Date(solicitud.creadaEn));
  const monto = montoEscrito ?? total;
  // Los errores del monto, el número y la fecha se avisan dentro de su campo y no se repiten abajo.
  const errorGeneral =
    registrar.isError &&
    campoDelErrorDeRegistro(registrar.error) === null &&
    !esErrorDeApi(registrar.error, 401) &&
    !esErrorDeCambioDeSesion(registrar.error);

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  const alFallar = (error: unknown) => {
    // El total que se ve pasa a ser el nuevo: el próximo envío lleva lo que la persona acaba de leer.
    const delServidor: Partial<Record<CampoComprobante, string>> = {};
    if (esErrorDeApi(error, 409, 'MONTO_DISTINTO')) {
      const nuevo = detallesDeError(error).total;
      if (nuevo) {
        setTotal(nuevo);
        setMontoEscrito(null);
      }
      delServidor.monto = mensajeDeRegistroDeComprobante(error);
    }
    if (esErrorDeApi(error, 409, 'NUMERO_OPERACION_YA_USADO')) {
      delServidor.numeroOperacion = mensajeDeRegistroDeComprobante(error);
    }
    for (const { campo, mensaje } of erroresPorCampo(error)) {
      if (campo === 'numeroOperacion' || campo === 'monto' || campo === 'fechaOperacion') delServidor[campo] = mensaje;
    }
    if (Object.keys(delServidor).length > 0) setErrores((anteriores) => ({ ...anteriores, ...delServidor }));
  };

  const enviar = () => {
    // Dos clics en el mismo paso, antes de que el botón se pinte desactivado: el segundo no envía nada.
    if (enCurso.current || pendiente || sinSalida) return;
    const archivo = elegida.foto?.archivo;
    setFaltaImagen(!archivo);
    const problemas: Partial<Record<CampoComprobante, string>> = {};
    if (fechaOperacion === '') problemas.fechaOperacion = 'Elige la fecha de la operación.';
    else if (fechaOperacion > hoy) problemas.fechaOperacion = 'La fecha de la operación no puede ser posterior a hoy.';
    else if (fechaOperacion < fechaMinima) {
      problemas.fechaOperacion = `La fecha de la operación no puede ser anterior al ${formatearFechaCalendario(fechaMinima)}.`;
    }
    const datos = datosComprobanteSchema.safeParse({
      claveIdempotencia: clave,
      metodo,
      numeroOperacion,
      monto: monto.trim(),
      fechaOperacion,
    });
    if (!datos.success) {
      for (const problema of datos.error.issues) {
        const campo = problema.path[0];
        if ((campo === 'numeroOperacion' || campo === 'monto' || campo === 'fechaOperacion') && !problemas[campo]) {
          problemas[campo] = problema.message;
        }
      }
    }
    setErrores(problemas);
    if (!archivo || !datos.success || Object.keys(problemas).length > 0) return;
    enCurso.current = true;
    registrar.mutate(
      { id: solicitud.id, datos: datos.data, archivo },
      {
        onSuccess: (respuesta) => {
          elegida.elegir(null);
          setHecho(respuesta);
        },
        onError: alFallar,
        onSettled: () => {
          enCurso.current = false;
        },
      },
    );
  };

  if (hecho) return <ResultadoDelRegistro registro={hecho} puedeVerificar={puedeVerificar} alCerrar={alCerrar} />;

  return (
    <Modal titulo={`Registrar Yape o transferencia: ${solicitud.codigo}`} alCerrar={cerrar} ancho="amplio">
      <form
        noValidate
        onSubmit={(evento) => {
          evento.preventDefault();
          enviar();
        }}
        className="mt-2 space-y-4"
      >
        <div className="space-y-1 text-pizarra">
          <p>
            Cliente:{' '}
            <strong className="break-words text-noche">
              {solicitud.nombres} {solicitud.apellidos}
            </strong>
          </p>
          <p>Plan: {solicitud.plan.nombre}</p>
        </div>
        <p className="hundido p-4 text-center">
          <span className="block text-sm text-pizarra">Total a pagar</span>
          <span className="block text-3xl font-extrabold tabular-nums text-noche">{formatearSoles(total)}</span>
          <span className="block text-sm text-pizarra">El precio ya incluye IGV.</span>
        </p>
        {/* Las líneas del descuento solo se muestran si siguen siendo las del total que se va a registrar (un MONTO_DISTINTO trae un total nuevo). */}
        {solicitud.descuento && sonMismoMonto(total, solicitud.descuento.total) ? (
          <LineasDeDescuento descuento={solicitud.descuento} className="tarjeta p-3" />
        ) : null}

        <p className="text-sm text-pizarra">
          El comprobante queda en «Pagos por verificar» hasta que se apruebe; el ingreso entra a tu caja abierta en ese
          momento, así que no hace falta abrirla para registrarlo.
        </p>

        <fieldset disabled={pendiente} className="min-w-0 space-y-4">
          <legend className="sr-only">Datos del comprobante</legend>
          <CampoSelect
            etiqueta="Método de pago"
            value={metodo}
            onChange={(evento) => setMetodo(evento.target.value === 'TRANSFERENCIA' ? 'TRANSFERENCIA' : 'YAPE')}
          >
            {METODOS.map((opcion) => (
              <option key={opcion.valor} value={opcion.valor}>
                {opcion.etiqueta}
              </option>
            ))}
          </CampoSelect>
          <BotonQrDeRecepcion url={urlDelQr} />
          <CampoTexto
            etiqueta="Número de operación"
            autoComplete="off"
            autoCapitalize="characters"
            ayuda="Lo ves en el comprobante del Yape o de la transferencia."
            value={numeroOperacion}
            onChange={(evento) => {
              setNumeroOperacion(evento.target.value);
              setErrores((anteriores) => ({ ...anteriores, numeroOperacion: undefined }));
            }}
            error={errores.numeroOperacion}
          />
          <CampoTexto
            etiqueta="Monto pagado (S/)"
            inputMode="decimal"
            autoComplete="off"
            ayuda={`Debe ser igual al total a pagar: ${formatearSoles(total)}.`}
            value={monto}
            onChange={(evento) => {
              setMontoEscrito(evento.target.value);
              setErrores((anteriores) => ({ ...anteriores, monto: undefined }));
            }}
            error={errores.monto}
          />
          <CampoTexto
            etiqueta="Fecha de la operación"
            type="date"
            min={fechaMinima}
            max={hoy}
            value={fechaOperacion}
            onChange={(evento) => {
              setFechaOperacion(evento.target.value);
              setErrores((anteriores) => ({ ...anteriores, fechaOperacion: undefined }));
            }}
            error={errores.fechaOperacion}
          />
          <div>
            <CampoFoto
              foto={elegida.foto}
              aviso={elegida.aviso}
              alElegir={(archivo) => {
                setFaltaImagen(false);
                elegida.elegir(archivo);
              }}
              etiqueta="Imagen del comprobante (cámara o galería)"
              nombre={NOMBRE_COMPROBANTE}
            />
            <p className="mt-1 text-sm text-pizarra">JPG o PNG de hasta {FOTO_MEGABYTES_MAXIMOS} MB.</p>
            {faltaImagen && !elegida.foto ? (
              <p role="alert" className="mt-1 text-sm text-error">
                Elige la imagen del comprobante.
              </p>
            ) : null}
          </div>
        </fieldset>

        {errorGeneral ? <Alerta>{mensajeDeRegistroDeComprobante(falla)}</Alerta> : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button type="submit" disabled={pendiente || sinSalida} className={ESTILO_BOTON.primario}>
            {pendiente ? 'Registrando…' : 'Registrar comprobante'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Lo que queda a la vista cuando el registro terminó: el comprobante ya está por verificar. */
function ResultadoDelRegistro({
  registro,
  puedeVerificar,
  alCerrar,
}: {
  registro: Registro;
  puedeVerificar: boolean;
  alCerrar: () => void;
}) {
  const { pago, solicitud, repetida } = registro;
  return (
    <Modal titulo={`Comprobante de la solicitud ${solicitud.codigo}`} alCerrar={alCerrar}>
      <div className="mt-2 space-y-4">
        <div className="flex items-center gap-4 rounded-tarjeta border border-exito/30 bg-exito-fondo p-4">
          <IconoResultado tipo="exito" className="size-14 shrink-0" />
          <p role="status" className="min-w-0 flex-1 break-words font-semibold text-exito">
            Comprobante registrado. Queda en Pagos por verificar.
          </p>
        </div>
        <p className="break-words text-pizarra">
          {pago.metodo === 'YAPE' ? 'Yape' : 'Transferencia'} de{' '}
          <strong className="tabular-nums text-noche">{formatearSoles(pago.monto)}</strong> de {solicitud.nombres}{' '}
          {solicitud.apellidos}
          {pago.numeroOperacion ? ` · Operación ${pago.numeroOperacion}` : ''}. La reserva del cupo se mantiene mientras
          se revisa; al aprobarlo, la persona queda inscrita y el ingreso entra a tu caja abierta.
        </p>
        {repetida ? (
          <Aviso>Este comprobante ya estaba registrado con la misma clave: no se registró otra vez.</Aviso>
        ) : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={alCerrar} className={ESTILO_BOTON.secundario}>
            Cerrar
          </button>
          {puedeVerificar ? (
            <Link to="/panel/pagos" className={ESTILO_BOTON.primario}>
              Verificar ahora
            </Link>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
