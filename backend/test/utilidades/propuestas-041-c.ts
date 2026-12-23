// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { ejecutarComo, type RolPruebas } from './base-datos';
import { crearEscenarioDePagos, type EscenarioPagos } from './escenario-pagos';
import { sembrarSolicitud } from './inscripciones';
import { crearUsuarioDePrueba, type UsuarioDePrueba } from './usuarios';

/**
 * Utilidades de las pruebas protegidas del modelo de la 041a (criterios 10 y 11): `INSERT`, `UPDATE` y lectura directos, como dueño de las tablas o como app, con
 * cualquier valor (también inválido). Solo usan SQL y el contrato de `spec.md` («Cambios al modelo de datos»). Los parámetros van sin `::tipo`: PostgreSQL toma el
 * tipo de la columna, así que no se fija nada que la spec no diga (por ejemplo, el tipo de `clave_idempotencia`).
 */

export type TablaDePropuestas = 'propuestas_evaluacion' | 'comentarios_alumno';
export type Columnas041 = Record<string, unknown>;

export interface Contexto041 {
  academiaId?: string;
  plataforma?: boolean | string;
}

const FALTA = new Set(['42P01', '42704']);

/** Convierte «no existe la tabla o el tipo» en un mensaje claro de funcionalidad pendiente. */
export async function conMensaje041<T>(trabajo: () => Promise<T>): Promise<T> {
  try {
    return await trabajo();
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && FALTA.has(code)) {
      throw new Error(`Falta la funcionalidad de la 041a: ${(error as Error).message}`, { cause: error });
    }
    throw error;
  }
}

/** Falla con un mensaje claro si la migración de la 041a todavía no creó las dos tablas. */
export async function exigirTablasDe041(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT pg_catalog.to_regclass('public.propuestas_evaluacion') IS NOT NULL AS propuestas,
            pg_catalog.to_regclass('public.comentarios_alumno') IS NOT NULL AS comentarios`,
  );
  const fila = rows[0] as { propuestas: boolean; comentarios: boolean };
  expect(fila.propuestas, 'Falta la funcionalidad de la 041a: no existe la tabla propuestas_evaluacion').toBe(true);
  expect(fila.comentarios, 'Falta la funcionalidad de la 041a: no existe la tabla comentarios_alumno').toBe(true);
}

export function insertar041(
  tabla: TablaDePropuestas,
  rol: RolPruebas,
  academiaId: string,
  columnas: Columnas041,
  contexto: Contexto041 = { academiaId },
): Promise<void> {
  const todas: Columnas041 = { academia_id: academiaId, ...columnas };
  const nombres = Object.keys(todas);
  const marcas = nombres.map((_nombre, i) => `$${i + 1}`);
  return conMensaje041(async () => {
    await ejecutarComo(
      rol,
      `INSERT INTO ${tabla} (${nombres.join(', ')}) VALUES (${marcas.join(', ')})`,
      Object.values(todas),
      contexto,
    );
  });
}

/** `UPDATE` por id; devuelve las filas afectadas. */
export function actualizar041(
  tabla: TablaDePropuestas,
  rol: RolPruebas,
  academiaId: string,
  id: string,
  cambios: Columnas041,
  contexto: Contexto041 = { academiaId },
): Promise<number> {
  const columnas = Object.keys(cambios);
  const asignaciones = columnas.map((columna, i) => `${columna} = $${i + 1}`);
  return conMensaje041(async () => {
    const resultado = await ejecutarComo(
      rol,
      `UPDATE ${tabla} SET ${asignaciones.join(', ')} WHERE id = $${columnas.length + 1}`,
      [...Object.values(cambios), id],
      contexto,
    );
    return resultado.rowCount ?? 0;
  });
}

/** Todas las filas de una academia (como dueño), como objetos, ordenadas por id. */
export function filas041(tabla: TablaDePropuestas, academiaId: string): Promise<Record<string, unknown>[]> {
  return conMensaje041(async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT * FROM ${tabla} WHERE academia_id = $1::uuid ORDER BY id`,
      [academiaId],
      { academiaId },
    );
    return rows as Record<string, unknown>[];
  });
}

export async function fila041(
  tabla: TablaDePropuestas,
  academiaId: string,
  id: string,
): Promise<Record<string, unknown> | undefined> {
  return (await filas041(tabla, academiaId)).find((fila) => fila['id'] === id);
}

export const CREADA_041 = new Date('2026-11-10T15:00:00.000Z');
export const RESUELTA_041 = new Date('2026-11-12T16:00:00.000Z');

export interface Padres041 {
  academiaId: string;
  alumnoId: string;
  entrenadorId: string;
}

/** Una propuesta de evaluación `PENDIENTE` válida de noviembre de 2026; `sobre` cambia o agrega columnas (`undefined` la quita). */
export function propuestaValida(padres: Padres041, sobre: Columnas041 = {}): Columnas041 {
  return limpiar({
    id: randomUUID(),
    alumno_id: padres.alumnoId,
    entrenador_id: padres.entrenadorId,
    anio: 2026,
    mes: 11,
    nivel_crol: 'INTERMEDIO',
    nivel_espalda: null,
    nivel_pecho: null,
    nivel_mariposa: null,
    resistencia: null,
    respiracion: null,
    tiempo_25m_cs: null,
    tiempo_50m_cs: null,
    observaciones: null,
    estado: 'PENDIENTE',
    creado_en: CREADA_041,
    actualizado_en: CREADA_041,
    ...sobre,
  });
}

/** Un comentario `PENDIENTE` válido; `sobre` cambia o agrega columnas (`undefined` la quita). */
export function comentarioValido(padres: Padres041, sobre: Columnas041 = {}): Columnas041 {
  return limpiar({
    id: randomUUID(),
    alumno_id: padres.alumnoId,
    entrenador_id: padres.entrenadorId,
    texto: 'Va muy bien con la patada',
    estado: 'PENDIENTE',
    clave_idempotencia: randomUUID(),
    creado_en: CREADA_041,
    actualizado_en: CREADA_041,
    ...sobre,
  });
}

function limpiar(fila: Columnas041): Columnas041 {
  for (const [clave, valor] of Object.entries(fila)) if (valor === undefined) delete fila[clave];
  return fila;
}

/** Los padres para las pruebas del modelo: A y B con sus entrenadores y quien resuelve en cada una. */
export interface EscenarioDelModelo {
  e: EscenarioPagos;
  entrenadorB: UsuarioDePrueba;
  /** Un segundo entrenador de A. */
  otroEntrenadorA: UsuarioDePrueba;
  nuevos(academia?: 'A' | 'B'): Promise<Padres041>;
}

export async function crearEscenarioDelModelo(): Promise<EscenarioDelModelo> {
  const e = await crearEscenarioDePagos();
  const entrenadorB = await crearUsuarioDePrueba({
    academiaId: e.B.id,
    rol: 'ENTRENADOR',
    nombres: 'Berta',
    apellidos: 'DeBZq',
  });
  const otroEntrenadorA = await crearUsuarioDePrueba({
    academiaId: e.A.id,
    rol: 'ENTRENADOR',
    nombres: 'Otro',
    apellidos: 'EntrenadorZq',
  });
  return {
    e,
    entrenadorB,
    otroEntrenadorA,
    async nuevos(academia = 'A') {
      const esA = academia === 'A';
      const cliente = await sembrarSolicitud(esA ? e.A.id : e.B.id, {
        planId: esA ? e.plan.id : e.planB.id,
        claseIds: [esA ? e.lunes.id : e.lunesB.id],
      });
      return {
        academiaId: esA ? e.A.id : e.B.id,
        alumnoId: cliente.alumnoId,
        entrenadorId: esA ? e.entrenadorA.id : entrenadorB.id,
      };
    },
  };
}
