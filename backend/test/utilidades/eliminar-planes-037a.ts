// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterio 7; D-43 punto 11): sin códigos de descuento se retira el código PLAN_EN_CODIGO_DE_DESCUENTO.
import type { NestExpressApplication } from '@nestjs/platform-express';
import { rutasRegistradas } from './usuarios';

/** Lo que comparten las pruebas del cambio 7 (eliminar un plan sin matrículas). Solo el contrato público de la especificación. */
export const ACCION_PLAN_ELIMINADO = 'PLAN_ELIMINADO';
export const CODIGO_PLAN_CON_MATRICULAS = 'PLAN_CON_MATRICULAS';
export const MENSAJE_PLAN_CON_MATRICULAS =
  'Este plan tiene o tuvo alumnos: no se puede eliminar. Desactívalo para que no se ofrezca más.';
export const rutaPlan = (id: string): string => `/api/planes/${id}`;

/** Falla con un mensaje claro si la ruta no existe todavía: así ningún 404 de estas pruebas pasa por casualidad. */
export function exigirRutaDeEliminarPlan(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  if (!registradas.some((ruta) => /^DELETE \/api\/planes\/:\w+$/.test(ruta))) {
    throw new Error('Falta la funcionalidad del lote 037a: la ruta DELETE /api/planes/{id} no está registrada.');
  }
}
