import {
  type EvaluacionEnviada,
  NIVELES,
  NOMBRE_ESTILO,
  NOMBRE_NIVEL,
  type ProgresoDelEntrenador,
} from '@aquagestion/contratos';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useParams } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import {
  Alerta,
  BarraDeAcciones,
  CampoAreaTexto,
  CampoSelect,
  CampoTexto,
  Cargando,
  ESTILO_BOTON,
  ESTILO_ENLACE,
} from '../../componentes/ui';
import { erroresPorCampo } from '../../lib/errores';
import { formatearFechaCalendario, formatearMes, ultimoDiaDelMes } from '../../lib/fechas';
import { EstadoDePropuesta, TEXTO_LO_VERA_LA_FAMILIA } from '../aprobaciones/EstadoDePropuesta';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { armarEvaluacion, CAMPOS_DE_NIVEL, type CamposDeLaEvaluacion, camposDesdeEvaluacion } from './campos';
import {
  esGuardadoSinSalida,
  mensajeDeGuardarEvaluacion,
  mensajeDelProgreso,
  TEXTO_MES_TERMINO,
  tituloDelMes,
} from './etiquetas';
import { useGuardarEvaluacion, useProgresoDelEntrenador } from './hooks';

const NOMBRE_CAMPO_DE_NIVEL: Readonly<Record<(typeof CAMPOS_DE_NIVEL)[number], string>> = {
  ...NOMBRE_ESTILO,
  resistencia: 'Resistencia',
  respiracion: 'Respiración',
};

/**
 * `/panel/mis-alumnos/{id}/evaluacion`: la evaluación del mes de un alumno (spec 013, criterios 7 y 27; 041a, criterios 12, 13 y 32; HU-21, RN-18, DR-3, DR-4).
 * Lo que se envía queda pendiente hasta que recepción lo confirme. Un
 * selector por estilo, resistencia y respiración (con «Sin evaluar»), los dos tiempos, las observaciones y «Guardar». Solo se guarda y se corrige la
 * propia evaluación del mes en curso, hasta el último día del mes. El mes sale de la API (`mesEnCurso`), nunca del reloj del navegador, y se fija al
 * abrir: si el mes termina con el formulario abierto, la API responde `MES_CAMBIO` y no se guarda nada en el mes nuevo.
 */
export function PaginaEvaluacion() {
  const { id = '' } = useParams();
  return (
    <RequierePermiso permiso="EDITAR_RENDIMIENTO" alcance="CON_APROBACION">
      {/* Con otro alumno en la dirección se empieza de cero: ni la lectura fijada al abrir ni el formulario pasan al alumno nuevo. */}
      <ContenidoEvaluacion key={id} />
    </RequierePermiso>
  );
}

function ContenidoEvaluacion() {
  const { id = '' } = useParams();
  // Cómo se llegó a la ficha (desde «Alumnos» o desde el horario) se conserva al volver a ella.
  const estadoDeLaFicha: unknown = useLocation().state;
  const consulta = useProgresoDelEntrenador(id);
  useAlPerderSesion(consulta.error);
  // Lo que se muestra al abrir: la lectura que llegó de la API al entrar (no una copia vieja de la caché). Después no se reemplaza: si el mes
  // cambia mientras el formulario está abierto, se avisa y no se guarda en el mes nuevo.
  const [inicial, setInicial] = useState<ProgresoDelEntrenador | null>(null);
  if (inicial === null && consulta.data && !consulta.isFetching) setInicial(consulta.data);

  return (
    <div className="flex flex-col gap-4">
      <Link to={`/panel/mis-alumnos/${encodeURIComponent(id)}`} state={estadoDeLaFicha} className={ESTILO_ENLACE}>
        ← Volver a la ficha
      </Link>
      {inicial ? (
        <Formulario alumnoId={id} inicial={inicial} vivo={consulta.data ?? inicial} estadoDeLaFicha={estadoDeLaFicha} />
      ) : consulta.isError ? (
        <>
          <h1 className="titulo-pagina">Evaluación del mes</h1>
          {esErrorDeApi(consulta.error, 401) ? null : (
            <div className="space-y-3">
              <Alerta>{mensajeDelProgreso(consulta.error)}</Alerta>
              {esErrorDeApi(consulta.error, 404) ? null : (
                <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
                  Volver a intentar
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <h1 className="titulo-pagina">Evaluación del mes</h1>
          <Cargando texto="Cargando la evaluación…" />
        </>
      )}
    </div>
  );
}

interface PropiedadesFormulario {
  alumnoId: string;
  inicial: ProgresoDelEntrenador;
  vivo: ProgresoDelEntrenador;
  estadoDeLaFicha: unknown;
}

function Formulario({ alumnoId, inicial, vivo, estadoDeLaFicha }: PropiedadesFormulario) {
  const mes = inicial.mesEnCurso;
  const nombre = `${inicial.alumno.nombres} ${inicial.alumno.apellidos}`;
  const { register, handleSubmit, setError, clearErrors, reset, formState } = useForm<CamposDeLaEvaluacion>({
    defaultValues: camposDesdeEvaluacion(inicial.miEvaluacionDelMes),
  });
  const [hecho, setHecho] = useState<EvaluacionEnviada['estado'] | null>(null);
  const enCurso = useRef(false);
  const guardar = useGuardarEvaluacion();
  useAlPerderSesion(guardar.error);
  const pendiente = guardar.isPending;
  const mesTerminado = vivo.mesEnCurso !== mes || esErrorDeApi(guardar.error, 409, 'MES_CAMBIO');
  const sinSalida = mesTerminado || (guardar.isError && esGuardadoSinSalida(guardar.error));
  const deshabilitado = pendiente || sinSalida;

  /** Al escribir en un campo se quita su error y el de «la evaluación necesita al menos un dato». */
  const limpiar = (campo: keyof CamposDeLaEvaluacion) => {
    clearErrors(campo);
    // El error de «50 m mayor que 25 m» sale en el campo de 50 m: al corregir cualquiera de los dos tiempos se quita.
    if (campo === 'tiempo25m') clearErrors('tiempo50m');
    clearErrors('root.evaluacion');
  };

  const alEnviar = (campos: CamposDeLaEvaluacion) => {
    // Dos envíos en el mismo paso, antes de que el botón se pinte desactivado: el segundo no envía nada.
    if (enCurso.current || pendiente || sinSalida) return;
    setHecho(null);
    clearErrors();
    const armada = armarEvaluacion(campos, mes);
    if (!armada.ok) {
      for (const { campo, mensaje } of armada.errores) {
        if (campo === 'evaluacion') setError('root.evaluacion', { message: mensaje });
        else setError(campo, { message: mensaje });
      }
      return;
    }
    enCurso.current = true;
    guardar.mutate(
      { alumnoId, datos: armada.datos },
      {
        onSuccess: (guardada) => {
          reset(camposDesdeEvaluacion(guardada));
          setHecho(guardada.estado);
        },
        onError: (falla) => {
          for (const { campo, mensaje } of erroresPorCampo(falla)) {
            if (campo === 'evaluacion') setError('root.evaluacion', { message: mensaje });
            else if (campo in campos) setError(campo as keyof CamposDeLaEvaluacion, { message: mensaje });
          }
        },
        onSettled: () => {
          enCurso.current = false;
        },
      },
    );
  };

  const errorGeneral =
    guardar.isError &&
    !esErrorDeApi(guardar.error, 401) &&
    !esErrorDeCambioDeSesion(guardar.error) &&
    erroresPorCampo(guardar.error).length === 0;
  const errorDeLaEvaluacion = formState.errors.root?.['evaluacion']?.message;

  return (
    <>
      <h1 className="titulo-pagina break-words">Evaluación de {formatearMes(mes)}</h1>
      <p className="break-words text-noche">
        Alumno: <strong>{nombre}</strong>
      </p>
      <p className="text-pizarra">
        {vivo.miEvaluacionDelMes ? 'Ya registraste esta evaluación. ' : ''}Puedes corregirla hasta el{' '}
        {formatearFechaCalendario(ultimoDiaDelMes(mes))}.
      </p>
      {vivo.miEvaluacionDelMes ? (
        <div className="flex flex-wrap items-center gap-2">
          <EstadoDePropuesta estado={vivo.miEvaluacionDelMes.estado} motivo={vivo.miEvaluacionDelMes.motivoRechazo} />
        </div>
      ) : null}
      <p role="note" className="rounded-control border border-informacion/30 bg-informacion-fondo p-3 text-noche">
        {TEXTO_LO_VERA_LA_FAMILIA}
      </p>

      {hecho ? (
        <div
          role="status"
          className="space-y-1 rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito"
        >
          <p>Se guardó la evaluación de {formatearMes(mes)}.</p>
          <p>
            {hecho === 'PENDIENTE'
              ? 'Quedó pendiente de que recepción la confirme.'
              : 'Es la misma que ya está confirmada: no hay nada nuevo que confirmar.'}
          </p>
        </div>
      ) : null}
      {mesTerminado ? (
        <div className="space-y-3">
          <Alerta>{TEXTO_MES_TERMINO}</Alerta>
          <p className="text-pizarra">
            La evaluación de {tituloDelMes(mes)} quedó como estaba. Vuelve a la ficha para evaluar{' '}
            {formatearMes(vivo.mesEnCurso)}.
          </p>
        </div>
      ) : null}

      <form
        onSubmit={(evento) => void handleSubmit(alEnviar)(evento)}
        noValidate
        aria-label={`Evaluación de ${formatearMes(mes)}`}
        className="space-y-4 seccion p-4 sm:p-6"
      >
        <fieldset disabled={deshabilitado} className="min-w-0 space-y-4">
          <legend className="titulo-tarjeta">Nivel de cada estilo</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            {CAMPOS_DE_NIVEL.map((campo) => (
              <CampoSelect
                key={campo}
                etiqueta={NOMBRE_CAMPO_DE_NIVEL[campo]}
                error={formState.errors[campo]?.message}
                {...register(campo, { onChange: () => limpiar(campo) })}
              >
                <option value="">Sin evaluar</option>
                {NIVELES.map((nivel) => (
                  <option key={nivel} value={nivel}>
                    {NOMBRE_NIVEL[nivel]}
                  </option>
                ))}
              </CampoSelect>
            ))}
          </div>
        </fieldset>

        <fieldset disabled={deshabilitado} className="min-w-0 space-y-4">
          <legend className="titulo-tarjeta">Tiempos</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <CampoTexto
              etiqueta="Tiempo en 25 m"
              ayuda="Por ejemplo 18,45 o 1:05,30. Déjalo vacío si no lo tomaste."
              autoComplete="off"
              error={formState.errors.tiempo25m?.message}
              {...register('tiempo25m', { onChange: () => limpiar('tiempo25m') })}
            />
            <CampoTexto
              etiqueta="Tiempo en 50 m"
              ayuda="Por ejemplo 41,20 o 1:25,00. Déjalo vacío si no lo tomaste."
              autoComplete="off"
              error={formState.errors.tiempo50m?.message}
              {...register('tiempo50m', { onChange: () => limpiar('tiempo50m') })}
            />
          </div>
        </fieldset>

        <fieldset disabled={deshabilitado} className="min-w-0">
          <legend className="sr-only">Observaciones</legend>
          <CampoAreaTexto
            etiqueta="Observaciones"
            ayuda="Hasta 1 000 caracteres. Las ve el alumno y su apoderado. Los saltos de línea se guardan como espacios."
            error={formState.errors.observaciones?.message}
            {...register('observaciones', { onChange: () => limpiar('observaciones') })}
          />
        </fieldset>

        {errorDeLaEvaluacion ? <Alerta>{errorDeLaEvaluacion}</Alerta> : null}
        {errorGeneral && !mesTerminado ? <Alerta>{mensajeDeGuardarEvaluacion(guardar.error)}</Alerta> : null}

        {/* En el celular «Guardar» se ve arriba de «Volver a la ficha» aunque en el DOM va después, como hoy (`flex-col-reverse`). */}
        <BarraDeAcciones className="max-sm:flex-col-reverse max-sm:items-stretch sm:justify-end">
          <Link
            to={`/panel/mis-alumnos/${encodeURIComponent(alumnoId)}`}
            state={estadoDeLaFicha}
            className={ESTILO_BOTON.secundario}
          >
            Volver a la ficha
          </Link>
          <button type="submit" disabled={deshabilitado} className={ESTILO_BOTON.primario}>
            {pendiente ? 'Guardando…' : 'Guardar'}
          </button>
        </BarraDeAcciones>
      </form>
    </>
  );
}
