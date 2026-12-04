import { formatearHora, hoyEnLima } from '../../lib/fechas';

export type MomentoDeLaClase = 'ANTES' | 'DURANTE' | 'DESPUES';

/**
 * Dónde está «ahora» respecto de la clase, con el reloj del navegador en America/Lima. Solo elige qué se le pide a la persona (un clic o la hora
 * de llegada y el motivo): quien decide la ventana es la API con su reloj (criterio 31), y si no coinciden, su respuesta manda. Las horas
 * `HH:MM` se comparan como texto, por minuto, igual que el inicio y el fin de la clase.
 */
export function momentoDeLaClase(
  clase: { fecha: string; horaInicio: string; horaFin: string },
  ahora: Date = new Date(),
): MomentoDeLaClase {
  const hoy = hoyEnLima(ahora);
  if (clase.fecha > hoy) return 'ANTES';
  if (clase.fecha < hoy) return 'DESPUES';
  const hora = formatearHora(ahora.toISOString());
  if (hora < clase.horaInicio) return 'ANTES';
  return hora < clase.horaFin ? 'DURANTE' : 'DESPUES';
}
