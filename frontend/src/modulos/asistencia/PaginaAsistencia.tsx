import {
  type AlumnoEncontrado,
  type EntrenadorDeAsistencia,
  NOMBRE_NIVEL,
  PREFIJO_QR_ENTRENADOR,
  registrarAsistenciaEntrenadorQrSchema,
  registrarAsistenciaQrSchema,
} from '@aquagestion/contratos';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Alerta, Aviso, ESTILO_BOTON, ESTILO_ENLACE, ESTILO_SEGMENTADO, estiloSegmento } from '../../componentes/ui';
import { formatearHora } from '../../lib/fechas';
import { nuevaClaveUuid } from '../../lib/uuid';
import { BuscadorDeAlumnos } from '../alumnos/BuscadorDeAlumnos';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import type { IntentoDeMarcado } from './api';
import { CampoLectora, type ControlDeLectora } from './CampoLectora';
import type { SalidaDeEntrenador } from './entrenadores/api';
import { DialogoRegistrarEntrenador } from './entrenadores/DialogoRegistrarEntrenador';
import { useMarcarEntrenadorPorQr } from './entrenadores/hooks';
import { PestanaEntrenadores } from './entrenadores/PestanaEntrenadores';
import { ResultadoEntrenador } from './entrenadores/ResultadoEntrenador';
import { MENSAJE_QR_DE_ENTRENADOR_NO_RECONOCIDO, mensajeDeEntrenador } from './entrenadores/textos';
import { AutorizacionFueraDeHorario } from './fuera-de-horario/AutorizacionFueraDeHorario';
import type { IdentidadDelIntento } from './fuera-de-horario/api';
import { useMarcarAsistencia, type RespuestaDeMarcado } from './hooks';
import { LectorCamara } from './LectorCamara';
import { esMarcadoReintentable, mensajeDeMarcado } from './mensajes';
import { ResultadoAsistencia } from './ResultadoAsistencia';

/** El mismo contenido leído otra vez dentro de esta ventana se ignora: la cámara decodifica el mismo QR varias veces seguidas (DT-12). */
export const VENTANA_ANTIRREBOTE_MS = 5000;

const MENSAJE_QR_INVALIDO = 'El QR no corresponde a ningún alumno de esta academia.';

type Modo = 'ESCANEAR' | 'BUSCAR' | 'ENTRENADORES';
/** Lo que se envía al marcar: un alumno (QR o a mano) o el QR de un entrenador (spec 035a, criterio 6). */
type Intento = IntentoDeMarcado | { via: 'QR_ENTRENADOR'; contenido: string; claveIdempotencia: string };

const MODOS: readonly { modo: Modo; texto: string }[] = [
  { modo: 'ESCANEAR', texto: 'Escanear' },
  { modo: 'BUSCAR', texto: 'Buscar alumno' },
  { modo: 'ENTRENADORES', texto: 'Entrenadores' },
];
type OrigenDeLectura = 'LECTORA' | 'CAMARA';
interface Falla {
  mensaje: string;
  reintentable: boolean;
}

/**
 * `/panel/asistencia`: recepción marca la asistencia leyendo el QR del carnet (lectora USB o cámara) o buscando al alumno (HU-14, HU-15,
 * criterio 19 de 009a). El mismo escáner reconoce el QR de un entrenador por su prefijo (spec 035a, criterio 6), y la pestaña «Entrenadores»
 * muestra su día. Solo con `REGISTRAR_ASISTENCIA`. La API decide si puede ingresar; aquí solo se muestra el color y los textos.
 */
export function PaginaAsistencia() {
  return (
    <RequierePermiso permiso="REGISTRAR_ASISTENCIA">
      <ContenidoAsistencia />
    </RequierePermiso>
  );
}

function ContenidoAsistencia() {
  const [modo, setModo] = useState<Modo>('ESCANEAR');
  const [camaraEncendida, setCamaraEncendida] = useState(false);
  const [respuesta, setRespuesta] = useState<RespuestaDeMarcado | null>(null);
  // Lo que identifica al alumno del intento que produjo `respuesta`: el diálogo de autorizar lo usa tal cual (spec 020, criterio 29).
  const [identidad, setIdentidad] = useState<IdentidadDelIntento | null>(null);
  const [falla, setFalla] = useState<Falla | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  // El resultado de un entrenador: solo uno de los dos (`respuesta` o este) se ve a la vez.
  const [deEntrenador, setDeEntrenador] = useState<SalidaDeEntrenador | null>(null);
  // El entrenador que no tiene clase ahora y para quien se abrió «Registrar reemplazo»; mientras está abierto no se lee nada.
  const [reemplazoDe, setReemplazoDe] = useState<EntrenadorDeAsistencia | null>(null);
  const marcar = useMarcarAsistencia();
  const marcarEntrenador = useMarcarEntrenadorPorQr();
  useAlPerderSesion(marcar.error, marcarEntrenador.error);

  const lectora = useRef<ControlDeLectora>(null);
  const zonaDelResultado = useRef<HTMLDivElement>(null);
  // La última lectura aceptada, para el antirrebote; y el último intento enviado, para reintentarlo con la misma clave.
  const ultimaLectura = useRef<{ contenido: string; en: number } | null>(null);
  const ultimoIntento = useRef<Intento | null>(null);
  const enCurso = useRef(false);

  // El contenido leído solo se guarda lo que dura el antirrebote: pasado ese tiempo se olvida.
  const olvidar = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (olvidar.current) clearTimeout(olvidar.current);
    },
    [],
  );
  const recordarLectura = (contenido: string, en: number) => {
    ultimaLectura.current = { contenido, en };
    if (olvidar.current) clearTimeout(olvidar.current);
    olvidar.current = setTimeout(() => {
      ultimaLectura.current = null;
    }, VENTANA_ANTIRREBOTE_MS);
  };

  const terminar = () => {
    enCurso.current = false;
  };

  const alFallar = (error: unknown, mensaje: string) => {
    const reintentable = esMarcadoReintentable(error);
    // Solo un fallo que se puede reintentar conserva el intento (y con él el contenido leído).
    if (!reintentable) ultimoIntento.current = null;
    setRespuesta(null);
    setIdentidad(null);
    setDeEntrenador(null);
    setFalla({ mensaje, reintentable });
  };

  const enviar = (intento: Intento) => {
    enCurso.current = true;
    ultimoIntento.current = intento;
    setAviso(null);
    if (intento.via === 'QR_ENTRENADOR') {
      marcarEntrenador.mutate(
        { contenido: intento.contenido, claveIdempotencia: intento.claveIdempotencia },
        {
          onSuccess: (salida) => {
            ultimoIntento.current = null;
            setFalla(null);
            setRespuesta(null);
            setIdentidad(null);
            setDeEntrenador(salida);
          },
          onError: (error) => alFallar(error, mensajeDeEntrenador(error)),
          onSettled: terminar,
        },
      );
      return;
    }
    marcar.mutate(intento, {
      onSuccess: (salida) => {
        ultimoIntento.current = null;
        setFalla(null);
        setDeEntrenador(null);
        setRespuesta(salida);
        setIdentidad(
          intento.via === 'QR'
            ? { tipo: 'QR', contenido: intento.contenido }
            : { tipo: 'MANUAL', alumnoId: intento.alumnoId },
        );
      },
      onError: (error) => alFallar(error, mensajeDeMarcado(error)),
      onSettled: terminar,
    });
  };

  /** Una lectura que llega con otra en curso o dentro de los 5 s del mismo contenido se ignora; con la lectora se avisa. */
  const leerQr = (contenido: string, origen: OrigenDeLectura) => {
    if (reemplazoDe) return;
    const ahora = Date.now();
    const previa = ultimaLectura.current;
    if (previa && previa.contenido === contenido && ahora - previa.en < VENTANA_ANTIRREBOTE_MS) {
      if (origen === 'LECTORA') setAviso('Ese QR se acaba de leer. Espera unos segundos para leerlo otra vez.');
      return;
    }
    if (enCurso.current) {
      if (origen === 'LECTORA')
        setAviso('Todavía se está registrando otra asistencia. Vuelve a acercar el QR en un momento.');
      return;
    }
    // El prefijo dice a qué ruta va: la de entrenadores o la de siempre.
    const esDeEntrenador = contenido.startsWith(PREFIJO_QR_ENTRENADOR);
    const intento = (esDeEntrenador ? registrarAsistenciaEntrenadorQrSchema : registrarAsistenciaQrSchema).safeParse({
      contenido,
      claveIdempotencia: nuevaClaveUuid(),
    });
    recordarLectura(contenido, ahora);
    if (!intento.success) {
      setRespuesta(null);
      setDeEntrenador(null);
      setFalla({
        mensaje: esDeEntrenador ? MENSAJE_QR_DE_ENTRENADOR_NO_RECONOCIDO : MENSAJE_QR_INVALIDO,
        reintentable: false,
      });
      return;
    }
    enviar({
      via: esDeEntrenador ? 'QR_ENTRENADOR' : 'QR',
      contenido: intento.data.contenido,
      claveIdempotencia: intento.data.claveIdempotencia,
    });
  };

  const registrarManual = (alumno: AlumnoEncontrado) => {
    if (enCurso.current) return;
    enviar({ via: 'MANUAL', alumnoId: alumno.id, claveIdempotencia: nuevaClaveUuid() });
  };

  const reintentar = () => {
    if (enCurso.current || !ultimoIntento.current) return;
    enviar(ultimoIntento.current);
  };

  const cambiarModo = (nuevo: Modo) => {
    setModo(nuevo);
    setCamaraEncendida(false);
  };

  // La lectora vuelve a tener el foco al entrar al modo y después de cada lectura, salvo que la persona esté en otro control.
  const pendiente = marcar.isPending || marcarEntrenador.isPending;
  useEffect(() => {
    if (modo !== 'ESCANEAR' || pendiente) return;
    const activo = document.activeElement;
    if (!activo || activo === document.body) lectora.current?.enfocar();
  }, [modo, pendiente, respuesta, deEntrenador, falla]);

  useEffect(() => {
    if (respuesta || deEntrenador || falla) zonaDelResultado.current?.scrollIntoView?.({ block: 'nearest' });
  }, [respuesta, deEntrenador, falla]);

  // El resultado va debajo de la lectora y la cámara (el campo no se mueve en cada lectura) y encima de la búsqueda (sin tener que bajar).
  const zonaResultado = (
    <div ref={zonaDelResultado} aria-live="polite" className="space-y-3">
      {pendiente ? (
        <p
          role="status"
          className="rounded-control border border-informacion/30 bg-informacion-fondo px-3 py-2 text-noche"
        >
          Registrando asistencia…
        </p>
      ) : null}
      {aviso ? <Aviso>{aviso}</Aviso> : null}
      {falla ? (
        <div className="space-y-2">
          <Alerta>{falla.mensaje}</Alerta>
          {falla.reintentable ? (
            <button type="button" onClick={reintentar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
              Reintentar
            </button>
          ) : null}
        </div>
      ) : null}
      {respuesta ? (
        <ResultadoAsistencia respuesta={respuesta} acciones={<VerAlumnoSinMensualidad respuesta={respuesta} />} />
      ) : null}
      {respuesta && identidad ? (
        <AutorizacionFueraDeHorario
          respuesta={respuesta}
          identidad={identidad}
          alRegistrar={(salida) => setRespuesta({ ...salida, horaLocal: formatearHora(new Date().toISOString()) })}
        />
      ) : null}
      {deEntrenador ? (
        <ResultadoEntrenador
          respuesta={deEntrenador}
          acciones={<OfrecerReemplazo respuesta={deEntrenador} alPedir={setReemplazoDe} />}
        />
      ) : null}
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <h1 className="titulo-pagina">Asistencia</h1>
      <p className="text-pizarra">
        {modo === 'ENTRENADORES'
          ? 'La llegada de los entrenadores: la leen con su QR en «Escanear» o se registra aquí a mano.'
          : 'Escanea el QR del carnet o busca al alumno por su DNI o nombre. Cada asistencia descuenta una clase de su mensualidad. Los entrenadores acercan su propio QR aquí.'}
      </p>

      {/* Los tres caben en 360 px: en el celular llenan el ancho con la letra compacta. */}
      <div role="group" aria-label="Cómo marcar" className={`${ESTILO_SEGMENTADO} w-full sm:w-auto`}>
        {MODOS.map(({ modo: valor, texto }) => (
          <button
            key={valor}
            type="button"
            aria-pressed={modo === valor}
            onClick={() => cambiarModo(valor)}
            className={`${estiloSegmento(modo === valor, true)} grow sm:grow-0 sm:px-4 sm:text-cuerpo`}
          >
            {texto}
          </button>
        ))}
      </div>

      {modo === 'ESCANEAR' ? (
        <>
          <section aria-label="Escanear el QR" className="space-y-4">
            <CampoLectora control={lectora} alLeer={(contenido) => leerQr(contenido, 'LECTORA')} />
            <div className="space-y-3">
              <button
                type="button"
                aria-pressed={camaraEncendida}
                onClick={() => setCamaraEncendida((encendida) => !encendida)}
                className={`${ESTILO_BOTON.secundario} w-full sm:w-auto`}
              >
                {camaraEncendida ? 'Apagar la cámara' : 'Usar la cámara'}
              </button>
              {camaraEncendida ? <LectorCamara alLeer={(contenido) => leerQr(contenido, 'CAMARA')} /> : null}
            </div>
          </section>
          {zonaResultado}
        </>
      ) : modo === 'BUSCAR' ? (
        <>
          {zonaResultado}
          <section aria-label="Buscar alumno" className="space-y-4">
            <BuscadorDeAlumnos
              renderAlumno={(alumno) => (
                <TarjetaParaMarcar alumno={alumno} deshabilitado={pendiente} alMarcar={() => registrarManual(alumno)} />
              )}
            />
          </section>
        </>
      ) : (
        <PestanaEntrenadores />
      )}

      {reemplazoDe ? (
        <DialogoRegistrarEntrenador
          pedido={{ tipo: 'REEMPLAZO_DE_ENTRENADOR', entrenador: reemplazoDe }}
          alCerrar={() => setReemplazoDe(null)}
          alRegistrar={(salida) => {
            setReemplazoDe(null);
            setFalla(null);
            setDeEntrenador(salida);
          }}
        />
      ) : null}
    </div>
  );
}

/** Sin clase a esta hora, puede venir a cubrir a otro: se ofrece registrarlo como reemplazo (spec 035a, criterio 22 a). */
function OfrecerReemplazo({
  respuesta,
  alPedir,
}: {
  respuesta: SalidaDeEntrenador;
  alPedir: (entrenador: EntrenadorDeAsistencia) => void;
}) {
  if (respuesta.tipo !== 'RECHAZADA' || respuesta.codigo !== 'SIN_CLASE_AHORA') return null;
  const { entrenador } = respuesta.rechazo;
  if (!entrenador) return null;
  return (
    <button type="button" onClick={() => alPedir(entrenador)} className={`${ESTILO_BOTON.secundario} w-full sm:w-auto`}>
      Registrar reemplazo
    </button>
  );
}

/** El rojo por falta de mensualidad ofrece «Ver alumno», en su ficha, donde se le puede cobrar o permitir asistir sin pago (043b, criterio 38). */
function VerAlumnoSinMensualidad({ respuesta }: { respuesta: RespuestaDeMarcado }) {
  if (
    respuesta.tipo !== 'RECHAZADA' ||
    (respuesta.codigo !== 'MENSUALIDAD_NO_VIGENTE' && respuesta.codigo !== 'PAGO_EN_VERIFICACION')
  ) {
    return null;
  }
  const { id, nombres, apellidos } = respuesta.rechazo.alumno;
  return (
    <Link
      to={`/panel/alumnos/${encodeURIComponent(id)}#mensualidad`}
      aria-label={`Ver alumno ${nombres} ${apellidos}`}
      className={`${ESTILO_BOTON.secundario} w-full sm:w-auto`}
    >
      Ver alumno
    </Link>
  );
}

function TarjetaParaMarcar({
  alumno,
  deshabilitado,
  alMarcar,
}: {
  alumno: AlumnoEncontrado;
  deshabilitado: boolean;
  alMarcar: () => void;
}) {
  const nombre = `${alumno.apellidos}, ${alumno.nombres}`;
  return (
    <div className="tarjeta flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
      <span className="min-w-0">
        <span className="titulo-tarjeta block break-words">{nombre}</span>
        <span className="block text-pizarra">
          DNI <span className="tabular-nums">{alumno.dni}</span> · Nivel {NOMBRE_NIVEL[alumno.nivel]}
        </span>
      </span>
      <button
        type="button"
        disabled={deshabilitado}
        onClick={alMarcar}
        aria-label={`Registrar asistencia de ${alumno.nombres} ${alumno.apellidos}`}
        className={ESTILO_BOTON.primario}
      >
        Registrar asistencia
      </button>
    </div>
  );
}
