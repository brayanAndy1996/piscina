import {
  claveDeSesion,
  horaDeLosMinutos,
  type MarcaDeSesion,
  minutosDeLaHora,
  type ParticularDelDia,
  type SesionDeEntrenador,
} from './tipos';

/**
 * Los bloques de un entrenador en un día y sus sesiones seguidas (spec 035a, criterios 8 y 9; P-2). Dominio puro: la única cuenta de «seguida», para el marcado, la tarea, el día y lo que se lee después.
 *
 * Un bloque son los tramos que van uno tras otro sin hueco: las sesiones del entrenador (de las que es titular y las que cubre como reemplazo; una cerrada no es un tramo) y sus clases particulares no canceladas.
 * Una sesión de la que es titular, sin asistencia válida, es **seguida** si el tramo anterior del bloque tiene la marca de él (con asistencia válida o también seguida) y a él no se le anuló la de esa sesión. Una
 * particular deja pasar la marca de antes, pero no la inicia. Tampoco es seguida la que pasó a ser suya cuando ya había empezado (`cambiadaYaEmpezada`, criterio 18, a), ni la que empezó con él desactivado o antes de
 * reactivarlo (`titularAusente`, 18, f y g).
 */
export interface SesionEnBloque {
  readonly sesion: SesionDeEntrenador;
  readonly seguida: boolean;
  /** La asistencia que hace presente al entrenador en esta sesión: la suya o, en una seguida, la de la que sigue; `null` si no la cubre ninguna marca. */
  readonly origen: MarcaDeSesion | null;
  /** La hora de la primera **clase** del bloque (`HH:MM`): una particular al principio no la adelanta. */
  readonly inicioDelBloque: string;
}

interface Tramo {
  readonly inicio: number;
  readonly fin: number;
  readonly sesion: SesionDeEntrenador | null;
}

/** Los tramos del entrenador agrupados en bloques, por hora. */
function bloquesDe(
  entrenadorId: string,
  sesiones: readonly SesionDeEntrenador[],
  particulares: readonly ParticularDelDia[],
): Tramo[][] {
  const tramos: Tramo[] = [];
  for (const sesion of sesiones) {
    if (sesion.cerrada || (sesion.titularId !== entrenadorId && sesion.marca?.entrenadorId !== entrenadorId)) continue;
    tramos.push({ inicio: minutosDeLaHora(sesion.horaInicio), fin: minutosDeLaHora(sesion.horaFin), sesion });
  }
  for (const particular of particulares) {
    if (particular.entrenadorId !== entrenadorId) continue;
    const inicio = minutosDeLaHora(particular.horaInicio);
    tramos.push({ inicio, fin: inicio + particular.duracionMinutos, sesion: null });
  }
  tramos.sort((a, b) => a.inicio - b.inicio || Number(a.sesion === null) - Number(b.sesion === null));

  const bloques: Tramo[][] = [];
  let finDelBloque = -1;
  for (const tramo of tramos) {
    const actual = bloques.at(-1);
    if (actual && tramo.inicio <= finDelBloque) actual.push(tramo);
    else bloques.push([tramo]);
    finDelBloque = actual && tramo.inicio <= finDelBloque ? Math.max(finDelBloque, tramo.fin) : tramo.fin;
  }
  return bloques;
}

/**
 * Las sesiones de `entrenadorId` en **una** fecha (las `sesiones` y `particulares` que se pasan son de ese día; las particulares, sin las canceladas ni las cerradas), por llave de sesión.
 */
export function analizarBloques(
  entrenadorId: string,
  sesiones: readonly SesionDeEntrenador[],
  particulares: readonly ParticularDelDia[],
): Map<string, SesionEnBloque> {
  const resultado = new Map<string, SesionEnBloque>();
  for (const bloque of bloquesDe(entrenadorId, sesiones, particulares)) {
    const primeraClase = bloque.find((tramo) => tramo.sesion !== null);
    const presentes: { inicio: number; fin: number; origen: MarcaDeSesion }[] = [];
    for (const tramo of bloque) {
      const anterior = presentes.find((previo) => previo.inicio < tramo.inicio && previo.fin >= tramo.inicio);
      const sesion = tramo.sesion;
      let origen: MarcaDeSesion | null = null;
      let seguida = false;
      if (sesion === null) {
        origen = anterior?.origen ?? null;
      } else if (sesion.marca !== null) {
        origen = sesion.marca.entrenadorId === entrenadorId ? sesion.marca : null;
      } else if (
        sesion.titularId === entrenadorId &&
        !sesion.cambiadaYaEmpezada &&
        !sesion.titularAusente &&
        !sesion.anuladaPara.includes(entrenadorId) &&
        anterior
      ) {
        origen = anterior.origen;
        seguida = true;
      }
      if (origen !== null) presentes.push({ inicio: tramo.inicio, fin: tramo.fin, origen });
      if (sesion !== null && primeraClase) {
        resultado.set(claveDeSesion(sesion.claseId, sesion.fecha), {
          sesion,
          seguida,
          origen,
          inicioDelBloque: horaDeLosMinutos(primeraClase.inicio),
        });
      }
    }
  }
  return resultado;
}

/**
 * Hasta qué hora vale la marca de la sesión `claseId`: el fin de la última sesión del bloque que la sigue (o el suyo). Informativo: lo que vale se resuelve al terminar cada clase.
 */
export function continuaHasta(
  claseId: string,
  fecha: string,
  analisis: ReadonlyMap<string, SesionEnBloque>,
): string | null {
  const propia = analisis.get(claveDeSesion(claseId, fecha));
  const marca = propia?.sesion.marca;
  if (!propia || !marca) return null;
  const cubiertas = new Set([marca.id]);
  let fin = propia.sesion.horaFin;
  const posteriores = [...analisis.values()]
    .filter(({ sesion }) => sesion.horaInicio > propia.sesion.horaInicio)
    .sort((a, b) => a.sesion.horaInicio.localeCompare(b.sesion.horaInicio));
  for (const { sesion, seguida, origen } of posteriores) {
    const guardada = sesion.marca?.continuaDe ?? null;
    const cubre =
      (seguida && origen !== null && cubiertas.has(origen.id)) || (guardada !== null && cubiertas.has(guardada));
    if (!cubre) continue;
    if (sesion.marca) cubiertas.add(sesion.marca.id);
    if (sesion.horaFin > fin) fin = sesion.horaFin;
  }
  return fin;
}
