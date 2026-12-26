import { type DiaSemana, type DiaYHora, NOMBRE_DIA } from '@aquagestion/contratos';
import { useId, useState } from 'react';
import { frasePorTelefono } from '../../componentes/Telefono';
import { CampoCasilla, Insignia } from '../../componentes/ui';
import { nombreDelMes } from '../../lib/fechas';
import {
  alternarDia,
  cambiarModo,
  conUnicaHora,
  type HoraDisponible,
  horasParaDias,
  type OpcionDeHora,
  type PlanParaElegir,
  type SeleccionDeHorario,
  sinHorasLlenas,
  textoDeCupos,
  textoDeDiaYHora,
} from './horario';

interface Propiedades {
  plan: PlanParaElegir;
  horas: readonly HoraDisponible[];
  seleccion: SeleccionDeHorario;
  alCambiar: (seleccion: SeleccionDeHorario) => void;
  /** «Horas distintas por día»: solo con sesión de recepción (criterios 25 y 42). */
  permiteDistintas: boolean;
  /** Lo que ya es su horario y no vuelve a pedir lugar (cambio de horario y de nivel). */
  actuales?: readonly DiaYHora[];
  /** Los días y horas que la API dijo que se llenaron al enviar. */
  sinCupo?: readonly DiaYHora[];
  /** Las horas que quitó quien usa el selector porque llegaron cupos nuevos (por ejemplo, de otro mes): se dicen igual que las propias. */
  quitadasPorFuera?: readonly DiaYHora[];
  errorDias?: string | undefined;
  errorHoras?: string | undefined;
  /** Con una racha de dos o más meses, una hora llena dice en cuáles: «Llena en febrero» (039, criterio 49). */
  detallarMeses?: boolean;
  /** Para «Este plan no tiene horarios abiertos por ahora» en la inscripción. */
  telefono?: string | null;
}

/** «febrero» o «febrero, marzo y abril». */
function nombresEnLista(meses: readonly string[]): string {
  const nombres = meses.map(nombreDelMes);
  const ultimo = nombres.pop() ?? '';
  return nombres.length > 0 ? `${nombres.join(', ')} y ${ultimo}` : ultimo;
}

const ESTILO_OPCION =
  'flex min-h-11 items-center gap-3 rounded-control border border-borde-suave bg-superficie p-3 text-base has-[:checked]:border-aqua-profundo has-[:checked]:bg-estado-aqua-fondo has-[:checked]:ring-1 has-[:checked]:ring-aqua-profundo';

/**
 * Los días del plan y después la hora (038b, criterio 42): tantos días como veces por semana y una sola hora para todos (o una por día en recepción).
 * Una hora sin lugar en cualquiera de los días sale «Llena»; con los días incompletos, las horas esperan.
 */
export function SelectorDeHorario({
  plan,
  horas,
  seleccion,
  alCambiar,
  permiteDistintas,
  actuales = [],
  sinCupo = [],
  quitadasPorFuera = [],
  errorDias,
  errorHoras,
  detallarMeses = false,
  telefono = null,
}: Propiedades) {
  const id = useId();
  const [quitadas, setQuitadas] = useState<readonly DiaYHora[]>([]);
  const perdidas = quitadas.length > 0 ? quitadas : quitadasPorFuera;
  const veces = plan.vecesPorSemana;
  const distintas = permiteDistintas && seleccion.distintas;
  const abiertas = horasParaDias(horas, plan, [], actuales);
  const dias = [...plan.diasPermitidos].sort((a, b) => a - b);
  const completos = seleccion.dias.length === veces;
  const errores = (
    <>
      {errorDias ? (
        <p role="alert" className="text-etiqueta font-medium text-error">
          {errorDias}
        </p>
      ) : null}
      {errorHoras ? (
        <p role="alert" className="text-etiqueta font-medium text-error">
          {errorHoras}
        </p>
      ) : null}
    </>
  );

  if (abiertas.length === 0) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-pizarra">
          Este plan no tiene horarios abiertos por ahora.{frasePorTelefono(telefono)}
        </p>
        {errores}
      </div>
    );
  }

  /** Cambia la elección y quita, diciéndolo, la hora que dejó de tener lugar. */
  const cambiar = (nueva: SeleccionDeHorario) => {
    const vigente = sinHorasLlenas(nueva, plan, horas, actuales);
    setQuitadas(vigente.quitadas);
    alCambiar(conUnicaHora(vigente.seleccion, plan, horas, actuales));
  };

  const elegirHora = (hora: string, dia?: DiaSemana) => {
    setQuitadas([]);
    alCambiar(
      dia === undefined
        ? { ...seleccion, distintas: false, porDia: {}, hora }
        : { ...seleccion, porDia: { ...seleccion.porDia, [dia]: hora } },
    );
  };

  const radios = (opciones: readonly OpcionDeHora[], nombre: string, elegida: string, dia?: DiaSemana) => (
    <div className="mt-1 grid gap-2 sm:grid-cols-2">
      {opciones.map((opcion) => {
        const marcada = elegida === opcion.horaInicio && !opcion.llena;
        const rechazada = sinCupo.some(
          (fila) =>
            fila.horaInicio === opcion.horaInicio &&
            (dia === undefined ? seleccion.dias.includes(fila.diaSemana) : fila.diaSemana === dia),
        );
        return (
          <label
            key={opcion.horaInicio}
            className={`${ESTILO_OPCION} ${opcion.llena ? 'cursor-not-allowed text-pizarra' : 'cursor-pointer text-noche'}`}
          >
            <input
              type="radio"
              name={nombre}
              value={opcion.horaInicio}
              checked={marcada}
              disabled={opcion.llena}
              onChange={() => elegirHora(opcion.horaInicio, dia)}
              className="size-5 shrink-0 accent-aqua-profundo"
            />
            <span className="min-w-0 tabular-nums">
              {opcion.horaInicio} a {opcion.horaFin}
              <span className="flex flex-wrap items-center gap-2 text-sm text-pizarra">
                {opcion.llena ? (
                  <Insignia color="gris">
                    {detallarMeses && opcion.mesesSinCupo.length > 0
                      ? `Llena en ${nombresEnLista(opcion.mesesSinCupo)}`
                      : 'Llena'}
                  </Insignia>
                ) : opcion.cuposRestantes !== null ? (
                  textoDeCupos(opcion.cuposRestantes)
                ) : null}
                {opcion.suya ? <Insignia color="azul">Su horario</Insignia> : null}
                {rechazada ? <Insignia color="rojo">Sin cupo</Insignia> : null}
              </span>
            </span>
          </label>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-4">
      <fieldset className="min-w-0 space-y-2">
        <legend className="text-etiqueta font-semibold text-noche">
          {veces === 1 ? 'Día (elige 1)' : `Días (elige ${veces})`}
        </legend>
        <p className="text-sm tabular-nums text-pizarra" aria-live="polite">
          Elegiste {seleccion.dias.length} de {veces}.
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {dias.map((dia) => {
            const marcado = seleccion.dias.includes(dia);
            const bloqueado = !marcado && seleccion.dias.length >= veces;
            return (
              // Cada día es su propio grupo con su nombre.
              <div key={dia} role="group" aria-label={NOMBRE_DIA[dia]} className="min-w-0">
                <label
                  className={`${ESTILO_OPCION} ${bloqueado ? 'cursor-not-allowed text-pizarra' : 'cursor-pointer text-noche'}`}
                >
                  <input
                    type="checkbox"
                    checked={marcado}
                    disabled={bloqueado}
                    onChange={() => cambiar(alternarDia(seleccion, dia, veces))}
                    className="size-5 shrink-0 accent-aqua-profundo"
                  />
                  <span className="min-w-0 break-words">{NOMBRE_DIA[dia]}</span>
                </label>
              </div>
            );
          })}
        </div>
      </fieldset>

      {permiteDistintas ? (
        <CampoCasilla
          etiqueta="Horas distintas por día"
          ayuda="Solo recepción: una hora para cada día."
          checked={seleccion.distintas}
          onChange={(evento) => cambiar(cambiarModo(seleccion, evento.target.checked))}
        />
      ) : null}

      {perdidas.length > 0 ? (
        <p role="status" className="text-sm font-medium text-atencion">
          Quitamos la hora porque ya no hay lugar: {perdidas.map(textoDeDiaYHora).join(', ')}. Elige otra.
        </p>
      ) : null}

      {!completos ? (
        <p className="text-sm text-pizarra">
          {veces === 1 ? 'Elige primero tu día.' : `Elige primero tus ${veces} días.`}
        </p>
      ) : distintas ? (
        seleccion.dias.map((dia) => (
          <fieldset key={dia} className="min-w-0">
            <legend className="text-etiqueta font-semibold text-noche">Hora del {NOMBRE_DIA[dia].toLowerCase()}</legend>
            {radios(horasParaDias(horas, plan, [dia], actuales), `${id}-hora-${dia}`, seleccion.porDia[dia] ?? '', dia)}
          </fieldset>
        ))
      ) : (
        <fieldset className="min-w-0">
          <legend className="text-etiqueta font-semibold text-noche">
            {veces === 1 ? 'Hora' : 'Hora (la misma para todos los días)'}
          </legend>
          {radios(horasParaDias(horas, plan, seleccion.dias, actuales), `${id}-hora`, seleccion.hora)}
        </fieldset>
      )}
      {errores}
    </div>
  );
}
