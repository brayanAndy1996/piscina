// spec: 024-clase-varios-dias (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 23, 27 y 31; D-43 punto 9, aprobada por Bryan el 22/12/2026): siembra cupos por hora en los escenarios (20 donde la clase tenía aforo 20), traduce los ids de clase al `horario` de los contratos y deja de escribir `aforo`.
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { leerAuditoriaDeAcademia } from './datos';
import { type ClaseApi, instantaneaDePlanesYClases } from './planes-clases';
import { rutasRegistradas } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la historia 024 (spec.md, "Contrato"): el cuerpo de `POST /api/clases/lote`, la lectura de
 * su respuesta (con `detalles.diaSemana` del 409) y una instantánea de las clases y la auditoría de varias academias para comprobar
 * que una petición rechazada no escribió nada. Solo usan HTTP, SQL y los contratos públicos: no importan nada de la implementación.
 * Se apoyan en las utilidades de la 004 (`planes-clases.ts`) y de la 002 (`usuarios.ts`, `carreras.ts`).
 */

/** Los días de 1 (lunes) a 7 (domingo), como los nombra el mensaje del 409. */
export const NOMBRES_DE_DIAS: readonly string[] = [
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
  'domingo',
];

export function nombreDelDia(dia: number): string {
  const nombre = NOMBRES_DE_DIAS[dia - 1];
  if (nombre === undefined) throw new Error(`Día fuera de 1 a 7 en la prueba: ${dia}`);
  return nombre;
}

export const ACCION_CLASE_CREADA = 'CLASE_CREADA';
export const ACCION_CLASE_ACTUALIZADA = 'CLASE_ACTUALIZADA';

/** El cuerpo de una respuesta de las rutas de clases, con el `detalles` del 409 del lote (`{ diaSemana }`) y el de los 400. */
export interface CuerpoLote {
  codigo?: string;
  mensaje?: string;
  detalles?: { diaSemana?: number; errores?: { campo: string; mensaje: string }[] };
  clases?: ClaseApi[];
  clase?: ClaseApi;
}

export const cuerpoDeLote = (respuesta: { body: unknown }): CuerpoLote | null => respuesta.body as CuerpoLote | null;

export const clasesDeLote = (respuesta: { body: unknown }): ClaseApi[] => cuerpoDeLote(respuesta)?.clases ?? [];

/** Los campos de `detalles.errores` de una respuesta 400. */
export function camposConErrorDeLote(respuesta: { body: unknown }): string[] {
  return (cuerpoDeLote(respuesta)?.detalles?.errores ?? []).map((error) => error.campo);
}

/** Un cuerpo válido de `crearClasesLoteSchema` (lunes, miércoles y viernes a las 08:00, nivel básico). Sin aforo (038b, criterio 31). */
export function cuerpoLote(entrenadorId: string, sobrescribir: Record<string, unknown> = {}): Record<string, unknown> {
  return { nivel: 'BASICO', diasSemana: [1, 3, 5], horaInicio: '08:00', entrenadorId, ...sobrescribir };
}

/**
 * Falla con un mensaje claro si `POST /api/clases/lote` no está registrada (la funcionalidad no existe todavía). Evita que una prueba
 * pase "por casualidad" con una ruta inexistente (por ejemplo, el 401 sin sesión que ya da el guardia global de la 002).
 */
export function exigirRutaDelLote(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  if (!registradas.includes('POST /api/clases/lote')) {
    throw new Error('Falta la funcionalidad de la 024: no hay ninguna ruta POST /api/clases/lote registrada.');
  }
}

/**
 * Instantánea de las clases (con `actualizado_en`) y de la auditoría de las academias dadas, para comparar antes y después: una
 * petición rechazada o revertida deja todo idéntico.
 */
export async function estadoDeAcademias(...academiaIds: string[]): Promise<string> {
  const estado: Record<string, unknown> = {};
  for (const academiaId of academiaIds) {
    estado[academiaId] = {
      filas: await instantaneaDePlanesYClases(academiaId),
      auditoria: JSON.stringify(await leerAuditoriaDeAcademia(academiaId)),
    };
  }
  return JSON.stringify(estado);
}

/** Exige que la respuesta sea un 201 del lote con tantas clases como días y las devuelve. */
export function exigirLoteCreado(respuesta: { status: number; body: unknown }, dias: number): ClaseApi[] {
  const detalle = JSON.stringify(respuesta.body);
  expect(respuesta.status, detalle).toBe(201);
  const clases = clasesDeLote(respuesta);
  expect(clases, detalle).toHaveLength(dias);
  return clases;
}
