/**
 * El calendario del mes de «Mi asistencia» (spec 021c, criterio 90; DT-39). Función pura: el mes sale del texto `AAAA-MM` que da la API y el día
 * de la semana del día 1 se calcula con `Date.UTC`, sin el reloj del navegador ni la zona del equipo.
 */

const PATRON_MES = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Las iniciales de las columnas, de lunes a domingo. */
export const INICIALES_DE_LA_SEMANA = ['L', 'M', 'M', 'J', 'V', 'S', 'D'] as const;

/**
 * Las semanas de un mes `AAAA-MM`, de lunes a domingo: cada semana tiene 7 celdas con el número del día o `null` en los huecos antes del día 1 y
 * después del último. Un texto que no es `AAAA-MM` lanza `RangeError`.
 */
export function semanasDelMes(mes: string): (number | null)[][] {
  const partes = PATRON_MES.exec(mes);
  if (!partes) throw new RangeError(`El mes «${mes}» no tiene la forma AAAA-MM.`);
  const anio = Number(partes[1]);
  const numeroDeMes = Number(partes[2]);
  // Día 0 del mes siguiente = último día de este mes. `getUTCDay()` da 0 para el domingo: se pasa a lunes = 0.
  const diasDelMes = new Date(Date.UTC(anio, numeroDeMes, 0)).getUTCDate();
  const huecos = (new Date(Date.UTC(anio, numeroDeMes - 1, 1)).getUTCDay() + 6) % 7;

  const celdas: (number | null)[] = [
    ...Array.from({ length: huecos }, () => null),
    ...Array.from({ length: diasDelMes }, (_, i) => i + 1),
  ];
  while (celdas.length % 7 !== 0) celdas.push(null);

  const semanas: (number | null)[][] = [];
  for (let i = 0; i < celdas.length; i += 7) semanas.push(celdas.slice(i, i + 7));
  return semanas;
}
