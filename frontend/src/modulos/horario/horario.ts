import { BLOQUES, type Bloque, type DiaSemana, type DiaYHora, horaFinDe, NOMBRE_DIA } from '@aquagestion/contratos';

/**
 * La elección de días y hora (038b, criterios 27, 28 y 42; D-43 puntos 8 y 9): la usan el paso del plan de la inscripción, «Renovar», «Cambiar horario» y
 * «Cambiar nivel». Aquí solo hay presentación: qué horas se pueden marcar con lo que dijo la API. El cupo, los días y las franjas del plan los decide el
 * servidor, con las horas bloqueadas.
 */

/** Lo elegido: primero los días y después una sola hora para todos o, en recepción, una por día. */
export interface SeleccionDeHorario {
  dias: DiaSemana[];
  /** La hora de todos los días (`HH:MM`), o `''` sin elegir. */
  hora: string;
  /** «Horas distintas por día» (solo recepción). */
  distintas: boolean;
  /** La hora de cada día (la clave es el día) cuando `distintas`. */
  porDia: Record<string, string>;
}

export const SIN_SELECCION: SeleccionDeHorario = { dias: [], hora: '', distintas: false, porDia: {} };

/** Lo que del plan importa para elegir. */
export interface PlanParaElegir {
  vecesPorSemana: number;
  diasPermitidos: readonly DiaSemana[];
  franjasPermitidas: readonly Bloque[];
}

/** Un día y una hora abiertos, con los lugares que quedan según la API. */
export interface HoraDisponible {
  diaSemana: DiaSemana;
  horaInicio: Bloque;
  cuposRestantes: number;
  conPrioridad?: boolean;
  /** Con una racha de varios meses (039, criterio 37): en cuáles no queda lugar. */
  mesesSinCupo?: readonly string[];
}

export interface OpcionDeHora {
  horaInicio: Bloque;
  horaFin: string;
  /** El menor cupo de los días pedidos; `null` si todos son del horario actual y no piden lugar. */
  cuposRestantes: number | null;
  /** Algún día pedido no tiene lugar (o la hora está cerrada ese día). */
  llena: boolean;
  /** Los meses sin lugar en alguno de los días pedidos, en orden. */
  mesesSinCupo: string[];
  /** Es su horario, o tiene el lugar apartado, en todos los días pedidos. */
  suya: boolean;
}

export function claveDeHorario({ diaSemana, horaInicio }: { diaSemana: number; horaInicio: string }): string {
  return `${diaSemana}-${horaInicio}`;
}

function ordenarDias(dias: readonly DiaSemana[]): DiaSemana[] {
  return [...dias].sort((a, b) => a - b);
}

/** La elección con la que empieza un plan: si permite exactamente tantos días como veces por semana, ya van marcados. */
export function seleccionNueva(plan: Pick<PlanParaElegir, 'vecesPorSemana' | 'diasPermitidos'>): SeleccionDeHorario {
  const dias = plan.diasPermitidos.length === plan.vecesPorSemana ? ordenarDias(plan.diasPermitidos) : [];
  return { ...SIN_SELECCION, dias, porDia: {} };
}

/**
 * Las horas del plan que se muestran para `dias`: las abiertas algún día del plan, más las de `actuales` (lo que ya es su horario y no vuelve a pedir
 * lugar, aunque la hora esté cerrada o pasada de cupo). Una hora está llena si le falta lugar en cualquiera de los días pedidos.
 */
export function horasParaDias(
  disponibles: readonly HoraDisponible[],
  plan: Pick<PlanParaElegir, 'diasPermitidos' | 'franjasPermitidas'>,
  dias: readonly DiaSemana[],
  actuales: readonly DiaYHora[] = [],
): OpcionDeHora[] {
  const porClave = new Map(disponibles.map((hora) => [claveDeHorario(hora), hora]));
  const propias = new Set(actuales.map(claveDeHorario));
  return BLOQUES.filter(
    (hora) =>
      plan.franjasPermitidas.includes(hora) &&
      plan.diasPermitidos.some((dia) => {
        const clave = claveDeHorario({ diaSemana: dia, horaInicio: hora });
        return porClave.has(clave) || propias.has(clave);
      }),
  ).map((hora) => {
    const delDia = dias.map((dia) => {
      const clave = claveDeHorario({ diaSemana: dia, horaInicio: hora });
      const oferta = porClave.get(clave);
      return {
        actual: propias.has(clave),
        cupos: oferta?.cuposRestantes ?? 0,
        sinCupo: oferta?.mesesSinCupo ?? [],
        suya: propias.has(clave) || oferta?.conPrioridad === true,
      };
    });
    const piden = delDia.filter((dia) => !dia.actual).map((dia) => dia.cupos);
    const menor = piden.length > 0 ? Math.min(...piden) : null;
    return {
      horaInicio: hora,
      horaFin: horaFinDe(hora),
      cuposRestantes: menor,
      llena: menor === 0,
      mesesSinCupo: [...new Set(delDia.filter((dia) => !dia.actual).flatMap((dia) => dia.sinCupo))].sort(),
      suya: delDia.length > 0 && delDia.every((dia) => dia.suya),
    };
  });
}

/**
 * Con los días completos y una sola hora abierta en todo el plan, esa hora ya va marcada (como los días, cuando el plan permite justo los que pide):
 * no hay nada que elegir. No marca una hora llena ni toca la elección de horas distintas.
 */
export function conUnicaHora(
  seleccion: SeleccionDeHorario,
  plan: PlanParaElegir,
  disponibles: readonly HoraDisponible[],
  actuales: readonly DiaYHora[] = [],
): SeleccionDeHorario {
  if (seleccion.distintas || seleccion.hora !== '' || seleccion.dias.length !== plan.vecesPorSemana) return seleccion;
  const opciones = horasParaDias(disponibles, plan, seleccion.dias, actuales);
  const unica = opciones.length === 1 ? opciones[0] : undefined;
  return unica && !unica.llena ? { ...seleccion, hora: unica.horaInicio } : seleccion;
}

/** Los días y horas elegidos, en orden de día, tal como viajan a la API (`horario`). Un día sin hora no sale. */
export function horarioDe(seleccion: SeleccionDeHorario, permiteDistintas = true): DiaYHora[] {
  const distintas = permiteDistintas && seleccion.distintas;
  return ordenarDias(seleccion.dias).flatMap((diaSemana) => {
    const hora = distintas ? (seleccion.porDia[diaSemana] ?? '') : seleccion.hora;
    const bloque = BLOQUES.find((candidato) => candidato === hora);
    return bloque ? [{ diaSemana, horaInicio: bloque }] : [];
  });
}

/** El `horario` completo (tantos días como veces por semana, cada uno con su hora) o `null`. */
export function horarioCompleto(
  seleccion: SeleccionDeHorario,
  vecesPorSemana: number,
  permiteDistintas = true,
): DiaYHora[] | null {
  const horario = horarioDe(seleccion, permiteDistintas);
  return seleccion.dias.length === vecesPorSemana && horario.length === vecesPorSemana ? horario : null;
}

/** Marca o desmarca un día. Con todos los que pide el plan ya marcados, otro no se agrega. */
export function alternarDia(seleccion: SeleccionDeHorario, dia: DiaSemana, vecesPorSemana: number): SeleccionDeHorario {
  if (seleccion.dias.includes(dia)) return { ...seleccion, dias: seleccion.dias.filter((otro) => otro !== dia) };
  if (seleccion.dias.length >= vecesPorSemana) return seleccion;
  return { ...seleccion, dias: ordenarDias([...seleccion.dias, dia]) };
}

/** Cambia entre una sola hora y una por día, conservando lo que se pueda. */
export function cambiarModo(seleccion: SeleccionDeHorario, distintas: boolean): SeleccionDeHorario {
  if (distintas) {
    const porDia = Object.fromEntries(seleccion.dias.map((dia) => [String(dia), seleccion.hora]));
    return { ...seleccion, distintas: true, porDia };
  }
  const horas = [...new Set(seleccion.dias.map((dia) => seleccion.porDia[dia] ?? ''))];
  return { ...seleccion, distintas: false, porDia: {}, hora: horas.length === 1 ? (horas[0] ?? '') : '' };
}

/**
 * Quita de la elección lo que ya no se puede tener: los días que el plan no permite y las horas sin lugar (criterio 42: «Cambiar un día conserva la
 * hora si sigue libre; si no, la quita y lo dice»). `quitadas` son los días y horas que la perdieron. Si nada cambia, devuelve la misma elección.
 */
export function sinHorasLlenas(
  seleccion: SeleccionDeHorario,
  plan: PlanParaElegir,
  disponibles: readonly HoraDisponible[],
  actuales: readonly DiaYHora[] = [],
): { seleccion: SeleccionDeHorario; quitadas: DiaYHora[] } {
  const dias = seleccion.dias.filter((dia) => plan.diasPermitidos.includes(dia));
  const libre = new Set([
    ...disponibles.filter((hora) => hora.cuposRestantes > 0).map(claveDeHorario),
    ...actuales.map(claveDeHorario),
  ]);
  const quitadas = horarioDe({ ...seleccion, dias }).filter(
    (fila) => !plan.franjasPermitidas.includes(fila.horaInicio) || !libre.has(claveDeHorario(fila)),
  );
  if (quitadas.length === 0 && dias.length === seleccion.dias.length) return { seleccion, quitadas };
  return { seleccion: { ...quitarHoras({ ...seleccion, dias }, quitadas) }, quitadas };
}

/** La elección sin las horas de esos días (por ejemplo, las que la API dijo que se llenaron). */
export function quitarHoras(seleccion: SeleccionDeHorario, filas: readonly DiaYHora[]): SeleccionDeHorario {
  if (filas.length === 0) return seleccion;
  if (!seleccion.distintas) {
    const perdida = filas.some((fila) => fila.horaInicio === seleccion.hora);
    return perdida ? { ...seleccion, hora: '' } : seleccion;
  }
  const claves = new Set(filas.map(claveDeHorario));
  const porDia = Object.fromEntries(
    Object.entries(seleccion.porDia).filter(([dia, hora]) => !claves.has(`${dia}-${hora}`)),
  );
  return { ...seleccion, porDia };
}

/**
 * La elección que parte de un horario guardado (el actual del alumno). Solo entran los días y horas que el plan permite; si son más de los que pide el
 * plan, se empieza de nuevo. Con horas distintas entre días, queda en «Horas distintas por día».
 */
export function seleccionDeHorario(filas: readonly DiaYHora[], plan: PlanParaElegir): SeleccionDeHorario {
  const validas = filas.filter(
    (fila) => plan.diasPermitidos.includes(fila.diaSemana) && plan.franjasPermitidas.includes(fila.horaInicio),
  );
  const inicial = seleccionNueva(plan);
  if (validas.length === 0 || validas.length > plan.vecesPorSemana) return inicial;
  const dias = inicial.dias.length > 0 ? inicial.dias : ordenarDias(validas.map((fila) => fila.diaSemana));
  const horas = [...new Set(validas.map((fila) => fila.horaInicio))];
  if (horas.length === 1) return { dias, hora: horas[0] ?? '', distintas: false, porDia: {} };
  const porDia = Object.fromEntries(validas.map((fila) => [String(fila.diaSemana), fila.horaInicio]));
  return { dias, hora: '', distintas: true, porDia };
}

/** ¿Las dos listas tienen los mismos días y horas? */
export function mismoHorario(
  a: readonly { diaSemana: number; horaInicio: string }[],
  b: readonly { diaSemana: number; horaInicio: string }[],
): boolean {
  const claves = new Set(a.map(claveDeHorario));
  return a.length === b.length && b.every((fila) => claves.has(claveDeHorario(fila)));
}

/** «Lunes 18:00 a 19:00». */
export function textoDeDiaYHora({ diaSemana, horaInicio }: DiaYHora): string {
  return `${NOMBRE_DIA[diaSemana]} ${horaInicio} a ${horaFinDe(horaInicio)}`;
}

export function textoDeCupos(cupos: number): string {
  return cupos === 1 ? '1 cupo' : `${cupos} cupos`;
}
