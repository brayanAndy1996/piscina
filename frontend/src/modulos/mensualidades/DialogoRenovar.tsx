import {
  type CotizarRenovacion,
  datosRenovacionComprobanteSchema,
  type DiaYHora,
  type OfertaRenovacion,
  type PlanPublico,
  renovarEnEfectivoSchema,
  type RespuestaRenovacion,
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
import { formatearFechaCalendario, formatearMes, hoyEnLima } from '../../lib/fechas';
import { nuevaClaveUuid } from '../../lib/uuid';
import { CampoCodigoDescuento } from '../descuentos/CampoCodigoDescuento';
import { mensajeDeDescuento } from '../descuentos/formato';
import { LineasDeDescuento } from '../descuentos/LineasDeDescuento';
import { CampoFoto } from '../foto/CampoFoto';
import { useFotoElegida } from '../foto/hooks';
import { FOTO_MEGABYTES_MAXIMOS } from '../foto/validacion';
import {
  claveDeHorario,
  conUnicaHora,
  horarioCompleto,
  quitarHoras,
  type SeleccionDeHorario,
  seleccionDeHorario,
  seleccionNueva,
  SIN_SELECCION,
  sinHorasLlenas,
} from '../horario/horario';
import { horasSinCupo } from '../horario/mensajes';
import { SelectorDeHorario } from '../horario/SelectorDeHorario';
import { useCajaDeHoyAbierta } from '../pagos/hooks';
import { BotonQrDeRecepcion } from '../qr-yape/BotonQrDeRecepcion';
import { useQrDeRecepcion } from '../qr-yape/hooks';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { textoDeClase } from './campos';
import {
  useCotizacionDeRenovacion,
  useOfertaRenovacion,
  useRenovarConComprobante,
  useRenovarEnEfectivo,
} from './hooks';
import {
  esCambioDeMonto,
  esErrorDeCajaAlRenovar,
  esErrorDeCampoDelComprobante,
  esRenovacionSinSalida,
  mensajeDeOferta,
  mensajeDeRenovacion,
  totalDeLaRenovacion,
} from './mensajes';

interface Propiedades {
  alumnoId: string;
  /** La oferta que ya tiene a la vista la sección: de ahí salen el alumno y los meses; los planes y las horas se piden por mes. */
  ofertaInicial: OfertaRenovacion;
  alCerrar: () => void;
  /** Se llama cuando la API aceptó la renovación (con el resultado a la vista); la lista de alumnos la usa para volver a pedirse y avisar. */
  alRenovar?: (respuesta: RespuestaRenovacion) => void;
}

type Metodo = 'EFECTIVO' | 'YAPE' | 'TRANSFERENCIA';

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

/**
 * «Renovar» la mensualidad de un alumno (HU-12, D-03, D-04, D-06; criterio 20 de 010; 038b, criterios 27 y 42). Se elige el mes (los que la API permite
 * ahora), el plan, los días y la hora (con los cupos y la marca «Su horario» en las que el alumno ya tenía), y se cobra: en efectivo (necesita la caja de hoy
 * abierta) o con el comprobante de Yape o transferencia, que queda en la bandeja de verificación. El monto sale de la cotización de la API:
 * la web no calcula nada. La `claveIdempotencia` se genera al abrir el diálogo y no cambia entre intentos; mientras el envío va en camino
 * no se manda otro, así que un doble clic o un reintento no cobra dos veces.
 */
export function DialogoRenovar({ alumnoId, ofertaInicial, alCerrar, alRenovar }: Propiedades) {
  const [clave] = useState(nuevaClaveUuid);
  // El mes en curso es el de `ventana.hasta` (su último día), que viene de la API: M+1 abierto por la apertura anticipada también es «mes siguiente» (031b).
  const mesEnCurso = ofertaInicial.ventana.hasta.slice(0, 7);
  const permitidos = ofertaInicial.mesesPermitidos;
  const [mes, setMes] = useState(permitidos.includes(ofertaInicial.mes) ? ofertaInicial.mes : (permitidos[0] ?? ''));
  const [hecho, setHecho] = useState<RespuestaRenovacion | null>(null);
  const [enCurso, setEnCurso] = useState(false);
  const consulta = useOfertaRenovacion(alumnoId, mes === '' ? null : mes);
  useAlPerderSesion(consulta.error);
  const oferta = consulta.data;
  const nombre = `${ofertaInicial.alumno.nombres} ${ofertaInicial.alumno.apellidos}`;

  const cerrar = () => {
    if (!enCurso) alCerrar();
  };

  if (hecho) return <ResultadoDeRenovacion nombre={nombre} respuesta={hecho} alCerrar={alCerrar} />;

  return (
    <Modal titulo="Renovar la mensualidad" alCerrar={cerrar} ancho="amplio">
      <div className="mt-2 space-y-4">
        <p className="text-pizarra">
          Alumno: <strong className="break-words text-noche">{nombre}</strong>
        </p>
        <fieldset disabled={enCurso} className="min-w-0">
          <CampoSelect etiqueta="Mes a renovar" value={mes} onChange={(evento) => setMes(evento.target.value)}>
            {permitidos.map((valor) => (
              <option key={valor} value={valor}>
                {formatearMes(valor)}
              </option>
            ))}
          </CampoSelect>
        </fieldset>
        {mes > mesEnCurso ? (
          <Aviso>
            Estás renovando {formatearMes(mes)}, el mes siguiente. Hasta el día 1, el lugar de cada alumno vigente en su
            día y hora queda apartado para él: las horas con «Su horario» son las que este alumno ya tenía.
          </Aviso>
        ) : null}

        {oferta ? (
          <FormularioDeRenovacion
            key={oferta.mes}
            alumnoId={alumnoId}
            oferta={oferta}
            clave={clave}
            alEnviando={setEnCurso}
            alCerrar={cerrar}
            alTerminar={(respuesta) => {
              setHecho(respuesta);
              alRenovar?.(respuesta);
            }}
          />
        ) : consulta.isError ? (
          <div className="space-y-3">
            {esErrorDeApi(consulta.error, 401) ? null : <Alerta>{mensajeDeOferta(consulta.error)}</Alerta>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={alCerrar} className={ESTILO_BOTON.secundario}>
                Volver
              </button>
              {esErrorDeApi(consulta.error, 404) || esErrorDeApi(consulta.error, 403) ? null : (
                <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
                  Volver a intentar
                </button>
              )}
            </div>
          </div>
        ) : (
          <Cargando texto="Cargando los planes y los horarios…" />
        )}
      </div>
    </Modal>
  );
}

interface PropiedadesFormulario {
  alumnoId: string;
  oferta: OfertaRenovacion;
  clave: string;
  alEnviando: (enCurso: boolean) => void;
  alCerrar: () => void;
  alTerminar: (respuesta: RespuestaRenovacion) => void;
}

type CampoComprobante = 'numeroOperacion' | 'monto' | 'fechaOperacion';

/** El plan y el horario con los que se abre el formulario: los de la mensualidad actual, si siguen en la oferta y tienen lugar. */
function seleccionInicial(oferta: OfertaRenovacion): { planId: string; seleccion: SeleccionDeHorario } {
  const actual = oferta.mensualidadActual;
  const plan = actual ? oferta.planes.find((candidato) => candidato.id === actual.plan.id) : undefined;
  if (!actual || !plan) return { planId: '', seleccion: SIN_SELECCION };
  const partida = seleccionDeHorario(actual.clases, plan);
  const { seleccion, quitadas } = sinHorasLlenas(partida, plan, oferta.horas);
  const completa = quitadas.length === 0 && horarioCompleto(seleccion, plan.vecesPorSemana) !== null;
  return { planId: plan.id, seleccion: completa ? seleccion : seleccionNueva(plan) };
}

function FormularioDeRenovacion({ alumnoId, oferta, clave, alEnviando, alCerrar, alTerminar }: PropiedadesFormulario) {
  const inicial = useState(() => seleccionInicial(oferta))[0];
  const [planId, setPlanId] = useState(inicial.planId);
  const [guardada, setElegida] = useState<SeleccionDeHorario>(inicial.seleccion);
  const [sinCupo, setSinCupo] = useState<DiaYHora[]>([]);
  const [metodo, setMetodo] = useState<Metodo>('EFECTIVO');
  const [cambioDeMonto, setCambioDeMonto] = useState<{ firma: string; total: string } | null>(null);
  const [numeroOperacion, setNumeroOperacion] = useState('');
  const [montoEscrito, setMontoEscrito] = useState<string | null>(null);
  // El código de descuento que escribió quien cobra (015, criterio 35). `descuento` sale de la cotización con ese código: lo decide la API.
  const [codigoPedido, setCodigoPedido] = useState<string | null>(null);
  const [errorDeCodigoAlEnviar, setErrorDeCodigoAlEnviar] = useState<string | null>(null);
  const [fechaOperacion, setFechaOperacion] = useState(hoyEnLima());
  const [errores, setErrores] = useState<Partial<Record<CampoComprobante, string>>>({});
  const [faltaImagen, setFaltaImagen] = useState(false);
  const elegida = useFotoElegida();
  const enCurso = useRef(false);

  const efectivo = useRenovarEnEfectivo(alumnoId);
  const comprobante = useRenovarConComprobante(alumnoId);
  const mutacion = metodo === 'EFECTIVO' ? efectivo : comprobante;
  const urlDelQr = useQrDeRecepcion(metodo === 'YAPE');
  const falla: unknown = mutacion.isError ? mutacion.error : null;
  const { consulta: consultaCaja, caja, revisada, abierta, fallo } = useCajaDeHoyAbierta();

  const plan: PlanPublico | undefined = oferta.planes.find((candidato) => candidato.id === planId);
  // Si una hora dejó de tener lugar al volver a leer la oferta, no cuenta como elegida.
  const horarioElegido = plan ? sinHorasLlenas(guardada, plan, oferta.horas).seleccion : SIN_SELECCION;
  const horario = plan ? horarioCompleto(horarioElegido, plan.vecesPorSemana) : null;
  const completa = horario !== null;
  const seleccion: CotizarRenovacion | null = horario ? { mes: oferta.mes, planId, horario } : null;
  const cotizacion = useCotizacionDeRenovacion(alumnoId, seleccion);
  const conCodigo = useCotizacionDeRenovacion(
    alumnoId,
    seleccion && codigoPedido ? { ...seleccion, codigoDescuento: codigoPedido } : null,
  );
  useAlPerderSesion(cotizacion.error, conCodigo.error, consultaCaja.error, efectivo.error, comprobante.error);
  const descuento = conCodigo.data?.descuento ?? null;
  const verificandoElCodigo = codigoPedido !== null && conCodigo.isFetching;
  const errorDelCodigo =
    errorDeCodigoAlEnviar ??
    (conCodigo.isError && !esErrorDeApi(conCodigo.error, 401)
      ? (mensajeDeDescuento(conCodigo.error) ?? mensajeGeneral(conCodigo.error))
      : null);
  // Lo que se manda al registrar: el código solo si la API lo aceptó en la cotización (su texto normalizado).
  const seleccionDeEnvio = seleccion && descuento ? { ...seleccion, codigoDescuento: descuento.codigo } : seleccion;
  const firma = seleccion
    ? `${seleccion.planId}|${seleccion.horario.map(claveDeHorario).sort().join(',')}|${descuento?.codigo ?? ''}`
    : '';

  const total =
    cambioDeMonto && cambioDeMonto.firma === firma
      ? cambioDeMonto.total
      : (descuento?.total ?? cotizacion.data?.cotizacion.monto ?? null);
  const monto = montoEscrito ?? total ?? '';
  const pendiente = mutacion.isPending;
  const sinSalida = mutacion.isError && esRenovacionSinSalida(mutacion.error);
  const futuro = oferta.mes > oferta.ventana.hasta.slice(0, 7);
  const minimaFecha = futuro ? oferta.ventana.desde : `${oferta.mes}-01`;
  const hoy = hoyEnLima();

  const avisoDeMonto = metodo === 'EFECTIVO' && mutacion.isError && esCambioDeMonto(mutacion.error);
  const errorDeCaja = mutacion.isError && esErrorDeCajaAlRenovar(mutacion.error);
  // En el comprobante, el monto, el número y la fecha se avisan dentro de su campo y no se repiten abajo.
  const enSuCampo =
    metodo !== 'EFECTIVO' &&
    mutacion.isError &&
    (esCambioDeMonto(mutacion.error) ||
      esErrorDeCampoDelComprobante(mutacion.error) ||
      erroresPorCampo(mutacion.error).length > 0);
  const errorGeneral =
    mutacion.isError &&
    mensajeDeDescuento(mutacion.error) === null &&
    !avisoDeMonto &&
    !errorDeCaja &&
    !enSuCampo &&
    !esErrorDeApi(mutacion.error, 401) &&
    !esErrorDeCambioDeSesion(mutacion.error);

  const limpiarResultado = () => {
    efectivo.reset();
    comprobante.reset();
    setErrores({});
    setCambioDeMonto(null);
    setErrorDeCodigoAlEnviar(null);
  };

  const aplicarCodigo = (texto: string) => {
    limpiarResultado();
    if (texto === codigoPedido) void conCodigo.refetch();
    else setCodigoPedido(texto);
  };

  const quitarCodigo = () => {
    limpiarResultado();
    setCodigoPedido(null);
  };

  const elegirPlan = (id: string) => {
    const nuevo = oferta.planes.find((candidato) => candidato.id === id);
    setPlanId(id);
    setElegida(nuevo ? conUnicaHora(seleccionNueva(nuevo), nuevo, oferta.horas) : SIN_SELECCION);
    setSinCupo([]);
    limpiarResultado();
  };

  const elegirHorario = (nueva: SeleccionDeHorario) => {
    setElegida(nueva);
    setSinCupo([]);
    limpiarResultado();
  };

  const alFallar = (error: unknown) => {
    // El código dejó de aplicar al registrar (venció, se agotó…): se quita y se avisa junto al campo; el total vuelve al de la cotización sin código.
    const motivoDelCodigo = mensajeDeDescuento(error);
    if (motivoDelCodigo) {
      setCodigoPedido(null);
      setErrorDeCodigoAlEnviar(`${motivoDelCodigo} Quitamos el código: revisa el total antes de cobrar.`);
    }
    // El total que se ve pasa a ser el nuevo: el próximo envío lleva lo que la persona acaba de leer.
    const nuevo = totalDeLaRenovacion(error);
    if (nuevo) {
      setCambioDeMonto({ firma, total: nuevo });
      setMontoEscrito(null);
      if (metodo !== 'EFECTIVO') setErrores({ monto: mensajeDeRenovacion(error) });
    }
    // Las horas que se llenaron se quitan de lo elegido: la oferta ya se volvió a pedir.
    const llenas = horasSinCupo(error);
    if (llenas.length > 0) {
      setSinCupo(llenas);
      setElegida((anterior) => quitarHoras(anterior, llenas));
    }
    const delServidor: Partial<Record<CampoComprobante, string>> = {};
    if (esErrorDeApi(error, 409, 'NUMERO_OPERACION_YA_USADO')) delServidor.numeroOperacion = mensajeDeRenovacion(error);
    if (esErrorDeApi(error, 409, 'FECHA_OPERACION_NO_VALIDA')) delServidor.fechaOperacion = mensajeDeRenovacion(error);
    for (const { campo, mensaje } of erroresPorCampo(error)) {
      if (campo === 'numeroOperacion' || campo === 'monto' || campo === 'fechaOperacion') delServidor[campo] = mensaje;
    }
    if (Object.keys(delServidor).length > 0) setErrores((anteriores) => ({ ...anteriores, ...delServidor }));
  };

  const terminar = (respuesta: RespuestaRenovacion) => {
    alEnviando(false);
    alTerminar(respuesta);
  };

  const cobrarEnEfectivo = () => {
    // Dos clics en el mismo paso, antes de que el botón se pinte desactivado: el segundo no envía nada.
    if (enCurso.current || pendiente || !abierta || !seleccionDeEnvio || total === null || verificandoElCodigo) return;
    const datos = renovarEnEfectivoSchema.safeParse({
      claveIdempotencia: clave,
      ...seleccionDeEnvio,
      montoMostrado: total,
    });
    if (!datos.success) return;
    enCurso.current = true;
    alEnviando(true);
    efectivo.mutate(datos.data, {
      onSuccess: terminar,
      onError: (error) => {
        alEnviando(false);
        alFallar(error);
      },
      onSettled: () => {
        enCurso.current = false;
      },
    });
  };

  const enviarComprobante = () => {
    if (enCurso.current || pendiente || !seleccionDeEnvio || verificandoElCodigo) return;
    const archivo = elegida.foto?.archivo;
    setFaltaImagen(!archivo);
    const problemas: Partial<Record<CampoComprobante, string>> = {};
    if (fechaOperacion === '') problemas.fechaOperacion = 'Elige la fecha de la operación.';
    else if (fechaOperacion > hoy) problemas.fechaOperacion = 'La fecha de la operación no puede ser posterior a hoy.';
    else if (fechaOperacion < minimaFecha) {
      problemas.fechaOperacion = `La fecha de la operación no puede ser anterior al ${formatearFechaCalendario(minimaFecha)}.`;
    }
    const datos = datosRenovacionComprobanteSchema.safeParse({
      claveIdempotencia: clave,
      ...seleccionDeEnvio,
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
    alEnviando(true);
    comprobante.mutate(
      { datos: datos.data, archivo },
      {
        onSuccess: (respuesta) => {
          elegida.elegir(null);
          terminar(respuesta);
        },
        onError: (error) => {
          alEnviando(false);
          alFallar(error);
        },
        onSettled: () => {
          enCurso.current = false;
        },
      },
    );
  };

  return (
    <form
      noValidate
      onSubmit={(evento) => {
        evento.preventDefault();
        if (metodo === 'EFECTIVO') cobrarEnEfectivo();
        else enviarComprobante();
      }}
      className="space-y-4"
    >
      <fieldset disabled={pendiente} className="min-w-0 space-y-4">
        <legend className="sr-only">Datos de la renovación</legend>

        <fieldset className="min-w-0">
          <legend className="text-etiqueta font-semibold text-noche">Plan</legend>
          {oferta.planes.length === 0 ? (
            <p className="mt-1 text-sm text-pizarra">
              No hay planes disponibles para este alumno en {formatearMes(oferta.mes)}.
            </p>
          ) : (
            <div className="mt-1 space-y-2">
              {oferta.planes.map((candidato) => (
                <label
                  key={candidato.id}
                  className="flex min-h-11 cursor-pointer items-start gap-3 rounded-control border border-borde-suave bg-superficie p-3 text-base text-noche has-[:checked]:border-aqua-profundo has-[:checked]:bg-estado-aqua-fondo has-[:checked]:ring-1 has-[:checked]:ring-aqua-profundo"
                >
                  <input
                    type="radio"
                    name="plan"
                    value={candidato.id}
                    checked={planId === candidato.id}
                    onChange={() => elegirPlan(candidato.id)}
                    className="mt-1 size-5 shrink-0 accent-aqua-profundo"
                  />
                  <span className="min-w-0">
                    <span className="block font-medium">{candidato.nombre}</span>
                    <span className="block text-sm tabular-nums text-pizarra">
                      {candidato.vecesPorSemana === 1 ? '1 vez' : `${candidato.vecesPorSemana} veces`} por semana ·{' '}
                      {candidato.clasesPorMes} clases al mes · {formatearSoles(candidato.precio)} al mes
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </fieldset>

        {plan ? (
          <SelectorDeHorario
            key={plan.id}
            plan={plan}
            horas={oferta.horas}
            seleccion={horarioElegido}
            alCambiar={elegirHorario}
            permiteDistintas
            sinCupo={sinCupo}
          />
        ) : null}

        {completa && cotizacion.data ? (
          <CampoCodigoDescuento
            aplicado={descuento?.codigo ?? null}
            ocupado={verificandoElCodigo || pendiente}
            error={errorDelCodigo}
            alAplicar={aplicarCodigo}
            alQuitar={quitarCodigo}
            titulo="Código de descuento (opcional)"
          />
        ) : null}

        {completa ? (
          <section aria-label="Cotización" className="hundido p-4 text-center">
            {cotizacion.data ? (
              <>
                <span className="block text-sm text-pizarra">Total a cobrar</span>
                <span className="block text-3xl font-extrabold tabular-nums text-noche">
                  {formatearSoles(total ?? '')}
                </span>
                <span className="block text-sm tabular-nums text-pizarra">
                  {cotizacion.data.cotizacion.clasesTotales} clases · del{' '}
                  {formatearFechaCalendario(cotizacion.data.cotizacion.fechaInicio)} al{' '}
                  {formatearFechaCalendario(cotizacion.data.cotizacion.fechaFin)}. El precio ya incluye IGV.
                </span>
                {cotizacion.data.cotizacion.esProporcional ? (
                  <span className="mt-1 block text-sm tabular-nums text-noche">
                    Monto proporcional: {cotizacion.data.cotizacion.clasesTotales} de{' '}
                    {cotizacion.data.cotizacion.clasesPorMes} clases del mes (precio del plan{' '}
                    {formatearSoles(cotizacion.data.cotizacion.precioPlan)}).
                  </span>
                ) : null}
                {descuento && total === descuento.total ? (
                  <LineasDeDescuento descuento={descuento} className="mx-auto mt-2 max-w-xs text-left" />
                ) : null}
              </>
            ) : cotizacion.isError ? (
              esErrorDeApi(cotizacion.error, 401) ? null : (
                <span role="alert" className="block text-sm text-error">
                  {mensajeDeRenovacion(cotizacion.error)}
                </span>
              )
            ) : (
              <span role="status" className="block text-sm text-pizarra">
                Calculando el monto…
              </span>
            )}
          </section>
        ) : null}

        {completa && total !== null ? (
          <>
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
                    <button
                      type="button"
                      onClick={() => void consultaCaja.refetch()}
                      className={ESTILO_BOTON.secundario}
                    >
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
                  El comprobante queda por verificar en «Pagos por verificar». El lugar queda reservado y la mensualidad
                  empieza a valer cuando se aprueba el pago; el ingreso entra a tu caja abierta en ese momento.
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
                  min={minimaFecha}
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
          </>
        ) : null}
      </fieldset>

      {avisoDeMonto ? <Aviso>{mensajeDeRenovacion(falla)}</Aviso> : null}
      {errorDeCaja ? (
        <div className="space-y-2">
          <Alerta>{mensajeDeRenovacion(falla)}</Alerta>
          <Link to="/panel/caja" className={ESTILO_BOTON.secundario}>
            Ir a tu caja
          </Link>
        </div>
      ) : null}
      {errorGeneral ? <Alerta>{mensajeDeRenovacion(falla)}</Alerta> : null}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={alCerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
          {sinSalida ? 'Cerrar' : 'Volver'}
        </button>
        {metodo === 'EFECTIVO' ? (
          <button
            type="submit"
            disabled={pendiente || sinSalida || !completa || total === null || !abierta || verificandoElCodigo}
            className={ESTILO_BOTON.primario}
          >
            {pendiente ? 'Cobrando…' : total !== null && completa ? `Cobrar ${formatearSoles(total)}` : 'Cobrar'}
          </button>
        ) : (
          <button
            type="submit"
            disabled={pendiente || sinSalida || !completa || total === null || verificandoElCodigo}
            className={ESTILO_BOTON.primario}
          >
            {pendiente ? 'Enviando…' : 'Enviar a verificación'}
          </button>
        )}
      </div>
    </form>
  );
}

function ResultadoDeRenovacion({
  nombre,
  respuesta,
  alCerrar,
}: {
  nombre: string;
  respuesta: RespuestaRenovacion;
  alCerrar: () => void;
}) {
  const { renovacion, pago, repetida } = respuesta;
  const enVerificacion = renovacion.estado === 'EN_VERIFICACION';
  return (
    <Modal titulo={enVerificacion ? 'Renovación enviada a verificación' : 'Renovación registrada'} alCerrar={alCerrar}>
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
        {repetida ? (
          <Aviso>Esta renovación ya estaba registrada con la misma clave: no se cobró otra vez.</Aviso>
        ) : null}
        {renovacion.descuento ? <LineasDeDescuento descuento={renovacion.descuento} className="tarjeta p-3" /> : null}
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="font-medium text-pizarra">Mes</dt>
          <dd className="tabular-nums text-noche">{formatearMes(renovacion.mes)}</dd>
          <dt className="font-medium text-pizarra">Plan</dt>
          <dd className="text-noche">{renovacion.plan.nombre}</dd>
          <dt className="font-medium text-pizarra">Clases</dt>
          <dd className="tabular-nums text-noche">
            {renovacion.clasesTotales} del {formatearFechaCalendario(renovacion.fechaInicio)} al{' '}
            {formatearFechaCalendario(renovacion.fechaFin)}
          </dd>
          <dt className="font-medium text-pizarra">Horario</dt>
          <dd className="tabular-nums text-noche">
            {renovacion.clases.map((clase) => textoDeClase(clase)).join(' · ')}
          </dd>
        </dl>
        <p className="text-sm text-pizarra">
          {enVerificacion
            ? 'El lugar queda reservado. La mensualidad empieza a valer cuando se apruebe el comprobante en «Pagos por verificar».'
            : 'La mensualidad ya está vigente y el ingreso quedó en tu caja de hoy.'}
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
