// spec: 038-cupo-por-hora (pruebas protegidas)

import { test } from '@playwright/test';

// Ayudas de los sembradores E2E para la 038a: el horario de una matrícula (`matricula_horarios`: día, hora y nivel; criterios 1 y 5)
// se siembra a partir de la clase, y no hay clases en domingo (criterio 14).

/** Parámetros: `$1` la academia, `$2` la matrícula y `$3` la clase. */
export const SQL_HORARIO_DE_LA_CLASE = `INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
  SELECT c.academia_id, $2::uuid, c.dia_semana, c.hora_inicio, c.nivel FROM clases c WHERE c.academia_id = $1::uuid AND c.id = $3::uuid`;

/** Como la anterior, con `$4` = `agregada_en`. */
export const SQL_HORARIO_DE_LA_CLASE_AGREGADA = `INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel, agregada_en)
  SELECT c.academia_id, $2::uuid, c.dia_semana, c.hora_inicio, c.nivel, $4::timestamptz FROM clases c WHERE c.academia_id = $1::uuid AND c.id = $3::uuid`;

/** Copia el horario de una matrícula a otra. Parámetros: `$1` la academia, `$2` la matrícula nueva y `$3` la de origen. */
export const SQL_COPIAR_HORARIO = `INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
  SELECT academia_id, $2::uuid, dia_semana, hora_inicio, nivel FROM matricula_horarios WHERE academia_id = $1::uuid AND matricula_id = $3::uuid`;

/** Lo que dice el reporte de una prueba que no corre por ser domingo (DT-14). */
export const AVISO_DE_DOMINGO =
  'Omitida: hoy es domingo en Lima y no hay clases (038a, DT-14), así que no existe «una clase de hoy». Corre de lunes a sábado.';

/** Si «hoy» en America/Lima es domingo, sin depender de la zona del equipo. */
export function esDomingoEnLima(instante: Date = new Date()): boolean {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'America/Lima', weekday: 'short' }).format(instante) === 'Sun';
}

/** Desde aquí la prueba necesita «una clase de hoy»: en domingo se omite (lo anterior a la llamada ya se comprobó). */
export function omitirSiEsDomingo(): void {
  test.skip(esDomingoEnLima(), AVISO_DE_DOMINGO);
}

/**
 * El día (1 lunes a 6 sábado) para sembrar una clase «de hoy»: en domingo no hay clases y se usa el sábado, para que sembrar no falle. Las pruebas
 * que necesitan que esa clase sea de hoy se omiten con `omitirSiEsDomingo`.
 */
export const diaDeClase = (diaIso: number): number => Math.min(diaIso, 6);

/**
 * La fecha `AAAA-MM-DD` dada o, si es domingo, la del lunes siguiente (`paso` 1) o la del sábado anterior (`paso` -1): no hay clases,
 * particulares ni recuperaciones en domingo, así que «mañana» y «ayer» se corren un día.
 */
export function fueraDeDomingo(fecha: string, paso: 1 | -1): string {
  const instante = new Date(`${fecha}T00:00:00Z`);
  if (instante.getUTCDay() === 0) instante.setUTCDate(instante.getUTCDate() + paso);
  return instante.toISOString().slice(0, 10);
}
