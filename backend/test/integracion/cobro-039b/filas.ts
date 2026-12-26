// spec: 039-cobro (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import { type Mes, mesMas, totalDeMeses } from '../../utilidades/cobros';
import { crearAlumnoSolo } from '../../utilidades/inscripciones';
import { ejecutarTransaccion, type Paso } from '../../utilidades/pagos';

/** Filas sueltas de `cobros` y de sus matrículas, también inválidas, para las pruebas de la base (039b, criterios 15 a 17). */

export const ENERO_27: Mes = { anio: 2027, mes: 1 };

export interface FilaDeCobro {
  id: string;
  academia_id: string;
  alumno_id: string;
  plan_id: string;
  solicitud_id: string | null;
  anio: number;
  mes: number;
  meses: number;
  precio_plan: string;
  monto_calculado: string;
  monto_ajustado: string | null;
  motivo_ajuste: string | null;
  ajustado_por: string | null;
  ajustado_en: string | null;
}

export interface FilaDeMes {
  academia_id: string;
  alumno_id: string;
  plan_id: string;
  cobro_id: string;
  mes: Mes;
  estado: 'VIGENTE' | 'CANCELADA';
}

export function filaDeCobro(
  padres: { academiaId: string; alumnoId: string; planId: string },
  sobre: Partial<FilaDeCobro> = {},
): FilaDeCobro {
  const meses = sobre.meses ?? 3;
  return {
    id: randomUUID(),
    academia_id: padres.academiaId,
    alumno_id: padres.alumnoId,
    plan_id: padres.planId,
    solicitud_id: null,
    anio: ENERO_27.anio,
    mes: ENERO_27.mes,
    meses,
    precio_plan: '100.00',
    monto_calculado: totalDeMeses(sobre.precio_plan ?? '100.00', Math.max(meses, 0)),
    monto_ajustado: null,
    motivo_ajuste: null,
    ajustado_por: null,
    ajustado_en: null,
    ...sobre,
  };
}

/** Las matrículas que completan `cobro`: un mes por cada número de `desplazamientos` contado desde su primer mes. */
export function mesesDe(cobro: FilaDeCobro, desplazamientos?: readonly number[]): FilaDeMes[] {
  const lista = desplazamientos ?? Array.from({ length: Math.max(cobro.meses, 0) }, (_, i) => i);
  return lista.map((i) => ({
    academia_id: cobro.academia_id,
    alumno_id: cobro.alumno_id,
    plan_id: cobro.plan_id,
    cobro_id: cobro.id,
    mes: mesMas({ anio: cobro.anio, mes: cobro.mes }, i),
    estado: 'VIGENTE',
  }));
}

export function pasoDeCobro(cobro: FilaDeCobro): Paso {
  const columnas = Object.keys(cobro);
  return {
    sql: `INSERT INTO cobros (${columnas.join(', ')}) VALUES (${columnas.map((_, i) => `$${i + 1}`).join(', ')})`,
    valores: Object.values(cobro),
  };
}

export function pasoDeMes(fila: FilaDeMes): Paso {
  return {
    sql: `INSERT INTO matriculas (id, academia_id, alumno_id, plan_id, cobro_id, anio, mes, fecha_inicio, fecha_fin, clases_totales,
                                  clases_usadas, estado)
          VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::smallint, $7::smallint, make_date($6::int, $7::int, 1),
                  (make_date($6::int, $7::int, 1) + interval '1 month' - interval '1 day')::date, 4, 0, $8::estado_matricula)`,
    valores: [
      randomUUID(),
      fila.academia_id,
      fila.alumno_id,
      fila.plan_id,
      fila.cobro_id,
      fila.mes.anio,
      fila.mes.mes,
      fila.estado,
    ],
  };
}

/** El cobro y sus meses en una sola transacción: las reglas diferidas se comprueban al confirmar. */
export function insertarCobro(
  rol: RolPruebas,
  academiaId: string,
  cobro: FilaDeCobro,
  meses: readonly FilaDeMes[] = mesesDe(cobro),
): Promise<void> {
  return ejecutarTransaccion(rol, { academiaId }, [pasoDeCobro(cobro), ...meses.map(pasoDeMes)]);
}

export async function cuantos(tabla: 'cobros' | 'matriculas', academiaId: string): Promise<number> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT count(*)::int AS n FROM ${tabla} WHERE academia_id = $1::uuid`,
    [academiaId],
    { academiaId },
  );
  return (rows[0] as { n: number }).n;
}

export const alumnoNuevo = (academiaId: string): Promise<string> => crearAlumnoSolo(academiaId);
