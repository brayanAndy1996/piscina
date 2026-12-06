// spec: 018-clases-recuperables (pruebas protegidas)
import { expect } from 'vitest';
import { ejecutarComo } from './base-datos';
import { agendadasDelDetalle, detalleDeHabilitacionApi, type RecuperacionAgendadaApi } from './escenario-agenda';
import type { AppCarnet } from './escenario-carnet';
import { cuerpoCierre } from './escenario-cierres';
import type { Objeto, RespuestaApi } from './inscripciones';
import { lineasJson } from './inscripciones-005b';

/**
 * Utilidades de las pruebas protegidas de la ronda 1 de la 018b (criterios 35 y 43, ataque F1). Solo usan SQL, HTTP y los contratos públicos de `spec.md`: no importan nada de la implementación.
 * La regla que comprueban es la de la spec: «si todo se escribe por la API, para toda habilitación y en todo momento `usadas + agendadas que apartan ≤ cantidad`».
 */

export const LUNES_28_DIC = '2026-12-28';
export const MENSAJE_INTERBLOQUEO = /40P01|deadlock|interbloqueo/i;

/** El cierre del lunes 14/12/2026 de 19:00 a 20:00 (la franja de la clase `lunes19`), con `sobre` encima. */
export const cuerpoCierreDel14 = (sobre: Objeto = {}): Objeto =>
  cuerpoCierre({ fecha: '2026-12-14', horaInicio: '19:00', horaFin: '20:00', ...sobre });

export interface UnidadesDeHabilitacion {
  cantidad: number;
  usadas: number;
  /** Las agendadas que apartan una unidad en `ahora`: `AGENDADA`, sin asistencia, con la ventana sin terminar y la ocurrencia no cerrada (definiciones de la spec). */
  apartan: number;
}

/** Las unidades de una habilitación leídas como dueño, con SQL independiente de la implementación. */
export async function unidadesDe(
  academiaId: string,
  habilitacionId: string,
  ahora: Date,
): Promise<UnidadesDeHabilitacion> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT h.cantidad::int AS cantidad, h.usadas::int AS usadas,
            (SELECT count(*)::int
               FROM recuperaciones_agendadas a
               JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id
              WHERE a.academia_id = h.academia_id AND a.clase_recuperable_id = h.id
                AND a.estado = 'AGENDADA' AND a.asistencia_id IS NULL
                AND ((a.fecha + c.hora_fin) AT TIME ZONE 'America/Lima') > $3::timestamptz
                AND NOT EXISTS (SELECT 1 FROM cierres x
                                 WHERE x.academia_id = a.academia_id AND x.estado = 'VIGENTE' AND x.fecha = a.fecha
                                   AND (x.todo_el_dia OR (x.hora_inicio < c.hora_fin AND x.hora_fin > c.hora_inicio)))) AS apartan
       FROM clases_recuperables h
      WHERE h.academia_id = $1::uuid AND h.id = $2::uuid`,
    [academiaId, habilitacionId, ahora.toISOString()],
    { academiaId },
  );
  expect(rows, `la habilitación ${habilitacionId} existe`).toHaveLength(1);
  return rows[0] as UnidadesDeHabilitacion;
}

/** `usadas + agendadas que apartan ≤ cantidad` (criterio 43), leído como dueño en el instante `ahora`. */
export async function comprobarUnidades(academiaId: string, habilitacionId: string, ahora: Date): Promise<void> {
  const { cantidad, usadas, apartan } = await unidadesDe(academiaId, habilitacionId, ahora);
  expect(
    usadas + apartan,
    `usadas ${usadas} + agendadas que apartan ${apartan} sobre la cantidad ${cantidad}`,
  ).toBeLessThanOrEqual(cantidad);
}

type Cliente = Pick<AppCarnet, 'http'>;

/** `disponibles` del detalle de la habilitación (`GET /api/clases-recuperables/{id}`). */
export async function disponiblesDe(
  ctx: Cliente,
  cookie: string | undefined,
  habilitacionId: string,
): Promise<unknown> {
  const detalle = await detalleDeHabilitacionApi(ctx, cookie, habilitacionId);
  expect(detalle.status, detalle.texto).toBe(200);
  return ((detalle.body?.['claseRecuperable'] ?? detalle.body) as Objeto)['disponibles'];
}

/** Las agendadas del detalle de la habilitación con su `estadoVisible`. */
export async function agendadasVisiblesDe(
  ctx: Cliente,
  cookie: string | undefined,
  habilitacionId: string,
): Promise<RecuperacionAgendadaApi[]> {
  return agendadasDelDetalle(await detalleDeHabilitacionApi(ctx, cookie, habilitacionId));
}

/** Ninguna respuesta es 5xx, el registro técnico no menciona un interbloqueo y no hay líneas de nivel de error. */
export function sinInterbloqueo(
  lineas: readonly string[],
  respuestas: readonly Pick<RespuestaApi, 'status' | 'texto'>[],
) {
  for (const respuesta of respuestas) expect(respuesta.status, respuesta.texto.slice(0, 300)).toBeLessThan(500);
  expect(lineas.join('\n'), 'el registro técnico no menciona un interbloqueo').not.toMatch(MENSAJE_INTERBLOQUEO);
  const errores = lineasJson(lineas).filter((linea) => typeof linea['level'] === 'number' && linea['level'] >= 50);
  expect(errores, 'ninguna línea de nivel de error').toEqual([]);
}
