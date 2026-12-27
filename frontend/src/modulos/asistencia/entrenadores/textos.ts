import {
  type ClaseDeAsistenciaEntrenador,
  type EntrenadorDeAsistencia,
  type EstadoSesionEntrenador,
  type MetodoAsistencia,
  NOMBRE_NIVEL,
} from '@aquagestion/contratos';
import { esErrorDeApi } from '../../../api/cliente';
import type { Insignia } from '../../../componentes/ui';
import { mensajeGeneral } from '../../../lib/errores';
import type { ComponentProps } from 'react';

export const nombreDeEntrenador = ({ nombres, apellidos }: EntrenadorDeAsistencia) => `${nombres} ${apellidos}`;

export const claseEnTexto = ({ horaInicio, horaFin, nivel }: ClaseDeAsistenciaEntrenador) =>
  `${horaInicio} a ${horaFin} · ${NOMBRE_NIVEL[nivel]}`;

export const METODO_EN_TEXTO: Readonly<Record<MetodoAsistencia, string>> = { QR: 'con su QR', MANUAL: 'a mano' };

export const ESTADO_DE_SESION: Readonly<
  Record<EstadoSesionEntrenador, { texto: string; color: ComponentProps<typeof Insignia>['color']; nota?: string }>
> = {
  PROGRAMADA: { texto: 'Programada', color: 'gris' },
  SIN_MARCAR: { texto: 'Sin marcar', color: 'ambar' },
  REGISTRADA: { texto: 'Registrada', color: 'verde' },
  SEGUIDA: { texto: 'Ya marcó antes', color: 'azul', nota: 'Vale la llegada que marcó en su clase anterior.' },
  REEMPLAZADA: { texto: 'Con reemplazo', color: 'azul' },
  FALTA: { texto: 'Falta', color: 'rojo' },
  SIN_ALUMNOS: {
    texto: 'Sin alumnos',
    color: 'gris',
    nota: 'Ese día no le toca ningún alumno: no habrá falta.',
  },
  CERRADA: { texto: 'Cerrada', color: 'gris', nota: 'La piscina está cerrada a esa hora.' },
};

export const MENSAJE_QR_DE_ENTRENADOR_NO_RECONOCIDO = 'El QR no corresponde a ningún entrenador de esta academia.';

/** El error de una lectura, un registro, una anulación o un cambio de QR que no es un rechazo de negocio con `detalles`. */
export function mensajeDeEntrenador(error: unknown): string {
  if (esErrorDeApi(error, 404, 'QR_NO_RECONOCIDO')) return MENSAJE_QR_DE_ENTRENADOR_NO_RECONOCIDO;
  if (esErrorDeApi(error, 404)) return 'No encontramos al entrenador, la clase o la asistencia. Actualiza la lista.';
  if (esErrorDeApi(error, 403, 'SIN_PERMISO')) return 'No tienes permiso para registrar asistencias.';
  return mensajeGeneral(error);
}
