import type { EstadoSesionEntrenador } from '@aquagestion/contratos';
import { ventanaDeLaClase } from '../../asistencia/dominio/ventana';
import type { SesionDeEntrenador } from './tipos';

/**
 * El estado de una sesión en el día (spec 035a, criterio 21). `FALTA` sale solo de la falta registrada, para que cuadre con lo que dicen los reportes: una clase terminada sin falta todavía se ve `SIN_MARCAR`.
 */
export function estadoDeSesion(
  sesion: SesionDeEntrenador,
  opciones: { seguida: boolean; conAlumnos: boolean; ahora: Date },
): EstadoSesionEntrenador {
  if (sesion.cerrada) return 'CERRADA';
  if (sesion.marca) return sesion.marca.tipo === 'TITULAR' ? 'REGISTRADA' : 'REEMPLAZADA';
  // La falta registrada manda mientras no haya una asistencia guardada que la cubra.
  if (sesion.conFalta) return 'FALTA';
  if (opciones.seguida) return 'SEGUIDA';
  if (!opciones.conAlumnos) return 'SIN_ALUMNOS';
  const { inicio } = ventanaDeLaClase(sesion.fecha, sesion.horaInicio, sesion.horaFin);
  return opciones.ahora < inicio ? 'PROGRAMADA' : 'SIN_MARCAR';
}
