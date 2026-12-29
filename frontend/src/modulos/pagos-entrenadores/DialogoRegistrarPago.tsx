import {
  LIMITES_PAGO_ENTRENADOR,
  type OrigenPagoEntrenador,
  type PagoEntrenador,
  type RegistrarPagoEntrenador,
  registrarPagoEntrenadorSchema,
  restarMontos,
} from '@aquagestion/contratos';
import { useRef, useState } from 'react';
import { type UseFormRegisterReturn, useForm, useWatch } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Aviso, CampoSelect, CampoTexto, Cargando, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { formatearSoles, normalizarMonto } from '../../lib/dinero';
import { erroresPorCampo } from '../../lib/errores';
import { formatearFechaCalendario, hoyEnLima, mesActualEnLima, mesSiguiente } from '../../lib/fechas';
import { nuevaClaveUuid } from '../../lib/uuid';
import { mensajesPorCampo } from '../caja/campos';
import { useCajaActual } from '../caja/hooks';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import {
  formatearDiaDeCaja,
  formatearPeriodo,
  nombreCompleto,
  nombreDelEntrenador,
  ordenarEntrenadores,
  SUGERENCIAS_DE_CONCEPTO,
} from './formato';
import { useEntrenadoresDePagos, usePagosDelPeriodo, useRegistrarPago } from './hooks';
import { esErrorQueCierraElRegistro, mensajeDeRegistroDePago } from './mensajes';

interface Campos {
  entrenadorId: string;
  periodo: string;
  monto: string;
  concepto: string;
  origen: OrigenPagoEntrenador;
  fechaPago: string;
}

type Campo = keyof Campos;

const CAMPOS: readonly Campo[] = ['entrenadorId', 'periodo', 'monto', 'concepto', 'origen', 'fechaPago'];

function esCampo(campo: string): campo is Campo {
  return CAMPOS.some((candidato) => candidato === campo);
}

const MENSAJE_SI_FALTA: Readonly<Partial<Record<Campo, string>>> = {
  entrenadorId: 'Elige el entrenador.',
  periodo: 'Elige el periodo (mes y año).',
  monto: 'Escribe el monto en soles.',
  fechaPago: 'Elige la fecha en que se pagó.',
};

const PERIODO_CON_FORMA = /^[0-9]{4}-(0[1-9]|1[0-2])$/;

interface Propiedades {
  alCerrar: () => void;
  /** Se llama con el pago ya registrado. */
  alRegistrar: (pago: PagoEntrenador) => void;
  /** Un error que ya no tiene salida desde el diálogo (la clave ya se usó con otros datos): la página se actualiza y lo dice. */
  alFallar: (error: unknown) => void;
}

/**
 * «Registrar pago» (HU-39, criterios 8 a 14 y 23 b de 019): el entrenador, el periodo (mes y año), el monto, el concepto y el origen, «Desde caja»
 * (sale del efectivo de la caja abierta, que decide la API) o «Externo» (con su fecha). Valida con el esquema compartido y, antes de enviar,
 * muestra un resumen para confirmar. La clave de idempotencia se genera al abrir el diálogo y se conserva en los reintentos.
 */
export function DialogoRegistrarPago({ alCerrar, alRegistrar, alFallar }: Propiedades) {
  const [clave] = useState(nuevaClaveUuid);
  const [hoy] = useState(hoyEnLima);
  const [mesActual] = useState(mesActualEnLima);
  const [porConfirmar, setPorConfirmar] = useState<RegistrarPagoEntrenador | null>(null);
  const enCurso = useRef(false);
  const form = useForm<Campos>({
    defaultValues: {
      entrenadorId: '',
      periodo: mesActual,
      monto: '',
      concepto: '',
      origen: 'DESDE_CAJA',
      fechaPago: hoy,
    },
  });
  const { register, handleSubmit, setError, setValue, clearErrors, control, formState } = form;
  const [entrenadorId, periodo, monto, origen] = useWatch({
    control,
    name: ['entrenadorId', 'periodo', 'monto', 'origen'],
  });
  const registrar = useRegistrarPago();
  useAlPerderSesion(registrar.error);
  const entrenadores = useEntrenadoresDePagos();
  const pendiente = registrar.isPending;

  const error = (campo: Campo) => formState.errors[campo]?.message;
  // Un error del servidor deja de valer en cuanto cambia lo que lo causa.
  const alEditar = () => {
    clearErrors();
    if (registrar.isError) registrar.reset();
  };

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  const alRevisar = handleSubmit((campos) => {
    const comunes = {
      claveIdempotencia: clave,
      entrenadorId: campos.entrenadorId,
      periodo: campos.periodo,
      monto: campos.monto.trim(),
      concepto: campos.concepto,
    };
    const validado = registrarPagoEntrenadorSchema.safeParse(
      campos.origen === 'EXTERNO'
        ? { ...comunes, origen: 'EXTERNO', fechaPago: campos.fechaPago }
        : { ...comunes, origen: 'DESDE_CAJA' },
    );
    if (!validado.success) {
      const mensajes = mensajesPorCampo(validado.error);
      for (const campo of CAMPOS) {
        const mensaje = mensajes[campo];
        if (!mensaje) continue;
        const vacio = campo !== 'origen' && campos[campo] === '';
        setError(campo, { message: (vacio ? MENSAJE_SI_FALTA[campo] : undefined) ?? mensaje });
      }
      return;
    }
    setPorConfirmar(validado.data);
  });

  const alConfirmar = async () => {
    if (!porConfirmar || enCurso.current || pendiente) return;
    enCurso.current = true;
    // `mutateAsync` y no los callbacks de `mutate`: con el pago hecho, la página cierra este diálogo y esos callbacks no se llamarían.
    try {
      alRegistrar(await registrar.mutateAsync(porConfirmar));
    } catch (falla) {
      if (esErrorQueCierraElRegistro(falla)) {
        alFallar(falla);
        return;
      }
      // Cualquier otro error se corrige desde el formulario (por ejemplo, pasar el pago a «Externo»): se vuelve a él con el mensaje.
      setPorConfirmar(null);
      for (const { campo, mensaje } of erroresPorCampo(falla)) {
        if (esCampo(campo)) setError(campo, { message: mensaje });
      }
    } finally {
      enCurso.current = false;
    }
  };

  const errorGeneral =
    registrar.isError &&
    !esErrorDeApi(registrar.error, 401) &&
    !esErrorDeCambioDeSesion(registrar.error) &&
    erroresPorCampo(registrar.error).length === 0;

  if (porConfirmar) {
    const nombre = entrenadores.data?.find((candidato) => candidato.id === porConfirmar.entrenadorId);
    return (
      <Modal titulo="Confirmar el pago" alCerrar={cerrar}>
        <div className="mt-2 space-y-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-pizarra">
            <dt className="font-medium">Entrenador</dt>
            <dd className="break-words">{nombre ? nombreCompleto(nombre) : porConfirmar.entrenadorId}</dd>
            <dt className="font-medium">Periodo</dt>
            <dd>{formatearPeriodo(porConfirmar.periodo)}</dd>
            <dt className="font-medium">Monto</dt>
            <dd className="font-semibold tabular-nums text-noche">{formatearSoles(porConfirmar.monto)}</dd>
            <dt className="font-medium">Concepto</dt>
            <dd className="break-words">{porConfirmar.concepto.trim()}</dd>
            <dt className="font-medium">Origen</dt>
            <dd>{porConfirmar.origen === 'DESDE_CAJA' ? 'Desde caja' : 'Externo'}</dd>
            <dt className="font-medium">Fecha</dt>
            <dd>
              {porConfirmar.origen === 'EXTERNO'
                ? formatearFechaCalendario(porConfirmar.fechaPago)
                : 'La de la caja (hoy)'}
            </dd>
          </dl>
          <p className="rounded-control border border-informacion/25 bg-informacion-fondo px-3 py-2 text-sm text-informacion">
            {porConfirmar.origen === 'DESDE_CAJA'
              ? 'El pago sale del efectivo de tu caja abierta y queda en su cierre. Un pago no se edita: si te equivocas, se anula y se registra otro.'
              : 'El pago no toca la caja. Un pago no se edita: si te equivocas, se anula y se registra otro.'}
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setPorConfirmar(null)}
              disabled={pendiente}
              className={ESTILO_BOTON.secundario}
            >
              Volver a editar
            </button>
            <button
              type="button"
              onClick={() => void alConfirmar()}
              disabled={pendiente}
              className={ESTILO_BOTON.primario}
            >
              {pendiente ? 'Registrando…' : 'Confirmar y registrar'}
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  const lista = ordenarEntrenadores(entrenadores.data ?? []);
  return (
    <Modal titulo="Registrar pago" alCerrar={cerrar} ancho="amplio">
      <form onSubmit={(evento) => void alRevisar(evento)} noValidate className="mt-2 space-y-4">
        <fieldset disabled={pendiente} className="min-w-0 space-y-4">
          <legend className="sr-only">Datos del pago</legend>
          <CampoSelect
            etiqueta="Entrenador"
            error={error('entrenadorId')}
            {...register('entrenadorId', { onChange: alEditar })}
          >
            <option value="">{entrenadores.isPending ? 'Cargando entrenadores…' : 'Elige el entrenador'}</option>
            {lista.map((entrenador) => (
              <option key={entrenador.id} value={entrenador.id}>
                {nombreDelEntrenador(entrenador)}
              </option>
            ))}
          </CampoSelect>
          {entrenadores.isError ? (
            <Alerta>No se pudieron cargar los entrenadores. Cierra esta ventana e inténtalo de nuevo.</Alerta>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <CampoTexto
              etiqueta="Periodo (mes y año)"
              type="month"
              min={LIMITES_PAGO_ENTRENADOR.primerPeriodo}
              max={mesSiguiente(mesActual)}
              ayuda="El mes al que corresponde el pago. Hasta el mes siguiente, para un adelanto."
              error={error('periodo')}
              {...register('periodo', { onChange: alEditar })}
            />
            <CampoTexto
              etiqueta="Monto (S/)"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              ayuda={origen === 'DESDE_CAJA' ? 'En efectivo no hay monedas de menos de S/ 0.10.' : undefined}
              error={error('monto')}
              {...register('monto', { onChange: alEditar })}
            />
          </div>

          <AvisoDeOtroPago entrenadorId={entrenadorId} periodo={periodo} />

          <div>
            <CampoTexto
              etiqueta="Concepto"
              autoComplete="off"
              ayuda="De 3 a 200 caracteres. Por ejemplo: «Sueldo», «Adelanto» o «Segunda quincena»."
              error={error('concepto')}
              {...register('concepto', { onChange: alEditar })}
            />
            <div className="mt-1 flex flex-wrap gap-2" role="group" aria-label="Sugerencias">
              {SUGERENCIAS_DE_CONCEPTO.map((sugerencia) => (
                <button
                  key={sugerencia}
                  type="button"
                  onClick={() => {
                    setValue('concepto', sugerencia);
                    alEditar();
                  }}
                  className="min-h-11 rounded-control border border-borde-suave bg-superficie px-3 text-sm font-semibold text-noche hover:bg-suave"
                >
                  {sugerencia}
                </button>
              ))}
            </div>
          </div>

          <fieldset className="min-w-0">
            <legend className="text-etiqueta font-semibold text-noche">Origen del pago</legend>
            <div className="mt-1 space-y-2">
              <OpcionDeOrigen
                valor="DESDE_CAJA"
                titulo="Desde caja"
                detalle="Sale del efectivo de tu caja abierta y queda en su cierre."
                registro={register('origen', { onChange: alEditar })}
              />
              <OpcionDeOrigen
                valor="EXTERNO"
                titulo="Externo"
                detalle="Se pagó por fuera de la caja: no la toca."
                registro={register('origen', { onChange: alEditar })}
              />
            </div>
          </fieldset>

          {origen === 'DESDE_CAJA' ? (
            <EstadoDeLaCaja monto={monto} />
          ) : (
            <CampoTexto
              etiqueta="Fecha del pago"
              type="date"
              min={LIMITES_PAGO_ENTRENADOR.primeraFecha}
              max={hoy}
              ayuda="El día en que se pagó. No puede ser una fecha futura."
              error={error('fechaPago')}
              {...register('fechaPago', { onChange: alEditar })}
            />
          )}
        </fieldset>
        {errorGeneral ? <Alerta>{mensajeDeRegistroDePago(registrar.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            Volver
          </button>
          <button type="submit" disabled={pendiente} className={ESTILO_BOTON.primario}>
            Revisar el pago
          </button>
        </div>
      </form>
    </Modal>
  );
}

function OpcionDeOrigen({
  valor,
  titulo,
  detalle,
  registro,
}: {
  valor: OrigenPagoEntrenador;
  titulo: string;
  detalle: string;
  registro: UseFormRegisterReturn<'origen'>;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-control border border-borde-suave bg-superficie p-3 text-base text-noche has-[:checked]:border-aqua-profundo has-[:checked]:bg-estado-aqua-fondo has-[:checked]:ring-1 has-[:checked]:ring-aqua-profundo has-[:disabled]:cursor-not-allowed">
      <input type="radio" value={valor} className="mt-1 size-5 shrink-0 accent-aqua-profundo" {...registro} />
      <span className="min-w-0">
        <span className="block font-medium">{titulo}</span>
        <span className="block text-sm text-pizarra">{detalle}</span>
      </span>
    </label>
  );
}

/**
 * El estado de tu caja, solo para informar: «Caja del 07/12 abierta · efectivo disponible S/ 500.00» o «No hay caja abierta». Quien decide es
 * la API al registrar (criterio 13). Si el monto escrito supera el efectivo, lo avisa sin impedir el envío.
 */
function EstadoDeLaCaja({ monto }: { monto: string }) {
  const consulta = useCajaActual();
  if (consulta.isPending) return <Cargando texto="Consultando la caja…" rol={null} variante="linea" textoVisible />;
  if (consulta.isError) {
    return <Aviso>No pudimos consultar la caja. Al registrar, el sistema comprobará si hay una abierta.</Aviso>;
  }
  const caja = consulta.data;
  if (!caja) {
    return (
      <Aviso>
        <strong>No hay caja abierta.</strong> Para pagar desde caja, abre primero tu caja; o registra el pago como
        «Externo».
      </Aviso>
    );
  }
  const dia = formatearDiaDeCaja(caja.fecha);
  if (caja.estado === 'CERRADA') {
    return (
      <Aviso>
        <strong>Tu caja del {dia} está cerrada.</strong> Para pagar desde caja, abre una caja nueva; o registra el pago
        como «Externo».
      </Aviso>
    );
  }
  if (caja.deOtroDia) {
    return (
      <Aviso>
        <strong>Tu caja del {dia} sigue abierta,</strong> pero es de otro día y solo se puede cerrar. Ciérrala y abre la
        de hoy para pagar desde caja; o registra el pago como «Externo».
      </Aviso>
    );
  }
  const disponible = caja.resumen.esperado.efectivo;
  const normalizado = normalizarMonto(monto.trim());
  const superaElEfectivo = normalizado !== null && restarMontos(disponible, normalizado).startsWith('-');
  return (
    <div className="space-y-2">
      <p
        role="status"
        className="rounded-control border border-informacion/25 bg-informacion-fondo px-3 py-2 text-sm text-informacion"
      >
        Caja del {dia} abierta · efectivo disponible <strong>{formatearSoles(disponible)}</strong>
      </p>
      {superaElEfectivo ? (
        <Aviso>
          El monto es mayor que el efectivo disponible: el sistema lo rechazará. Baja el monto o registra el pago como
          «Externo».
        </Aviso>
      ) : null}
    </div>
  );
}

/**
 * El aviso de DR-6: si el entrenador ya tiene un pago cancelado del mismo periodo, lo dice sin impedir otro (quincenas, adelanto y saldo,
 * clases particulares).
 */
function AvisoDeOtroPago({ entrenadorId, periodo }: { entrenadorId: string; periodo: string }) {
  const habilitada = entrenadorId !== '' && PERIODO_CON_FORMA.test(periodo);
  const consulta = usePagosDelPeriodo(entrenadorId, periodo, habilitada);
  if (!habilitada) return null;
  const previos = consulta.data?.pagos.filter((pago) => pago.estado === 'CANCELADO') ?? [];
  const primero = previos[0];
  if (!primero) return null;
  const montos = previos.map((pago) => formatearSoles(pago.monto)).join(', ');
  return (
    <Aviso>
      {nombreCompleto(primero.entrenador)} ya tiene {previos.length === 1 ? '1 pago' : `${previos.length} pagos`} del
      periodo {formatearPeriodo(periodo)} ({montos}). Puedes registrar otro si corresponde, por ejemplo una segunda
      quincena o un adelanto.
    </Aviso>
  );
}
