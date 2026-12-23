import type { ComentarioDelEntrenador } from '@aquagestion/contratos';
import type { ComentarioLeido } from './lectura';

/** El nombre del entrenador que escribió el comentario. */
export function entrenadorDelComentario(fila: ComentarioLeido): { nombres: string; apellidos: string } {
  return { nombres: fila.entrenadorNombres, apellidos: fila.entrenadorApellidos };
}

/**
 * El comentario como lo ve un entrenador (criterio 27): los motivos solo en los suyos; nunca quién resolvió.
 */
export function aComentarioDelEntrenador(fila: ComentarioLeido, entrenadorId: string): ComentarioDelEntrenador {
  const esMio = fila.entrenadorId.toLowerCase() === entrenadorId.toLowerCase();
  return {
    id: fila.id,
    texto: fila.texto,
    estado: fila.estado,
    motivoRechazo: esMio ? fila.motivoRechazo : null,
    motivoAnulacion: esMio ? fila.motivoAnulacion : null,
    escritoEn: fila.creadoEn.toISOString(),
    entrenador: entrenadorDelComentario(fila),
    esMio,
  };
}
