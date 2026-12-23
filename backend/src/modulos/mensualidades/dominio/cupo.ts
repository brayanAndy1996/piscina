/**
 * El cupo libre de un día y una hora para un alumno (spec 010a, definición «Cupo libre» y criterio 44; D-06, D-43 punto 9, DT-4; desde la 038b, por hora y no por clase). Pura: recibe los números ya
 * contados (después de `bloquearHorasParaCupo`) y no toca la base.
 *
 * - Mes en curso: `cupo − ocupación`. Las reservas de prioridad no restan: el lugar apartado es para el mes siguiente.
 * - Mes siguiente, titular del día y la hora: `cupo − ocupación`. Las reservas no le restan: los titulares compiten solo entre ellos por los lugares que
 *   quedan y gana el primero que llega (con más titulares que lugares, los últimos reciben `SIN_CUPO`).
 * - Mes siguiente, no titular: `cupo − ocupación − reservas`; no puede tomar un lugar apartado.
 *
 * Puede dar menos de 0 si el administrador bajó el cupo por debajo de los inscritos (DR-5 de 004); una hora cerrada vale cupo 0: quien muestra el cupo lo recorta a 0.
 * El alumno puede tomar la clase si el cupo libre es 1 o más, y así la ocupación nunca pasa del cupo.
 */
export interface EntradaDelCupo {
  /** El cupo de la hora (0 si está cerrada). */
  readonly cupo: number;
  /** La ocupación del día y la hora en el mes pedido (`leerOcupacionDeUnMes`). */
  readonly ocupacion: number;
  /** Los titulares de prioridad del día y la hora (las `reservas` de `leerOcupacionDeUnMes`); solo cuentan para el mes siguiente. */
  readonly reservas: number;
  /** ¿El alumno es titular de prioridad en ese día y hora? Solo suma para el mes siguiente. */
  readonly esTitular: boolean;
  /** ¿El mes pedido es el mes siguiente (M+1)? */
  readonly esMesSiguiente: boolean;
}

export function cupoLibre(entrada: EntradaDelCupo): number {
  const { cupo, ocupacion, reservas, esTitular, esMesSiguiente } = entrada;
  if (!esMesSiguiente || esTitular) return cupo - ocupacion;
  return cupo - ocupacion - reservas;
}

/** ¿Hay lugar para el alumno? Cupo libre de 1 o más. */
export function hayCupo(entrada: EntradaDelCupo): boolean {
  return cupoLibre(entrada) >= 1;
}

/** Lo que se muestra como «cupos restantes»: el cupo libre, nunca negativo. */
export function cuposParaMostrar(entrada: EntradaDelCupo): number {
  return Math.max(0, cupoLibre(entrada));
}
