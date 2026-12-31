import { HttpException } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import type { NextFunction, Request, Response } from 'express';
import { claveDeLimite, SIN_IP_VALIDA } from '../../comun/http/ip-del-cliente';
import { FiltroErrores } from '../../comun/filtros/filtro-errores';
import { responderError } from '../../comun/filtros/responder-error';
import { ErrorAcademiaNoEncontrada } from '../../infraestructura/prisma';
import { SesionAcademiaService } from '../autenticacion/sesion-academia.service';
import type { SolicitudDeRecepcion } from '../autenticacion/tipos';
import { AvisosDeLimites } from './avisos-de-limites';
import { LIMITE_INICIO_SESION, LIMITES_PUBLICOS, REGLA_PLATAFORMA } from './limite-inicio-sesion';
import { LimitadorDeIngreso } from './limitador-de-ingreso';
import { SesionPlataformaService } from './sesion-plataforma.service';

const CABECERA_SIN_CACHE = 'no-store';

/** Rutas bajo `/api/plataforma` que no piden sesión: solo `POST` y `DELETE` sobre `/sesion` (con o sin barra final). */
const RUTA_DE_SESION = /^\/sesion\/?$/i;

/** `POST /api/plataforma/sesion`, con o sin barra final y sin distinguir mayúsculas (como el router de Express). */
function esInicioDeSesion(solicitud: Request): boolean {
  return solicitud.method === 'POST' && RUTA_DE_SESION.test(solicitud.path);
}

/** `POST /api/a/{nombreCorto}/sesion` (con o sin barra final, sin distinguir mayúsculas): el inicio de sesión de una academia. */
const RUTA_DE_INGRESO_A_ACADEMIA = /^\/[^/]+\/sesion\/?$/i;

function esIngresoAAcademia(solicitud: Request): boolean {
  return solicitud.method === 'POST' && RUTA_DE_INGRESO_A_ACADEMIA.test(solicitud.path);
}

function esRutaPublicaDeSesion(solicitud: Request): boolean {
  return (solicitud.method === 'POST' || solicitud.method === 'DELETE') && RUTA_DE_SESION.test(solicitud.path);
}

/**
 * El método con el que se elige la regla de límite (criterio 49): Express atiende un `HEAD` con el manejador del `GET`, así que `HEAD`
 * cae en la regla de `GET` y suma en el mismo contador. Cualquier otro método se compara tal cual.
 */
function metodoParaLimite(metodo: string): string {
  return metodo === 'HEAD' ? 'GET' : metodo;
}

/** La regla de límite de una ruta pública de `/api/a` (spec 005, criterio 33), o `undefined` si la ruta no tiene límite propio. */
function limiteDeRutaPublica(solicitud: Request) {
  const metodo = metodoParaLimite(solicitud.method);
  return LIMITES_PUBLICOS.find((regla) => regla.metodo === metodo && regla.patron.test(solicitud.path));
}

function esDireccionDecodificable(ruta: string): boolean {
  try {
    decodeURIComponent(ruta);
    return true;
  } catch {
    return false;
  }
}

/**
 * Middlewares de los prefijos con datos sensibles o por academia (P-7 y P-8 de la spec 001). Se instalan antes de que
 * Nest registre sus rutas y su lector del cuerpo (`configurarApp`), así que valen para todo el prefijo, incluidas las
 * rutas que no existen o que llevan barra final, y una petición sin sesión se rechaza antes de leer su cuerpo.
 *
 * - `/api/plataforma`: `Cache-Control: no-store` en toda respuesta (también las de error); límite por conexión del inicio de
 *   sesión, que cuenta **antes** de leer el cuerpo (criterio 75: también el JSON roto, el 413 y los tipos que no son
 *   JSON); y sesión de superadmin válida en toda ruta salvo `POST` y `DELETE /api/plataforma/sesion`; sin ella, 401
 *   `NO_AUTENTICADO`.
 * - `/api/a`: `Cache-Control: no-store` en toda respuesta; y el límite por IP del inicio de sesión de una academia
 *   (`POST /api/a/{nombreCorto}/sesion`): desde la 027, 60 peticiones y 10 fallos por minuto por conexión (`LimitadorDeIngreso`), sumando
 *   todas las academias, contados antes de leer el cuerpo y de buscar la academia. Desde la 005, las demás rutas públicas tienen el suyo
 *   (`LIMITES_PUBLICOS`, criterio 33): las lecturas, la cotización, el envío y la consulta de seguimiento, cada uno con su propio
 *   contador. Un `HEAD` cuenta como `GET`, en el mismo contador (criterio 49). Todas las claves son la clave de conexión de la IP del
 *   cliente (`claveDeLimite`, 027: `solicitud.ip` ya resuelta con `trust proxy`): una IPv4 por dirección y una IPv6 por bloque /64. Los
 *   contadores son el almacén en memoria de `@nestjs/throttler`, por instancia de la API (PO-6).
 *
 * Las rutas de academia (`/api/*` salvo estas y `/api/salud`) las protege `instalarProteccionDeAcademia`
 * (`modulos/autenticacion`).
 */
export function instalarProteccionDePrefijos(app: NestExpressApplication, prefijoApi: string): void {
  const sesion = app.get(SesionPlataformaService, { strict: false });
  const filtro = app.get(FiltroErrores, { strict: false });
  const almacenLimite = app.get<ThrottlerStorage>(ThrottlerStorage, { strict: false });
  const sesionesDeAcademia = app.get(SesionAcademiaService, { strict: false });
  const avisos = app.get(AvisosDeLimites, { strict: false });
  const limitadorDeIngreso = new LimitadorDeIngreso(almacenLimite, avisos);

  /** La clave de conexión de la petición (criterios 8 y 16); si la dirección no es una IP, cuenta con `sin-ip-valida` y se avisa (criterio 23). */
  function claveDeLaPeticion(solicitud: Request): string {
    const clave = claveDeLimite(solicitud);
    if (clave === SIN_IP_VALIDA) avisos.ipNoValida();
    return clave;
  }

  /**
   * ¿Es una petición de recepción (spec 007, criterios 33 a 35)? Trae una cookie `aq_sesion` válida de un `ADMIN` o una `SECRETARIA` activos,
   * sin cambio de contraseña pendiente, de la academia del nombre corto de la dirección. Si es así, la sesión queda en la petición
   * (`sesionDeRecepcion`) para el envío del formulario y la petición no suma en el contador. Cualquier otra cosa cuenta como siempre y nunca
   * responde 401 ni 403 por la cookie. Sin cookie no toca la base; con una firma inválida, tampoco.
   */
  async function esDeRecepcion(solicitud: Request): Promise<boolean> {
    if (!solicitud.headers.cookie) return false;
    const sesion = await sesionesDeAcademia.leerSesionDeRecepcion(solicitud);
    if (sesion === null) return false;
    const nombreCorto = /^\/([^/]+)/.exec(solicitud.path)?.[1];
    if (nombreCorto === undefined) return false;
    let deLaDireccion: string;
    try {
      deLaDireccion = decodeURIComponent(nombreCorto).toLowerCase();
    } catch {
      return false;
    }
    if (deLaDireccion !== sesion.academia.nombreCorto.toLowerCase()) return false;
    (solicitud as SolicitudDeRecepcion).sesionDeRecepcion = sesion;
    return true;
  }

  app.use(`/${prefijoApi}/a`, (solicitud: Request, respuesta: Response, siguiente: NextFunction) => {
    respuesta.setHeader('Cache-Control', CABECERA_SIN_CACHE);
    if (esIngresoAAcademia(solicitud)) {
      // Cada petición cuenta, sea cual sea su resultado y su academia; la que pasa del límite de peticiones o de fallos no llega a leer el cuerpo.
      limitadorDeIngreso.rechaza(claveDeLaPeticion(solicitud), respuesta).then(
        (rechazada) => {
          if (rechazada)
            responderError(filtro, new HttpException('Too Many Requests', 429), solicitud, respuesta, siguiente);
          else comprobarDireccion(solicitud, respuesta, siguiente);
        },
        (error: unknown) => responderError(filtro, error, solicitud, respuesta, siguiente),
      );
      return;
    }
    const publico = limiteDeRutaPublica(solicitud);
    if (publico) {
      // Cada petición cuenta, sea cual sea su resultado y su academia (también las que fallarían con 404 o 400); la que pasa del límite
      // no llega a leer el cuerpo ni a abrir una transacción.
      // La clave es la de conexión (005, criterio 59; 027, criterio 20): una IPv4 por dirección, una IPv6 por bloque /64.
      const conexion = claveDeLaPeticion(solicitud);
      const clave = `publico-${publico.nombre}:${conexion}`;
      // La recepción (007, criterio 33) no cuenta: se mira la cookie antes de contar. Las reglas `sinExencion` cuentan siempre.
      (publico.sinExencion ? Promise.resolve(false) : esDeRecepcion(solicitud))
        .then((recepcion) =>
          recepcion
            ? { isBlocked: false }
            : almacenLimite.increment(clave, publico.ttl, publico.limite, publico.ttl, `publico-${publico.nombre}`),
        )
        .then(
          (registro) => {
            if (registro.isBlocked) {
              avisos.bloqueo(publico.nombre, conexion, publico.ttl);
              responderError(filtro, new HttpException('Too Many Requests', 429), solicitud, respuesta, siguiente);
            } else comprobarDireccion(solicitud, respuesta, siguiente);
          },
          (error: unknown) => responderError(filtro, error, solicitud, respuesta, siguiente),
        );
      return;
    }
    comprobarDireccion(solicitud, respuesta, siguiente);
  });

  function comprobarDireccion(solicitud: Request, respuesta: Response, siguiente: NextFunction): void {
    // Una dirección con un `%` mal formado (`/a/%FF`) no puede ser un nombre corto: se responde igual que un nombre
    // inexistente, y no con el 400 genérico de Express.
    if (!esDireccionDecodificable(solicitud.path)) {
      responderError(filtro, new ErrorAcademiaNoEncontrada(), solicitud, respuesta, siguiente);
      return;
    }
    siguiente();
  }

  app.use(`/${prefijoApi}/plataforma`, (solicitud: Request, respuesta: Response, siguiente: NextFunction) => {
    respuesta.setHeader('Cache-Control', CABECERA_SIN_CACHE);
    if (esInicioDeSesion(solicitud)) {
      // Cada petición cuenta, sea cual sea su resultado; la que pasa del límite no llega a leer el cuerpo.
      const { ttl, limit } = LIMITE_INICIO_SESION;
      const conexion = claveDeLaPeticion(solicitud);
      almacenLimite.increment(`${REGLA_PLATAFORMA}:${conexion}`, ttl, limit, ttl, LIMITE_INICIO_SESION.name).then(
        (registro) => {
          if (registro.isBlocked) {
            avisos.bloqueo(REGLA_PLATAFORMA, conexion, ttl);
            responderError(filtro, new HttpException('Too Many Requests', 429), solicitud, respuesta, siguiente);
          } else siguiente();
        },
        (error: unknown) => responderError(filtro, error, solicitud, respuesta, siguiente),
      );
      return;
    }
    if (esRutaPublicaDeSesion(solicitud)) {
      siguiente();
      return;
    }
    sesion.autenticar(solicitud).then(
      () => siguiente(),
      (error: unknown) => responderError(filtro, error, solicitud, respuesta, siguiente),
    );
  });
}
