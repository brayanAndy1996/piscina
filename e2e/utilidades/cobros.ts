// spec: 039-cobro (pruebas protegidas)

/**
 * Siembra de las E2E desde la 039b (spec 039-cobro, criterios 15 a 17): el dinero está en `cobros`, así que cada matrícula sembrada lleva
 * su cobro de un mes en la misma sentencia. Cada campo es una expresión SQL (una marca `$n` o un literal).
 */
export interface MatriculaConCobro {
  academia: string;
  alumno: string;
  plan: string;
  anio: string;
  mes: string;
  inicio: string;
  fin: string;
  clasesTotales: string;
  clasesUsadas: string;
  /** El precio del plan y el monto calculado del cobro (un mes). */
  monto: string;
  estado: string;
  solicitud?: string;
  venceEn?: string;
  creadaEn?: string;
}

/** El `INSERT` de la matrícula y su cobro; devuelve el `id` (texto) de la matrícula. */
export function sqlMatriculaConCobro(campos: MatriculaConCobro): string {
  const creada = campos.creadaEn ?? 'now()';
  return `WITH d AS (
      SELECT ${campos.academia}::uuid AS academia_id, ${campos.alumno}::uuid AS alumno_id, ${campos.plan}::uuid AS plan_id,
             ${campos.solicitud ?? 'NULL'}::uuid AS solicitud_id, ${campos.anio}::smallint AS anio, ${campos.mes}::smallint AS mes,
             ${campos.inicio}::date AS fecha_inicio, ${campos.fin}::date AS fecha_fin, ${campos.clasesTotales}::smallint AS clases_totales,
             ${campos.clasesUsadas}::smallint AS clases_usadas, ${campos.monto}::numeric(10,2) AS monto,
             ${campos.estado}::estado_matricula AS estado, ${campos.venceEn ?? 'NULL'}::timestamptz AS reserva_vence_en,
             ${creada}::timestamptz AS creado_en),
    c AS (
      INSERT INTO cobros (academia_id, alumno_id, plan_id, solicitud_id, anio, mes, meses, precio_plan, monto_calculado, creado_en, actualizado_en)
      SELECT academia_id, alumno_id, plan_id, solicitud_id, anio, mes, 1, monto, ceil(monto), creado_en, creado_en FROM d
      RETURNING id)
    INSERT INTO matriculas (academia_id, alumno_id, plan_id, cobro_id, anio, mes, fecha_inicio, fecha_fin, clases_totales, clases_usadas,
                            estado, reserva_vence_en, creado_en, actualizado_en)
    SELECT d.academia_id, d.alumno_id, d.plan_id, c.id, d.anio, d.mes, d.fecha_inicio, d.fecha_fin, d.clases_totales, d.clases_usadas,
           d.estado, d.reserva_vence_en, d.creado_en, d.creado_en
      FROM d CROSS JOIN c
    RETURNING id::text AS id`;
}
