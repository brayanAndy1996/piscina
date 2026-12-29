import type { ClaseParticular, PersonaParaClase } from '@aquagestion/contratos';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoSelect, CampoTexto, ESTILO_BOTON } from '../../componentes/ui';
import { campoRaiz } from '../../lib/base-de-llenado';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { hoyEnLima } from '../../lib/fechas';
import { nuevaClaveUuid } from '../../lib/uuid';
import { useEntrenadores } from '../clases/hooks';
import type { EntrenadorElegible } from '../clases/api';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { BuscadorDePersona } from './BuscadorDePersona';
import {
  aCamposClase,
  type CampoClase,
  type CamposClase,
  cambiosDeClase,
  DURACIONES,
  type ErroresClase,
  esCampoClase,
  HORAS_DE_INICIO,
  horaDeTermino,
  validarClaseNueva,
  validarCambiosDeClase,
} from './campos';
import { useCrearClaseParticular, useEditarClaseParticular } from './hooks';
import { errorDeCampoDeGestion, mensajeDeGestion } from './mensajes';

interface PersonaElegida {
  nombres: string;
  apellidos: string;
  dni?: string;
  etiqueta: string;
}

function personaDeLaClase(clase: ClaseParticular): PersonaElegida {
  return {
    nombres: clase.alumno.nombres,
    apellidos: clase.alumno.apellidos,
    etiqueta: clase.alumno.estado === 'CLIENTE' ? 'Cliente' : 'Alumno',
  };
}

function personaDeLaBusqueda(persona: PersonaParaClase): PersonaElegida {
  return {
    nombres: persona.nombres,
    apellidos: persona.apellidos,
    dni: persona.dni,
    etiqueta: persona.estado === 'CLIENTE' ? 'Cliente' : 'Alumno',
  };
}

export function nombreDeEntrenador(entrenador: { nombres: string; apellidos: string }): string {
  return `${entrenador.apellidos}, ${entrenador.nombres}`;
}

/** Los entrenadores para elegir: los activos y, al editar, también el actual aunque esté inactivo (se muestra marcado). */
export function entrenadoresElegibles(
  lista: readonly EntrenadorElegible[] | undefined,
  actual: { id: string; nombres: string; apellidos: string } | null,
): EntrenadorElegible[] {
  const elegibles = [...(lista ?? [])].filter((entrenador) => entrenador.activo || entrenador.id === actual?.id);
  if (actual && !elegibles.some((entrenador) => entrenador.id === actual.id)) {
    elegibles.push({ ...actual, activo: false });
  }
  return elegibles.sort((a, b) => nombreDeEntrenador(a).localeCompare(nombreDeEntrenador(b), 'es'));
}

interface Propiedades {
  /** La clase que se edita (solo una `CREADA`), o `null` para una nueva. */
  clase: ClaseParticular | null;
  /** Se llama con la clase como quedó. `autorizada` dice si el alta fue «Guardar y autorizar». */
  alTerminar: (clase: ClaseParticular, autorizada: boolean) => void;
  alCancelar?: () => void;
}

/**
 * «Nueva clase» y «Editar» (HU-23, criterios 8 y 11 de 016): la persona (se busca por DNI o nombre), el entrenador, la fecha, la hora, la
 * duración (60 minutos por omisión) y el precio en soles enteros. «Guardar» deja la clase creada; «Guardar y autorizar», autorizada (DR-6).
 * Valida con los esquemas compartidos y muestra junto a cada campo los errores de la API; el horario pasado, el choque del entrenador y la
 * persona válida los decide la API. La clave de idempotencia se genera al abrir y no cambia entre intentos.
 */
export function FormularioClaseParticular({ clase, alTerminar, alCancelar }: Propiedades) {
  const [clave] = useState(nuevaClaveUuid);
  const form = useForm<CamposClase>({ defaultValues: aCamposClase(clase) });
  const { register, handleSubmit, setError, clearErrors, setValue, control, formState } = form;
  const valores = useWatch({ control });
  const [persona, setPersona] = useState<PersonaElegida | null>(clase ? personaDeLaClase(clase) : null);
  const [cambiandoPersona, setCambiandoPersona] = useState(clase === null);
  const entrenadores = useEntrenadores();
  const crear = useCrearClaseParticular();
  const editar = useEditarClaseParticular();
  const escritura = clase ? editar : crear;
  const pendiente = escritura.isPending;
  useAlPerderSesion(crear.error, editar.error, entrenadores.error);
  const hoy = hoyEnLima();

  const actuales: CamposClase = { ...aCamposClase(clase), ...valores };
  const hayCambios = clase ? Object.keys(cambiosDeClase(actuales, clase)).length > 0 : true;
  const termina = horaDeTermino(actuales.horaInicio, actuales.duracionMinutos);

  const ponerErrores = (errores: ErroresClase) => {
    for (const [campo, mensaje] of Object.entries(errores)) {
      if (esCampoClase(campo)) setError(campo, { message: mensaje });
    }
  };

  const alFallar = (error: unknown) => {
    const deCampo = errorDeCampoDeGestion(error);
    if (deCampo) {
      setError(deCampo.campo, { message: deCampo.mensaje });
      return;
    }
    for (const { campo, mensaje } of erroresPorCampo(error)) {
      const raiz = campoRaiz(campo);
      if (esCampoClase(raiz)) setError(raiz, { message: mensaje });
    }
  };

  const alEditarCampo = (campo: CampoClase) => {
    // Un error del servidor (el horario, el choque) deja de valer en cuanto cambia lo que lo causa.
    clearErrors(campo === 'precio' ? campo : ['entrenadorId', 'fecha', 'horaInicio', 'duracionMinutos', campo]);
  };

  const guardar = (autorizar: boolean) =>
    handleSubmit((enviados) => {
      if (pendiente) return;
      const campos: CamposClase = { ...aCamposClase(clase), ...enviados };
      if (clase === null) {
        const validado = validarClaseNueva(campos, clave, autorizar);
        if (!validado.correcto) return ponerErrores(validado.errores);
        crear.mutate(validado.datos, { onSuccess: (creada) => alTerminar(creada, autorizar), onError: alFallar });
        return;
      }
      const validado = validarCambiosDeClase(campos, clase);
      if (!validado.correcto) return ponerErrores(validado.errores);
      editar.mutate(
        { id: clase.id, cambios: validado.datos },
        { onSuccess: (editada) => alTerminar(editada, false), onError: alFallar },
      );
    });

  const errorGeneral =
    escritura.isError &&
    !esErrorDeApi(escritura.error, 401) &&
    !esErrorDeCambioDeSesion(escritura.error) &&
    errorDeCampoDeGestion(escritura.error) === null &&
    erroresPorCampo(escritura.error).length === 0;

  const error = (campo: CampoClase) => formState.errors[campo]?.message;
  const elegibles = entrenadoresElegibles(entrenadores.data, clase?.entrenador ?? null);

  return (
    <form onSubmit={(evento) => void guardar(false)(evento)} noValidate className="space-y-4">
      <fieldset disabled={pendiente} className="min-w-0 space-y-4">
        <legend className="sr-only">Datos de la clase particular</legend>

        <div className="space-y-2">
          <p className="text-etiqueta font-semibold text-noche">Persona</p>
          {persona && !cambiandoPersona ? (
            <div className="flex flex-col gap-2 rounded-control border border-separador bg-suave p-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="min-w-0 break-words text-noche">
                <strong>
                  {persona.nombres} {persona.apellidos}
                </strong>
                <span className="text-sm text-pizarra">
                  {persona.dni ? ` · DNI ${persona.dni}` : ''} · {persona.etiqueta}
                </span>
              </p>
              <button type="button" onClick={() => setCambiandoPersona(true)} className={ESTILO_BOTON.secundario}>
                Cambiar persona
              </button>
            </div>
          ) : (
            <>
              <BuscadorDePersona
                alElegir={(elegida) => {
                  setPersona(personaDeLaBusqueda(elegida));
                  setValue('alumnoId', elegida.id, { shouldDirty: true });
                  clearErrors('alumnoId');
                  setCambiandoPersona(false);
                }}
              />
              {clase && persona ? (
                <button type="button" onClick={() => setCambiandoPersona(false)} className={ESTILO_BOTON.secundario}>
                  Mantener a {persona.nombres} {persona.apellidos}
                </button>
              ) : null}
            </>
          )}
          {error('alumnoId') ? (
            <p role="alert" className="text-sm text-error">
              {error('alumnoId')}
            </p>
          ) : null}
        </div>

        {entrenadores.isError && !esErrorDeApi(entrenadores.error, 401) ? (
          <div className="space-y-2">
            <Alerta>No se pudo cargar la lista de entrenadores. {mensajeGeneral(entrenadores.error)}</Alerta>
            <button type="button" onClick={() => void entrenadores.refetch()} className={ESTILO_BOTON.secundario}>
              Reintentar
            </button>
          </div>
        ) : null}
        <CampoSelect
          etiqueta="Entrenador"
          error={error('entrenadorId')}
          {...register('entrenadorId', { onChange: () => alEditarCampo('entrenadorId') })}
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
            {...register('fecha', { onChange: () => alEditarCampo('fecha') })}
          />
          <CampoSelect
            etiqueta="Hora de inicio"
            error={error('horaInicio')}
            {...register('horaInicio', { onChange: () => alEditarCampo('horaInicio') })}
          >
            <option value="">Elige la hora</option>
            {HORAS_DE_INICIO.map((hora) => (
              <option key={hora} value={hora}>
                {hora}
              </option>
            ))}
          </CampoSelect>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <CampoSelect
              etiqueta="Duración"
              error={error('duracionMinutos')}
              {...register('duracionMinutos', { onChange: () => alEditarCampo('duracionMinutos') })}
            >
              {DURACIONES.map((minutos) => (
                <option key={minutos} value={String(minutos)}>
                  {minutos} minutos
                </option>
              ))}
            </CampoSelect>
            {termina ? <p className="text-sm text-pizarra">Termina a las {termina}.</p> : null}
          </div>
          <CampoTexto
            etiqueta="Precio (S/)"
            inputMode="numeric"
            autoComplete="off"
            ayuda="Soles enteros, de 1 a 99999. Ya incluye IGV."
            error={error('precio')}
            {...register('precio', { onChange: () => alEditarCampo('precio') })}
          />
        </div>
      </fieldset>

      {errorGeneral ? <Alerta>{mensajeDeGestion(escritura.error)}</Alerta> : null}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {alCancelar ? (
          <button type="button" onClick={alCancelar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            Cerrar
          </button>
        ) : null}
        {clase === null ? (
          <>
            <button type="submit" disabled={pendiente} className={ESTILO_BOTON.secundario}>
              {pendiente ? 'Guardando…' : 'Guardar'}
            </button>
            <button
              type="button"
              onClick={(evento) => void guardar(true)(evento)}
              disabled={pendiente}
              className={ESTILO_BOTON.primario}
            >
              {pendiente ? 'Guardando…' : 'Guardar y autorizar'}
            </button>
          </>
        ) : (
          <button type="submit" disabled={pendiente || !hayCambios} className={ESTILO_BOTON.primario}>
            {pendiente ? 'Guardando…' : 'Guardar cambios'}
          </button>
        )}
      </div>
    </form>
  );
}
