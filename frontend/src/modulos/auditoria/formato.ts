import type { ActorDeAuditoria, AlumnoDeAuditoria } from '@aquagestion/contratos';

/** «Rosa Alvarez, Secretaria» y, si ya no está activa, «(inactivo)». El rol ya viene en palabras. */
export function textoDeQuien({ nombre, rol, inactivo }: ActorDeAuditoria): string {
  return `${nombre}${rol === null ? '' : `, ${rol}`}${inactivo ? ' (inactivo)' : ''}`;
}

export function textoDelAlumno({ nombres, apellidos, inactivo }: AlumnoDeAuditoria): string {
  return `${nombres} ${apellidos}${inactivo ? ' (inactivo)' : ''}`;
}
