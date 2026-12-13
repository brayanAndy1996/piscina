// spec: 025-lista-alumnos (pruebas protegidas)
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { pedirCrudo, type RespuestaCruda } from './escenario-panel';
import { rutasRegistradas } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la historia 025a (lista de alumnos): la ruta, el cuerpo, la lectura de la respuesta y las claves exactas del
 * contrato (`listaAlumnosSchema`, `alumnoDeLaListaSchema`). Solo usan HTTP y los contratos públicos: no importan nada de la implementación. Se apoyan en las
 * utilidades de la 011 (`escenario-panel.ts`) y de la 008 (`escenario-carnet.ts`).
 */

export const RUTA_LISTA = '/api/alumnos/lista';

/** Los alumnos por página: fijo (criterio 8). */
export const POR_PAGINA = 50;

/** Las claves exactas de la respuesta y de cada fila (criterio 4), ordenadas. */
export const CLAVES_DE_LA_LISTA = ['alumnos', 'clase', 'mes', 'pagina', 'porPagina', 'total'];
export const CLAVES_DE_LA_FILA = [
  'apellidos',
  'estado',
  'id',
  'mensualidad',
  'nivel',
  'nombres',
  'pagoPendiente',
  'tieneFoto',
];

export interface FilaDeLaListaApi {
  id: string;
  nombres: string;
  apellidos: string;
  nivel: string;
  estado: string;
  mensualidad: string | null;
  tieneFoto: boolean;
  pagoPendiente: boolean;
}

export interface ListaApi {
  mes: string;
  pagina: number;
  porPagina: number;
  total: number;
  clase: unknown;
  alumnos: FilaDeLaListaApi[];
}

/**
 * Falla con un mensaje claro si `POST /api/alumnos/lista` no está registrada (la funcionalidad no existe todavía). Evita que una prueba pase "por casualidad"
 * con una ruta inexistente (por ejemplo, el 401 sin sesión que ya da el guardia global de la 002, o el 404 de una ruta que no existe).
 */
export function exigirRutaDeLaLista(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  if (!registradas.includes(`POST ${RUTA_LISTA}`)) {
    throw new Error(`Falta la funcionalidad de la 025a: no hay ninguna ruta POST ${RUTA_LISTA} registrada.`);
  }
}

/** `POST /api/alumnos/lista` con el cuerpo dado (sin `cuerpo`, sin cuerpo en la petición) y las cabeceras o la dirección que se pidan. */
export function pedirLista(
  app: NestExpressApplication,
  cookie: string | undefined,
  cuerpo?: unknown,
  opciones: { ruta?: string; headers?: Record<string, string>; cuerpoCrudo?: string } = {},
): Promise<RespuestaCruda> {
  return pedirCrudo(app, 'POST', opciones.ruta ?? RUTA_LISTA, {
    cookie,
    cuerpo,
    headers: opciones.headers,
    cuerpoCrudo: opciones.cuerpoCrudo,
  });
}

/** La lista de una respuesta 200; si no lo es, falla con el estado y el cuerpo recibidos. */
export function listaDe(respuesta: Pick<RespuestaCruda, 'status' | 'body' | 'texto'>): ListaApi {
  expect(respuesta.status, `se esperaba 200 y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`).toBe(
    200,
  );
  expect(respuesta.body, 'la respuesta no es un objeto JSON').toBeTruthy();
  const lista = respuesta.body as unknown as ListaApi;
  expect(Array.isArray(lista.alumnos), 'la respuesta debe traer `alumnos`').toBe(true);
  return lista;
}

/** Los ids de las filas de una respuesta 200, en el orden en que llegaron. */
export const idsDeLaLista = (respuesta: Pick<RespuestaCruda, 'status' | 'body' | 'texto'>): string[] =>
  listaDe(respuesta).alumnos.map((fila) => fila.id);

/** Los ids de las filas, ordenados (para comparar conjuntos sin depender del orden). */
export const idsOrdenados = (respuesta: Pick<RespuestaCruda, 'status' | 'body' | 'texto'>): string[] =>
  [...idsDeLaLista(respuesta)].sort();

/** Ordena una lista de ids para compararla con `idsOrdenados`. */
export const ordenados = (ids: readonly string[]): string[] => [...ids].sort();

/** Todo lo que una respuesta lleva: el cuerpo y las cabeceras, como un solo texto, para buscar en él un valor que no debe aparecer. */
export const textoCompleto = (respuesta: Pick<RespuestaCruda, 'texto' | 'headers'>): string =>
  `${respuesta.texto}\n${JSON.stringify(respuesta.headers)}`;
