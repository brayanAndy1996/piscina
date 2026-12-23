// spec: 038-cupo-por-hora (pruebas protegidas)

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

/** El día (1 lunes a 6 sábado) para sembrar una clase «de hoy»: en domingo no hay clases y se usa el sábado. */
export const diaDeClase = (diaIso: number): number => Math.min(diaIso, 6);
