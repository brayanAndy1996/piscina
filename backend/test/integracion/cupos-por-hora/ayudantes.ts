// spec: 038-cupo-por-hora (pruebas protegidas)
import { expect } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { leerCupos } from '../../utilidades/cupos-por-hora';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import type { ClienteInscripciones, Objeto, RespuestaApi } from '../../utilidades/inscripciones';

/** Ayudas compartidas por las pruebas nuevas de la 038b. Solo contratos públicos y SQL. */

export const RUTA_CUPOS = '/api/configuracion/cupos-por-hora';
export const ACCION_CUPOS = 'CUPOS_POR_HORA_ACTUALIZADOS';
export const HORAS = [
  '06:00',
  '07:00',
  '08:00',
  '09:00',
  '10:00',
  '11:00',
  '12:00',
  '13:00',
  '14:00',
  '15:00',
  '16:00',
  '17:00',
  '18:00',
  '19:00',
  '20:00',
];

/** Falla con un mensaje claro si la tabla no existe (en vez de un error de SQL dentro de la prueba). */
export async function exigirTablaDeCuposCreada(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT pg_catalog.to_regclass('public.cupos_por_hora') IS NOT NULL AS existe`,
  );
  if (!(rows[0] as { existe: boolean }).existe) {
    throw new Error('Falta la funcionalidad de la 038b: la tabla public.cupos_por_hora no existe (criterio 16).');
  }
}

export const filasDeCupo = leerCupos;

export interface HoraDeCupo {
  horaInicio: string;
  horaFin: string;
  cupo: number | null;
  inscritos: number;
}

/** Las 15 horas de una respuesta 200 del `GET` o del `PUT`. */
export function cuposDe(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>): HoraDeCupo[] {
  expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
  return (respuesta.body as { cupos: HoraDeCupo[] }).cupos;
}

export function horaDe(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>, horaInicio: string): HoraDeCupo {
  const hora = cuposDe(respuesta).find((h) => h.horaInicio === horaInicio);
  if (hora === undefined) throw new Error(`La respuesta no trae la hora ${horaInicio}.`);
  return hora;
}

export const leerCuposApi = (ctx: { http: Pick<ClienteInscripciones, 'get'> }, cookie?: string, consulta = '') =>
  ctx.http.get(`${RUTA_CUPOS}${consulta}`, { cookie });

export const guardarCupos = (
  ctx: { http: ClienteInscripciones },
  cookie: string,
  cupos: Record<string, number | null>,
  extra: Objeto = {},
  consulta = '',
) =>
  ctx.http.put(`${RUTA_CUPOS}${consulta}`, cookie, {
    cupos: Object.entries(cupos).map(([horaInicio, cupo]) => ({ horaInicio, cupo })),
    ...extra,
  });

export const auditoriasDeCupos = (academiaId: string) => leerAuditoriaDeAcademia(academiaId, ACCION_CUPOS);
