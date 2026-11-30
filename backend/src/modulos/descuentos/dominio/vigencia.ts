/**
 * Vigencia de un código (spec 015, definición «Vigente en el instante t»; DR-3): `activo` y `fecha_inicio ≤ hoy ≤ fecha_fin`, las dos fechas incluidas. Todas son fechas de
 * calendario de America/Lima como texto `AAAA-MM-DD` y se comparan como texto, sin `Date` ni la zona del servidor. Puro.
 */

/** Lo que la vigencia necesita de un código. */
export interface VigenciaDelDescuento {
  readonly activo: boolean;
  readonly fechaInicio: string;
  readonly fechaFin: string;
}

/** ¿El código está activo y la fecha de hoy de Lima cae entre sus fechas, ambas incluidas? */
export function vigenteEn(fila: VigenciaDelDescuento, hoy: string): boolean {
  return fila.activo && fila.fechaInicio <= hoy && hoy <= fila.fechaFin;
}
