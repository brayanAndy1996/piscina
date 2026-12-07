import { nombreDelMes } from '../../lib/fechas';
import type { EntrenadorElegible } from '../clases/api';

/** El periodo `AAAA-MM` como se lee en las pantallas de pagos: «noviembre 2026». Es texto: no pasa por zona horaria. */
export function formatearPeriodo(periodo: string): string {
  const partes = /^([0-9]{4})-(0[1-9]|1[0-2])$/.exec(periodo);
  return partes ? `${nombreDelMes(periodo)} ${partes[1]}` : periodo;
}

/** La fecha `AAAA-MM-DD` de una caja como «07/12», con ceros: así lo dice la lista («caja del 07/12, N.º 5»). */
export function formatearDiaDeCaja(fecha: string): string {
  const [, mes, dia] = fecha.split('-');
  return mes && dia ? `${dia}/${mes}` : fecha;
}

/** «Nombres Apellidos» de una persona. */
export function nombreCompleto(persona: { nombres: string; apellidos: string }): string {
  return `${persona.nombres} ${persona.apellidos}`;
}

/** El nombre de un entrenador; el desactivado lleva «(inactivo)» (DR-9). */
export function nombreDelEntrenador(entrenador: { nombres: string; apellidos: string; activo: boolean }): string {
  return `${nombreCompleto(entrenador)}${entrenador.activo ? '' : ' (inactivo)'}`;
}

/** Los entrenadores para elegir: los activos primero y los inactivos después, cada grupo por apellidos y nombres. */
export function ordenarEntrenadores(entrenadores: readonly EntrenadorElegible[]): EntrenadorElegible[] {
  return [...entrenadores].sort(
    (a, b) =>
      Number(b.activo) - Number(a.activo) ||
      a.apellidos.localeCompare(b.apellidos, 'es') ||
      a.nombres.localeCompare(b.nombres, 'es'),
  );
}

/** Las sugerencias del concepto (DR-7): no obligan, solo ahorran escribir. */
export const SUGERENCIAS_DE_CONCEPTO = ['Sueldo', 'Adelanto', 'Clases particulares'] as const;
