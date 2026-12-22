import { NOMBRE_DIA, NOMBRE_NIVEL, type DiaSemana, type NivelNatacion } from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../../infraestructura/prisma';
import { leerEtiquetasDeFiltros } from '../etiquetas';

/**
 * Los nombres de los filtros de un reporte de asistencia, para decirlos en palabras en los archivos («Clase: Lunes 18:00 a 19:00 (Básico)», «Entrenador: Mario Castro») y para
 * no devolver en la respuesta un filtro que no existe en la academia (o, con `SUS_CLASES`, que no es de las clases del entrenador): se leen en la misma transacción. Cada campo
 * es `undefined` si el filtro no se pidió, el nombre si existe y `null` si se pidió pero no existe: un `claseId` de otra academia da el reporte vacío igual que uno inventado y
 * nada de la otra academia vuelve en la respuesta (criterio 5).
 */
export interface EtiquetasDeAsistencia {
  readonly clase?: string | null;
  readonly entrenador?: string | null;
  readonly plan?: string | null;
}

export async function leerEtiquetasDeAsistencia(
  tx: TransaccionAcademia,
  filtros: {
    readonly claseId?: string | undefined;
    readonly entrenadorId?: string | undefined;
    readonly planId?: string | undefined;
  },
  /** Con `SUS_CLASES`: solo las clases activas de este entrenador existen para quien lee. */
  soloDelEntrenador?: string,
): Promise<EtiquetasDeAsistencia> {
  const { entrenador, plan } = await leerEtiquetasDeFiltros(tx, {
    entrenadorId: filtros.entrenadorId,
    planId: filtros.planId,
  });
  let clase: string | null | undefined;
  if (filtros.claseId !== undefined) {
    const soloDe = soloDelEntrenador?.toLowerCase() ?? null;
    const [fila] = await tx.cliente.$queryRaw<
      { dia_semana: number; hora_inicio: string; hora_fin: string; nivel: NivelNatacion }[]
    >`
      SELECT dia_semana::int AS dia_semana, to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_fin, 'HH24:MI') AS hora_fin, nivel::text AS nivel
        FROM clases
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${filtros.claseId}::uuid
         AND (${soloDe}::uuid IS NULL OR (entrenador_id = ${soloDe}::uuid AND activo))`;
    clase =
      fila === undefined
        ? null
        : `${NOMBRE_DIA[fila.dia_semana as DiaSemana]} ${fila.hora_inicio} a ${fila.hora_fin} (${NOMBRE_NIVEL[fila.nivel]})`;
  }
  return { clase, entrenador, plan };
}

/**
 * Los filtros que lleva la respuesta (criterio 15 de la 033, criterio 5): solo los que existen en la academia (y, con `SUS_CLASES`, en las clases del entrenador); `null` si no
 * queda ninguno. El nivel, la hora y el estado siempre «existen».
 */
export function filtrosDeAsistenciaParaLaRespuesta<T extends object>(
  filtros: T & { readonly claseId?: string; readonly entrenadorId?: string; readonly planId?: string },
  etiquetas: EtiquetasDeAsistencia,
): Partial<T> | null {
  const salida: Record<string, unknown> = { ...filtros };
  if (etiquetas.clase === null) delete salida['claseId'];
  if (etiquetas.entrenador === null) delete salida['entrenadorId'];
  if (etiquetas.plan === null) delete salida['planId'];
  return Object.keys(salida).length === 0 ? null : (salida as Partial<T>);
}
