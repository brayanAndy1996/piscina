import { type HoraConCupo, NIVELES, NOMBRE_NIVEL, type RespuestaFormularioInscripcion } from '@aquagestion/contratos';
import type { ChangeEvent } from 'react';
import type { Path } from 'react-hook-form';
import { useWatch } from 'react-hook-form';
import { frasePorTelefono } from '../../../componentes/Telefono';
import { CampoSelect } from '../../../componentes/ui';
import { formatearSoles } from '../../../lib/dinero';
import { conUnicaHora, type SeleccionDeHorario, seleccionNueva, SIN_SELECCION } from '../../horario/horario';
import { SelectorDeHorario } from '../../horario/SelectorDeHorario';
import { type CamposInscripcion, planesParaNivel } from '../campos';
import { type FormularioInscripcion, mensajeDeError } from './comun';

interface Propiedades {
  form: FormularioInscripcion;
  oferta: RespuestaFormularioInscripcion;
  /** Las horas de la oferta que se pueden elegir. */
  horas: readonly HoraConCupo[];
  /** Con sesión de recepción se puede elegir una hora por día (criterios 25 y 42). */
  permiteDistintas: boolean;
}

/** Los errores del horario no son de un campo registrado: se limpian por su ruta. */
const ERRORES_DEL_HORARIO = ['inscripcion.dias', 'inscripcion.horario'] as unknown as Path<CamposInscripcion>[];

/**
 * Paso del plan: nivel, plan, días y hora (HU-02, RN-08, D-15, D-43). Solo se ofrecen los planes que aplican al nivel; los días son los del plan y la
 * hora, una sola para todos, entre las del plan que están abiertas.
 */
export function PasoPlan({ form, oferta, horas, permiteDistintas }: Propiedades) {
  const { register, setValue, clearErrors, formState, control } = form;
  const nivel = useWatch({ control, name: 'alumno.nivel' });
  const planId = useWatch({ control, name: 'inscripcion.planId' });
  const seleccion = useWatch({ control, name: 'inscripcion.seleccion' });

  const planes = planesParaNivel(oferta.planes, nivel);
  const plan = planes.find((candidato) => candidato.id === planId);
  const errorNivel = mensajeDeError(formState.errors, 'alumno.nivel');
  const errorPlan = mensajeDeError(formState.errors, 'inscripcion.planId');

  const elegirHorario = (nueva: SeleccionDeHorario) => {
    setValue('inscripcion.seleccion', nueva, { shouldDirty: true });
    clearErrors(ERRORES_DEL_HORARIO);
  };

  return (
    <div className="space-y-5">
      <CampoSelect
        etiqueta="Nivel"
        error={errorNivel}
        {...register('alumno.nivel', {
          onChange: () => {
            clearErrors(['alumno.nivel', 'inscripcion.planId', ...ERRORES_DEL_HORARIO]);
            setValue('inscripcion.planId', '');
            setValue('inscripcion.seleccion', SIN_SELECCION);
          },
        })}
      >
        <option value="">Elige tu nivel</option>
        {NIVELES.map((valor) => (
          <option key={valor} value={valor}>
            {NOMBRE_NIVEL[valor]}
          </option>
        ))}
      </CampoSelect>

      {nivel !== '' ? (
        <fieldset className="min-w-0" aria-describedby={errorPlan ? 'error-plan' : undefined}>
          <legend className="text-etiqueta font-semibold text-noche">Plan</legend>
          {planes.length === 0 ? (
            <p className="mt-1 text-sm text-pizarra">
              Por ahora no hay planes para este nivel.{frasePorTelefono(oferta.academia.telefono)}
            </p>
          ) : (
            <div className="mt-1 space-y-2">
              {planes.map((candidato) => (
                <label
                  key={candidato.id}
                  className="flex min-h-11 cursor-pointer items-start gap-3 rounded-control border border-borde-suave bg-superficie p-3 text-base text-noche has-[:checked]:border-aqua-profundo has-[:checked]:bg-estado-aqua-fondo has-[:checked]:ring-1 has-[:checked]:ring-aqua-profundo"
                >
                  <input
                    type="radio"
                    value={candidato.id}
                    className="mt-1 size-5 shrink-0 accent-aqua-profundo"
                    {...register('inscripcion.planId', {
                      // Todos los radios comparten el registro: el plan elegido se lee del que cambió.
                      onChange: (evento: ChangeEvent<HTMLInputElement>) => {
                        clearErrors(['inscripcion.planId', ...ERRORES_DEL_HORARIO]);
                        const elegido = planes.find((otro) => otro.id === evento.target.value);
                        setValue(
                          'inscripcion.seleccion',
                          elegido ? conUnicaHora(seleccionNueva(elegido), elegido, horas) : SIN_SELECCION,
                        );
                      },
                    })}
                  />
                  <span className="min-w-0">
                    <span className="titulo-tarjeta block break-words">{candidato.nombre}</span>
                    <span className="block text-sm tabular-nums text-pizarra">
                      {candidato.vecesPorSemana === 1 ? '1 vez' : `${candidato.vecesPorSemana} veces`} por semana ·{' '}
                      {candidato.clasesPorMes} clases al mes · {formatearSoles(candidato.precio)} al mes
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
          {errorPlan ? (
            <p id="error-plan" role="alert" className="mt-1 text-etiqueta font-medium text-error">
              {errorPlan}
            </p>
          ) : null}
        </fieldset>
      ) : null}

      {plan ? (
        <SelectorDeHorario
          key={plan.id}
          plan={plan}
          horas={horas}
          seleccion={seleccion}
          alCambiar={elegirHorario}
          permiteDistintas={permiteDistintas}
          errorDias={mensajeDeError(formState.errors, 'inscripcion.dias')}
          errorHoras={mensajeDeError(formState.errors, 'inscripcion.horario')}
          telefono={oferta.academia.telefono}
        />
      ) : null}
    </div>
  );
}
