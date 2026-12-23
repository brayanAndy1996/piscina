import {
  type Caja,
  type CerrarCaja,
  cerrarCajaSchema,
  MENSAJE_EXPLICA_LA_DIFERENCIA,
  type MetodoPago,
  type MovimientoCaja,
  type ResultadoCierre,
  restarMontos,
  sumarDesglose,
} from '@aquagestion/contratos';
import { useEffect, useId, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoTexto, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { formatearSoles, sumarMontos } from '../../lib/dinero';
import { erroresPorCampo } from '../../lib/errores';
import { formatearHora } from '../../lib/fechas';
import { nuevaClaveUuid } from '../../lib/uuid';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { mensajesPorCampo } from './campos';
import { ConteoDeEfectivo } from './ConteoDeEfectivo';
import { useCerrarCaja } from './hooks';
import { esErrorQueCambiaLaCaja, mensajeDeCaja } from './mensajes';
import {
  CANTIDADES_VACIAS,
  type CantidadesEscritas,
  describirDiferencia,
  diferenciaDeclarada,
  leerCantidad,
  leerDesglose,
  MENSAJE_CANTIDAD_INVALIDA,
  resultadoDeDiferencia,
  resultadoDeDiferencias,
  sinCorte,
} from './montos';

/** El color de cada diferencia en vivo: éxito si cuadra, atención si sobra y error si falta. La palabra («Cuadra», «Sobrante», «Faltante») lleva el significado. */
const COLOR_DEL_RESULTADO: Readonly<Record<ResultadoCierre, string>> = {
  CUADRA: 'border-exito/30 bg-exito-fondo text-exito',
  SOBRANTE: 'border-atencion/30 bg-atencion-fondo text-atencion',
  FALTANTE: 'border-error/30 bg-error-fondo text-error',
  MIXTO: 'border-error/30 bg-error-fondo text-error',
};

const VEREDICTO: Readonly<Record<ResultadoCierre, string>> = {
  CUADRA: 'La caja cuadra.',
  SOBRANTE: 'La caja no cuadra: sobra dinero.',
  FALTANTE: 'La caja no cuadra: falta dinero.',
  MIXTO: 'La caja no cuadra: sobra en un método y falta en otro.',
};

const MENSAJE_SOBRA_LO_QUE_FALTA =
  'Lo que sobra es igual a lo que falta: puede ser un cobro anotado con otro método. Explícalo en la observación.';
const MENSAJE_SI_NO_HUBO = 'Si no hubo, escribe 0.';
const MENSAJE_FALTA_QUIEN_RECIBE = 'Escribe el nombre de quien recibe el efectivo.';

interface Campos {
  cantidades: CantidadesEscritas;
  declaradoYape: string;
  declaradoTransferencia: string;
  recibidoPor: string;
  observacion: string;
}

type NombreDeCampo = `cantidades.${keyof CantidadesEscritas}` | Exclude<keyof Campos, 'cantidades'>;

/** Los campos que la persona escribe, después del conteo y en el orden de la pantalla: el primero con error recibe el foco. */
const CAMPOS_DE_TEXTO = ['declaradoYape', 'declaradoTransferencia', 'recibidoPor', 'observacion'] as const;
const CLAVES_DEL_CONTEO = Object.keys(CANTIDADES_VACIAS) as (keyof CantidadesEscritas)[];

/** El campo de la pantalla que corresponde al campo de un error de la API (`desglose.billete20` es la cantidad de billetes de S/ 20). */
function campoDeLaPantalla(campo: string): NombreDeCampo | undefined {
  const [primero, clave] = campo.split('.');
  if (primero === 'desglose') {
    const conocida = CLAVES_DEL_CONTEO.find((una) => una === clave);
    return conocida ? `cantidades.${conocida}` : undefined;
  }
  return CAMPOS_DE_TEXTO.find((nombre) => nombre === campo);
}

interface Propiedades {
  /** La caja que muestra la página. El diálogo guarda la que vio la persona al abrirlo (o tras un `CAJA_CAMBIO`). */
  caja: Caja;
  /** Vuelve a pedir la caja y la devuelve, para mostrar el conteo al día después de un `CAJA_CAMBIO`. */
  recargar: () => Promise<Caja | null | undefined>;
  alCerrar: () => void;
  alCerrarLaCaja: () => void;
  /** Un error que cambió la caja (otra persona la cerró, ya no existe…): la página se actualiza y muestra el mensaje. */
  alFallar: (error: unknown) => void;
}

/**
 * Cerrar la caja (HU-27; spec 040, criterios 22 a 24). Muestra el esperado por método antes de contar (conteo no ciego, DR-7), cuenta el efectivo
 * por monedas y billetes, pide el Yape y la transferencia declarados y quién recibe el efectivo, muestra las diferencias mientras se escribe (en
 * céntimos, sin coma flotante) y exige la observación si alguna no cuadra. Envía las once cantidades, nunca el total del efectivo, y el último
 * movimiento que la persona vio: si entró otro, la API responde `CAJA_CAMBIO`, el diálogo muestra el esperado nuevo y la persona vuelve a
 * revisar su conteo. La clave de idempotencia se genera al abrir el diálogo y se conserva en los reintentos.
 */
export function DialogoCierre({ caja, recargar, alCerrar, alCerrarLaCaja, alFallar }: Propiedades) {
  const [clave] = useState(nuevaClaveUuid);
  const [vista, setVista] = useState(caja);
  const [recargando, setRecargando] = useState(false);
  // La caja no se pudo actualizar tras un `CAJA_CAMBIO`: con la vista vieja, cada reintento volvería a dar `CAJA_CAMBIO`.
  const [sinActualizar, setSinActualizar] = useState(false);
  const form = useForm<Campos>({
    defaultValues: {
      cantidades: CANTIDADES_VACIAS,
      declaradoYape: '',
      declaradoTransferencia: '',
      recibidoPor: '',
      observacion: '',
    },
  });
  const { register, handleSubmit, setError, clearErrors, setFocus, control, formState } = form;
  const cantidades = useWatch({ control, name: 'cantidades' });
  const [declaradoYape, declaradoTransferencia, recibidoPor, observacion] = useWatch({
    control,
    name: ['declaradoYape', 'declaradoTransferencia', 'recibidoPor', 'observacion'],
  });
  const cerrarCaja = useCerrarCaja();
  useAlPerderSesion(cerrarCaja.error);
  const pendiente = cerrarCaja.isPending || recargando;
  const idTransferencias = useId();

  // El foco de un error de la API se pone cuando los campos vuelven a estar activos.
  const porEnfocar = useRef<NombreDeCampo | null>(null);
  useEffect(() => {
    if (pendiente || porEnfocar.current === null) return;
    setFocus(porEnfocar.current);
    porEnfocar.current = null;
  });

  const esperado = vista.resumen.esperado;
  const desglose = leerDesglose(cantidades);
  const contado = desglose ? sumarDesglose(desglose) : null;
  // Antes de que la persona escriba algo, un «falta todo» no dice nada: la diferencia del efectivo aparece al empezar.
  const empezado =
    formState.submitCount > 0 ||
    declaradoYape !== '' ||
    declaradoTransferencia !== '' ||
    Object.values(cantidades).some((texto) => texto !== '');
  const diferencias = {
    efectivo: contado !== null && empezado ? restarMontos(contado, esperado.efectivo) : null,
    yape: diferenciaDeclarada(declaradoYape, esperado.yape),
    transferencia: diferenciaDeclarada(declaradoTransferencia, esperado.transferencia),
  };
  const conocidas = Object.values(diferencias).filter((diferencia) => diferencia !== null);
  const completas = conocidas.length === 3;
  const resultado = resultadoDeDiferencias(conocidas);
  const hayDiferencia = resultado !== 'CUADRA';
  const sobraLoQueFalta =
    completas &&
    resultado === 'MIXTO' &&
    resultadoDeDiferencia(
      restarMontos(
        sumarMontos(contado ?? '0', declaradoYape.trim(), declaradoTransferencia.trim()),
        sumarMontos(esperado.efectivo, esperado.yape, esperado.transferencia),
      ),
    ) === 'CUADRA';

  const escrito =
    Object.values(cantidades).some((texto) => texto !== '') ||
    [declaradoYape, declaradoTransferencia, recibidoPor, observacion].some((texto) => texto !== '');

  const volver = () => {
    if (!pendiente) alCerrar();
  };
  // Escape y tocar fuera no tiran un conteo a medias (criterio 24): para salir está «Volver».
  const cerrarDesdeFuera = () => {
    if (!escrito) volver();
  };

  /** Vuelve a pedir la caja. Solo da el diálogo por actualizado si el último movimiento cambió; si no, no deja reintentar con la vista vieja. */
  const actualizar = async () => {
    setRecargando(true);
    try {
      const nueva = await recargar();
      if (
        nueva &&
        nueva.id === vista.id &&
        nueva.estado === 'ABIERTA' &&
        nueva.resumen.ultimoMovimiento !== vista.resumen.ultimoMovimiento
      ) {
        setVista(nueva);
        setSinActualizar(false);
        return;
      }
    } catch {
      // Se trata igual que una vista que no cambió.
    } finally {
      setRecargando(false);
    }
    setSinActualizar(true);
  };

  /** Lo que se enviará, o `null` si algún campo no vale: entonces marca todos los que fallan y lleva el foco al primero. */
  const validar = (campos: Campos): CerrarCaja | null => {
    const errores: [NombreDeCampo, string][] = CLAVES_DEL_CONTEO.filter(
      (una) => leerCantidad(campos.cantidades[una]) === null,
    ).map((una) => [`cantidades.${una}`, MENSAJE_CANTIDAD_INVALIDA]);
    const contadas = leerDesglose(campos.cantidades);
    const texto = campos.observacion.trim();
    const validado = cerrarCajaSchema.safeParse({
      claveIdempotencia: clave,
      // Con una cantidad mal escrita no hay envío: el desglose en cero solo sirve para validar el resto de los campos.
      desglose: contadas ?? leerDesglose(CANTIDADES_VACIAS),
      declaradoYape: campos.declaradoYape.trim(),
      declaradoTransferencia: campos.declaradoTransferencia.trim(),
      recibidoPor: campos.recibidoPor,
      ultimoMovimientoVisto: vista.resumen.ultimoMovimiento,
      // Una observación vacía no se envía: la API la rechazaría aunque no haya diferencia (PP6 c de 006).
      ...(texto === '' ? {} : { observacion: texto }),
    });
    const mensajes = validado.success ? {} : mensajesPorCampo(validado.error);
    const diferenciasFinales = [
      contadas ? restarMontos(sumarDesglose(contadas), esperado.efectivo) : null,
      diferenciaDeclarada(campos.declaradoYape, esperado.yape),
      diferenciaDeclarada(campos.declaradoTransferencia, esperado.transferencia),
    ];
    if (texto === '' && diferenciasFinales.some((una) => una !== null && resultadoDeDiferencia(una) !== 'CUADRA')) {
      mensajes['observacion'] = MENSAJE_EXPLICA_LA_DIFERENCIA;
    }
    for (const campo of CAMPOS_DE_TEXTO) {
      const mensaje = mensajes[campo];
      if (!mensaje) continue;
      const vacio = campos[campo].trim() === '';
      if (vacio && (campo === 'declaradoYape' || campo === 'declaradoTransferencia')) {
        errores.push([campo, MENSAJE_SI_NO_HUBO]);
      } else if (vacio && campo === 'recibidoPor') {
        errores.push([campo, MENSAJE_FALTA_QUIEN_RECIBE]);
      } else {
        errores.push([campo, mensaje]);
      }
    }
    const [primero] = errores;
    if (primero) {
      for (const [campo, mensaje] of errores) setError(campo, { message: mensaje });
      setFocus(primero[0]);
      return null;
    }
    return validado.success ? validado.data : null;
  };

  const enviar = handleSubmit(async (campos) => {
    if (sinActualizar) {
      await actualizar();
      return;
    }
    const datos = validar(campos);
    if (!datos) return;
    // `mutateAsync` y no los callbacks de `mutate`: con la caja cerrada, la página cierra este diálogo y esos callbacks no se llamarían.
    try {
      await cerrarCaja.mutateAsync({ cajaId: vista.id, datos });
      alCerrarLaCaja();
    } catch (falla) {
      if (esErrorDeApi(falla, 409, 'CAJA_CAMBIO')) {
        // Entró un movimiento después de que la persona cargó la pantalla: se muestra el esperado nuevo y se vuelve a pedir el conteo.
        await actualizar();
        return;
      }
      if (esErrorQueCambiaLaCaja(falla)) {
        alFallar(falla);
        return;
      }
      for (const { campo, mensaje } of erroresPorCampo(falla)) {
        const propio = campoDeLaPantalla(campo);
        if (!propio) continue;
        setError(propio, { message: mensaje });
        porEnfocar.current ??= propio;
      }
    }
  });

  const errorGeneral =
    cerrarCaja.isError &&
    !esErrorQueCambiaLaCaja(cerrarCaja.error) &&
    !esErrorDeApi(cerrarCaja.error, 401) &&
    !esErrorDeCambioDeSesion(cerrarCaja.error) &&
    !erroresPorCampo(cerrarCaja.error).some(({ campo }) => campoDeLaPantalla(campo));

  const limpiar = (campo: NombreDeCampo) => ({ onChange: () => clearErrors(campo) });

  return (
    <Modal titulo="Cerrar caja" alCerrar={cerrarDesdeFuera} ancho="amplio">
      <form onSubmit={(evento) => void enviar(evento)} noValidate className="mt-2 space-y-4">
        <div className="hundido space-y-1 p-4 text-noche">
          <p>
            Efectivo esperado en el cajón:{' '}
            <strong className="whitespace-nowrap text-lg tabular-nums text-noche">
              {formatearSoles(esperado.efectivo)}
            </strong>
          </p>
          <p className="text-sm tabular-nums text-pizarra">
            Yape esperado: {formatearSoles(esperado.yape)}. Transferencia esperada:{' '}
            {formatearSoles(esperado.transferencia)}. No suman al efectivo.
          </p>
        </div>
        <fieldset disabled={pendiente} className="min-w-0 space-y-4">
          <legend className="sr-only">Conteo de la caja</legend>
          <ConteoDeEfectivo
            cantidades={cantidades}
            registrar={(una) => register(`cantidades.${una}`, limpiar(`cantidades.${una}`))}
            errorDe={(una) => formState.errors.cantidades?.[una]?.message}
            siguienteAlUltimo="declaradoYape"
          />

          <fieldset aria-describedby={idTransferencias} className="min-w-0 space-y-3">
            <legend className="text-etiqueta font-semibold text-noche">Yape y transferencia</legend>
            <p id={idTransferencias} className="text-etiqueta text-pizarra">
              Suma solo los pagos que entraron a esta caja, comprobados en la aplicación; los que siguen por verificar
              no cuentan.
            </p>
            <CobrosDeLaCaja movimientos={vista.movimientos} metodo="YAPE" titulo="Cobros por Yape de esta caja" />
            <CobrosDeLaCaja
              movimientos={vista.movimientos}
              metodo="TRANSFERENCIA"
              titulo="Cobros por transferencia de esta caja"
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <CampoTexto
                etiqueta="Yape declarado (S/)"
                inputMode="decimal"
                autoComplete="off"
                aria-required="true"
                ayuda={MENSAJE_SI_NO_HUBO}
                error={formState.errors.declaradoYape?.message}
                {...register('declaradoYape', limpiar('declaradoYape'))}
              />
              <CampoTexto
                etiqueta="Transferencia declarada (S/)"
                inputMode="decimal"
                autoComplete="off"
                aria-required="true"
                ayuda={MENSAJE_SI_NO_HUBO}
                error={formState.errors.declaradoTransferencia?.message}
                {...register('declaradoTransferencia', limpiar('declaradoTransferencia'))}
              />
            </div>
          </fieldset>

          <div role="status" className="space-y-2">
            {conocidas.length > 0 ? (
              <>
                <ul className="space-y-1.5">
                  <LineaDeDiferencia titulo="Diferencia en efectivo" diferencia={diferencias.efectivo} />
                  <LineaDeDiferencia titulo="Diferencia de Yape" diferencia={diferencias.yape} />
                  <LineaDeDiferencia titulo="Diferencia de transferencia" diferencia={diferencias.transferencia} />
                </ul>
                {hayDiferencia || completas ? <p className="font-bold text-noche">{VEREDICTO[resultado]}</p> : null}
                {sobraLoQueFalta ? <p className="text-sm text-noche">{MENSAJE_SOBRA_LO_QUE_FALTA}</p> : null}
              </>
            ) : null}
          </div>

          <CampoTexto
            etiqueta="Nombre de quien recibe el efectivo"
            autoComplete="off"
            aria-required="true"
            ayuda="A quién le entregas todo el efectivo contado."
            error={formState.errors.recibidoPor?.message}
            {...register('recibidoPor', limpiar('recibidoPor'))}
          />
          <CampoTexto
            etiqueta={hayDiferencia ? 'Observación (obligatoria)' : 'Observación (opcional)'}
            autoComplete="off"
            ayuda={
              hayDiferencia
                ? 'Explica la diferencia. Un egreso mal registrado también se explica aquí. De 3 a 500 caracteres.'
                : 'De 3 a 500 caracteres.'
            }
            error={formState.errors.observacion?.message}
            {...register('observacion', limpiar('observacion'))}
          />
        </fieldset>
        {sinActualizar ? (
          <Alerta>No se pudo actualizar la caja. Vuelve a intentarlo.</Alerta>
        ) : errorGeneral ? (
          <Alerta>{mensajeDeCaja(cerrarCaja.error)}</Alerta>
        ) : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={volver} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            Volver
          </button>
          <button type="submit" disabled={pendiente} className={ESTILO_BOTON.primario}>
            {cerrarCaja.isPending ? 'Cerrando…' : sinActualizar ? 'Actualizar caja' : 'Cerrar caja'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function LineaDeDiferencia({ titulo, diferencia }: { titulo: string; diferencia: string | null }) {
  if (diferencia === null) return null;
  return (
    <li
      className={`rounded-control border px-3 py-2 text-base font-semibold tabular-nums ${
        COLOR_DEL_RESULTADO[resultadoDeDiferencia(diferencia)]
      }`}
    >
      {titulo}: {sinCorte(describirDiferencia(diferencia))}
    </li>
  );
}

/** La lista plegada de los cobros que entraron a esta caja por un método (P-3): hora, alumno y monto. Sin cobros, no aparece. */
function CobrosDeLaCaja({
  movimientos,
  metodo,
  titulo,
}: {
  movimientos: readonly MovimientoCaja[];
  metodo: MetodoPago;
  titulo: string;
}) {
  const cobros = movimientos.filter((movimiento) => movimiento.tipo === 'INGRESO' && movimiento.metodo === metodo);
  if (cobros.length === 0) return null;
  return (
    <details className="rounded-control border border-borde-suave bg-superficie px-3">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 rounded-control text-etiqueta font-semibold text-aqua-profundo focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo">
        {titulo} ({cobros.length})
      </summary>
      <ul aria-label={titulo} className="divide-y divide-separador pb-1">
        {cobros.map((cobro) => (
          <li key={cobro.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5 text-etiqueta">
            <span className="min-w-0 break-words text-noche">
              <span className="tabular-nums text-pizarra">{formatearHora(cobro.registradoEn)}</span>{' '}
              {cobro.alumno ? `${cobro.alumno.nombres} ${cobro.alumno.apellidos}` : 'Sin alumno'}
            </span>
            <span className="font-semibold tabular-nums text-noche">{formatearSoles(cobro.monto)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
