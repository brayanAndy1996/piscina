// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import 'reflect-metadata';
import * as contratos from '@aquagestion/contratos';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { DiscoveryService, MetadataScanner, ModulesContainer } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { CLAVE_PERMISO } from '../../src/modulos/autenticacion/permiso.decorator';
import { type Objeto } from './inscripciones';
import { rutasRegistradas } from './usuarios';

/**
 * Lo que las pruebas de la bandeja y de «quién ve cada estado» (041a, criterios 18, 22 a 28 y 30) necesitan además de `propuestas-041.ts`. Solo usan contratos públicos y la
 * metadata de Nest: no importan nada de la implementación nueva. Lo que todavía no existe se exige con un mensaje claro en cada caso.
 */

// ---- Rutas nuevas ----

/** Las rutas nuevas de la 041a, como las registra Express, con el permiso que las protege (contrato de la spec). */
export const RUTAS_NUEVAS_041 = [
  ['POST', '/api/mis-alumnos/buscar', 'VER_FICHA_ALUMNO'],
  ['GET', '/api/mis-alumnos/:p/comentarios', 'EDITAR_RENDIMIENTO'],
  ['POST', '/api/mis-alumnos/:p/comentarios', 'EDITAR_RENDIMIENTO'],
  ['GET', '/api/mis-propuestas', 'EDITAR_RENDIMIENTO'],
  ['GET', '/api/aprobaciones', 'APROBAR_PROPUESTAS'],
  ['POST', '/api/aprobaciones/evaluaciones/:p/aprobacion', 'APROBAR_PROPUESTAS'],
  ['POST', '/api/aprobaciones/evaluaciones/:p/rechazo', 'APROBAR_PROPUESTAS'],
  ['POST', '/api/aprobaciones/comentarios/:p/aprobacion', 'APROBAR_PROPUESTAS'],
  ['POST', '/api/aprobaciones/comentarios/:p/rechazo', 'APROBAR_PROPUESTAS'],
  ['POST', '/api/aprobaciones/comentarios/:p/anulacion', 'APROBAR_PROPUESTAS'],
  ['GET', '/api/alumnos/:p/comentarios', 'VER_FICHA_ALUMNO'],
  ['GET', '/api/mi-panel/comentarios', 'VER_CARNET'],
] as const;

const normalizar = (ruta: string): string => ruta.replaceAll(/:[A-Za-z0-9_]+/g, ':p');

/** Falla con un mensaje claro si alguna de las rutas pedidas (`[método, ruta con :p]`) no está registrada. */
export function exigirRutas(
  app: NestExpressApplication,
  rutas: readonly (readonly [string, string, ...string[]])[],
): void {
  const registradas = new Set(rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${normalizar(ruta)}`));
  const faltan = rutas.map(([metodo, ruta]) => `${metodo} ${ruta}`).filter((ruta) => !registradas.has(ruta));
  expect(faltan, 'Falta la funcionalidad de la 041a: estas rutas no están registradas').toEqual([]);
}

/** El permiso (`@Permiso`) que declara el manejador de una ruta, con la regla del guard (manejador antes que clase); `undefined` si la ruta no existe. */
export function permisoDeLaRuta(app: NestExpressApplication, metodo: string, ruta: string): string | undefined {
  const descubridor = new DiscoveryService(app.get(ModulesContainer));
  const escaner = new MetadataScanner();
  const lista = (valor: unknown): string[] =>
    Array.isArray(valor) ? valor.map(String) : typeof valor === 'string' ? [valor] : [''];
  const unir = (...partes: string[]): string =>
    `/${partes
      .flatMap((parte) => parte.split('/'))
      .filter((parte) => parte !== '')
      .join('/')}`;
  for (const envoltorio of descubridor.getControllers()) {
    const instancia = envoltorio.instance as object | undefined;
    const clase = envoltorio.metatype;
    if (!instancia || typeof clase !== 'function') continue;
    for (const nombre of escaner.getAllMethodNames(Object.getPrototypeOf(instancia) as object)) {
      const manejador = (instancia as Record<string, unknown>)[nombre];
      if (typeof manejador !== 'function') continue;
      const codigo = Reflect.getMetadata(METHOD_METADATA, manejador) as number | undefined;
      if (codigo === undefined || RequestMethod[codigo] !== metodo) continue;
      for (const base of lista(Reflect.getMetadata(PATH_METADATA, clase))) {
        for (const propia of lista(Reflect.getMetadata(PATH_METADATA, manejador))) {
          if (normalizar(unir('api', base, propia)) !== ruta) continue;
          return (
            (Reflect.getMetadata(CLAVE_PERMISO, manejador) as string | undefined) ??
            (Reflect.getMetadata(CLAVE_PERMISO, clase) as string | undefined)
          );
        }
      }
    }
  }
  return undefined;
}

// ---- La bandeja ----

export interface ItemDeBandeja {
  id: string;
  tipo: 'NIVEL' | 'EVALUACION' | 'COMENTARIO';
  creadaEn: string;
  alumno: { id: string; nombres: string; apellidos: string; nivel: string };
  entrenador: { nombres: string; apellidos: string };
  /** NIVEL (los mismos campos planos de la bandeja de la 013). */
  nivelActual?: string;
  nivelPropuesto?: string;
  motivo?: string;
  /** EVALUACION: lo que se va a confirmar y lo que hoy está confirmado de ese mes y entrenador. */
  evaluacion?: Objeto;
  confirmada?: Objeto | null;
  /** COMENTARIO. */
  texto?: string;
}

export interface BandejaApi {
  pendientes: ItemDeBandeja[];
  hayMas: boolean;
  totales: { NIVEL: number; EVALUACION: number; COMENTARIO: number; FOTO?: number };
}

/** Falla si `@aquagestion/contratos` no exporta el esquema o si el valor no lo cumple. */
export function cumpleElContrato(nombre: string, valor: unknown): void {
  const esquema = (
    contratos as unknown as Record<string, { safeParse?: (v: unknown) => { success: boolean; error?: unknown } }>
  )[nombre];
  expect(
    esquema?.safeParse,
    `Falta la funcionalidad de la 041a: @aquagestion/contratos no exporta ${nombre}`,
  ).toBeTypeOf('function');
  const resultado = esquema!.safeParse!(valor);
  expect(resultado.success, `${nombre}: ${String(resultado.error)}`).toBe(true);
}

/** La bandeja de una respuesta 200, comprobada contra `bandejaDeAprobacionesSchema`. */
export function bandejaDe(respuesta: { status: number; texto: string; body: Objeto | null }): BandejaApi {
  expect(respuesta.status, `se esperaba 200 y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 400)}`).toBe(
    200,
  );
  cumpleElContrato('bandejaDeAprobacionesSchema', respuesta.body);
  return respuesta.body as unknown as BandejaApi;
}

// ---- Retenciones para las carreras ----

/** `SELECT … FOR UPDATE` de una propuesta, comentario o recomendación: toda resolución tiene que escribirla, así que queda esperando aquí. */
export function retenerFila(
  tabla: 'propuestas_evaluacion' | 'comentarios_alumno' | 'solicitudes_cambio_nivel',
  academiaId: string,
  id: string,
) {
  return async (retenedor: { consultar(sql: string, parametros?: unknown[]): Promise<unknown> }): Promise<void> => {
    await retenedor.consultar(`SELECT id FROM ${tabla} WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE`, [
      academiaId,
      id,
    ]);
  };
}
