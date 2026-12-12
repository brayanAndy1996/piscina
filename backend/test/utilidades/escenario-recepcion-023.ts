// spec: 023-yape-recepcion-datos-pago (pruebas protegidas)
import type { NestExpressApplication } from '@nestjs/platform-express';
import { datosDeComprobante, jsonAscii } from './escenario-pagos-007b';
import type { AppInscripciones, Objeto, RespuestaApi } from './inscripciones';
import { type OpcionesSubida, png, subirFoto } from './inscripciones-005b';
import { rutasRegistradas } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la 023a (recepción registra el Yape o la transferencia de una solicitud). Solo usan SQL, HTTP y los
 * contratos públicos: no importan nada de la implementación. Reutilizan el escenario de la 007a y de la 007b (`escenario-pagos*.ts`) y la subida
 * cruda de `inscripciones-005b.ts`, que ya sabe mandar cualquier cabecera y cualquier cuerpo binario.
 */

/** 5 MiB: el límite del cuerpo de una imagen (criterio 4). */
export const MB5 = 5 * 1024 * 1024;

/** `PUT /api/solicitudes/{id}/comprobante` (criterio 1). */
export const rutaRegistro = (solicitudId: string): string => `/api/solicitudes/${solicitudId}/comprobante`;

const RUTA_DE_LA_023A = /^PUT \/api\/solicitudes\/:\w+\/comprobante$/;

/**
 * Falla con un mensaje claro si la ruta nueva de la 023a no está registrada (la funcionalidad no existe todavía). Evita que una prueba pase por
 * casualidad con una ruta inexistente (por ejemplo, el 401 sin sesión que ya da el guardia global de la 002).
 */
export function exigirRutaDe023a(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  if (!registradas.some((ruta) => RUTA_DE_LA_023A.test(ruta))) {
    throw new Error(
      `Falta la funcionalidad de la 023a: ninguna ruta registrada coincide con ${String(RUTA_DE_LA_023A)}.`,
    );
  }
}

export interface OpcionesRegistro extends Omit<OpcionesSubida, 'token'> {
  /** La cookie de la sesión (sin ella, la petición va sin sesión). */
  cookie?: string;
  /**
   * Los datos de `X-Pago-Datos`: un objeto (se manda como JSON ASCII), un texto tal cual, una lista (la cabecera repetida) o `null` para no mandar la
   * cabecera. Sin esta opción, datos válidos de un Yape de S/ 42.00 de hoy con una clave nueva.
   */
  datos?: Objeto | string | readonly string[] | null;
  /** Texto de la consulta de la dirección, sin el `?` (por ejemplo `academiaId=...`). */
  consulta?: string;
}

/**
 * `PUT /api/solicitudes/{id}/comprobante` crudo (la imagen como cuerpo binario y los datos en `X-Pago-Datos`). Sin `cuerpo`, un PNG válido de 100 × 100 y,
 * sin `tipo`, `image/png`. Devuelve la respuesta en cuanto llega, aunque la API no lea el cuerpo (401, 403 y 413 no lo leen).
 */
export function registrarComprobante(
  ctx: Pick<AppInscripciones, 'app'>,
  solicitudId: string,
  opciones: OpcionesRegistro = {},
): Promise<RespuestaApi> {
  const { cookie, datos, headers, cuerpo, ruta, consulta, ...resto } = opciones;
  const todas: Record<string, string | string[]> = { ...headers };
  if (cookie) todas['cookie'] = cookie;
  if (datos !== null) {
    const valor = datos === undefined ? datosDeComprobante() : datos;
    todas['x-pago-datos'] =
      typeof valor === 'string' ? valor : Array.isArray(valor) ? [...(valor as string[])] : jsonAscii(valor);
  }
  const base = ruta ?? rutaRegistro(solicitudId);
  return subirFoto(ctx, 'sin-uso', {
    ...resto,
    cuerpo: cuerpo ?? png(100, 100),
    ruta: consulta ? `${base}?${consulta}` : base,
    headers: todas as Record<string, string>,
  });
}

/**
 * Registra el comprobante de `solicitudId` con la sesión `cookie`: `sobre` cambia los datos válidos por omisión (`undefined` quita el campo) y `extra` el
 * resto de la petición (también `datos`, que reemplaza a todos los datos). Con un plazo de 25 s por si la petición espera un bloqueo.
 */
export function registrar(
  ctx: Pick<AppInscripciones, 'app'>,
  cookie: string | undefined,
  solicitudId: string,
  sobre: Objeto = {},
  extra: Omit<OpcionesRegistro, 'cookie'> = {},
): Promise<RespuestaApi> {
  return registrarComprobante(ctx, solicitudId, {
    cookie,
    datos: datosDeComprobante(sobre),
    plazoMs: 25_000,
    ...extra,
  });
}

/** La clave de un comprobante guardado: `academias/{academiaId}/pagos/{pagoId}/comprobante-{uuid}.jpg` (criterio 16). */
export const PATRON_CLAVE_DE_COMPROBANTE =
  /^academias\/([0-9a-f-]{36})\/pagos\/([0-9a-f-]{36})\/comprobante-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/;

/** Lo que las respuestas de error no pueden llevar: nada de `500` ni `ERROR_INTERNO` en una carrera. */
export function sinErroresDelServidor(respuestas: readonly Pick<RespuestaApi, 'status' | 'texto'>[]): void {
  for (const respuesta of respuestas) {
    if (respuesta.status >= 500 || respuesta.texto.includes('ERROR_INTERNO')) {
      throw new Error(`Una carrera respondió ${respuesta.status}: ${respuesta.texto.slice(0, 300)}`);
    }
  }
}
