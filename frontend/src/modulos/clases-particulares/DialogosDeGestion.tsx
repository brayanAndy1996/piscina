import {
  cancelarClaseParticularSchema,
  type ClaseParticular,
  type ReprogramarClaseParticular,
} from '@aquagestion/contratos';
import { useRef } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoAreaTexto, CampoSelect, CampoTexto, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { erroresPorCampo } from '../../lib/errores';
import { hoyEnLima } from '../../lib/fechas';
import { useEntrenadores } from '../clases/hooks';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import {
  aCamposReprogramacion,
  type CamposReprogramacion,
  DURACIONES,
  type ErroresReprogramacion,
  HORAS_DE_INICIO,
  horaDeTermino,
  validarReprogramacion,
} from './campos';
import { fechaYHoraDeLaClase, nombreDeLaPersona } from './etiquetas';
import { entrenadoresElegibles, FormularioClaseParticular, nombreDeEntrenador } from './FormularioClaseParticular';
import { useAutorizarClaseParticular, useCancelarClaseParticular, useReprogramarClaseParticular } from './hooks';
import { errorDeCampoDeGestion, esGestionSinSalida, mensajeDeGestion } from './mensajes';

/** El resumen de la clase que se muestra arriba de cada diálogo. */
function ResumenDeLaClase({ clase }: { clase: ClaseParticular }) {
  return (
    <div className="space-y-1 text-pizarra">
      <p>
        Persona: <strong className="break-words text-noche">{nombreDeLaPersona(clase)}</strong>
      </p>
      <p>
        {fechaYHoraDeLaClase(clase)} · {formatearSoles(clase.precio)}
      </p>
    </div>
  );
}

interface PropiedadesDeClase {
  clase: ClaseParticular;
  alCerrar: () => void;
  /** Se llama con la clase como quedó y un texto para el aviso de la página. */
  alTerminar: (clase: ClaseParticular, aviso: string) => void;
}

/** «Editar» una clase creada (criterio 11): el mismo formulario del alta, en un diálogo. */
export function DialogoEditarClase({ clase, alCerrar, alTerminar }: PropiedadesDeClase) {
  return (
    <Modal titulo="Editar la clase particular" alCerrar={alCerrar} ancho="amplio">
      <div className="mt-4">
        <FormularioClaseParticular
          clase={clase}
          alCancelar={alCerrar}
          alTerminar={(editada) => alTerminar(editada, 'Clase guardada.')}
        />
      </div>
    </Modal>
  );
}

/**
 * «Autorizar» (criterio 12): desde ahí el precio y la persona ya no cambian y recepción puede cobrarla. Pide confirmar porque no se deshace
 * (solo se puede reprogramar o cancelar).
 */
export function DialogoAutorizarClase({ clase, alCerrar, alTerminar }: PropiedadesDeClase) {
  const autorizar = useAutorizarClaseParticular();
  const enCurso = useRef(false);
  useAlPerderSesion(autorizar.error);
  const pendiente = autorizar.isPending;
  const sinSalida = autorizar.isError && esGestionSinSalida(autorizar.error);
  const falla = autorizar.isError && !esErrorDeApi(autorizar.error, 401) && !esErrorDeCambioDeSesion(autorizar.error);

  const confirmar = () => {
    if (enCurso.current || pendiente) return;
    enCurso.current = true;
    autorizar.mutate(clase.id, {
      onSuccess: (autorizada) => alTerminar(autorizada, 'Clase autorizada: ya aparece en «Por cobrar».'),
      onSettled: () => {
        enCurso.current = false;
      },
    });
  };

  return (
    <Modal titulo="Autorizar la clase" alCerrar={() => !pendiente && alCerrar()}>
      <div className="mt-2 space-y-4">
        <ResumenDeLaClase clase={clase} />
        <p className="text-sm text-pizarra">
          Al autorizarla, recepción podrá cobrarla por {formatearSoles(clase.precio)}. Desde ese momento la persona y el
          precio ya no se pueden cambiar; solo se podrá reprogramar o cancelar.
        </p>
        {falla ? <Alerta>{mensajeDeGestion(autorizar.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={alCerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button type="button" onClick={confirmar} disabled={pendiente || sinSalida} className={ESTILO_BOTON.primario}>
            {pendiente ? 'Autorizando…' : 'Autorizar'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** «Cancelar» (criterio 14): con un motivo de 3 a 200 caracteres. Una clase con un comprobante en revisión no se cancela hasta rechazarlo. */
export function DialogoCancelarClase({ clase, alCerrar, alTerminar }: PropiedadesDeClase) {
  const { register, handleSubmit, setError, clearErrors, formState } = useForm<{ motivo: string }>({
    defaultValues: { motivo: '' },
  });
  const cancelar = useCancelarClaseParticular();
  const enCurso = useRef(false);
  useAlPerderSesion(cancelar.error);
  const pendiente = cancelar.isPending;
  const sinSalida = cancelar.isError && esGestionSinSalida(cancelar.error);
  const enVerificacion = cancelar.isError && esErrorDeApi(cancelar.error, 409, 'PAGO_EN_VERIFICACION');

  const alEnviar = (campos: { motivo: string }) => {
    if (enCurso.current || pendiente) return;
    const validado = cancelarClaseParticularSchema.safeParse({ motivo: campos.motivo });
    if (!validado.success) {
      setError('motivo', { message: validado.error.issues[0]?.message ?? 'Escribe el motivo de la cancelación.' });
      return;
    }
    enCurso.current = true;
    cancelar.mutate(
      { id: clase.id, datos: validado.data },
      {
        onSuccess: (cancelada) => alTerminar(cancelada, 'Clase cancelada.'),
        onError: (falla) => {
          for (const { campo, mensaje } of erroresPorCampo(falla)) {
            if (campo === 'motivo') setError('motivo', { message: mensaje });
          }
        },
        onSettled: () => {
          enCurso.current = false;
        },
      },
    );
  };

  const errorGeneral =
    cancelar.isError &&
    !esErrorDeApi(cancelar.error, 401) &&
    !esErrorDeCambioDeSesion(cancelar.error) &&
    erroresPorCampo(cancelar.error).length === 0;

  return (
    <Modal titulo="Cancelar la clase" alCerrar={() => !pendiente && alCerrar()}>
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <ResumenDeLaClase clase={clase} />
        <fieldset disabled={pendiente || sinSalida} className="min-w-0">
          <legend className="sr-only">Motivo de la cancelación</legend>
          <CampoAreaTexto
            etiqueta="Motivo de la cancelación"
            ayuda="De 3 a 200 caracteres. Por ejemplo: «La persona pidió cancelar»."
            error={formState.errors.motivo?.message}
            {...register('motivo', { onChange: () => clearErrors('motivo') })}
          />
        </fieldset>
        {errorGeneral ? <Alerta>{mensajeDeGestion(cancelar.error)}</Alerta> : null}
        {enVerificacion ? (
          <Link to="/panel/pagos" className={ESTILO_BOTON.secundario}>
            Ir a pagos por verificar
          </Link>
        ) : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={alCerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button type="submit" disabled={pendiente || sinSalida} className={ESTILO_BOTON.peligro}>
            {pendiente ? 'Cancelando…' : 'Cancelar la clase'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * «Reprogramar» (criterio 13): cambia la fecha, la hora, la duración o el entrenador de una clase autorizada o pagada, con un motivo. No toca
 * el precio, la persona ni los pagos.
 */
export function DialogoReprogramarClase({ clase, alCerrar, alTerminar }: PropiedadesDeClase) {
  const inicial = aCamposReprogramacion(clase);
  const { register, handleSubmit, setError, clearErrors, control, formState } = useForm<CamposReprogramacion>({
    defaultValues: inicial,
  });
  const entrenadores = useEntrenadores();
  const reprogramar = useReprogramarClaseParticular();
  const enCurso = useRef(false);
  useAlPerderSesion(reprogramar.error, entrenadores.error);
  const pendiente = reprogramar.isPending;
  const sinSalida = reprogramar.isError && esGestionSinSalida(reprogramar.error);
  const hoy = hoyEnLima();
  const valores = useWatch({ control });
  const actuales = { ...inicial, ...valores };
  const termina = horaDeTermino(actuales.horaInicio, actuales.duracionMinutos);
  const elegibles = entrenadoresElegibles(entrenadores.data, clase.entrenador);

  const poner = (campos: ErroresReprogramacion) => {
    for (const [campo, mensaje] of Object.entries(campos)) {
      setError(campo as keyof CamposReprogramacion, { message: mensaje });
    }
  };

  const alEnviar = (campos: CamposReprogramacion) => {
    if (enCurso.current || pendiente) return;
    const validado = validarReprogramacion(campos);
    if (!validado.correcto) return poner(validado.errores);
    enCurso.current = true;
    const datos: ReprogramarClaseParticular = validado.datos;
    reprogramar.mutate(
      { id: clase.id, datos },
      {
        onSuccess: (reprogramada) => alTerminar(reprogramada, 'Clase reprogramada.'),
        onError: (falla) => {
          const deCampo = errorDeCampoDeGestion(falla);
          if (deCampo)
            setError(deCampo.campo === 'alumnoId' ? 'entrenadorId' : deCampo.campo, { message: deCampo.mensaje });
          for (const { campo, mensaje } of erroresPorCampo(falla)) {
            if (campo in inicial) setError(campo as keyof CamposReprogramacion, { message: mensaje });
          }
        },
        onSettled: () => {
          enCurso.current = false;
        },
      },
    );
  };

  const errorGeneral =
    reprogramar.isError &&
    !esErrorDeApi(reprogramar.error, 401) &&
    !esErrorDeCambioDeSesion(reprogramar.error) &&
    errorDeCampoDeGestion(reprogramar.error) === null &&
    erroresPorCampo(reprogramar.error).length === 0;

  const error = (campo: keyof CamposReprogramacion) => formState.errors[campo]?.message;
  const limpiar = () => clearErrors(['entrenadorId', 'fecha', 'horaInicio', 'duracionMinutos']);

  return (
    <Modal titulo="Reprogramar la clase" alCerrar={() => !pendiente && alCerrar()} ancho="amplio">
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <ResumenDeLaClase clase={clase} />
        <p className="text-sm text-pizarra">
          Entrenador actual: {nombreDeEntrenador(clase.entrenador)}. La persona, el precio y los pagos no cambian.
        </p>
        <fieldset disabled={pendiente || sinSalida} className="min-w-0 space-y-4">
          <legend className="sr-only">Nuevo horario</legend>
          <CampoSelect
            etiqueta="Entrenador"
            error={error('entrenadorId')}
            {...register('entrenadorId', { onChange: limpiar })}
          >
            <option value="">{entrenadores.isPending ? 'Cargando entrenadores…' : 'Elige un entrenador'}</option>
            {elegibles.map((entrenador) => (
              <option key={entrenador.id} value={entrenador.id}>
                {nombreDeEntrenador(entrenador)}
                {entrenador.activo ? '' : ' (inactivo)'}
              </option>
            ))}
          </CampoSelect>
          <div className="grid gap-4 sm:grid-cols-2">
            <CampoTexto
              etiqueta="Fecha"
              type="date"
              min={hoy}
              ayuda="De lunes a sábado."
              error={error('fecha')}
              {...register('fecha', { onChange: limpiar })}
            />
            <CampoSelect
              etiqueta="Hora de inicio"
              error={error('horaInicio')}
              {...register('horaInicio', { onChange: limpiar })}
            >
              <option value="">Elige la hora</option>
              {HORAS_DE_INICIO.map((hora) => (
                <option key={hora} value={hora}>
                  {hora}
                </option>
              ))}
            </CampoSelect>
          </div>
          <div className="space-y-1">
            <CampoSelect
              etiqueta="Duración"
              error={error('duracionMinutos')}
              {...register('duracionMinutos', { onChange: limpiar })}
            >
              {DURACIONES.map((minutos) => (
                <option key={minutos} value={String(minutos)}>
                  {minutos} minutos
                </option>
              ))}
            </CampoSelect>
            {termina ? <p className="text-sm text-pizarra">Termina a las {termina}.</p> : null}
          </div>
          <CampoAreaTexto
            etiqueta="Motivo de la reprogramación"
            ayuda="De 3 a 200 caracteres. Por ejemplo: «La persona no pudo asistir»."
            error={error('motivo')}
            {...register('motivo', { onChange: () => clearErrors('motivo') })}
          />
        </fieldset>
        {errorGeneral ? <Alerta>{mensajeDeGestion(reprogramar.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={alCerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button type="submit" disabled={pendiente || sinSalida} className={ESTILO_BOTON.primario}>
            {pendiente ? 'Reprogramando…' : 'Reprogramar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
