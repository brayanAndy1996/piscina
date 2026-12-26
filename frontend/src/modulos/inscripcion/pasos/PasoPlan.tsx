import {
  type DiaYHora,
  type HoraConCupo,
  type MesEnCurso,
  NIVELES,
  NOMBRE_NIVEL,
  type PlanDeInscripcion,
} from '@aquagestion/contratos';
import type { ChangeEvent } from 'react';
import type { Path } from 'react-hook-form';
import { useWatch } from 'react-hook-form';
import { frasePorTelefono } from '../../../componentes/Telefono';
import { Alerta, CampoSelect, Cargando, ESTILO_BOTON } from '../../../componentes/ui';
import { formatearSoles } from '../../../lib/dinero';
import { type SeleccionDeHorario, seleccionNueva, SIN_SELECCION } from '../../horario/horario';
import { SelectorDeHorario } from '../../horario/SelectorDeHorario';
import {
  type CamposInscripcion,
  mesCerradoEnLinea,
  mesesPosibles,
  motivoNoElegible,
  textoDelMesCerrado,
} from '../campos';
import { CampoMes } from './CampoMes';
import { type FormularioInscripcion, mensajeDeError } from './comun';

interface Propiedades {
  form: FormularioInscripcion;
  planes: readonly PlanDeInscripcion[];
  telefono: string | null;
  /** La fecha de hoy de la API y lo que dice del mes en curso (039, criterio 30). */
  hoy: string;
  mesEnCurso: MesEnCurso;
  /** El primer mes de la inscripción, o `null` si todavía falta. */
  mes: string | null;
  alElegirMes: (mes: string) => void;
  /** Cuántos meses seguidos se pagan. */
  cantidad: number;
  alElegirCantidad: (meses: number) => void;
  /** El monto de la cotización de lo elegido, o `null` mientras falte algo. */
  total: string | null;
  /** Las horas de la oferta de los meses elegidos, o `undefined` mientras cargan o si fallaron. */
  horas: readonly HoraConCupo[] | undefined;
  /** El motivo si las horas del mes no cargaron, y la forma de pedirlas otra vez. */
  errorDeHoras: string | null;
  reintentarHoras: () => void;
  /** Los días y horas que se quitaron porque ya no tienen lugar (por ejemplo, al cambiar de mes). */
  horasQuitadas: readonly DiaYHora[];
  alElegirPlan: () => void;
  alCambiarHorario: () => void;
  /** Con sesión de recepción se puede elegir una hora por día (criterios 25 y 42). */
  permiteDistintas: boolean;
}

/** Los errores del horario no son de un campo registrado: se limpian por su ruta. */
const ERRORES_DEL_HORARIO = [
  'inscripcion.mes',
  'inscripcion.meses',
  'inscripcion.dias',
  'inscripcion.horario',
] as unknown as Path<CamposInscripcion>[];

const ESTILO_PLAN =
  'flex min-h-11 items-start gap-3 rounded-control border border-borde-suave p-3 text-base has-[:checked]:border-aqua-profundo has-[:checked]:bg-estado-aqua-fondo has-[:checked]:ring-1 has-[:checked]:ring-aqua-profundo';

/**
 * Paso del plan (HU-02, RN-08, D-15, D-43; 038c, criterio 48; 039, criterio 49): nivel, plan, desde qué mes y cuántos, días y hora, en ese orden. Todos los planes se ven; los que no se
 * pueden elegir salen desactivados con su motivo.
 */
export function PasoPlan({
  form,
  planes,
  telefono,
  hoy,
  mesEnCurso,
  mes,
  alElegirMes,
  cantidad,
  alElegirCantidad,
  total,
  horas,
  errorDeHoras,
  reintentarHoras,
  horasQuitadas,
  alElegirPlan,
  alCambiarHorario,
  permiteDistintas,
}: Propiedades) {
  const { register, setValue, clearErrors, formState, control } = form;
  const nivel = useWatch({ control, name: 'alumno.nivel' });
  const planId = useWatch({ control, name: 'inscripcion.planId' });
  const seleccion = useWatch({ control, name: 'inscripcion.seleccion' });

  const plan = planes.find((candidato) => candidato.id === planId);
  const errorNivel = mensajeDeError(formState.errors, 'alumno.nivel');
  const errorPlan = mensajeDeError(formState.errors, 'inscripcion.planId');
  const ninguno = planes.every((candidato) => motivoNoElegible(candidato, nivel, hoy) !== null);

  const elegirHorario = (nueva: SeleccionDeHorario) => {
    setValue('inscripcion.seleccion', nueva, { shouldDirty: true });
    clearErrors(ERRORES_DEL_HORARIO);
    alCambiarHorario();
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
            alCambiarHorario();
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
            <p className="mt-1 text-sm text-pizarra">Por ahora no hay planes.{frasePorTelefono(telefono)}</p>
          ) : (
            <div className="mt-1 space-y-2">
              {planes.map((candidato) => {
                const motivo = motivoNoElegible(candidato, nivel, hoy);
                return (
                  <label
                    key={candidato.id}
                    className={`${ESTILO_PLAN} ${motivo ? 'cursor-not-allowed bg-hundido text-pizarra' : 'cursor-pointer bg-superficie text-noche'}`}
                  >
                    {motivo ? (
                      // Sin registrar: un radio desactivado no puede cambiar lo elegido.
                      // Cada rama con su `key`: el mismo nodo no pasa de desactivado a registrado.
                      <input
                        key="desactivado"
                        type="radio"
                        name="inscripcion.planId"
                        disabled
                        checked={false}
                        readOnly
                        className="mt-1 size-5 shrink-0"
                      />
                    ) : (
                      <input
                        key="elegible"
                        type="radio"
                        value={candidato.id}
                        className="mt-1 size-5 shrink-0 accent-aqua-profundo"
                        {...register('inscripcion.planId', {
                          // Todos los radios comparten el registro: el plan elegido se lee del que cambió.
                          onChange: (evento: ChangeEvent<HTMLInputElement>) => {
                            clearErrors(['inscripcion.planId', ...ERRORES_DEL_HORARIO]);
                            const elegido = planes.find((otro) => otro.id === evento.target.value);
                            // La hora no se marca aquí: las horas a la vista pueden ser las del mes de otro plan.
                            setValue('inscripcion.seleccion', elegido ? seleccionNueva(elegido) : SIN_SELECCION);
                            alElegirPlan();
                            alCambiarHorario();
                          },
                        })}
                      />
                    )}
                    <span className="min-w-0">
                      <span className="titulo-tarjeta block break-words">{candidato.nombre}</span>
                      <span className="block text-sm tabular-nums text-pizarra">
                        {candidato.vecesPorSemana === 1 ? '1 vez' : `${candidato.vecesPorSemana} veces`} por semana ·{' '}
                        {candidato.clasesPorMes} clases al mes · {formatearSoles(candidato.precio)} al mes
                      </span>
                      {motivo ? <span className="block text-sm font-semibold text-noche">{motivo}</span> : null}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
          {planes.length > 0 && ninguno ? (
            <p className="mt-2 text-sm text-pizarra">
              Por ahora no puedes elegir ningún plan de este nivel.{frasePorTelefono(telefono)}
            </p>
          ) : null}
          {errorPlan ? (
            <p id="error-plan" role="alert" className="mt-1 text-etiqueta font-medium text-error">
              {errorPlan}
            </p>
          ) : null}
        </fieldset>
      ) : null}

      {plan ? (
        <CampoMes
          meses={plan.meses}
          posibles={mesesPosibles(plan, mesEnCurso, permiteDistintas)}
          mesEnCurso={mesEnCurso.mes}
          hoy={hoy}
          valor={mes}
          cantidad={cantidad}
          alElegirMes={alElegirMes}
          alElegirCantidad={alElegirCantidad}
          mensajeDelMesCerrado={
            plan.meses.some((ofrecido) => mesCerradoEnLinea(ofrecido, mesEnCurso, permiteDistintas))
              ? textoDelMesCerrado(mesEnCurso, telefono)
              : null
          }
          avisoDeRecepcion={permiteDistintas && !mesEnCurso.enLinea && mes === mesEnCurso.mes}
          total={total}
          error={mensajeDeError(formState.errors, 'inscripcion.mes')}
          errorDeMeses={mensajeDeError(formState.errors, 'inscripcion.meses')}
        />
      ) : null}

      {plan && mes !== null ? (
        errorDeHoras ? (
          <div className="space-y-2">
            <Alerta>{errorDeHoras}</Alerta>
            <button type="button" onClick={reintentarHoras} className={ESTILO_BOTON.secundario}>
              Reintentar
            </button>
          </div>
        ) : horas === undefined ? (
          <Cargando texto="Cargando los cupos de esos meses…" textoVisible />
        ) : (
          <SelectorDeHorario
            key={plan.id}
            plan={plan}
            horas={horas}
            seleccion={seleccion}
            alCambiar={elegirHorario}
            permiteDistintas={permiteDistintas}
            detallarMeses={cantidad > 1}
            quitadasPorFuera={horasQuitadas}
            errorDias={mensajeDeError(formState.errors, 'inscripcion.dias')}
            errorHoras={mensajeDeError(formState.errors, 'inscripcion.horario')}
            telefono={telefono}
          />
        )
      ) : null}
    </div>
  );
}
