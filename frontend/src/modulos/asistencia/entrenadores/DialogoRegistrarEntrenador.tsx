import {
  contienePrefijoQrEntrenador,
  type DiaDeEntrenadores,
  type EntrenadorDeAsistencia,
  MENSAJE_MOTIVO_CON_QR,
  NOMBRE_NIVEL,
  registrarAsistenciaEntrenadorManualSchema,
  type SesionDelDiaDeEntrenadores,
} from '@aquagestion/contratos';
import { useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { esErrorDeApi } from '../../../api/cliente';
import {
  Alerta,
  CampoAreaTexto,
  CampoSelect,
  CampoTexto,
  Cargando,
  ESTILO_BOTON,
  Modal,
} from '../../../componentes/ui';
import { erroresPorCampo } from '../../../lib/errores';
import { formatearFechaCalendario, formatearHora, hoyEnLima } from '../../../lib/fechas';
import { nuevaClaveUuid } from '../../../lib/uuid';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../../sesion/hooks';
import type { SalidaDeEntrenador } from './api';
import { useDiaDeEntrenadores, useRegistrarEntrenador } from './hooks';
import { claseEnTexto, mensajeDeEntrenador, nombreDeEntrenador } from './textos';

/**
 * Desde dónde se abre (spec 035a, criterio 22 b): la llegada del titular de una sesión, un reemplazo en una sesión, o un reemplazo del
 * entrenador que acaba de leer su QR (se elige la clase de hoy).
 */
export type PedidoDeRegistro =
  | { tipo: 'LLEGADA'; fecha: string; sesion: SesionDelDiaDeEntrenadores }
  | {
      tipo: 'REEMPLAZO_EN_SESION';
      fecha: string;
      sesion: SesionDelDiaDeEntrenadores;
      entrenadores: DiaDeEntrenadores['entrenadores'];
    }
  | { tipo: 'REEMPLAZO_DE_ENTRENADOR'; entrenador: EntrenadorDeAsistencia };

interface Propiedades {
  pedido: PedidoDeRegistro;
  alCerrar: () => void;
  /** Solo con una asistencia registrada (201 o 200 repetida). */
  alRegistrar: (salida: Extract<SalidaDeEntrenador, { tipo: 'REGISTRADA' }>) => void;
}

/**
 * Registrar a mano la llegada de un entrenador o un reemplazo (criterios 13 y 15). La clave del intento se conserva mientras no cambien el
 * entrenador, la clase, la fecha y el tipo: un doble clic o un reintento tras un corte no registra dos veces. Las reglas (ventana, titular,
 * clase ocupada) las decide la API; aquí se muestran sus mensajes.
 */
export function DialogoRegistrarEntrenador({ pedido, alCerrar, alRegistrar }: Propiedades) {
  return pedido.tipo === 'REEMPLAZO_DE_ENTRENADOR' ? (
    <ConLasClasesDeHoy entrenador={pedido.entrenador} alCerrar={alCerrar} alRegistrar={alRegistrar} />
  ) : (
    <Formulario
      titulo={pedido.tipo === 'LLEGADA' ? 'Registrar llegada' : 'Registrar reemplazo'}
      fecha={pedido.fecha}
      entrenadorFijo={pedido.tipo === 'LLEGADA' ? pedido.sesion.titular : null}
      sesionFija={pedido.sesion}
      reemplazo={pedido.tipo === 'REEMPLAZO_EN_SESION'}
      opcionesDeEntrenador={
        pedido.tipo === 'REEMPLAZO_EN_SESION'
          ? pedido.entrenadores.filter((entrenador) => entrenador.id !== pedido.sesion.titular.id)
          : []
      }
      opcionesDeSesion={[]}
      alCerrar={alCerrar}
      alRegistrar={alRegistrar}
    />
  );
}

/** El reemplazo que se ofrece tras leer el QR: hay que pedir las clases de hoy para elegir cuál cubre. */
function ConLasClasesDeHoy({
  entrenador,
  alCerrar,
  alRegistrar,
}: {
  entrenador: EntrenadorDeAsistencia;
  alCerrar: () => void;
  alRegistrar: Propiedades['alRegistrar'];
}) {
  const dia = useDiaDeEntrenadores(null);
  useAlPerderSesion(dia.error);
  const datos = dia.data;
  if (!datos) {
    return (
      <Modal titulo="Registrar reemplazo" alCerrar={alCerrar}>
        <div className="mt-3 space-y-4">
          {dia.isError ? (
            <Alerta>{mensajeDeEntrenador(dia.error)}</Alerta>
          ) : (
            <Cargando texto="Cargando las clases de hoy…" />
          )}
          <button type="button" onClick={alCerrar} className={ESTILO_BOTON.secundario}>
            Cerrar
          </button>
        </div>
      </Modal>
    );
  }
  // Las que todavía no tienen a nadie: las que ya tienen asistencia o están cerradas no se pueden cubrir.
  const sinCubrir = datos.sesiones.filter(
    (sesion) => sesion.titular.id !== entrenador.id && sesion.asistencia === null && sesion.estado !== 'CERRADA',
  );
  return (
    <Formulario
      titulo="Registrar reemplazo"
      fecha={datos.fecha}
      entrenadorFijo={entrenador}
      sesionFija={null}
      reemplazo
      opcionesDeEntrenador={[]}
      opcionesDeSesion={sinCubrir}
      alCerrar={alCerrar}
      alRegistrar={alRegistrar}
    />
  );
}

interface Campos {
  entrenadorId: string;
  claseId: string;
  horaLlegada: string;
  motivo: string;
}

interface PropiedadesFormulario {
  titulo: string;
  fecha: string;
  entrenadorFijo: EntrenadorDeAsistencia | null;
  sesionFija: SesionDelDiaDeEntrenadores | null;
  reemplazo: boolean;
  opcionesDeEntrenador: readonly EntrenadorDeAsistencia[];
  opcionesDeSesion: readonly SesionDelDiaDeEntrenadores[];
  alCerrar: () => void;
  alRegistrar: Propiedades['alRegistrar'];
}

function Formulario({
  titulo,
  fecha,
  entrenadorFijo,
  sesionFija,
  reemplazo,
  opcionesDeEntrenador,
  opcionesDeSesion,
  alCerrar,
  alRegistrar,
}: PropiedadesFormulario) {
  const { register, handleSubmit, setError, setValue, clearErrors, control, formState } = useForm<Campos>({
    defaultValues: {
      entrenadorId: entrenadorFijo?.id ?? '',
      claseId: sesionFija?.clase.id ?? (opcionesDeSesion.length === 1 ? (opcionesDeSesion[0]?.clase.id ?? '') : ''),
      horaLlegada: '',
      motivo: '',
    },
  });
  const registrar = useRegistrarEntrenador();
  useAlPerderSesion(registrar.error);
  const enCurso = useRef(false);
  const intento = useRef<{ firma: string; clave: string } | null>(null);
  const [rechazo, setRechazo] = useState<Extract<SalidaDeEntrenador, { tipo: 'RECHAZADA' }> | null>(null);
  const pendiente = registrar.isPending;

  const claseId = useWatch({ control, name: 'claseId' });
  const sesion = sesionFija ?? opcionesDeSesion.find((opcion) => opcion.clase.id === claseId);
  // Con la clase ya terminada la hora es obligatoria (criterio 13). La ventana la decide la API.
  const hoy = hoyEnLima();
  const terminada =
    fecha < hoy ||
    (sesion !== undefined && fecha === hoy && sesion.clase.horaFin <= formatearHora(new Date().toISOString()));
  const sinClases = sesionFija === null && opcionesDeSesion.length === 0;

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };
  const alCambiar = (campo: keyof Campos) => () => {
    clearErrors(campo);
    setRechazo(null);
    if (registrar.isError) registrar.reset();
  };

  const alEnviar = (campos: Campos) => {
    if (enCurso.current || pendiente) return;
    const horaLlegada = campos.horaLlegada.trim();
    // Si la lectora escribió un QR en el motivo, se borra: el código no se queda en la pantalla (criterio 3).
    if (contienePrefijoQrEntrenador(campos.motivo)) {
      setValue('motivo', '');
      return setError('motivo', { message: MENSAJE_MOTIVO_CON_QR });
    }
    if (campos.entrenadorId === '') return setError('entrenadorId', { message: 'Elige al entrenador.' });
    if (campos.claseId === '') return setError('claseId', { message: 'Elige la clase que cubre.' });
    if (terminada && horaLlegada === '') {
      return setError('horaLlegada', { message: 'Escribe a qué hora llegó.' });
    }
    const firma = [campos.entrenadorId, campos.claseId, fecha, reemplazo].join('|');
    if (intento.current?.firma !== firma) intento.current = { firma, clave: nuevaClaveUuid() };
    const validado = registrarAsistenciaEntrenadorManualSchema.safeParse({
      entrenadorId: campos.entrenadorId,
      claseId: campos.claseId,
      fecha,
      ...(horaLlegada === '' ? {} : { horaLlegada }),
      reemplazo,
      motivo: campos.motivo,
      claveIdempotencia: intento.current.clave,
    });
    if (!validado.success) {
      for (const problema of validado.error.issues) {
        const campo = problema.path[0];
        if (campo === 'horaLlegada' || campo === 'motivo') setError(campo, { message: problema.message });
      }
      return;
    }
    enCurso.current = true;
    setRechazo(null);
    registrar.mutate(validado.data, {
      onSuccess: (salida) => {
        if (salida.tipo === 'REGISTRADA') return alRegistrar(salida);
        if (salida.codigo === 'HORA_FUERA_DE_LA_CLASE') setError('horaLlegada', { message: salida.mensaje });
        else setRechazo(salida);
      },
      onError: (error) => {
        for (const { campo, mensaje } of erroresPorCampo(error)) {
          if (campo === 'horaLlegada' || campo === 'motivo') setError(campo, { message: mensaje });
        }
      },
      onSettled: () => {
        enCurso.current = false;
      },
    });
  };

  const errorGeneral =
    registrar.isError && !esErrorDeApi(registrar.error, 401) && !esErrorDeCambioDeSesion(registrar.error);

  return (
    <Modal titulo={titulo} alCerrar={cerrar}>
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <div className="space-y-1 text-pizarra">
          {entrenadorFijo ? (
            <p>
              Entrenador: <strong className="break-words text-noche">{nombreDeEntrenador(entrenadorFijo)}</strong>
            </p>
          ) : null}
          {sesionFija ? (
            <>
              <p>
                Clase: <strong className="text-noche">{claseEnTexto(sesionFija.clase)}</strong>
              </p>
              {reemplazo ? <p>Titular: {nombreDeEntrenador(sesionFija.titular)}</p> : null}
            </>
          ) : null}
          <p>Fecha: {formatearFechaCalendario(fecha)}</p>
        </div>
        {reemplazo ? (
          <p className="text-sm text-pizarra">
            Al reemplazo no se le cuenta tardanza. El titular queda con su falta, anotada como reemplazada.
          </p>
        ) : null}
        {sinClases ? (
          <Alerta>No hay clases de hoy sin asistencia que pueda cubrir.</Alerta>
        ) : (
          <fieldset disabled={pendiente} className="min-w-0 space-y-4">
            <legend className="sr-only">Datos del registro</legend>
            {opcionesDeSesion.length > 0 ? (
              <CampoSelect
                etiqueta="Clase que cubre"
                error={formState.errors.claseId?.message}
                {...register('claseId', { onChange: alCambiar('claseId') })}
              >
                <option value="">Elige la clase</option>
                {opcionesDeSesion.map((opcion) => (
                  <option key={opcion.clase.id} value={opcion.clase.id}>
                    {opcion.clase.horaInicio} a {opcion.clase.horaFin} · {nombreDeEntrenador(opcion.titular)} ·{' '}
                    {NOMBRE_NIVEL[opcion.clase.nivel]}
                  </option>
                ))}
              </CampoSelect>
            ) : null}
            {entrenadorFijo === null ? (
              <CampoSelect
                etiqueta="Entrenador que cubre"
                error={formState.errors.entrenadorId?.message}
                {...register('entrenadorId', { onChange: alCambiar('entrenadorId') })}
              >
                <option value="">Elige al entrenador</option>
                {opcionesDeEntrenador.map((entrenador) => (
                  <option key={entrenador.id} value={entrenador.id}>
                    {nombreDeEntrenador(entrenador)}
                  </option>
                ))}
              </CampoSelect>
            ) : null}
            <CampoTexto
              etiqueta="Hora de llegada"
              type="time"
              ayuda={
                terminada
                  ? 'La clase ya terminó: la hora es obligatoria.'
                  : 'Déjala en blanco si llegó en este momento.'
              }
              error={formState.errors.horaLlegada?.message}
              {...register('horaLlegada', { onChange: alCambiar('horaLlegada') })}
            />
            <CampoAreaTexto
              etiqueta="Motivo"
              ayuda="De 3 a 200 caracteres. Por ejemplo: «Olvidó el celular». Queda en la auditoría."
              error={formState.errors.motivo?.message}
              {...register('motivo', { onChange: alCambiar('motivo') })}
            />
          </fieldset>
        )}
        {rechazo ? <Alerta>{rechazo.mensaje}</Alerta> : null}
        {errorGeneral ? <Alerta>{mensajeDeEntrenador(registrar.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinClases ? 'Cerrar' : 'Volver'}
          </button>
          {sinClases ? null : (
            <button type="submit" disabled={pendiente} className={ESTILO_BOTON.primario}>
              {pendiente ? 'Registrando…' : titulo}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
