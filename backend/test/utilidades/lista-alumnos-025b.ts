// spec: 025-lista-alumnos (pruebas protegidas)
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { pedirCrudo, type RespuestaCruda } from './escenario-panel';
import { rutasRegistradas } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la historia 025b (alumnos de una clase y asistencia del día del entrenador): las dos rutas nuevas, las claves exactas de sus
 * respuestas (`clasesDeLaListaSchema`, `asistenciaDeHoySchema`) y la lectura de lo que devuelven. Solo usan HTTP y los contratos públicos: no importan nada de la
 * implementación. Se suman a las de la 025a (`lista-alumnos.ts`) y a las de la 012 (`escenario-entrenador.ts`).
 */

export const RUTA_CLASES_DE_LA_LISTA = '/api/alumnos/clases';
export const RUTA_ASISTENCIA_DE_HOY = '/api/mi-horario/asistencia-de-hoy';

/** Las claves exactas de la respuesta de `GET /api/alumnos/clases` y de cada clase (criterio 29), ordenadas. */
export const CLAVES_DE_LAS_CLASES_DE_LA_LISTA = ['clases', 'mes'];
export const CLAVES_DE_LA_CLASE_CON_CONTEO = [
  'diaSemana',
  'horaFin',
  'horaInicio',
  'id',
  'nivel',
  'pagoPendiente',
  'total',
];
/** Las claves exactas de `clase` en la respuesta de la lista (criterio 25), ordenadas. */
export const CLAVES_DE_LA_CLASE_DE_LA_LISTA = ['activo', 'diaSemana', 'horaFin', 'horaInicio', 'id', 'nivel'];

/** Las claves exactas de la asistencia de hoy (criterio 33), ordenadas. */
export const CLAVES_DE_LA_ASISTENCIA_DE_HOY = ['clases', 'diaSemanaHoy', 'hoy'];
export const CLAVES_DE_LA_CLASE_DE_LA_ASISTENCIA = ['alumnos', 'claseId'];
export const CLAVES_DEL_ALUMNO_DE_LA_ASISTENCIA = ['alumnoId', 'estado', 'horaLlegada'];

export interface ClaseDeLaListaApi {
  id: string;
  nivel: string;
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
  activo: boolean;
}

export interface ClaseConConteoApi {
  id: string;
  nivel: string;
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
  total: number;
  pagoPendiente: number;
}

export interface ClasesDeLaListaApi {
  mes: string;
  clases: ClaseConConteoApi[];
}

export type EstadoDeAsistenciaDeHoy = 'PUNTUAL' | 'TARDE' | 'FALTA' | 'SIN_REGISTRO';

export interface AlumnoDeLaAsistenciaApi {
  alumnoId: string;
  estado: EstadoDeAsistenciaDeHoy;
  horaLlegada: string | null;
}

export interface AsistenciaDeHoyApi {
  hoy: string;
  diaSemanaHoy: number;
  clases: { claseId: string; alumnos: AlumnoDeLaAsistenciaApi[] }[];
}

type Respuesta = Pick<RespuestaCruda, 'status' | 'body' | 'texto'>;

/** Falla con un mensaje claro si `GET /api/alumnos/clases` no está registrada (la funcionalidad de la 025b no existe todavía). */
export function exigirRutaDeLasClasesDeLaLista(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  if (!registradas.includes(`GET ${RUTA_CLASES_DE_LA_LISTA}`)) {
    throw new Error(
      `Falta la funcionalidad de la 025b: no hay ninguna ruta GET ${RUTA_CLASES_DE_LA_LISTA} registrada.`,
    );
  }
}

/** Falla con un mensaje claro si `GET /api/mi-horario/asistencia-de-hoy` no está registrada (la funcionalidad de la 025b no existe todavía). */
export function exigirRutaDeLaAsistenciaDeHoy(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  if (!registradas.includes(`GET ${RUTA_ASISTENCIA_DE_HOY}`)) {
    throw new Error(`Falta la funcionalidad de la 025b: no hay ninguna ruta GET ${RUTA_ASISTENCIA_DE_HOY} registrada.`);
  }
}

/** `GET /api/alumnos/clases` con las cabeceras, el cuerpo o la dirección que se pidan (para probar que los parámetros se ignoran). */
export function pedirClasesDeLaLista(
  app: NestExpressApplication,
  cookie: string | undefined,
  opciones: { ruta?: string; headers?: Record<string, string>; cuerpo?: unknown } = {},
): Promise<RespuestaCruda> {
  return pedirCrudo(app, 'GET', opciones.ruta ?? RUTA_CLASES_DE_LA_LISTA, {
    cookie,
    headers: opciones.headers,
    cuerpo: opciones.cuerpo,
  });
}

/** `GET /api/mi-horario/asistencia-de-hoy` con las cabeceras, el cuerpo o la dirección que se pidan. */
export function pedirAsistenciaDeHoy(
  app: NestExpressApplication,
  cookie: string | undefined,
  opciones: { ruta?: string; headers?: Record<string, string>; cuerpo?: unknown } = {},
): Promise<RespuestaCruda> {
  return pedirCrudo(app, 'GET', opciones.ruta ?? RUTA_ASISTENCIA_DE_HOY, {
    cookie,
    headers: opciones.headers,
    cuerpo: opciones.cuerpo,
  });
}

/** Las clases con su conteo de una respuesta 200; si no lo es, falla con el estado y el cuerpo recibidos. */
export function clasesDeLaListaDe(respuesta: Respuesta): ClasesDeLaListaApi {
  expect(respuesta.status, `se esperaba 200 y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`).toBe(
    200,
  );
  expect(respuesta.body, 'la respuesta no es un objeto JSON').toBeTruthy();
  const lectura = respuesta.body as unknown as ClasesDeLaListaApi;
  expect(Array.isArray(lectura.clases), 'la respuesta debe traer `clases`').toBe(true);
  return lectura;
}

/** La asistencia de hoy de una respuesta 200; si no lo es, falla con el estado y el cuerpo recibidos. */
export function asistenciaDeHoyDe(respuesta: Respuesta): AsistenciaDeHoyApi {
  expect(respuesta.status, `se esperaba 200 y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`).toBe(
    200,
  );
  expect(respuesta.body, 'la respuesta no es un objeto JSON').toBeTruthy();
  const lectura = respuesta.body as unknown as AsistenciaDeHoyApi;
  expect(Array.isArray(lectura.clases), 'la respuesta debe traer `clases`').toBe(true);
  return lectura;
}

/** La clase de una asistencia de hoy; `undefined` si la clase no sale. */
export const claseDeLaAsistencia = (asistencia: AsistenciaDeHoyApi, claseId: string) =>
  asistencia.clases.find((clase) => clase.claseId === claseId);

/** Los ids de los alumnos de una clase de la asistencia de hoy, ordenados; `undefined` si la clase no sale. */
export function idsDeLaAsistenciaDe(asistencia: AsistenciaDeHoyApi, claseId: string): string[] | undefined {
  const clase = claseDeLaAsistencia(asistencia, claseId);
  return clase === undefined ? undefined : clase.alumnos.map((alumno) => alumno.alumnoId).sort();
}

/** El `[estado, horaLlegada]` de un alumno en una clase de la asistencia de hoy; `undefined` si no sale. */
export function estadoDe(
  asistencia: AsistenciaDeHoyApi,
  claseId: string,
  alumnoId: string,
): [EstadoDeAsistenciaDeHoy, string | null] | undefined {
  const alumno = claseDeLaAsistencia(asistencia, claseId)?.alumnos.find((uno) => uno.alumnoId === alumnoId);
  return alumno === undefined ? undefined : [alumno.estado, alumno.horaLlegada];
}
