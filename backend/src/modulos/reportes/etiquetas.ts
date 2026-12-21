import type { TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * Los nombres de los filtros de un reporte, para decirlos en palabras en los archivos («Persona: Lucia Benites», «Plan: Intermedio»): se leen en la misma transacción de
 * lectura. Un filtro que no existe en la academia (el id de otra, uno inventado) no tiene nombre y sale `null`: no delata nada (criterio 5).
 */
export interface EtiquetasDeFiltros {
  readonly persona: string | null;
  readonly plan: string | null;
}

export async function leerEtiquetasDeFiltros(
  tx: TransaccionAcademia,
  filtros: { readonly personaId?: string | undefined; readonly planId?: string | undefined },
): Promise<EtiquetasDeFiltros> {
  let persona: string | null = null;
  let plan: string | null = null;
  if (filtros.personaId !== undefined) {
    const [fila] = await tx.cliente.$queryRaw<{ nombres: string; apellidos: string }[]>`
      SELECT nombres, apellidos FROM usuarios
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${filtros.personaId}::uuid`;
    if (fila !== undefined) persona = `${fila.nombres} ${fila.apellidos}`;
  }
  if (filtros.planId !== undefined) {
    const [fila] = await tx.cliente.$queryRaw<{ nombre: string }[]>`
      SELECT nombre FROM planes
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${filtros.planId}::uuid`;
    if (fila !== undefined) plan = fila.nombre;
  }
  return { persona, plan };
}
