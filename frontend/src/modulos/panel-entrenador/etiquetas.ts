import type { AsistenciaDeHoy, EstadoAsistenciaDeHoy } from '@aquagestion/contratos';
import { esErrorDeApi } from '../../api/cliente';
import { mensajeGeneral } from '../../lib/errores';

/** Los textos del panel del entrenador (spec 012, criterios 23 a 25, y 041a, criterio 32). Todo en español y sin códigos. */

export const TEXTO_SOLO_LECTURA = 'Para corregir un dato del alumno, avisa a recepción.';
export const TEXTO_SIN_CLASES_HOY = 'Hoy no tienes clases';
export const TEXTO_SIN_CLASES_ASIGNADAS = 'Todavía no tienes clases asignadas';
export const TEXTO_SIN_ALUMNOS = 'Esta clase no tiene alumnos este mes.';
export const TEXTO_SIN_CLASES_PARTICULARES = 'No tienes clases particulares programadas.';
export const TEXTO_NO_ES_SU_ALUMNO = 'No encontramos a este alumno.';

/** El estado de navegación que dice que a la ficha se llegó desde «Alumnos», para volver allí. */
export const DESDE_MIS_ALUMNOS = { desdeMisAlumnos: true } as const;

export const TEXTO_EMERGENCIA = 'En una emergencia, avisa a recepción: allí están los teléfonos.';
export const TEXTO_SIN_RESULTADOS = 'No encontramos alumnos con ese nombre.';
export const TEXTO_HAY_MAS_ALUMNOS = 'Hay más resultados: escribe el nombre completo';
export const TEXTO_SIN_PROPUESTAS = 'No tienes propuestas pendientes ni rechazadas en los últimos 30 días.';

/** «1 alumno», «2 alumnos», «0 alumnos». */
export function textoDeAlumnos(cantidad: number): string {
  return `${cantidad} ${cantidad === 1 ? 'alumno' : 'alumnos'}`;
}

export function mensajeDelHorario(error: unknown): string {
  return mensajeGeneral(error);
}

export function mensajeDeLaFicha(error: unknown): string {
  if (esErrorDeApi(error, 404)) return TEXTO_NO_ES_SU_ALUMNO;
  return mensajeGeneral(error);
}

export const TEXTO_ASISTENCIA_DE_HOY_NO_CARGO = 'No pudimos cargar la asistencia de hoy.';

/** Lo que dice cada estado de la asistencia de hoy (025b, criterio 38); la hora de llegada va después de «Puntual» y «Tarde». */
export const ETIQUETA_ASISTENCIA_DE_HOY: Readonly<Record<EstadoAsistenciaDeHoy, string>> = {
  PUNTUAL: 'Puntual',
  TARDE: 'Tarde',
  FALTA: 'Falta',
  SIN_REGISTRO: 'Sin registro',
};

/** El color de la insignia de cada estado; el texto lleva el significado y el color solo lo refuerza. */
export const COLOR_ASISTENCIA_DE_HOY = {
  PUNTUAL: 'verde',
  TARDE: 'ambar',
  FALTA: 'rojo',
  SIN_REGISTRO: 'gris',
} as const satisfies Readonly<Record<EstadoAsistenciaDeHoy, 'verde' | 'ambar' | 'rojo' | 'gris'>>;

/** La asistencia de hoy de un alumno de una clase tal como se dibuja: «Puntual · 18:04», «Tarde · 18:15», «Falta» o «Sin registro». */
export function textoDeLaAsistenciaDeHoy(estado: EstadoAsistenciaDeHoy, horaLlegada: string | null): string {
  const etiqueta = ETIQUETA_ASISTENCIA_DE_HOY[estado];
  return horaLlegada && (estado === 'PUNTUAL' || estado === 'TARDE') ? `${etiqueta} · ${horaLlegada}` : etiqueta;
}

/** La asistencia de hoy de los alumnos de una clase: `alumnoId → { estado, horaLlegada }`. */
export type AsistenciaDeLaClase = ReadonlyMap<string, { estado: EstadoAsistenciaDeHoy; horaLlegada: string | null }>;

/** La asistencia de hoy de cada clase: `claseId → AsistenciaDeLaClase`. */
export type AsistenciaPorClase = ReadonlyMap<string, AsistenciaDeLaClase>;

/** Ordena la respuesta de la API en mapas para buscar a cada alumno de la lista por su id. */
export function asistenciaPorClase(asistencia: AsistenciaDeHoy): AsistenciaPorClase {
  return new Map(
    asistencia.clases.map((clase) => [
      clase.claseId,
      new Map(
        clase.alumnos.map((alumno) => [alumno.alumnoId, { estado: alumno.estado, horaLlegada: alumno.horaLlegada }]),
      ),
    ]),
  );
}
