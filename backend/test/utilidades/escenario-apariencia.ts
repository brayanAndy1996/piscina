// spec: 048-apariencia-academia (pruebas protegidas)
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import pg from 'pg';
import request from 'supertest';
import { expect } from 'vitest';
import { ejecutarComo, urlPropietarioPruebas } from './base-datos';
import { type FilaAuditoria, leerAuditoriaDeAcademia } from './datos';
import { cookieDeSesion } from './superadmins';
import {
  AHORA_PRUEBAS,
  cookieDeUsuario,
  crearAppConReloj,
  crearEscenario,
  type Escenario,
  rutasRegistradas,
} from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la 048a (colores por academia). Solo usan SQL, HTTP y los contratos públicos: no importan nada de la implementación.
 */

export const ACCION_COLORES = 'COLORES_DE_ACADEMIA_CAMBIADOS';
export const ENTIDAD_APARIENCIA = 'apariencia_academia';
export const TABLA = 'apariencias_academia';

export const rutaApariencia = (academiaId: string): string => `/api/plataforma/academias/${academiaId}/apariencia`;
export const rutaColores = (academiaId: string): string => `${rutaApariencia(academiaId)}/colores`;
export const rutaPublica = (nombreCorto: string): string => `/api/a/${nombreCorto}`;

export interface Colores {
  colorBotones: string | null;
  colorEncabezados: string | null;
}
export const SIN_COLORES: Colores = { colorBotones: null, colorEncabezados: null };
export const colores = (colorBotones: string | null, colorEncabezados: string | null): Colores => ({
  colorBotones,
  colorEncabezados,
});

/** El mismo número de peticiones cada vez: ningún límite por conexión estorba (los límites tienen sus propias pruebas). */
const almacenSinLimites = {
  increment: () => Promise.resolve({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 }),
};

export interface AppApariencia {
  app: NestExpressApplication;
  reloj: { fijar(ahora: Date): void };
}

export async function crearApp048(): Promise<AppApariencia> {
  const { app, reloj } = await crearAppConReloj(AHORA_PRUEBAS, {
    ajustar: (constructor) => constructor.overrideProvider(ThrottlerStorage).useValue(almacenSinLimites),
  });
  await app.listen(0, '127.0.0.1');
  return { app, reloj };
}

const RUTAS_DE_LA_048A: readonly RegExp[] = [
  /^GET \/api\/plataforma\/academias\/:\w+\/apariencia$/,
  /^PUT \/api\/plataforma\/academias\/:\w+\/apariencia\/colores$/,
];

/**
 * Falla con un mensaje claro si las rutas de la 048a no están registradas. Evita que una prueba pase por casualidad (el prefijo `/api/plataforma` ya responde
 * 401 sin sesión aunque la ruta no exista).
 */
export function exigirRutas048a(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_048A) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 048a: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Escenario
// ---------------------------------------------------------------------------------------------------------------------

export interface Escenario048 {
  e: Escenario;
  cookies: {
    admin: string;
    secretaria: string;
    entrenador: string;
    alumno: string;
    adminB: string;
    superadmin: string;
  };
}

/** Las academias `academia-a` y `academia-b` con sus usuarios (`crearEscenario`), la base limpia y las cookies de cada rol. */
export async function prepararEscenario048(ctx?: Pick<AppApariencia, 'reloj'>): Promise<Escenario048> {
  ctx?.reloj.fijar(AHORA_PRUEBAS);
  const e = await crearEscenario();
  return {
    e,
    cookies: {
      admin: cookieDeUsuario(e.adminA, AHORA_PRUEBAS),
      secretaria: cookieDeUsuario(e.secretariaA, AHORA_PRUEBAS),
      entrenador: cookieDeUsuario(e.entrenadorA, AHORA_PRUEBAS),
      alumno: cookieDeUsuario(e.alumnoA, AHORA_PRUEBAS),
      adminB: cookieDeUsuario(e.adminB, AHORA_PRUEBAS),
      superadmin: cookieDeSesion(e.superadmin, AHORA_PRUEBAS),
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Peticiones
// ---------------------------------------------------------------------------------------------------------------------

export interface Respuesta {
  status: number;
  body: Record<string, unknown>;
  texto: string;
  headers: Record<string, string>;
}

export interface OpcionesPedir {
  cookie?: string;
  /** Un objeto se envía como JSON; un texto, tal cual, con `Content-Type: application/json`. */
  cuerpo?: unknown;
  headers?: Record<string, string>;
}

export async function pedir(
  ctx: Pick<AppApariencia, 'app'>,
  metodo: 'get' | 'put' | 'post' | 'patch' | 'delete',
  ruta: string,
  opciones: OpcionesPedir = {},
): Promise<Respuesta> {
  let peticion = request(ctx.app.getHttpServer())[metodo](ruta);
  if (opciones.cookie) peticion = peticion.set('Cookie', opciones.cookie);
  for (const [nombre, valor] of Object.entries(opciones.headers ?? {})) peticion = peticion.set(nombre, valor);
  if (typeof opciones.cuerpo === 'string') {
    peticion = peticion.set('Content-Type', 'application/json').send(opciones.cuerpo);
  } else if (opciones.cuerpo !== undefined) {
    peticion = peticion.send(opciones.cuerpo as object);
  }
  const respuesta = await peticion;
  return {
    status: respuesta.status,
    body: (respuesta.body ?? {}) as Record<string, unknown>,
    texto: respuesta.text ?? '',
    headers: respuesta.headers,
  };
}

export const consultar = (ctx: Pick<AppApariencia, 'app'>, academiaId: string, cookie?: string): Promise<Respuesta> =>
  pedir(ctx, 'get', rutaApariencia(academiaId), { cookie });

export const guardar = (
  ctx: Pick<AppApariencia, 'app'>,
  academiaId: string,
  cuerpo: unknown,
  cookie?: string,
): Promise<Respuesta> => pedir(ctx, 'put', rutaColores(academiaId), { cookie, cuerpo });

/** El cuerpo de la consulta sin `fondos`, que suma la 048b (contrato de `spec.md`): lo demás debe ser exactamente lo de la 048a. */
export function sinFondos(cuerpo: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(cuerpo).filter(([clave]) => clave !== 'fondos'));
}

export const erroresDe = (respuesta: Pick<Respuesta, 'body'>): { campo: string; mensaje: string }[] =>
  (respuesta.body['detalles'] as { errores?: { campo: string; mensaje: string }[] } | undefined)?.errores ?? [];

export function exigir200(respuesta: Respuesta): Respuesta {
  expect(respuesta.status, respuesta.texto.slice(0, 500)).toBe(200);
  return respuesta;
}

// ---------------------------------------------------------------------------------------------------------------------
// La tabla (como dueño de las tablas, con el contexto de la academia)
// ---------------------------------------------------------------------------------------------------------------------

export interface FilaApariencia {
  academia_id: string;
  color_botones: string | null;
  color_encabezados: string | null;
  creado_en: Date;
  actualizado_en: Date;
  /** La versión de la fila en PostgreSQL: cambia con cualquier `UPDATE`, también si escribe lo mismo. */
  xmin: string;
}

export async function leerFila(academiaId: string): Promise<FilaApariencia | undefined> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT academia_id::text AS academia_id, color_botones, color_encabezados, creado_en, actualizado_en, xmin::text AS xmin
       FROM apariencias_academia WHERE academia_id = $1::uuid`,
    [academiaId],
    { academiaId },
  );
  return rows[0] as FilaApariencia | undefined;
}

export const SQL_INSERTAR_FILA = `INSERT INTO apariencias_academia (academia_id, color_botones, color_encabezados, creado_en, actualizado_en)
   VALUES ($1::uuid, $2, $3, TIMESTAMPTZ '2026-11-01 10:00:00-05', TIMESTAMPTZ '2026-11-01 10:00:00-05')`;

/** Deja la academia con esos colores, sin pasar por la API. */
export async function sembrarColores(
  academiaId: string,
  colorBotones: string | null,
  colorEncabezados: string | null,
): Promise<void> {
  await ejecutarComo(
    'propietario',
    `${SQL_INSERTAR_FILA}
     ON CONFLICT (academia_id) DO UPDATE SET color_botones = EXCLUDED.color_botones, color_encabezados = EXCLUDED.color_encabezados`,
    [academiaId, colorBotones, colorEncabezados],
    { academiaId },
  );
}

export async function borrarFila(academiaId: string): Promise<void> {
  await ejecutarComo('propietario', 'DELETE FROM apariencias_academia WHERE academia_id = $1::uuid', [academiaId], {
    academiaId,
  });
}

export const cambiosDe = (academiaId: string): Promise<FilaAuditoria[]> =>
  leerAuditoriaDeAcademia(academiaId, ACCION_COLORES);

/** Instantánea de las dos filas y las dos auditorías: lo que un rechazo no puede cambiar. */
export async function instantanea(e: Escenario): Promise<string> {
  return JSON.stringify({
    filaA: (await leerFila(e.A.id)) ?? null,
    filaB: (await leerFila(e.B.id)) ?? null,
    auditoriaA: await leerAuditoriaDeAcademia(e.A.id),
    auditoriaB: await leerAuditoriaDeAcademia(e.B.id),
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Carreras: la prueba retiene una fila (o la inserta sin confirmar), envía las peticiones y suelta
// ---------------------------------------------------------------------------------------------------------------------

const SQL_ESPERANDO_A = `
  WITH RECURSIVE cadena(pid) AS (
    SELECT pid FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))
    UNION
    SELECT a.pid FROM pg_stat_activity a JOIN cadena c ON c.pid = ANY(pg_blocking_pids(a.pid))
  )
  SELECT count(*)::int AS n FROM cadena`;

const LIMITE_MS = 15_000;
const pausa = (ms: number) => new Promise<void>((resolver) => setTimeout(resolver, ms));

/**
 * Abre una transacción propia en la academia, ejecuta `preparar` (un `FOR UPDATE` o un `INSERT` sin confirmar), envía las peticiones, espera a que todas
 * queden detrás de ese bloqueo (directa o transitivamente) o a que alguna responda, y revierte. Así las peticiones se cruzan siempre.
 */
export async function conBloqueo<T>(opciones: {
  academiaId: string;
  preparar: (cliente: pg.Client) => Promise<unknown>;
  enviar: (() => Promise<T>)[];
}): Promise<{ resultados: T[]; todasEsperaron: boolean }> {
  const retenedor = new pg.Client({ connectionString: urlPropietarioPruebas() });
  const vigia = new pg.Client({ connectionString: urlPropietarioPruebas() });
  await retenedor.connect();
  await vigia.connect();
  try {
    await retenedor.query('BEGIN');
    await retenedor.query("SELECT set_config('app.academia_id', $1, true)", [opciones.academiaId]);
    const { rows: propio } = await retenedor.query('SELECT pg_backend_pid() AS pid');
    const pid = (propio[0] as { pid: number }).pid;
    await opciones.preparar(retenedor);

    let terminadas = 0;
    const peticiones = opciones.enviar.map((enviar) => {
      const peticion = enviar().finally(() => {
        terminadas += 1;
      });
      peticion.catch(() => undefined);
      return peticion;
    });
    let todasEsperaron = false;
    const limite = Date.now() + LIMITE_MS;
    while (terminadas === 0 && Date.now() < limite) {
      const { rows } = await vigia.query(SQL_ESPERANDO_A, [pid]);
      if ((rows[0] as { n: number }).n >= peticiones.length) {
        todasEsperaron = true;
        break;
      }
      await pausa(5);
    }
    await retenedor.query('ROLLBACK');
    const resultados = await Promise.all(peticiones);
    return { resultados, todasEsperaron };
  } finally {
    await retenedor.query('ROLLBACK').catch(() => undefined);
    await retenedor.end().catch(() => undefined);
    await vigia.end().catch(() => undefined);
  }
}
