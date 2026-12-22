import {
  type ClaseParticular,
  cobrarEnEfectivoSchema,
  datosComprobanteSchema,
  type Pago,
} from '@aquagestion/contratos';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import {
  Alerta,
  Aviso,
  CampoSelect,
  CampoTexto,
  Cargando,
  ESTILO_BOTON,
  IconoResultado,
  Modal,
} from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario, hoyEnLima } from '../../lib/fechas';
import { nuevaClaveUuid } from '../../lib/uuid';
import { CampoFoto } from '../foto/CampoFoto';
import { useFotoElegida } from '../foto/hooks';
import { FOTO_MEGABYTES_MAXIMOS } from '../foto/validacion';
import { useCajaDeHoyAbierta } from '../pagos/hooks';
import { BotonQrDeRecepcion } from '../qr-yape/BotonQrDeRecepcion';
import { useQrDeRecepcion } from '../qr-yape/hooks';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { fechaYHoraDeLaClase, nombreDeLaPersona, nombreDelEntrenador } from './etiquetas';
import { useCobrarClaseConComprobante, useCobrarClaseEnEfectivo } from './hooks';
import {
  esCambioDeMonto,
  esCobroDeClaseSinSalida,
  esErrorDeCajaAlCobrarClase,
  esErrorDeCampoDelComprobante,
  mensajeDeCobroDeClase,
  totalDelCobroDeClase,
} from './mensajes';

type Metodo = 'EFECTIVO' | 'YAPE' | 'TRANSFERENCIA';
type CampoComprobante = 'numeroOperacion' | 'monto' | 'fechaOperacion';

const METODOS: readonly { valor: Metodo; etiqueta: string }[] = [
  { valor: 'EFECTIVO', etiqueta: 'Efectivo' },
  { valor: 'YAPE', etiqueta: 'Yape' },
  { valor: 'TRANSFERENCIA', etiqueta: 'Transferencia bancaria' },
];

const NOMBRE_COMPROBANTE = {
  vistaPrevia: 'Vista previa de la imagen del comprobante',
  cambiar: 'Cambiar la imagen',
  quitar: 'Quitar la imagen',
};

interface Cobro {
  pago: Pago;
  claseParticular: ClaseParticular;
  repetida: boolean;
}

interface Propiedades {
  clase: ClaseParticular;
  alCerrar: () => void;
}

/**
 * «Cobrar» una clase particular autorizada (HU-24, criterios 19 a 21 de 016), con el flujo de la renovación: en efectivo (necesita la caja de
 * hoy abierta) o con el comprobante de Yape o transferencia, que queda en la bandeja de verificación. El total es el precio autorizado: la
 * web lo muestra y lo envía como `montoMostrado`, sin descuentos ni ajustes. La clave de idempotencia se genera al abrir y no cambia entre
 * intentos; mientras el envío va en camino no se manda otro, así que un doble clic no cobra dos veces.
 */
export function DialogoCobrarClase({ clase, alCerrar }: Propiedades) {
  const [clave] = useState(nuevaClaveUuid);
  const [metodo, setMetodo] = useState<Metodo>('EFECTIVO');
  // El total que se ve: el precio autorizado, o el nuevo si la API avisa que cambió (nunca se cobra un monto que quien cobra no vio).
  const [total, setTotal] = useState(clase.precio);
  const [hecho, setHecho] = useState<Cobro | null>(null);
  const [numeroOperacion, setNumeroOperacion] = useState('');
  const [montoEscrito, setMontoEscrito] = useState<string | null>(null);
  const [fechaOperacion, setFechaOperacion] = useState(hoyEnLima());
  const [errores, setErrores] = useState<Partial<Record<CampoComprobante, string>>>({});
  const [faltaImagen, setFaltaImagen] = useState(false);
  const elegida = useFotoElegida();
  const enCurso = useRef(false);

  const efectivo = useCobrarClaseEnEfectivo();
  const comprobante = useCobrarClaseConComprobante();
  const mutacion = metodo === 'EFECTIVO' ? efectivo : comprobante;
  const urlDelQr = useQrDeRecepcion(metodo === 'YAPE');
  const falla: unknown = mutacion.isError ? mutacion.error : null;
  const pendiente = mutacion.isPending;
  const { consulta: consultaCaja, caja, revisada, abierta, fallo } = useCajaDeHoyAbierta();
  useAlPerderSesion(consultaCaja.error, efectivo.error, comprobante.error);

  const sinSalida = mutacion.isError && esCobroDeClaseSinSalida(mutacion.error);
  const hoy = hoyEnLima();
  // La fecha de la operación no puede ser anterior al día de Lima en que se creó la clase (criterio 21).
  const fechaMinima = hoyEnLima(new Date(clase.creadaEn));
  const monto = montoEscrito ?? total;

  const avisoDeMonto = mutacion.isError && esCambioDeMonto(mutacion.error);
  const errorDeCaja = metodo === 'EFECTIVO' && mutacion.isError && esErrorDeCajaAlCobrarClase(mutacion.error);
  // En el comprobante, el monto, el número y la fecha se avisan dentro de su campo y no se repiten abajo.
  const enSuCampo =
    metodo !== 'EFECTIVO' &&
    mutacion.isError &&
    (esCambioDeMonto(mutacion.error) ||
      esErrorDeCampoDelComprobante(mutacion.error) ||
      erroresPorCampo(mutacion.error).length > 0);
  const errorGeneral =
    mutacion.isError &&
    !(metodo === 'EFECTIVO' && avisoDeMonto) &&
    !errorDeCaja &&
    !enSuCampo &&
    !esErrorDeApi(mutacion.error, 401) &&
    !esErrorDeCambioDeSesion(mutacion.error);

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  const limpiarResultado = () => {
    efectivo.reset();
    comprobante.reset();
    setErrores({});
  };

  const alFallar = (error: unknown) => {
    // El total que se ve pasa a ser el nuevo: el próximo envío lleva lo que la persona acaba de leer.
    const nuevo = totalDelCobroDeClase(error);
    if (nuevo) {
      setTotal(nuevo);
      setMontoEscrito(null);
      if (metodo !== 'EFECTIVO') setErrores({ monto: mensajeDeCobroDeClase(error) });
    }
    const delServidor: Partial<Record<CampoComprobante, string>> = {};
    if (esErrorDeApi(error, 409, 'NUMERO_OPERACION_YA_USADO'))
      delServidor.numeroOperacion = mensajeDeCobroDeClase(error);
    if (esErrorDeApi(error, 409, 'FECHA_OPERACION_NO_VALIDA'))
      delServidor.fechaOperacion = mensajeDeCobroDeClase(error);
    for (const { campo, mensaje } of erroresPorCampo(error)) {
      if (campo === 'numeroOperacion' || campo === 'monto' || campo === 'fechaOperacion') delServidor[campo] = mensaje;
    }
    if (Object.keys(delServidor).length > 0) setErrores((anteriores) => ({ ...anteriores, ...delServidor }));
  };

  const cobrarEnEfectivo = () => {
    // Dos clics en el mismo paso, antes de que el botón se pinte desactivado: el segundo no envía nada.
    if (enCurso.current || pendiente || !abierta) return;
    const datos = cobrarEnEfectivoSchema.safeParse({ claveIdempotencia: clave, montoMostrado: total });
    if (!datos.success) return;
    enCurso.current = true;
    efectivo.mutate(
      { id: clase.id, datos: datos.data },
      {
        onSuccess: setHecho,
        onError: alFallar,
        onSettled: () => {
          enCurso.current = false;
        },
      },
    );
  };

  const enviarComprobante = () => {
    if (enCurso.current || pendiente) return;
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
    comprobante.mutate(
      { id: clase.id, datos: datos.data, archivo },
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

  if (hecho) return <ResultadoDelCobro cobro={hecho} alCerrar={alCerrar} />;

  return (
    <Modal titulo="Cobrar la clase particular" alCerrar={cerrar} ancho="amplio">
      <form
        noValidate
        onSubmit={(evento) => {
          evento.preventDefault();
          if (metodo === 'EFECTIVO') cobrarEnEfectivo();
          else enviarComprobante();
        }}
        className="mt-2 space-y-4"
      >
        <div className="space-y-1 text-pizarra">
          <p>
            Persona: <strong className="break-words text-noche">{nombreDeLaPersona(clase)}</strong>
          </p>
          <p>
            {fechaYHoraDeLaClase(clase)} · Entrenador {nombreDelEntrenador(clase)}
          </p>
        </div>
        <p className="hundido p-4 text-center">
          <span className="block text-sm text-pizarra">Total a cobrar</span>
          <span className="block text-3xl font-extrabold tabular-nums text-noche">{formatearSoles(total)}</span>
          <span className="block text-sm text-pizarra">El precio ya incluye IGV.</span>
        </p>

        <fieldset disabled={pendiente} className="min-w-0 space-y-4">
          <legend className="sr-only">Datos del cobro</legend>
          <CampoSelect
            etiqueta="Método de pago"
            value={metodo}
            onChange={(evento) => {
              setMetodo(
                evento.target.value === 'YAPE'
                  ? 'YAPE'
                  : evento.target.value === 'TRANSFERENCIA'
                    ? 'TRANSFERENCIA'
                    : 'EFECTIVO',
              );
              limpiarResultado();
            }}
          >
            {METODOS.map((opcion) => (
              <option key={opcion.valor} value={opcion.valor}>
                {opcion.etiqueta}
              </option>
            ))}
          </CampoSelect>
          <BotonQrDeRecepcion url={urlDelQr} />

          {metodo === 'EFECTIVO' ? (
            <>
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
                      ? `Tu caja abierta es del ${formatearFechaCalendario(caja.fecha)}. Ciérrala y abre la de hoy antes de cobrar.`
                      : caja != null
                        ? 'Abre tu caja antes de cobrar. Tu caja de hoy ya se cerró: abre una caja nueva para seguir cobrando.'
                        : 'Abre tu caja antes de cobrar.'}
                  </Alerta>
                  <Link to="/panel/caja" className={ESTILO_BOTON.secundario}>
                    Ir a tu caja
                  </Link>
                </div>
              ) : null}
            </>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-pizarra">
                El comprobante queda por verificar en «Pagos por verificar». La clase sigue autorizada hasta que se
                apruebe el pago; el ingreso entra a tu caja abierta en ese momento.
              </p>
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
            </div>
          )}
        </fieldset>

        {avisoDeMonto && metodo === 'EFECTIVO' ? <Aviso>{mensajeDeCobroDeClase(falla)}</Aviso> : null}
        {errorDeCaja ? (
          <div className="space-y-2">
            <Alerta>{mensajeDeCobroDeClase(falla)}</Alerta>
            <Link to="/panel/caja" className={ESTILO_BOTON.secundario}>
              Ir a tu caja
            </Link>
          </div>
        ) : null}
        {errorGeneral ? <Alerta>{mensajeDeCobroDeClase(falla)}</Alerta> : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          {metodo === 'EFECTIVO' ? (
            <button type="submit" disabled={pendiente || sinSalida || !abierta} className={ESTILO_BOTON.primario}>
              {pendiente ? 'Cobrando…' : `Cobrar ${formatearSoles(total)}`}
            </button>
          ) : (
            <button type="submit" disabled={pendiente || sinSalida} className={ESTILO_BOTON.primario}>
              {pendiente ? 'Enviando…' : 'Enviar a verificación'}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}

/** Lo que queda a la vista cuando el cobro terminó: el efectivo ya está cobrado; el comprobante, por verificar. */
function ResultadoDelCobro({ cobro, alCerrar }: { cobro: Cobro; alCerrar: () => void }) {
  const { pago, claseParticular, repetida } = cobro;
  const enVerificacion = pago.estado === 'PENDIENTE_VERIFICACION';
  const nombre = nombreDeLaPersona(claseParticular);
  return (
    <Modal titulo={enVerificacion ? 'Cobro enviado a verificación' : 'Cobro registrado'} alCerrar={alCerrar}>
      <div className="mt-2 space-y-4">
        <div className="flex items-center gap-4 rounded-tarjeta border border-exito/30 bg-exito-fondo p-4">
          {enVerificacion ? null : <IconoResultado tipo="exito" className="size-14 shrink-0" />}
          <p role="status" className="min-w-0 flex-1 break-words font-semibold tabular-nums text-exito">
            {enVerificacion
              ? `Se envió a verificación el pago de ${formatearSoles(pago.monto)} de ${nombre}.`
              : `Se cobró ${formatearSoles(pago.monto)} en efectivo a ${nombre}.`}
            {pago.numeroTicket !== null ? ` Ticket N.º ${pago.numeroTicket}.` : ''}
          </p>
        </div>
        {repetida ? <Aviso>Este cobro ya estaba registrado con la misma clave: no se cobró otra vez.</Aviso> : null}
        <p className="text-sm text-pizarra">
          {enVerificacion
            ? 'La clase sigue autorizada hasta que se apruebe el comprobante en «Pagos por verificar».'
            : `La clase del ${fechaYHoraDeLaClase(claseParticular)} quedó pagada y el ingreso quedó en tu caja de hoy.`}
        </p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={alCerrar} className={ESTILO_BOTON.secundario}>
            Cerrar
          </button>
          {enVerificacion ? (
            <Link to="/panel/pagos" className={ESTILO_BOTON.primario}>
              Ir a pagos por verificar
            </Link>
          ) : (
            <Link to={`/panel/pagos/${encodeURIComponent(pago.id)}/ticket`} className={ESTILO_BOTON.primario}>
              Imprimir ticket
            </Link>
          )}
        </div>
      </div>
    </Modal>
  );
}
