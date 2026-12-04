import { ventanaDeLaClase } from '../../asistencia/dominio/ventana';
import { type FranjaDeCierre, intervaloDelCierre, seCruzan } from './franja';

/**
 * Qué clases afecta un cierre (spec 017a, «Definiciones»; RN-33). Funciones puras sobre las horas de Lima.
 */

/**
 * ¿La ocurrencia de la clase el día `fecha` (de `horaInicio` a `horaFin`) está cerrada? Sí si su ventana `[inicio, fin)` se cruza con el intervalo de alguno de los `cierres` (que ya son
 * los vigentes de esa academia y fecha). Un cierre que empieza cuando termina la clase, o termina cuando empieza, no la cierra.
 */
export function ocurrenciaCerrada(
  fecha: string,
  horaInicio: string,
  horaFin: string,
  cierres: readonly FranjaDeCierre[],
): boolean {
  const ocurrencia = ventanaDeLaClase(fecha, horaInicio, horaFin);
  return cierres.some((cierre) => cierre.fecha === fecha && seCruzan(ocurrencia, intervaloDelCierre(cierre)));
}
