import {
  type EstadoDeFoto,
  type Multimedia,
  type MultimediaDelPersonal,
  multimediaDelPersonalSchema,
  multimediaSchema,
} from '@aquagestion/contratos';

/** Una fila de `multimedia` con lo que las respuestas necesitan: nada de claves del almacén (criterios 6 y 20). */
export interface FilaPublicaDeMultimedia {
  readonly id: string;
  readonly anio: number;
  readonly mes: number;
  readonly ancho: number;
  readonly alto: number;
  readonly creadoEn: Date;
  readonly autorNombres: string;
  readonly autorApellidos: string;
}

/** Los estados que salen en la lista del personal y del entrenador (041b, criterio 46). */
export type EstadoEnLaLista = EstadoDeFoto;

/** Una fila de la lista del personal y del entrenador: además, su estado y el motivo si se rechazó. */
export interface FilaDeMultimediaDelPersonal extends FilaPublicaDeMultimedia {
  readonly estado: EstadoEnLaLista;
  readonly motivoRechazo: string | null;
}

/** `AAAA-MM` de un año y un mes de calendario. */
export function textoDelMes(anio: number, mes: number): string {
  return `${anio}-${String(mes).padStart(2, '0')}`;
}

function camposPublicos(fila: FilaPublicaDeMultimedia) {
  return {
    id: fila.id,
    mes: textoDelMes(fila.anio, fila.mes),
    tipo: 'FOTO' as const,
    ancho: fila.ancho,
    alto: fila.alto,
    subidaEn: fila.creadoEn.toISOString(),
    subidoPor: { nombres: fila.autorNombres, apellidos: fila.autorApellidos },
  };
}

/** La foto como la ve la sesión (`multimediaSchema`, estricto: una clave de más falla en lugar de filtrarse). */
export function aMultimedia(fila: FilaPublicaDeMultimedia): Multimedia {
  return multimediaSchema.parse(camposPublicos(fila));
}

/** La foto en la lista del personal y del entrenador, con su estado (nunca en la galería del alumno). */
export function aMultimediaDelPersonal(fila: FilaDeMultimediaDelPersonal): MultimediaDelPersonal {
  return multimediaDelPersonalSchema.parse({
    ...camposPublicos(fila),
    estado: fila.estado,
    motivoRechazo: fila.motivoRechazo,
  });
}
