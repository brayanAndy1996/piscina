// spec: 027-limite-peticiones-proxy (pruebas protegidas)
import http from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import type { DestinationStream } from 'pino';
import type { TestingModuleBuilder } from '@nestjs/testing';
import { escucharAplicacion } from './carreras';
import { AHORA_PRUEBAS, crearAppConReloj, dniInventado } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la historia 027 (límite de peticiones detrás del proxy). Solo usan HTTP y los contratos
 * públicos: no importan nada de la implementación.
 *
 * Cómo se simula el proxy: la aplicación escucha en `127.0.0.1` y la prueba se conecta desde `127.0.0.1`, así que el socket de toda
 * petición es `127.0.0.1` (la dirección del «proxy», de confianza con `PROXIES_DE_CONFIANZA=loopback`). La IP del «cliente» la pone la
 * prueba en `X-Forwarded-For`, igual que la pondría Nginx, Caddy o Cloudflare. Con la lista vacía, el socket es la IP del cliente. Para
 * una lista que no incluye el socket, se usa `192.0.2.10`. Las peticiones son HTTP crudas (`node:http`) para poder repetir una cabecera
 * (dos `X-Forwarded-For` separadas) y lanzar muchas a la vez.
 */

export const CLAVE_EQUIVOCADA = 'clave-equivocada-123';

/** Cabeceras de una petición: un texto o, para repetir la cabecera, una lista de textos. */
export type Cabeceras = Record<string, string | string[]>;

export interface RespuestaLimites {
  status: number;
  body: Record<string, unknown> | null;
  texto: string;
  headers: http.IncomingHttpHeaders;
}

export interface OpcionesPeticionLimites {
  headers?: Cabeceras;
  /** Cuerpo JSON (se serializa). */
  cuerpo?: unknown;
  /** Texto enviado tal cual con el tipo de contenido indicado (por defecto `application/json`). */
  crudo?: string;
  tipo?: string;
}

export interface OpcionesAppLimites {
  /** Valor de `PROXIES_DE_CONFIANZA`. Sin él, la variable queda ausente (el valor por defecto). */
  proxies?: string;
  /** Otras variables de entorno de la API (por ejemplo `NODE_ENV`). */
  variables?: Record<string, string | undefined>;
  /** Instante fijo del `RELOJ` de la aplicación (por defecto, `AHORA_PRUEBAS`). */
  ahora?: Date;
  /** `true`: reemplaza `ThrottlerStorage` por un almacén que nunca bloquea (como las utilidades de 005, 008 y 028). */
  sinLimites?: boolean;
  /** Ajusta más proveedores. */
  ajustar?: (constructor: TestingModuleBuilder) => TestingModuleBuilder;
  nivelRegistro?: string;
  destinoRegistro?: DestinationStream;
}

export interface AppLimites {
  app: NestExpressApplication;
  pedir(metodo: string, ruta: string, opciones?: OpcionesPeticionLimites): Promise<RespuestaLimites>;
  get(ruta: string, headers?: Cabeceras): Promise<RespuestaLimites>;
  post(ruta: string, cuerpo?: unknown, headers?: Cabeceras): Promise<RespuestaLimites>;
  /** `POST /api/a/{nombreCorto}/sesion`. */
  ingresar(nombreCorto: string, usuario: string, clave: string, headers?: Cabeceras): Promise<RespuestaLimites>;
  /** `POST /api/plataforma/sesion`. */
  ingresarPlataforma(correo: string, clave: string, headers?: Cabeceras): Promise<RespuestaLimites>;
  cerrar(): Promise<void>;
}

/** El almacén de límites que nunca bloquea (el mismo que reemplazan las utilidades de 005, 008 y 028). */
export const almacenSinLimites = {
  increment: () => Promise.resolve({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 }),
};

function leerJson(texto: string): Record<string, unknown> | null {
  if (!texto) return null;
  try {
    const valor: unknown = JSON.parse(texto);
    return valor !== null && typeof valor === 'object' && !Array.isArray(valor)
      ? (valor as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** La aplicación completa (como producción: `configurarApp`), escuchando en `127.0.0.1`, con el reloj fijo y sus propios contadores. */
export async function crearAppLimites(opciones: OpcionesAppLimites = {}): Promise<AppLimites> {
  const variables: Record<string, string | undefined> = { ...opciones.variables };
  if (opciones.proxies !== undefined) variables['PROXIES_DE_CONFIANZA'] = opciones.proxies;
  const { app } = await crearAppConReloj(opciones.ahora ?? AHORA_PRUEBAS, {
    variables,
    nivelRegistro: opciones.nivelRegistro ?? 'silent',
    destinoRegistro: opciones.destinoRegistro,
    ajustar: (constructor) => {
      const ajustado = opciones.sinLimites
        ? constructor.overrideProvider(ThrottlerStorage).useValue(almacenSinLimites)
        : constructor;
      return opciones.ajustar ? opciones.ajustar(ajustado) : ajustado;
    },
  });
  const escuchando = await escucharAplicacion(app);
  const { port } = app.getHttpServer().address() as { port: number };

  function pedir(metodo: string, ruta: string, extra: OpcionesPeticionLimites = {}): Promise<RespuestaLimites> {
    const headers: Cabeceras = { ...extra.headers };
    let cuerpo: string | undefined;
    if (extra.crudo !== undefined) {
      cuerpo = extra.crudo;
      headers['content-type'] = extra.tipo ?? 'application/json';
    } else if (extra.cuerpo !== undefined) {
      cuerpo = JSON.stringify(extra.cuerpo);
      headers['content-type'] = 'application/json';
    }
    if (cuerpo !== undefined) headers['content-length'] = String(Buffer.byteLength(cuerpo));
    return new Promise<RespuestaLimites>((resolver, rechazar) => {
      const peticion = http.request(
        { host: '127.0.0.1', port, method: metodo, path: ruta, headers, agent: false },
        (respuesta) => {
          const trozos: Buffer[] = [];
          respuesta.on('data', (trozo: Buffer) => trozos.push(trozo));
          respuesta.on('error', rechazar);
          respuesta.on('end', () => {
            const texto = Buffer.concat(trozos).toString('utf8');
            resolver({ status: respuesta.statusCode ?? 0, body: leerJson(texto), texto, headers: respuesta.headers });
          });
        },
      );
      peticion.on('error', rechazar);
      if (cuerpo !== undefined) peticion.write(cuerpo);
      peticion.end();
    });
  }

  return {
    app,
    pedir,
    get: (ruta, headers) => pedir('GET', ruta, { headers }),
    post: (ruta, cuerpo, headers) => pedir('POST', ruta, { cuerpo, headers }),
    ingresar: (nombreCorto, usuario, clave, headers) =>
      pedir('POST', `/api/a/${nombreCorto}/sesion`, { cuerpo: { usuario, clave }, headers }),
    ingresarPlataforma: (correo, clave, headers) =>
      pedir('POST', '/api/plataforma/sesion', { cuerpo: { correo, clave }, headers }),
    cerrar: () => escuchando.cerrar(),
  };
}

/** `X-Forwarded-For` con las direcciones indicadas, en el orden en que las escribiría un proxy (la del cliente primero). */
export const desdeIp = (...ips: string[]): Cabeceras => ({ 'x-forwarded-for': ips.join(', ') });

export const codigoDeLimites = (respuesta: { body: Record<string, unknown> | null }): unknown =>
  respuesta.body?.['codigo'];

/** La cookie `aq_sesion` o `aq_plataforma` de una respuesta, si la trae. */
export function cookieDeRespuesta(respuesta: RespuestaLimites): string | undefined {
  const crudo = respuesta.headers['set-cookie'];
  return (crudo ?? []).find((cookie) => cookie.startsWith('aq_sesion=') || cookie.startsWith('aq_plataforma='));
}

/**
 * Hace `n` ingresos fallidos en serie (el DNI es de una persona sin cuenta y la clave, equivocada), cada uno con las cabeceras que dé
 * `cabeceras(i)`, y devuelve los estados. Un ingreso sin cuenta cuenta como fallo (DT-5) y no toca ninguna cuenta real.
 */
export async function fallarIngresos(
  api: AppLimites,
  n: number,
  cabeceras: (i: number) => Cabeceras = () => ({}),
  nombreCorto = 'academia-a',
): Promise<number[]> {
  const estados: number[] = [];
  for (let i = 0; i < n; i++) {
    estados.push((await api.ingresar(nombreCorto, dniInventado(), CLAVE_EQUIVOCADA, cabeceras(i))).status);
  }
  return estados;
}

/** El estado de un ingreso fallido más (sin cuenta), con esas cabeceras: 429 si la conexión está bloqueada, 401 si no. */
export async function estadoDeUnFallo(
  api: AppLimites,
  headers: Cabeceras = {},
  nombreCorto = 'academia-a',
): Promise<number> {
  return (await api.ingresar(nombreCorto, dniInventado(), CLAVE_EQUIVOCADA, headers)).status;
}

/** Cuántos estados son 429. */
export const cuantos429 = (estados: readonly number[]): number => estados.filter((estado) => estado === 429).length;
