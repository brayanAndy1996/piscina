import {
  cotizarInscripcionSchema,
  type Cotizacion,
  type DescuentoAplicado,
  type DiaYHora,
  enviarInscripcionSchema,
  type MesesInscripcion,
  type RespuestaInscripcionCreada,
  type TextosConsentimiento,
} from '@aquagestion/contratos';
import { type FormEvent, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { type Path, useForm, useWatch } from 'react-hook-form';
import { Link, useParams } from 'react-router';
import { ErrorDeApi, esErrorDeApi } from '../../api/cliente';
import { MarcoPublico } from '../../componentes/MarcoPublico';
import { frasePorTelefono } from '../../componentes/Telefono';
import { Alerta, Aviso, BarraDeAcciones, Cargando, ESTILO_BOTON, ESTILO_ENLACE, Modal } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { formatearDiaYMes, mesSiguiente, nombreDelMes } from '../../lib/fechas';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { mensajeDeDescuento } from '../descuentos/formato';
import { useFotoElegida, useSubirFoto } from '../foto/hooks';
import { conUnicaHora, horarioDe, quitarHoras, SIN_SELECCION, sinHorasLlenas } from '../horario/horario';
import { horasSinCupo, mensajeDeHorasLlenas } from '../horario/mensajes';
import { AVISO_DE_RECUPERACION, conSeleccionVigente, recuperarBorrador } from './borrador';
import {
  CAMPOS_INICIALES,
  type CamposInscripcion,
  construirEnvio,
  type Errores,
  erroresDeEsquema,
  ETIQUETA_PASO,
  esMenor,
  fichaSaltada,
  hayAlgoEnLaFicha,
  incoherenciaDeEdad,
  mesDeLaInscripcion,
  mesesDelPlan,
  nuevaClaveDeEnvio,
  type Paso,
  pasoDeCampo,
  pasosDeInscripcion,
  validarPaso,
} from './campos';
import { ConfirmacionInscripcion } from './ConfirmacionInscripcion';
import { codigoDeSolicitudYaRegistrada, cotizacionDeMontoCambio, textosActualizadosDe } from './errores';
import { IndicadorDeAvance } from './IndicadorDeAvance';
import {
  useCotizar,
  useEnviarInscripcion,
  useEsRecepcion,
  useFormularioInscripcion,
  useMesesInscripcion,
} from './hooks';
import { useBorrador } from './useBorrador';
import { AvisoDeEdad } from './pasos/AvisoDeEdad';
import { PasoApoderado } from './pasos/PasoApoderado';
import { PasoDatos } from './pasos/PasoDatos';
import { PasoFicha } from './pasos/PasoFicha';
import { PasoFoto } from './pasos/PasoFoto';
import { PasoPlan } from './pasos/PasoPlan';
import { PasoQuien } from './pasos/PasoQuien';
import { PasoResumen } from './pasos/PasoResumen';

/**
 * `/a/{nombreCorto}/inscripcion`: el formulario público de inscripción (HU-01, HU-02; criterio 43 de 005), sin sesión, para el celular y
 * para la PC de recepción. Guía por pasos (038c, criterio 45): a quién se inscribe, apoderado (solo si es menor), datos del alumno, ficha médica
 * (se puede saltar), el plan (nivel, plan, mes, días y hora), la foto opcional (que se sube aparte, después del 201) y el resumen con la
 * cotización y los consentimientos. Es el mismo formulario para el cliente y para la secretaria que inscribe desde «Nueva inscripción» (DR-3).
 */
export function PaginaInscripcion() {
  const { nombreCorto = '' } = useParams();
  return (
    <MarcoPublico nombreCorto={nombreCorto} ancho="amplio">
      <ContenidoInscripcion nombreCorto={nombreCorto} />
    </MarcoPublico>
  );
}

function ContenidoInscripcion({ nombreCorto }: { nombreCorto: string }) {
  const meses = useMesesInscripcion(nombreCorto);

  if (meses.data === undefined) {
    if (meses.isPending) {
      return <Cargando texto="Cargando el formulario…" textoVisible />;
    }
    return <ErrorDeCarga error={meses.error} reintentar={() => void meses.refetch()} />;
  }
  if (meses.data.meses.length === 0) {
    return <Alerta>Por ahora no hay meses disponibles para inscribirse.</Alerta>;
  }
  const recargarMeses = async () => {
    await meses.refetch();
  };
  return <Asistente key={nombreCorto} nombreCorto={nombreCorto} meses={meses.data} recargarMeses={recargarMeses} />;
}

/** Lo que se ve cuando no cargaron los meses o la oferta: el motivo y la forma de intentar de nuevo. */
function ErrorDeCarga({ error, reintentar }: { error: unknown; reintentar: () => void }) {
  return (
    <div className="space-y-3">
      <Alerta>{textoDeErrorDeCarga(error)}</Alerta>
      <button type="button" onClick={reintentar} className={ESTILO_BOTON.secundario}>
        Reintentar
      </button>
    </div>
  );
}

function textoDeErrorDeCarga(error: unknown): string {
  return esErrorDeApi(error, 429)
    ? 'Hiciste demasiadas consultas desde esta conexión. Espera un minuto e inténtalo de nuevo.'
    : mensajeGeneral(error);
}

/**
 * Un nombre de ruta de campo de la API como ruta del formulario: sin los números de posición, y todo lo del horario (`inscripcion.horario.0.horaInicio`)
 * en `inscripcion.horario`.
 */
function rutaDeCampo(campo: string): string {
  const ruta = campo
    .split('.')
    .filter((parte) => !/^[0-9]+$/.test(parte))
    .join('.');
  return ruta.startsWith('inscripcion.horario') ? 'inscripcion.horario' : ruta;
}

interface DetalleDeError {
  /** Lo que se le dice a la persona. */
  texto: string;
  /** Si la persona ya tiene una solicitud o puede consultarla, un enlace a la consulta con código y DNI. */
  conConsulta: boolean;
  /** El código de descuento ya no se puede aplicar al enviar: se ofrece seguir sin él (015, criterio 34). */
  sinCodigo?: boolean;
  /** `SIN_CLASES_EN_EL_MES`: `texto` es el de la API y lo que se dice se arma al pintar, con los meses al día. */
  sinClases?: boolean;
}

/** Lo que se dice cuando una oferta nueva deja sin valor algo de lo elegido después de haberlo elegido. */
const AVISO_DE_CAMBIO = {
  plan: 'El plan que elegiste ya no se puede elegir. Elige otro plan y su horario.',
  mes: 'El mes que elegiste ya no está disponible. Revisa el mes y el horario.',
  horario: 'El horario que elegiste ya no está disponible. Revisa y elige otra vez.',
};

function Asistente({
  nombreCorto,
  meses,
  recargarMeses,
}: {
  nombreCorto: string;
  meses: MesesInscripcion;
  recargarMeses: () => Promise<void>;
}) {
  // El borrador de la pestaña (lote 029, cambio 3): si lo hay y es válido, se restauran los campos, la clave y el paso.
  const [recuperado] = useState(() => recuperarBorrador(nombreCorto, { hoy: meses.hoy }));
  const form = useForm<CamposInscripcion>({ defaultValues: recuperado?.campos ?? CAMPOS_INICIALES });
  const { control, getValues, setError: marcarError, setValue } = form;
  // La clave se crea una vez por formulario: un doble clic o un reintento no duplica la solicitud (criterio 43). El borrador la conserva (DT-4).
  const [claveDeEnvio, setClaveDeEnvio] = useState(() => recuperado?.claveIdempotencia ?? nuevaClaveDeEnvio());
  const clienteDeConsultas = useQueryClient();
  const [paso, setPaso] = useState<Paso>(recuperado?.paso ?? 'quien');
  const [recargandoMeses, setRecargandoMeses] = useState(false);
  const [cotizacion, setCotizacion] = useState<Cotizacion | null>(null);
  const [creada, setCreada] = useState<RespuestaInscripcionCreada | null>(null);
  // El descuento del código aplicado (lo decide la API, la web solo lo muestra) y el motivo si la API no aceptó el último código (015, criterio 34).
  const [descuento, setDescuento] = useState<DescuentoAplicado | null>(null);
  const [errorCodigo, setErrorCodigo] = useState<string | null>(null);
  const esRecepcion = useEsRecepcion(nombreCorto);
  const [aviso, setAviso] = useState<string | null>(recuperado ? AVISO_DE_RECUPERACION : null);
  const [error, setError] = useState<DetalleDeError | null>(null);
  // El intento de salir de «Datos» y su fecha de nacimiento: mientras la fecha siga y no cuadre con lo respondido, se avisa (criterio 46).
  const [revision, setRevision] = useState<{ fecha: string; intento: number } | null>(null);
  const revisarEdad = (fecha: string) => setRevision((anterior) => ({ fecha, intento: (anterior?.intento ?? 0) + 1 }));
  // Las horas que se quitaron porque los cupos nuevos (de otro mes) ya no las tienen (criterio 48).
  const [horasQuitadas, setHorasQuitadas] = useState<readonly DiaYHora[]>([]);
  // Tras un cambio de monto o de mes, enviar de nuevo pide una confirmación explícita (criterio 43).
  const [pideConfirmar, setPideConfirmar] = useState(false);
  // «Saltar este paso» con algo escrito en la ficha médica pide confirmar (lote 037, criterio 4.7).
  const [confirmaSalto, setConfirmaSalto] = useState(false);
  const [textosNuevos, setTextosNuevos] = useState<{
    menor: boolean;
    version: string;
    textos: TextosConsentimiento;
  } | null>(null);
  const cotizar = useCotizar(nombreCorto);
  const enviar = useEnviarInscripcion(nombreCorto);
  const fotoElegida = useFotoElegida();
  const subirFoto = useSubirFoto(nombreCorto);

  const quien = useWatch({ control, name: 'quien' });
  const fechaNacimiento = useWatch({ control, name: 'alumno.fechaNacimiento' });
  const nivel = useWatch({ control, name: 'alumno.nivel' });
  const planId = useWatch({ control, name: 'inscripcion.planId' });
  const seleccion = useWatch({ control, name: 'inscripcion.seleccion' });
  const mesDelFormulario = useWatch({ control, name: 'inscripcion.mes' });

  // La oferta del mes en curso trae los planes (que no dependen del mes), la academia, la fecha de hoy y los textos. Las horas son las del mes del
  // plan: el único que tiene o el que eligió la persona (criterio 48).
  const mesesOfrecidos = meses.meses.map((ofrecido) => ofrecido.mes);
  const primerMes = mesesOfrecidos[0] ?? null;
  const consultaOferta = useFormularioInscripcion(nombreCorto, primerMes);
  const oferta = consultaOferta.data;
  const plan = oferta?.planes.find((candidato) => candidato.id === planId);
  const delPlan = plan ? mesesDelPlan(plan, mesesOfrecidos) : [];
  const mesElegido = mesDeLaInscripcion(delPlan, mesDelFormulario);
  const esOtroMes = mesElegido !== null && mesElegido !== primerMes;
  const consultaDelMes = useFormularioInscripcion(nombreCorto, esOtroMes ? mesElegido : null);
  const horas = mesElegido === null ? undefined : esOtroMes ? consultaDelMes.data?.horas : oferta?.horas;
  const errorDeHoras = esOtroMes && consultaDelMes.isError ? textoDeErrorDeCarga(consultaDelMes.error) : null;

  const hoy = oferta?.hoy ?? meses.hoy;
  const telefonoAcademia = oferta?.academia.telefono ?? null;
  const recargarOferta = () => {
    void consultaOferta.refetch();
    if (esOtroMes) void consultaDelMes.refetch();
  };
  const borrador = useBorrador({ nombreCorto, form, paso, claveIdempotencia: claveDeEnvio });

  // Lo elegido se revisa contra la oferta solo en el paso del plan y en los que siguen: en los anteriores nada cambia solo. Lo que ya no vale se
  // quita y, desde la foto o el resumen, se vuelve al plan diciéndolo. Nunca se elige otra hora ni otro mes por la persona (criterio 48). Lo
  // restaurado del borrador se revisa sin avisar (criterio 50).
  const restaurando = useRef(recuperado !== null);
  // La única hora de un plan se marca cuando llegan las horas de su mes, y solo justo después de elegir el plan.
  const porPremarcar = useRef(false);
  // Mientras se cotiza o se envía se espera: se revisa al terminar, ya en el paso al que se llegó.
  const enEspera = cotizar.isPending || enviar.isPending;
  const revisarLoElegido = useEffectEvent(() => {
    if (oferta === undefined || enEspera || creada) return;
    if (paso !== 'plan' && paso !== 'foto' && paso !== 'resumen') return;
    const callado = restaurando.current;
    const volverAlPlan = (motivo: keyof typeof AVISO_DE_CAMBIO) => {
      if (paso !== 'plan') {
        setPaso('plan');
        setCotizacion(null);
        setPideConfirmar(false);
        setError(null);
      }
      setAviso(AVISO_DE_CAMBIO[motivo]);
      void recargarMeses();
    };

    const actuales = getValues();
    // Se lee antes de escribir: `getValues` comparte los objetos de adentro con el formulario.
    const planAntes = actuales.inscripcion.planId;
    const vigentes = conSeleccionVigente(actuales, {
      planes: oferta.planes,
      mesesOfrecidos: meses.meses.map((ofrecido) => ofrecido.mes),
    });
    if (vigentes !== actuales) {
      setValue('inscripcion.planId', vigentes.inscripcion.planId);
      setValue('inscripcion.mes', vigentes.inscripcion.mes);
      setValue('inscripcion.seleccion', vigentes.inscripcion.seleccion);
      const sinPlan = vigentes.inscripcion.planId === '';
      if (sinPlan) restaurando.current = false;
      if (!callado && planAntes !== '') volverAlPlan(sinPlan ? 'plan' : 'mes');
      return;
    }
    if (plan === undefined || mesElegido === null) {
      restaurando.current = false;
      return;
    }
    if (horas === undefined) return;

    const elegido = actuales.inscripcion.seleccion;
    const vigente = sinHorasLlenas(elegido, plan, horas);
    const premarcar = porPremarcar.current;
    porPremarcar.current = false;
    restaurando.current = false;
    const cambio = vigente.seleccion !== elegido;
    if (cambio) setValue('inscripcion.seleccion', vigente.seleccion);
    // Después del plan tampoco vale una elección incompleta (por ejemplo, el plan cambió sus veces por semana).
    const incompleta = paso !== 'plan' && horarioDe(elegido).length !== plan.vecesPorSemana;
    if (!callado && (cambio || incompleta)) {
      setHorasQuitadas(vigente.quitadas);
      if (paso !== 'plan') volverAlPlan('horario');
    } else if (premarcar && paso === 'plan') {
      const conHora = conUnicaHora(elegido, plan, horas);
      if (conHora !== elegido) setValue('inscripcion.seleccion', conHora);
    }
  });
  // Cuando cambia la oferta, los meses, las horas del mes o el paso (no con cada tecla).
  useEffect(() => {
    revisarLoElegido();
  }, [paso, oferta, meses, horas, plan, mesElegido, enEspera, creada]);

  // Los pasos salen de lo respondido al inicio; quién acepta y a quién se envía como apoderado, de la fecha de nacimiento.
  const menor = esMenor(fechaNacimiento, hoy);
  const pasos = pasosDeInscripcion(quien === 'MENOR');
  const indice = Math.max(0, pasos.indexOf(paso));
  const horario = horarioDe(seleccion, esRecepcion);
  const avisoDeEdad =
    paso === 'datos' && revision?.fecha === fechaNacimiento ? incoherenciaDeEdad(quien, fechaNacimiento, hoy) : null;
  const textosVigentes =
    textosNuevos && textosNuevos.menor === menor
      ? textosNuevos
      : oferta
        ? {
            version: oferta.consentimientos.version,
            textos: menor ? oferta.consentimientos.textosMenor : oferta.consentimientos.textos,
          }
        : null;

  // Al cambiar de paso, el foco va al encabezado del paso (lectores de pantalla y teclado) y la pantalla se acerca a él.
  const encabezado = useRef<HTMLHeadingElement>(null);
  const primerPaso = useRef(true);
  useEffect(() => {
    if (primerPaso.current) {
      primerPaso.current = false;
      return;
    }
    encabezado.current?.focus();
  }, [paso]);

  /** Un paso que no existe en este formulario (el del apoderado de un mayor) cae en «Datos», donde se avisa si la edad no cuadra. */
  const pasoQueExiste = (destino: Paso): Paso => (pasos.includes(destino) ? destino : 'datos');

  const irA = (nuevo: Paso) => {
    setPaso(nuevo);
    setAviso(null);
    setError(null);
    setRevision(null);
  };

  const marcarErrores = (errores: Errores) => {
    let primero = true;
    for (const [ruta, message] of Object.entries(errores)) {
      marcarError(ruta as Path<CamposInscripcion>, { message }, { shouldFocus: primero });
      primero = false;
    }
  };

  // --- Errores de la selección: la persona vuelve a elegir con la oferta al día ---------------------------------------------------

  const volverAElegir = (
    texto: string,
    opciones: { quitarPlan?: boolean; quitarHorario?: boolean; sinClases?: boolean } = {},
  ) => {
    if (opciones.quitarPlan) setValue('inscripcion.planId', '');
    if (opciones.quitarHorario || opciones.quitarPlan) setValue('inscripcion.seleccion', SIN_SELECCION);
    setPaso('plan');
    setCotizacion(null);
    setPideConfirmar(false);
    setHorasQuitadas([]);
    setAviso(null);
    setError({ texto, conConsulta: false, ...(opciones.sinClases ? { sinClases: true } : {}) });
    recargarOferta();
    void recargarMeses();
  };

  /**
   * Ya no quedan clases este mes con los días elegidos. Si todavía no abre la inscripción al mes siguiente, el aviso dice desde qué fecha
   * (DR-4); si el plan ya lo tiene, que se elija aquí mismo (criterio 49). Sin el mes siguiente a la vista, el mensaje de la API.
   */
  const textoSinClasesEnElMes = (mensajeDeLaApi: string): string => {
    const base = 'Ya no quedan clases este mes con los días elegidos.';
    if (meses.aperturaMesSiguiente) {
      const mesDeLaApertura = meses.aperturaMesSiguiente.slice(0, 7);
      return `${base} Las inscripciones para ${nombreDelMes(mesSiguiente(mesDeLaApertura))} se abren el ${formatearDiaYMes(meses.aperturaMesSiguiente)}.`;
    }
    // Con los meses recién pedidos, el plan puede tener ya dos y la persona todavía no haber elegido: se compara con el mes en curso.
    const siguiente = delPlan.find((mes) => primerMes !== null && mes > primerMes);
    if (siguiente) return `${base} Puedes elegir ${nombreDelMes(siguiente)} completo aquí mismo.`;
    return mensajeDeLaApi;
  };

  /**
   * El mes cambió desde que la persona empezó (010d, criterio 17): se piden de nuevo los meses y la oferta, se descarta lo que dependía del
   * mes (mes, plan, horario y cotización) y se pide elegir otra vez en el paso del plan.
   */
  const reiniciarPorCambioDeMes = async () => {
    setValue('inscripcion.mes', '');
    setValue('inscripcion.planId', '');
    setValue('inscripcion.seleccion', SIN_SELECCION);
    setCotizacion(null);
    setPideConfirmar(false);
    setHorasQuitadas([]);
    restaurando.current = false;
    porPremarcar.current = false;
    setPaso('plan');
    setAviso(null);
    setError(null);
    setRecargandoMeses(true);
    // La oferta se pide otra vez aunque falle la recarga de los meses.
    void clienteDeConsultas.invalidateQueries({ queryKey: ['inscripcion', nombreCorto, 'oferta'] });
    await recargarMeses();
    setRecargandoMeses(false);
    setError({
      texto: 'Cambió el mes desde que empezaste la inscripción. Elige otra vez el plan y el horario.',
      conConsulta: false,
    });
  };

  /** Cambiar de mes conserva el plan, los días y la hora; cuando lleguen las horas de ese mes se revisa que sigan libres (criterio 48). */
  const elegirMes = (mes: string) => {
    if (mes === mesElegido) return;
    restaurando.current = false;
    setValue('inscripcion.mes', mes, { shouldDirty: true });
    form.clearErrors('inscripcion.mes');
    setHorasQuitadas([]);
    setCotizacion(null);
    setPideConfirmar(false);
    setAviso(null);
    setError(null);
    // El mes en curso ya estaba cargado: se pide otra vez para no mostrar cupos viejos.
    if (mes === primerMes) void consultaOferta.refetch();
  };

  /** «Borrar datos y empezar de nuevo» (criterio 3.4): sin borrador, con el formulario vacío, otra clave y en el primer paso. */
  const empezarDeNuevo = () => {
    borrador.reiniciar();
    form.reset(CAMPOS_INICIALES);
    fotoElegida.elegir(null);
    setClaveDeEnvio(nuevaClaveDeEnvio());
    setPaso('quien');
    setCotizacion(null);
    setDescuento(null);
    setErrorCodigo(null);
    setTextosNuevos(null);
    setPideConfirmar(false);
    setHorasQuitadas([]);
    setRevision(null);
    setAviso(null);
    setError(null);
    restaurando.current = false;
    porPremarcar.current = false;
  };

  /** La persona cambia algo del plan: lo que se avisó deja de aplicar y lo restaurado ya se revisó. */
  const alCambiarElPlan = () => {
    restaurando.current = false;
    setHorasQuitadas([]);
    setAviso(null);
  };

  /** Errores que comparten la cotización y el envío (el mismo orden de la spec). Devuelve `true` si ya los atendió. */
  const atenderErrorDeSeleccion = (falla: unknown): boolean => {
    if (!(falla instanceof ErrorDeApi) || falla.estado !== 409) return false;
    switch (falla.codigo) {
      case 'PLAN_NO_DISPONIBLE':
        volverAElegir(falla.message, { quitarPlan: true });
        return true;
      case 'SELECCION_NO_VALIDA':
        volverAElegir(falla.message, { quitarHorario: true });
        return true;
      case 'SIN_CLASES_EN_EL_MES':
        volverAElegir(falla.message, { sinClases: true });
        return true;
      case 'MES_CAMBIO':
        void reiniciarPorCambioDeMes();
        return true;
      case 'SIN_CUPO': {
        // Se dice qué día y hora se llenaron, se quitan de lo elegido y se pide la oferta de nuevo (criterio 42).
        const llenas = horasSinCupo(falla);
        setValue('inscripcion.seleccion', quitarHoras(getValues('inscripcion.seleccion'), llenas));
        volverAElegir(mensajeDeHorasLlenas(llenas));
        return true;
      }
      default:
        return false;
    }
  };

  // --- Cotización ----------------------------------------------------------------------------------------------------------------

  /**
   * Pide la cotización con el código aplicado (o sin código). Si la API no acepta el código y quien llama dio `alFallarElCodigo`, le pasa el
   * mensaje del motivo (DR-10); los demás errores siguen el camino de siempre.
   */
  const pedirCotizacion = (
    codigo: string | null,
    alTerminar: (respuesta: { cotizacion: Cotizacion; descuento?: DescuentoAplicado | undefined }) => void,
    alFallarElCodigo?: (mensaje: string) => void,
    mes: string | null = mesElegido,
  ) => {
    const campos = getValues();
    const pedido = cotizarInscripcionSchema.safeParse({
      planId: campos.inscripcion.planId,
      nivel: campos.alumno.nivel,
      horario: horarioDe(campos.inscripcion.seleccion, esRecepcion),
      ...(mes !== null ? { mes } : {}),
      ...(codigo ? { codigoDescuento: codigo } : {}),
    });
    if (!pedido.success) {
      marcarErrores(
        Object.fromEntries(
          Object.entries(erroresDeEsquema(pedido.error)).map(([ruta, m]) => [`inscripcion.${ruta}`, m]),
        ),
      );
      return;
    }
    cotizar.mutate(pedido.data, {
      onSuccess: alTerminar,
      onError: (falla) => {
        const motivo = mensajeDeDescuento(falla);
        if (motivo !== null && alFallarElCodigo) {
          alFallarElCodigo(motivo);
          return;
        }
        if (atenderErrorDeSeleccion(falla)) return;
        setError({
          texto: esErrorDeApi(falla, 429)
            ? `Hiciste demasiadas consultas desde esta conexión. Espera un minuto e inténtalo de nuevo.${frasePorTelefono(telefonoAcademia)}`
            : mensajeGeneral(falla),
          conConsulta: false,
        });
      },
    });
  };

  /**
   * Cotiza al salir del paso del plan. Si había un código aplicado y la API ya no lo acepta con la elección nueva (otro plan, otra fecha), sigue
   * sin él y se lo dice en el resumen: la cotización sin código es siempre válida (015, criterio 34).
   */
  const cotizarYSeguir = (codigo: string | null) => {
    pedirCotizacion(
      codigo,
      (respuesta) => {
        // El mes que la persona vio al seguir queda como el suyo: si después deja de estar, se le dice y no se cambia por otro.
        setValue('inscripcion.mes', respuesta.cotizacion.mes);
        setCotizacion(respuesta.cotizacion);
        setDescuento(respuesta.descuento ?? null);
        irA('foto');
      },
      (motivo) => {
        setDescuento(null);
        setErrorCodigo(`${motivo} Seguimos sin descuento.`);
        cotizarYSeguir(null);
      },
    );
  };

  const aplicarCodigo = (texto: string) => {
    setErrorCodigo(null);
    setError(null);
    pedirCotizacion(
      texto,
      (respuesta) => {
        setCotizacion(respuesta.cotizacion);
        setDescuento(respuesta.descuento ?? null);
        setPideConfirmar(false);
        setAviso(null);
      },
      (motivo) => setErrorCodigo(motivo),
      cotizacion?.mes ?? mesElegido,
    );
  };

  const quitarCodigo = () => {
    setDescuento(null);
    setErrorCodigo(null);
    setPideConfirmar(false);
    setAviso(null);
  };

  /** Ya en el envío: el código dejó de aplicar (venció, se agotó…). Se sigue con el total sin descuento, que la persona confirma de nuevo. */
  const continuarSinCodigo = () => {
    setDescuento(null);
    setErrorCodigo(null);
    setError(null);
    setPideConfirmar(true);
    setAviso(
      cotizacion
        ? `Quitamos el código. El total ahora es ${formatearSoles(cotizacion.monto)}. Revisa y confirma para enviar.`
        : 'Quitamos el código.',
    );
  };

  // --- Envío ---------------------------------------------------------------------------------------------------------------------

  const atenderErrorDeEnvio = (falla: unknown) => {
    if (atenderErrorDeSeleccion(falla)) return;
    const telefono = frasePorTelefono(telefonoAcademia);
    if (esErrorDeApi(falla, 400, 'SOLICITUD_INVALIDA')) {
      const errores: Errores = {};
      for (const { campo, mensaje } of erroresPorCampo(falla)) {
        const ruta = rutaDeCampo(campo);
        if (!(ruta in errores)) errores[ruta] = mensaje;
      }
      const rutas = Object.keys(errores);
      marcarErrores(errores);
      // La API decide la edad con su fecha: se pide otra vez, para que el aviso de «Datos» la use (criterio 46).
      if (rutas.includes('apoderado') || rutas.includes('alumno.fechaNacimiento')) recargarOferta();
      const primera = rutas[0];
      setRevision(null);
      setPaso(primera ? pasoQueExiste(pasoDeCampo(primera)) : 'datos');
      setError({
        texto:
          primera === 'apoderado' || primera === ''
            ? (errores[primera] ?? falla.message)
            : 'Revisa los datos marcados en rojo.',
        conConsulta: false,
      });
      return;
    }
    const motivoDelCodigo = mensajeDeDescuento(falla);
    if (motivoDelCodigo !== null) {
      setError({ texto: `${motivoDelCodigo} Puedes continuar sin el código.`, conConsulta: false, sinCodigo: true });
      return;
    }
    if (esErrorDeApi(falla, 409, 'MONTO_CAMBIO')) {
      const nueva = cotizacionDeMontoCambio(falla.detalles);
      if (nueva) {
        const anterior = descuento ? descuento.total : cotizacion?.monto;
        setCotizacion(nueva.cotizacion);
        setDescuento(nueva.descuento);
        setPideConfirmar(true);
        setError(null);
        setAviso(
          `${falla.message} ${anterior ? `Antes: ${formatearSoles(anterior)}. ` : ''}Ahora: ${formatearSoles(nueva.descuento ? nueva.descuento.total : nueva.cotizacion.monto)}.`,
        );
        return;
      }
    }
    if (esErrorDeApi(falla, 409, 'TEXTOS_ACTUALIZADOS')) {
      const nuevos = textosActualizadosDe(falla.detalles);
      if (nuevos) setTextosNuevos({ menor, ...nuevos });
      setValue('consentimientos.datosPersonales', false);
      setValue('consentimientos.deslinde', false);
      setValue('consentimientos.imagen', false);
      recargarOferta();
      setError(null);
      setAviso(falla.message);
      return;
    }
    if (esErrorDeApi(falla, 409, 'SOLICITUD_YA_REGISTRADA')) {
      const codigo = codigoDeSolicitudYaRegistrada(falla.detalles);
      if (codigo) borrador.cerrar();
      setError({
        texto: codigo
          ? `Tu solicitud ya se registró. Tu código es ${codigo}. Para seguirla, usa tu código y tu DNI.`
          : `${falla.message}${telefono}`,
        conConsulta: true,
      });
      return;
    }
    if (esErrorDeApi(falla, 409, 'DNI_YA_REGISTRADO')) {
      setError({ texto: `${falla.message}${telefono}`, conConsulta: true });
      return;
    }
    if (esErrorDeApi(falla, 409, 'LIMITE_DE_RESERVAS_PENDIENTES')) {
      setError({ texto: `${falla.message}${telefono}`, conConsulta: false });
      return;
    }
    if (esErrorDeApi(falla, 429)) {
      setError({
        texto: `Hiciste demasiados envíos desde esta conexión. Espera un rato e inténtalo de nuevo.${telefono}`,
        conConsulta: false,
      });
      return;
    }
    setError({ texto: mensajeGeneral(falla), conConsulta: false });
  };

  const enviarFormulario = () => {
    if (enviar.isPending || creada || !cotizacion || !textosVigentes) return;
    const campos = getValues();
    // La fecha manda (criterio 46): si ya no cuadra con lo respondido (cumplió 18 entre un paso y otro), se resuelve en «Datos».
    if (incoherenciaDeEdad(campos.quien, campos.alumno.fechaNacimiento, hoy)) {
      irA('datos');
      revisarEdad(campos.alumno.fechaNacimiento);
      return;
    }
    const contexto = { hoy, plan };
    const deConsentimientos = validarPaso('resumen', campos, contexto);
    if (Object.keys(deConsentimientos).length > 0) {
      marcarErrores(deConsentimientos);
      return;
    }
    const validado = enviarInscripcionSchema.safeParse(
      construirEnvio(campos, {
        claveIdempotencia: claveDeEnvio,
        mes: cotizacion.mes,
        montoMostrado: descuento ? descuento.total : cotizacion.monto,
        codigoDescuento: descuento?.codigo ?? null,
        version: textosVigentes.version,
        menor,
        permiteDistintas: esRecepcion,
      }),
    );
    if (!validado.success) {
      const errores = erroresDeEsquema(validado.error);
      marcarErrores(errores);
      const primera = Object.keys(errores)[0];
      setPaso(primera ? pasoQueExiste(pasoDeCampo(primera)) : 'datos');
      setError({ texto: 'Revisa los datos marcados en rojo.', conConsulta: false });
      return;
    }
    setAviso(null);
    setError(null);
    enviar.mutate(validado.data, {
      onSuccess: ({ solicitud, descuento: descuentoAplicado }) => {
        // La foto se sube una sola vez, con el token del 201. Pase lo que pase con ella, la solicitud ya quedó creada: la página
        // muestra el código y el enlace (criterio 43). El token no sale de la memoria de la página.
        if (fotoElegida.foto) subirFoto.mutate({ token: solicitud.token, archivo: fotoElegida.foto.archivo });
        fotoElegida.elegir(null);
        // Lo escrito no se queda en la página: solo el código y el enlace.
        borrador.cerrar();
        form.reset(CAMPOS_INICIALES);
        setCreada({ solicitud, ...(descuentoAplicado ? { descuento: descuentoAplicado } : {}) });
      },
      onError: atenderErrorDeEnvio,
    });
  };

  // --- Navegación ----------------------------------------------------------------------------------------------------------------

  // Las horas del mes elegido todavía no llegan: no se puede seguir desde el plan.
  const esperandoHoras = paso === 'plan' && mesElegido !== null && horas === undefined;

  const avanzar = () => {
    if (cotizar.isPending || enviar.isPending || esperandoHoras) return;
    const errores = validarPaso(paso, getValues(), { hoy, plan, mes: mesElegido, permiteDistintas: esRecepcion });
    if (Object.keys(errores).length > 0) {
      marcarErrores(errores);
      // El error del contacto de un menor es del grupo, no de un campo: el foco va a la casilla que lo resuelve.
      if (errores['fichaMedica.contactoEmergencia']) form.setFocus('fichaMedica.contactoEsApoderado');
      return;
    }
    if (paso === 'datos') {
      const fecha = getValues('alumno.fechaNacimiento');
      if (incoherenciaDeEdad(getValues('quien'), fecha, hoy)) {
        revisarEdad(fecha);
        return;
      }
    }
    if (paso === 'ficha') form.clearErrors('fichaMedica');
    if (paso === 'plan') {
      setPideConfirmar(false);
      setErrorCodigo(null);
      cotizarYSeguir(descuento?.codigo ?? null);
      return;
    }
    if (paso === 'resumen') {
      enviarFormulario();
      return;
    }
    const siguiente = pasos[indice + 1];
    if (siguiente) irA(siguiente);
  };

  /** La fecha dice que es mayor: se sigue como mayor y el apoderado escrito queda sin enviarse (criterio 46 a). */
  const inscribirComoMayor = () => {
    setValue('quien', 'MAYOR', { shouldDirty: true });
    setRevision(null);
    // Quien acepta ya no es el apoderado: los consentimientos se vuelven a aceptar.
    setValue('consentimientos.datosPersonales', false);
    setValue('consentimientos.deslinde', false);
    setValue('consentimientos.imagen', false);
    const errores = validarPaso('datos', getValues(), { hoy, plan });
    if (Object.keys(errores).length > 0) {
      marcarErrores(errores);
      return;
    }
    irA('ficha');
  };

  /** La fecha dice que es menor: se agrega al apoderado sin perder lo escrito (criterio 46 b). */
  const agregarApoderado = () => {
    setValue('quien', 'MENOR', { shouldDirty: true });
    irA('apoderado');
  };

  const corregirFecha = () => {
    setRevision(null);
    form.setFocus('alumno.fechaNacimiento');
  };

  /** Deja la ficha vacía (a un menor, con «Es el apoderado») y pasa al paso siguiente (criterio 4.7, DT-4). */
  const saltarFicha = () => {
    setConfirmaSalto(false);
    setValue('fichaMedica', fichaSaltada(menor), { shouldDirty: true });
    form.clearErrors('fichaMedica');
    const errores = validarPaso('ficha', getValues(), { hoy, plan });
    if (Object.keys(errores).length > 0) {
      marcarErrores(errores);
      return;
    }
    const siguiente = pasos[indice + 1];
    if (siguiente) irA(siguiente);
  };

  const pedirSalto = () => {
    if (hayAlgoEnLaFicha(getValues('fichaMedica'))) setConfirmaSalto(true);
    else saltarFicha();
  };

  const alEnviarForm = (evento: FormEvent) => {
    evento.preventDefault();
    avanzar();
  };

  if (creada) {
    const foto = subirFoto.isPending
      ? 'subiendo'
      : subirFoto.isSuccess
        ? 'cargada'
        : subirFoto.isError
          ? 'fallo'
          : null;
    return (
      <ConfirmacionInscripcion
        solicitud={creada.solicitud}
        descuento={creada.descuento ?? null}
        telefono={telefonoAcademia}
        foto={foto}
      />
    );
  }

  // Sin la oferta no se puede seguir: se espera aquí o se reintenta.
  if (oferta === undefined) {
    if (consultaOferta.isError) {
      return <ErrorDeCarga error={consultaOferta.error} reintentar={recargarOferta} />;
    }
    return <Cargando texto="Cargando el formulario…" textoVisible />;
  }

  const ocupado = cotizar.isPending || enviar.isPending || recargandoMeses;
  const etiquetaBoton = (() => {
    if (paso === 'plan') {
      if (cotizar.isPending) return 'Calculando…';
      return esperandoHoras && errorDeHoras === null ? 'Cargando…' : 'Siguiente';
    }
    if (paso === 'resumen') {
      if (enviar.isPending) return 'Enviando…';
      return pideConfirmar ? 'Confirmar el nuevo monto y enviar' : 'Enviar inscripción';
    }
    return 'Siguiente';
  })();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="titulo-pagina">Inscripción</h1>
        <p className="mt-1 text-noche">Completa los pasos para reservar tu lugar en la academia.</p>
        <p className="mt-1 text-sm text-pizarra">
          ¿Ya te inscribiste?{' '}
          <Link
            to={`/a/${encodeURIComponent(nombreCorto)}/solicitud`}
            className="font-semibold text-aqua-profundo underline underline-offset-2 hover:text-aqua-oscuro"
          >
            Consulta tu solicitud
          </Link>
        </p>
      </div>

      <IndicadorDeAvance pasos={pasos} paso={paso} />

      <form onSubmit={alEnviarForm} noValidate className="seccion space-y-5 p-4 sm:p-6">
        <h2 ref={encabezado} tabIndex={-1} className="titulo-seccion outline-none">
          {ETIQUETA_PASO[paso]}
        </h2>

        {aviso ? <Aviso>{aviso}</Aviso> : null}

        <fieldset disabled={ocupado} className="min-w-0 space-y-5">
          <legend className="sr-only">{ETIQUETA_PASO[paso]}</legend>
          {paso === 'quien' ? (
            <div className="animate-entrar">
              <PasoQuien form={form} esRecepcion={esRecepcion} />
            </div>
          ) : null}
          {paso === 'datos' ? (
            <div className="animate-entrar">
              <PasoDatos form={form} />
            </div>
          ) : null}
          {paso === 'ficha' ? (
            <div className="animate-entrar">
              <PasoFicha form={form} menor={menor} />
            </div>
          ) : null}
          {paso === 'apoderado' ? (
            <div className="animate-entrar">
              <PasoApoderado form={form} />
            </div>
          ) : null}
          {paso === 'plan' ? (
            <div className="animate-entrar">
              <PasoPlan
                form={form}
                planes={oferta.planes}
                telefono={telefonoAcademia}
                contexto={{ hoy, mesesOfrecidos, aperturaMesSiguiente: meses.aperturaMesSiguiente }}
                meses={meses.meses.filter((ofrecido) => delPlan.includes(ofrecido.mes))}
                mes={mesElegido}
                alElegirMes={elegirMes}
                horas={horas}
                errorDeHoras={errorDeHoras}
                reintentarHoras={() => void consultaDelMes.refetch()}
                horasQuitadas={horasQuitadas}
                alElegirPlan={() => {
                  porPremarcar.current = true;
                }}
                alCambiarHorario={alCambiarElPlan}
                permiteDistintas={esRecepcion}
              />
            </div>
          ) : null}
          {paso === 'foto' ? (
            <div className="animate-entrar">
              <PasoFoto foto={fotoElegida.foto} aviso={fotoElegida.aviso} alElegir={fotoElegida.elegir} />
            </div>
          ) : null}
          {paso === 'resumen' && cotizacion && plan && textosVigentes && nivelValido(nivel) ? (
            <div className="animate-entrar">
              <PasoResumen
                form={form}
                nombreCompleto={`${getValues('alumno.nombres').trim()} ${getValues('alumno.apellidos').trim()}`}
                nivel={nivel}
                plan={plan}
                horario={horario}
                cotizacion={cotizacion}
                descuento={descuento}
                codigo={{
                  ocupado: cotizar.isPending || enviar.isPending,
                  error: errorCodigo,
                  alAplicar: aplicarCodigo,
                  alQuitar: quitarCodigo,
                }}
                menor={menor}
                textos={textosVigentes.textos}
                telefono={telefonoAcademia}
              />
            </div>
          ) : null}
        </fieldset>

        {avisoDeEdad && revision ? (
          <AvisoDeEdad
            caso={avisoDeEdad}
            intento={revision.intento}
            alCorregirFecha={corregirFecha}
            alInscribirComoMayor={inscribirComoMayor}
            alAgregarApoderado={agregarApoderado}
          />
        ) : null}

        {error ? (
          <div className="space-y-2">
            <Alerta>{error.sinClases ? textoSinClasesEnElMes(error.texto) : error.texto}</Alerta>
            {error.sinCodigo ? (
              <button type="button" onClick={continuarSinCodigo} className={ESTILO_BOTON.secundario}>
                Continuar sin el código
              </button>
            ) : null}
            {error.conConsulta ? (
              <p className="text-sm text-pizarra">
                <Link
                  to={`/a/${encodeURIComponent(nombreCorto)}/solicitud`}
                  className="font-semibold text-aqua-profundo underline underline-offset-2 hover:text-aqua-oscuro"
                >
                  Consultar mi solicitud con el código y mi DNI
                </Link>
              </p>
            ) : null}
          </div>
        ) : null}

        {/* Antes de la barra pegada, que va al final del formulario: así el foco con Tab del botón nunca queda debajo de ella. */}
        {borrador.hayEscrito ? (
          <div className="border-b border-borde-suave pb-3">
            <button
              type="button"
              disabled={ocupado}
              onClick={empezarDeNuevo}
              className={`${ESTILO_ENLACE} text-sm disabled:opacity-60`}
            >
              Borrar datos y empezar de nuevo
            </button>
          </div>
        ) : null}

        <BarraDeAcciones className="justify-between">
          {indice > 0 ? (
            <button
              type="button"
              disabled={ocupado}
              onClick={() => {
                const anterior = pasos[indice - 1];
                if (anterior) irA(anterior);
              }}
              className={`${ESTILO_BOTON.secundario} max-sm:flex-1`}
            >
              Atrás
            </button>
          ) : (
            <span className="max-sm:hidden" />
          )}
          {paso === 'ficha' ? (
            <button
              type="button"
              disabled={ocupado}
              onClick={pedirSalto}
              className={`${ESTILO_BOTON.secundario} max-sm:flex-[2] max-sm:px-2 sm:ml-auto`}
            >
              Saltar este paso
            </button>
          ) : null}
          <button
            type="submit"
            disabled={ocupado || esperandoHoras}
            // En el paso de la ficha hay tres botones: en el celular, el principal va solo en su fila.
            className={`${ESTILO_BOTON.primario} ${paso === 'ficha' ? 'max-sm:basis-full' : 'max-sm:flex-1'}`}
          >
            {etiquetaBoton}
          </button>
        </BarraDeAcciones>
      </form>

      {confirmaSalto ? (
        <Modal titulo="Saltar este paso" alCerrar={() => setConfirmaSalto(false)}>
          <p className="mt-3 text-noche">Se borrará lo que escribiste en la ficha médica.</p>
          <div className="mt-4 flex flex-wrap justify-end gap-3">
            <button type="button" onClick={() => setConfirmaSalto(false)} className={ESTILO_BOTON.secundario}>
              Cancelar
            </button>
            <button type="button" onClick={saltarFicha} className={ESTILO_BOTON.primario}>
              Borrar y saltar
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function nivelValido(nivel: string): nivel is 'BASICO' | 'INTERMEDIO' | 'AVANZADO' {
  return nivel === 'BASICO' || nivel === 'INTERMEDIO' || nivel === 'AVANZADO';
}
