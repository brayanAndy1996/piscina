/** «120 de 150 alumnos activos» o, sin límite, «120 alumnos activos» (spec 049, criterios 20 y 24). */
export function textoDeConsumo(limite: number | null, activos: number): string {
  if (limite === null) return activos === 1 ? '1 alumno activo' : `${activos} alumnos activos`;
  return `${activos} de ${limite} ${limite === 1 ? 'alumno activo' : 'alumnos activos'}`;
}
