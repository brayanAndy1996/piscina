import { type ClaseParticular, registrarAsistenciaParticularSchema } from '@aquagestion/contratos';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Aviso, CampoAreaTexto, CampoTexto, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { erroresPorCampo } from '../../lib/errores';
import { nuevaClaveUuid } from '../../lib/uuid';
import { ETIQUETA_ESTADO_LLEGADA } from '../asistencia/mensajes';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { fechaYHoraDeLaClase, nombreDeLaPersona, nombreDelEntrenador } from './etiquetas';
import { useRegistrarAsistenciaParticular } from './hooks';
import { esAsistenciaParticularSinSalida, mensajeDeAsistenciaParticular } from './mensajes';
import { momentoDeLaClase } from './ventana';

interface Campos {
  horaLlegada: string;
  motivo: string;
}

interface Propiedades {
  clase: ClaseParticular;
  alCerrar: () => void;
  /** Se llama con la clase como quedó y un texto para el aviso de la página. */
  alTerminar: (clase: ClaseParticular, aviso: string) => void;
}

const AVISO_EN_CURSO = 'La clase está en curso: se registra con un solo clic, sin hora ni motivo.';

/**
 * «Registrar asistencia» de una clase particular pagada (criterios 30 y 31 de 016, D-16). Durante la clase basta un clic: la llegada es
 * «ahora». Después de la clase se piden la hora de llegada y el motivo del registro posterior. Qué se pide lo elige el reloj del navegador, pero
 * la ventana la decide la API: si responde que falta el motivo (o que sobran la hora y el motivo), el diálogo cambia de modo y lo dice. La
 * clave de idempotencia se genera al abrir y no cambia entre intentos; mientras el envío va en camino no se manda otro.
 */
export function DialogoRegistrarAsistencia({ clase, alCerrar, alTerminar }: Propiedades) {
  const [clave] = useState(nuevaClaveUuid);
  const [momento] = useState(() => momentoDeLaClase(clase));
  const [posterior, setPosterior] = useState(momento === 'DESPUES');
  const [aviso, setAviso] = useState<string | null>(null);
  const { register, handleSubmit, setError, clearErrors, formState } = useForm<Campos>({
    defaultValues: { horaLlegada: '', motivo: '' },
  });
  const registrar = useRegistrarAsistenciaParticular();
  const enCurso = useRef(false);
  useAlPerderSesion(registrar.error);

  const pendiente = registrar.isPending;
  const falla: unknown = registrar.isError ? registrar.error : null;
  const sinSalida = registrar.isError && esAsistenciaParticularSinSalida(falla);
  // Estos errores se dicen junto al campo o cambian el diálogo de modo: no se repiten abajo.
  const enSuCampo =
    registrar.isError &&
    (esErrorDeApi(falla, 409, 'MOTIVO_OBLIGATORIO') ||
      esErrorDeApi(falla, 409, 'HORA_FUERA_DE_LA_CLASE') ||
      erroresPorCampo(falla).some(({ campo }) => campo === 'horaLlegada' || campo === 'motivo'));
  const errorGeneral = registrar.isError && !enSuCampo && !esErrorDeApi(falla, 401) && !esErrorDeCambioDeSesion(falla);

  const alEnviar = (campos: Campos) => {
    if (enCurso.current || pendiente) return;
    const horaLlegada = campos.horaLlegada.trim();
    const motivo = campos.motivo.trim();
    if (posterior) {
      if (horaLlegada === '') return setError('horaLlegada', { message: 'Escribe la hora de llegada de la persona.' });
      if (motivo === '') return setError('motivo', { message: 'Escribe el motivo del registro posterior.' });
    }
    const validado = registrarAsistenciaParticularSchema.safeParse(
      posterior ? { claveIdempotencia: clave, horaLlegada, motivo } : { claveIdempotencia: clave },
    );
    if (!validado.success) {
      for (const problema of validado.error.issues) {
        const campo = problema.path[0];
        if (campo === 'horaLlegada' || campo === 'motivo') setError(campo, { message: problema.message });
      }
      return;
    }
    enCurso.current = true;
    setAviso(null);
    registrar.mutate(
      { id: clase.id, datos: validado.data },
      {
        onSuccess: ({ claseParticular, asistencia, repetida }) => {
          const llegada = `${nombreDeLaPersona(claseParticular)} llegó a las ${asistencia.horaLlegada} (${ETIQUETA_ESTADO_LLEGADA[asistencia.estadoLlegada].toLowerCase()})`;
          alTerminar(
            claseParticular,
            `Asistencia registrada: ${llegada}${asistencia.registroPosterior ? ', registro posterior' : ''}. La clase quedó realizada.${repetida ? ' Ya estaba registrada con esta misma solicitud: no se registró otra vez.' : ''}`,
          );
        },
        onError: (error) => {
          if (esErrorDeApi(error, 409, 'MOTIVO_OBLIGATORIO')) {
            setPosterior(true);
            setAviso(mensajeDeAsistenciaParticular(error));
          } else if (esErrorDeApi(error, 409, 'HORA_FUERA_DE_LA_CLASE')) {
            setError('horaLlegada', { message: mensajeDeAsistenciaParticular(error) });
          }
          if (erroresPorCampo(error).some(({ campo }) => campo === 'horaLlegada' || campo === 'motivo')) {
            // Sobran la hora y el motivo: la API dice que la clase está en curso.
            setPosterior(false);
            setAviso(AVISO_EN_CURSO);
            clearErrors();
          }
        },
        onSettled: () => {
          enCurso.current = false;
        },
      },
    );
  };

  return (
    <Modal titulo="Registrar asistencia" alCerrar={() => !pendiente && alCerrar()} ancho="amplio">
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <div className="space-y-1 text-slate-700">
          <p>
            Persona: <strong className="break-words text-slate-900">{nombreDeLaPersona(clase)}</strong>
          </p>
          <p>
            {fechaYHoraDeLaClase(clase)} · Entrenador {nombreDelEntrenador(clase)}
          </p>
        </div>

        {aviso ? <Aviso>{aviso}</Aviso> : null}
        {momento === 'ANTES' && !posterior && !aviso ? (
          <Aviso>La clase empieza a las {clase.horaInicio}: hasta entonces no se puede registrar su asistencia.</Aviso>
        ) : null}

        <fieldset disabled={pendiente || sinSalida} className="min-w-0 space-y-4">
          <legend className="sr-only">Datos de la asistencia</legend>
          {posterior ? (
            <>
              <p className="text-slate-700">
                La clase ya terminó. Indica a qué hora llegó la persona y por qué se registra después. Queda anotado en
                la auditoría.
              </p>
              <CampoTexto
                etiqueta="Hora de llegada"
                type="time"
                ayuda={`Dentro de la clase: de ${clase.horaInicio} a ${clase.horaFin}, hora de Lima.`}
                error={formState.errors.horaLlegada?.message}
                {...register('horaLlegada', { onChange: () => clearErrors('horaLlegada') })}
              />
              <CampoAreaTexto
                etiqueta="Motivo del registro posterior"
                ayuda="De 3 a 200 caracteres. Por ejemplo: «No se registró el día de la clase»."
                error={formState.errors.motivo?.message}
                {...register('motivo', { onChange: () => clearErrors('motivo') })}
              />
            </>
          ) : (
            <p className="text-slate-700">
              Al confirmar se registra que la persona llegó ahora y la clase pasa a realizada. No descuenta clases de
              ninguna mensualidad.
            </p>
          )}
        </fieldset>

        {errorGeneral ? <Alerta>{mensajeDeAsistenciaParticular(falla)}</Alerta> : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={alCerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button type="submit" disabled={pendiente || sinSalida} className={ESTILO_BOTON.primario}>
            {pendiente ? 'Registrando…' : 'Registrar asistencia'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
