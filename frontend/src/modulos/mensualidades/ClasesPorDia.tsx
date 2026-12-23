import { type ClaseDeLaOferta, NOMBRE_DIA } from '@aquagestion/contratos';
import { Insignia } from '../../componentes/ui';
import { conClase, textoDeCupos } from './campos';

interface Propiedades {
  /** Las clases que se pueden elegir, con su cupo (las de la lectura de la API). */
  clasesDelPlan: readonly ClaseDeLaOferta[];
  /** Las clases elegidas ahora. */
  claseIds: readonly string[];
  /** Las clases que la matrícula ya tiene: una clase llena de esas se puede seguir eligiendo y se marca «Su horario». */
  actuales: ReadonlySet<string>;
  /** Las clases que la API dijo que se llenaron al enviar: se marcan «Sin cupo». */
  sinCupo: readonly string[];
  /** Cuántas clases hay que elegir (las veces por semana del plan, una por día). */
  vecesPorSemana: number;
  alElegir: (claseId: string) => void;
}

/**
 * Las clases de un plan agrupadas por día, con una casilla por clase y su cupo (HU-03, RN-08; criterio 36 de 010). Lo usan «Cambiar horario» (010c) y «Cambiar nivel»
 * (lote 029, criterio 2.10). Solo muestra: los cupos y qué clases sirven los decide la API; aquí se bloquea lo que ya no cabe en la elección (una por día, el máximo del plan).
 * Las filas sin clase (038a) no se pueden elegir: las muestra aparte `HorariosSinEntrenador`.
 */
export function ClasesPorDia({ clasesDelPlan, claseIds, actuales, sinCupo, vecesPorSemana, alElegir }: Propiedades) {
  const elegibles = conClase(clasesDelPlan);
  const dias = [...new Set(elegibles.map((clase) => clase.diaSemana))];
  return (
    <>
      {dias.map((dia) => {
        const delDia = elegibles.filter((clase) => clase.diaSemana === dia);
        const diaConElegida = delDia.some((otra) => claseIds.includes(otra.id));
        const completo = claseIds.length >= vecesPorSemana && !diaConElegida;
        return (
          <div
            key={dia}
            role="group"
            aria-label={NOMBRE_DIA[dia]}
            className="rounded-control border border-borde-suave bg-superficie p-3"
          >
            <p className="text-sm font-semibold text-noche">{NOMBRE_DIA[dia]}</p>
            <div className="mt-1 grid gap-x-4 sm:grid-cols-2">
              {delDia.map((clase) => {
                const marcada = claseIds.includes(clase.id);
                const llena = clase.cuposRestantes === 0;
                const esActual = actuales.has(clase.id);
                const marcadaSinCupo = sinCupo.includes(clase.id);
                const bloqueada = ((llena && !esActual) || completo) && !marcada;
                return (
                  <label
                    key={clase.id}
                    className={`flex min-h-11 items-center gap-3 text-base ${bloqueada ? 'cursor-not-allowed text-pizarra' : 'cursor-pointer text-noche'}`}
                  >
                    <input
                      type="checkbox"
                      checked={marcada}
                      disabled={bloqueada}
                      onChange={() => alElegir(clase.id)}
                      className="size-5 shrink-0 accent-aqua-profundo"
                    />
                    <span className="tabular-nums">
                      {clase.horaInicio} a {clase.horaFin}
                      <span className="flex flex-wrap items-center gap-2 text-sm text-pizarra">
                        {llena ? 'Llena' : textoDeCupos(clase.cuposRestantes)}
                        {esActual ? <Insignia color="azul">Su horario</Insignia> : null}
                        {marcadaSinCupo ? <Insignia color="rojo">Sin cupo</Insignia> : null}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        );
      })}
    </>
  );
}
