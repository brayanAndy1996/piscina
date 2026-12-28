import type { QueryClient } from '@tanstack/react-query';
import type { AlumnoElegido } from '../reportes/ElegirAlumno';
import type { CamposDeAuditoria } from './consulta';

export interface FiltrosGuardados {
  campos: CamposDeAuditoria;
  alumno: AlumnoElegido | null;
}

/**
 * Lo aplicado en «Auditoría» vive en la memoria de la sesión y no en `history.state`, que sigue ahí después de salir y lleva el nombre del alumno elegido. La
 * clave lleva la identidad: otra persona no lo lee, y al salir o cambiar de persona se borra con lo demás (`clear` y `removeQueries`).
 */
const RAIZ = ['auditoria', 'filtros'] as const;

export function guardarFiltros(cliente: QueryClient, identidad: string, filtros: FiltrosGuardados): void {
  // Nadie la observa mientras se está en la ficha: sin esto se descartaría a los pocos minutos.
  cliente.setQueryDefaults(RAIZ, { gcTime: Infinity });
  cliente.setQueryData<FiltrosGuardados>([...RAIZ, identidad], filtros);
}

export function leerFiltrosGuardados(cliente: QueryClient, identidad: string): FiltrosGuardados | null {
  return cliente.getQueryData<FiltrosGuardados>([...RAIZ, identidad]) ?? null;
}

/** La marca que queda en el historial, sin datos: esta entrada es la de una pantalla con filtros aplicados. Al entrar desde el menú no está. */
export const MARCA_DE_FILTROS = { auditoriaFiltrada: true } as const;

export function tieneMarcaDeFiltros(estado: unknown): boolean {
  return (estado as { auditoriaFiltrada?: unknown } | null)?.auditoriaFiltrada === true;
}
