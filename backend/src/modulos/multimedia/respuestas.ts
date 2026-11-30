import { type Multimedia, multimediaSchema } from '@aquagestion/contratos';

/** Una fila de `multimedia` con lo que las respuestas necesitan: nada de claves del almacén ni del estado (criterios 6 y 20). */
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

/** `AAAA-MM` de un año y un mes de calendario. */
export function textoDelMes(anio: number, mes: number): string {
  return `${anio}-${String(mes).padStart(2, '0')}`;
}

/** La foto como la ve la sesión (`multimediaSchema`, estricto: una clave de más falla en lugar de filtrarse). */
export function aMultimedia(fila: FilaPublicaDeMultimedia): Multimedia {
  return multimediaSchema.parse({
    id: fila.id,
    mes: textoDelMes(fila.anio, fila.mes),
    tipo: 'FOTO',
    ancho: fila.ancho,
    alto: fila.alto,
    subidaEn: fila.creadoEn.toISOString(),
    subidoPor: { nombres: fila.autorNombres, apellidos: fila.autorApellidos },
  });
}
