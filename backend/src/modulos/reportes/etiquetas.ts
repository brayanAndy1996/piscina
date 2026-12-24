import type { TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * Los nombres de los filtros de un reporte, para decirlos en palabras en los archivos («Persona: Lucia Benites», «Plan: Intermedio») y para no devolver en la respuesta un
 * filtro que no existe en la academia: se leen en la misma transacción de lectura. Cada campo es `undefined` si el filtro no se pidió, el nombre si existe en la academia y
 * `null` si se pidió pero no existe (el id de otra academia, uno inventado, un entrenador que no es de esta academia). Así un filtro de otra academia da el reporte vacío igual
 * que uno inventado y nada de la otra academia vuelve en la respuesta (criterio 5).
 */
export interface EtiquetasDeFiltros {
  readonly persona?: string | null;
  readonly plan?: string | null;
  /** Quien ajustó, en R9 (039), por nombres y apellidos. */
  readonly ajustador?: string | null;
  /** El entrenador de R14 (033b), por nombres y apellidos. */
  readonly entrenador?: string | null;
}

export async function leerEtiquetasDeFiltros(
  tx: TransaccionAcademia,
  filtros: {
    readonly personaId?: string | undefined;
    readonly planId?: string | undefined;
    readonly ajustadoPorId?: string | undefined;
    readonly entrenadorId?: string | undefined;
  },
): Promise<EtiquetasDeFiltros> {
  let persona: string | null | undefined;
  let plan: string | null | undefined;
  let ajustador: string | null | undefined;
  let entrenador: string | null | undefined;
  if (filtros.personaId !== undefined) {
    const [fila] = await tx.cliente.$queryRaw<{ nombres: string; apellidos: string }[]>`
      SELECT nombres, apellidos FROM usuarios
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${filtros.personaId}::uuid`;
    persona = fila === undefined ? null : `${fila.nombres} ${fila.apellidos}`;
  }
  if (filtros.planId !== undefined) {
    const [fila] = await tx.cliente.$queryRaw<{ nombre: string }[]>`
      SELECT nombre FROM planes
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${filtros.planId}::uuid`;
    plan = fila === undefined ? null : fila.nombre;
  }
  if (filtros.ajustadoPorId !== undefined) {
    const [fila] = await tx.cliente.$queryRaw<{ nombres: string; apellidos: string }[]>`
      SELECT nombres, apellidos FROM usuarios
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${filtros.ajustadoPorId}::uuid`;
    ajustador = fila === undefined ? null : `${fila.nombres} ${fila.apellidos}`;
  }
  if (filtros.entrenadorId !== undefined) {
    const [fila] = await tx.cliente.$queryRaw<{ nombres: string; apellidos: string }[]>`
      SELECT nombres, apellidos FROM usuarios
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${filtros.entrenadorId}::uuid AND rol = 'ENTRENADOR'::rol_usuario`;
    entrenador = fila === undefined ? null : `${fila.nombres} ${fila.apellidos}`;
  }
  return { persona, plan, ajustador, entrenador };
}

/**
 * Los filtros que lleva la respuesta (criterio 15): solo los que existen en la academia. El método y el concepto siempre existen; un `planId`, un `personaId` o un `ajustadoPorId` que
 * no existen en esta academia no se devuelven (el reporte sale en cero como con cualquier filtro sin coincidencias) y `filtros` es `null` si no queda ninguno.
 */
export function filtrosParaLaRespuesta<T extends object>(
  filtros: T & {
    readonly personaId?: string;
    readonly planId?: string;
    readonly ajustadoPorId?: string;
    readonly entrenadorId?: string;
  },
  etiquetas: EtiquetasDeFiltros,
): Partial<T> | null {
  const salida: Record<string, unknown> = { ...filtros };
  if (etiquetas.persona === null) delete salida['personaId'];
  if (etiquetas.plan === null) delete salida['planId'];
  if (etiquetas.ajustador === null) delete salida['ajustadoPorId'];
  if (etiquetas.entrenador === null) delete salida['entrenadorId'];
  return Object.keys(salida).length === 0 ? null : (salida as Partial<T>);
}
