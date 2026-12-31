import { HttpException } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { FOTO_TAMANO_MAXIMO, FOTO_TIPOS, puede } from '@aquagestion/contratos';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { SolicitudDeAcademia } from '../../modulos/autenticacion/tipos';
import { ErrorNegocio } from '../errores';
import { FiltroErrores } from '../filtros/filtro-errores';
import { responderError } from '../filtros/responder-error';

/** `PUT /api/a/{nombreCorto}/solicitudes/foto`, con o sin barra final y sin distinguir mayúsculas (como el enrutador de Express). */
const RUTA_DE_LA_FOTO = /^\/a\/[^/]+\/solicitudes\/foto\/?$/i;

/** `PUT /api/a/{nombreCorto}/solicitudes/comprobante` (007b, criterio 36), con las mismas reglas de dirección que la foto. */
const RUTA_DEL_COMPROBANTE = /^\/a\/[^/]+\/solicitudes\/comprobante\/?$/i;

/** `PUT /api/alumnos/{id}/foto` (008b, criterio 22): la foto de un alumno desde el panel. El `{id}` es cualquier segmento: lo valida el servicio. */
const RUTA_FOTO_ALUMNO_PANEL = /^\/alumnos\/[^/]+\/foto\/?$/i;

/** `PUT /api/solicitudes/{id}/foto` (008b, criterio 23): la foto de la solicitud desde el panel. */
const RUTA_FOTO_SOLICITUD_PANEL = /^\/solicitudes\/[^/]+\/foto\/?$/i;

/** `PUT /api/mi-carnet-entrenador/foto` (047a, criterio 9): el entrenador sube su propia foto. No lleva ningún segmento variable. */
const RUTA_MI_FOTO_DE_ENTRENADOR = /^\/mi-carnet-entrenador\/foto\/?$/i;

/** `PUT /api/carnets/entrenadores/{id}/foto` (047a, criterio 10): la foto de un entrenador que pone el personal. El `{id}` es cualquier segmento: lo valida el servicio. */
const RUTA_FOTO_DE_ENTRENADOR_DEL_PERSONAL = /^\/carnets\/entrenadores\/[^/]+\/foto\/?$/i;

/** `PUT /api/alumnos/{id}/renovacion/comprobante` (010a, criterio 7): el comprobante de la renovación de una mensualidad, con sesión. */
const RUTA_COMPROBANTE_RENOVACION = /^\/alumnos\/[^/]+\/renovacion\/comprobante\/?$/i;

/** `PUT /api/clases-particulares/{id}/comprobante` (016a, criterio 21): el comprobante de Yape o transferencia de una clase particular, con sesión. */
const RUTA_COMPROBANTE_CLASE_PARTICULAR = /^\/clases-particulares\/[^/]+\/comprobante\/?$/i;

/** `PUT /api/solicitudes/{id}/comprobante` (023a, criterio 4): el comprobante de Yape o transferencia de una solicitud, que registra recepción con sesión. */
const RUTA_COMPROBANTE_SOLICITUD_PANEL = /^\/solicitudes\/[^/]+\/comprobante\/?$/i;

/** `POST /api/multimedia/alumnos/{id}` (014a, criterio 10): una foto del alumno del mes, con sesión. El `{id}` es cualquier segmento: lo valida el servicio. */
const RUTA_MULTIMEDIA = /^\/multimedia\/alumnos\/[^/]+\/?$/i;

/** `PUT /api/configuracion/logo` (022a, criterio 5): el logo de la academia de la sesión, con sesión y `CONFIGURAR_ACADEMIA`. No lleva ningún segmento variable. */
const RUTA_LOGO = /^\/configuracion\/logo\/?$/i;

/** `PUT /api/configuracion/qr-yape` (lote 037b, criterio 6.2): el QR de Yape de la academia de la sesión, con las mismas reglas que el logo. */
const RUTA_QR_YAPE = /^\/configuracion\/qr-yape\/?$/i;

/**
 * `PUT /api/plataforma/academias/{id}/apariencia/fondos/{forma}` (048b, criterio 22): una imagen de fondo que sube el Superadmin. Es el primer cuerpo binario bajo
 * `/api/plataforma`: no lleva permiso de la matriz porque el middleware de ese prefijo ya respondió 401 sin sesión de plataforma antes de llegar aquí.
 */
const RUTA_FONDO_DE_ACADEMIA = /^\/plataforma\/academias\/[^/]+\/apariencia\/fondos\/(?:escritorio|celular)\/?$/i;

/** Todo lo que cuelga de `…/apariencia/fondos`, también las formas que no existen: su cuerpo lo lee el lector de imagen o nadie. */
const RUTA_BAJO_LOS_FONDOS = /^\/plataforma\/academias\/[^/]+\/apariencia\/fondos(?:\/.*)?$/i;

/** El mismo mensaje para todo `IMAGEN_NO_VALIDA`: nada distingue por qué se rechazó una imagen (criterio 34). */
export const MENSAJE_IMAGEN_NO_VALIDA = 'La imagen no es válida. Sube una foto en JPEG o PNG de buen tamaño.';

/** 400 `IMAGEN_NO_VALIDA` sin `detalles`: el único cuerpo de todo rechazo de la imagen (criterio 34). */
export function imagenNoValida(): ErrorNegocio {
  return new ErrorNegocio(400, 'IMAGEN_NO_VALIDA', MENSAJE_IMAGEN_NO_VALIDA);
}

/** ¿Es la subida de la foto de la solicitud? `rutaBajoElPrefijo` es la ruta sin `/api` (`/a/delfines/solicitudes/foto`). */
export function esSubidaDeFoto(metodo: string, rutaBajoElPrefijo: string): boolean {
  return metodo === 'PUT' && RUTA_DE_LA_FOTO.test(rutaBajoElPrefijo);
}

/** ¿Es la subida del comprobante de pago de la solicitud (007b)? `rutaBajoElPrefijo` es la ruta sin `/api`. */
export function esSubidaDeComprobante(metodo: string, rutaBajoElPrefijo: string): boolean {
  return metodo === 'PUT' && RUTA_DEL_COMPROBANTE.test(rutaBajoElPrefijo);
}

/** ¿Es la subida de la foto de un alumno o de una solicitud desde el panel (008b)? Son rutas con sesión: `rutaBajoElPrefijo` es la ruta sin `/api`. */
export function esSubidaDeFotoDelPanel(metodo: string, rutaBajoElPrefijo: string): boolean {
  return (
    metodo === 'PUT' &&
    (RUTA_FOTO_ALUMNO_PANEL.test(rutaBajoElPrefijo) || RUTA_FOTO_SOLICITUD_PANEL.test(rutaBajoElPrefijo))
  );
}

/** ¿Es la subida de la foto propia del entrenador (047a)? Es una ruta con sesión: `rutaBajoElPrefijo` es la ruta sin `/api`. */
export function esSubidaDeMiFotoDeEntrenador(metodo: string, rutaBajoElPrefijo: string): boolean {
  return metodo === 'PUT' && RUTA_MI_FOTO_DE_ENTRENADOR.test(rutaBajoElPrefijo);
}

/** ¿Es la subida de la foto de un entrenador por el personal (047a)? Es una ruta con sesión: `rutaBajoElPrefijo` es la ruta sin `/api`. */
export function esSubidaDeFotoDeEntrenadorDelPersonal(metodo: string, rutaBajoElPrefijo: string): boolean {
  return metodo === 'PUT' && RUTA_FOTO_DE_ENTRENADOR_DEL_PERSONAL.test(rutaBajoElPrefijo);
}

/** ¿Es la subida del comprobante de la renovación de una mensualidad (010a)? Es una ruta con sesión: `rutaBajoElPrefijo` es la ruta sin `/api`. */
export function esSubidaDeComprobanteDeRenovacion(metodo: string, rutaBajoElPrefijo: string): boolean {
  return metodo === 'PUT' && RUTA_COMPROBANTE_RENOVACION.test(rutaBajoElPrefijo);
}

/** ¿Es la subida del comprobante de una clase particular (016a)? Es una ruta con sesión: `rutaBajoElPrefijo` es la ruta sin `/api`. */
export function esSubidaDeComprobanteDeClaseParticular(metodo: string, rutaBajoElPrefijo: string): boolean {
  return metodo === 'PUT' && RUTA_COMPROBANTE_CLASE_PARTICULAR.test(rutaBajoElPrefijo);
}

/** ¿Es la subida del comprobante de una solicitud desde el panel (023a)? Es una ruta con sesión: `rutaBajoElPrefijo` es la ruta sin `/api`. */
export function esSubidaDeComprobanteDeSolicitudDelPanel(metodo: string, rutaBajoElPrefijo: string): boolean {
  return metodo === 'PUT' && RUTA_COMPROBANTE_SOLICITUD_PANEL.test(rutaBajoElPrefijo);
}

/** ¿Es la subida de una foto de multimedia de un alumno (014a)? Es una ruta con sesión: `rutaBajoElPrefijo` es la ruta sin `/api`. */
export function esSubidaDeMultimedia(metodo: string, rutaBajoElPrefijo: string): boolean {
  return metodo === 'POST' && RUTA_MULTIMEDIA.test(rutaBajoElPrefijo);
}

/** ¿Es la subida del logo de la academia (022a)? Es una ruta con sesión: `rutaBajoElPrefijo` es la ruta sin `/api`. */
export function esSubidaDeLogo(metodo: string, rutaBajoElPrefijo: string): boolean {
  return metodo === 'PUT' && RUTA_LOGO.test(rutaBajoElPrefijo);
}

/** ¿Es la subida del QR de Yape de la academia (037b)? Es una ruta con sesión: `rutaBajoElPrefijo` es la ruta sin `/api`. */
export function esSubidaDeQrYape(metodo: string, rutaBajoElPrefijo: string): boolean {
  return metodo === 'PUT' && RUTA_QR_YAPE.test(rutaBajoElPrefijo);
}

/** ¿Es la subida de una imagen de fondo por el Superadmin (048b)? `rutaBajoElPrefijo` es la ruta sin `/api`. */
export function esSubidaDeFondo(metodo: string, rutaBajoElPrefijo: string): boolean {
  return metodo === 'PUT' && RUTA_FONDO_DE_ACADEMIA.test(rutaBajoElPrefijo);
}

/**
 * ¿Es una petición bajo `…/apariencia/fondos` cuyo cuerpo el lector JSON no debe tocar (048b, criterios 23 y 29)? El `DELETE` no lee el cuerpo, sea cual sea su tipo, y una forma que
 * no existe responde 404 (no un 400 por el tipo del cuerpo).
 */
export function esFondoSinCuerpoJson(metodo: string, rutaBajoElPrefijo: string): boolean {
  return (metodo === 'PUT' || metodo === 'DELETE') && RUTA_BAJO_LOS_FONDOS.test(rutaBajoElPrefijo);
}

/**
 * ¿Es una subida de imagen (la foto o el comprobante de la solicitud, públicos, o la foto y el comprobante de la renovación del panel)? Todas usan
 * el lector binario y no el lector JSON.
 */
export function esSubidaDeImagen(metodo: string, rutaBajoElPrefijo: string): boolean {
  return (
    esSubidaDeFoto(metodo, rutaBajoElPrefijo) ||
    esSubidaDeComprobante(metodo, rutaBajoElPrefijo) ||
    esSubidaDeFotoDelPanel(metodo, rutaBajoElPrefijo) ||
    esSubidaDeMiFotoDeEntrenador(metodo, rutaBajoElPrefijo) ||
    esSubidaDeFotoDeEntrenadorDelPersonal(metodo, rutaBajoElPrefijo) ||
    esSubidaDeComprobanteDeRenovacion(metodo, rutaBajoElPrefijo) ||
    esSubidaDeComprobanteDeClaseParticular(metodo, rutaBajoElPrefijo) ||
    esSubidaDeComprobanteDeSolicitudDelPanel(metodo, rutaBajoElPrefijo) ||
    esSubidaDeMultimedia(metodo, rutaBajoElPrefijo) ||
    esSubidaDeLogo(metodo, rutaBajoElPrefijo) ||
    esSubidaDeQrYape(metodo, rutaBajoElPrefijo) ||
    esSubidaDeFondo(metodo, rutaBajoElPrefijo)
  );
}

/** El tipo de medio de `Content-Type`: lo que va antes del `;`, recortado y en minúsculas (los parámetros se ignoran). */
export function tipoDeMedio(contentType: string | undefined): string {
  return (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
}

/** `Content-Encoding` solo puede faltar o ser `identity` (sin distinguir mayúsculas, con espacios en los extremos): sin descompresión. */
function codificacionAdmitida(valor: string | undefined): boolean {
  return valor === undefined || valor.trim().toLowerCase() === 'identity';
}

/** El `Content-Length` declarado, o `null` si falta o no es un número válido. */
function largoDeclarado(solicitud: Request): number | null {
  const crudo = solicitud.headers['content-length'];
  if (typeof crudo !== 'string' || !/^[0-9]+$/.test(crudo.trim())) return null;
  return Number(crudo);
}

/**
 * Lector binario de la foto de la solicitud y del comprobante de pago (spec 005b, criterio 34 b y c; PB3, PB4; 007b, criterio 37), fuera del
 * lector JSON. Actúa en `PUT /api/a/{nombreCorto}/solicitudes/foto` y `PUT /api/a/{nombreCorto}/solicitudes/comprobante` (los mismos tipos y
 * el mismo tamaño máximo) y, desde la 008b, en `PUT /api/alumnos/{id}/foto` y `PUT /api/solicitudes/{id}/foto`, que tienen sesión: ahí el
 * lector comprueba antes el permiso `REGISTRAR_INSCRIPCION_Y_COBRO` con la sesión que dejó el middleware y, sin él, no lee el cuerpo
 * (criterio 24 d). Desde la 010a también en `PUT /api/alumnos/{id}/renovacion/comprobante` (con sesión y el mismo permiso), desde la 016a en `PUT /api/clases-particulares/{id}/comprobante` (con sesión y `COBRAR_CLASE_PARTICULAR`: administrador y secretaria) y, desde la 014a, en
 * `PUT /api/solicitudes/{id}/comprobante` desde la 023a (con sesión y `REGISTRAR_INSCRIPCION_Y_COBRO`: recepción registra el Yape o la transferencia) y en
 * `POST /api/multimedia/alumnos/{id}` (con sesión y el permiso `SUBIR_MULTIMEDIA`: administrador y entrenador; la secretaria y el alumno no lo tienen, criterio 10 a) y, desde la 022a, en
 * `PUT /api/configuracion/logo` (con sesión y `CONFIGURAR_ACADEMIA`: solo el administrador) y, desde la 037b, en `PUT /api/configuracion/qr-yape` (igual que el logo). Desde la 047a, también en `PUT /api/mi-carnet-entrenador/foto` (con `MI_CARNET_DE_ENTRENADOR`) y `PUT /api/carnets/entrenadores/{id}/foto` (con `REGISTRAR_INSCRIPCION_Y_COBRO`). Desde la 048b, en `PUT /api/plataforma/academias/{id}/apariencia/fondos/{forma}`, que solo pide la sesión de plataforma que ya comprobó el middleware del prefijo. Se instala después de los límites por conexión (criterio 33, que cuentan antes de leer el
 * cuerpo) y antes del lector JSON, que deja esa ruta sin tocar (`noLeerCuerpoEn` de `crear-app.ts`). En este orden, la primera
 * comprobación que falla decide la respuesta, siempre antes de buscar la academia:
 *
 * 1. Tipo y codificación: el tipo de medio debe ser `image/jpeg` o `image/png` y `Content-Encoding` debe faltar o ser `identity` →
 *    si no, 400 `IMAGEN_NO_VALIDA`, sin leer el cuerpo.
 * 2. Tamaño: un `Content-Length` mayor que 5 242 880 bytes responde 413 `CARGA_EXCESIVA` sin leer nada; un cuerpo sin `Content-Length`
 *    deja de leerse al pasar el límite. Exactamente 5 242 880 bytes sigue adelante. Nunca se descomprime (`inflate: false`).
 *
 * El cuerpo queda en `req.body` como `Buffer` (sin cuerpo, `undefined`). Con un rechazo temprano se cierra la conexión, para no seguir
 * recibiendo un cuerpo que no se va a usar. Lo que sigue (academia, token, estado e imagen) lo decide `FotoService`.
 */
export function instalarLectorDeImagen(app: NestExpressApplication, prefijoApi: string): void {
  const filtro = app.get(FiltroErrores, { strict: false });
  const leer = express.raw({ type: () => true, limit: FOTO_TAMANO_MAXIMO, inflate: false });
  const tipos: readonly string[] = FOTO_TIPOS;

  const rechazar = (error: unknown, solicitud: Request, respuesta: Response, siguiente: NextFunction): void => {
    respuesta.setHeader('Connection', 'close');
    responderError(filtro, error, solicitud, respuesta, siguiente);
  };
  const demasiadoGrande = (): HttpException => new HttpException('Payload Too Large', 413);

  app.use(`/${prefijoApi}`, (solicitud: Request, respuesta: Response, siguiente: NextFunction) => {
    // Montado en `/api`: `path` ya es la ruta sin el prefijo.
    if (!esSubidaDeImagen(solicitud.method, solicitud.path)) {
      siguiente();
      return;
    }
    // La foto del panel tiene sesión: el middleware de las rutas de academia ya corrió (401, academia suspendida y cambio de contraseña
    // pendiente respondieron sin leer el cuerpo) y dejó la sesión. Sin el permiso, el cuerpo tampoco se lee: pasa para que el guard responda
    // el 403 `SIN_PERMISO` (con la conexión cerrada, para no seguir recibiendo un cuerpo que no se va a usar). Sin sesión (el middleware no se
    // instaló), igual: el guard responde 401 (008b, criterio 24 a y d).
    const permisoDeLaRuta = esSubidaDeMultimedia(solicitud.method, solicitud.path)
      ? 'SUBIR_MULTIMEDIA'
      : esSubidaDeMiFotoDeEntrenador(solicitud.method, solicitud.path)
        ? 'MI_CARNET_DE_ENTRENADOR'
        : esSubidaDeLogo(solicitud.method, solicitud.path) || esSubidaDeQrYape(solicitud.method, solicitud.path)
          ? 'CONFIGURAR_ACADEMIA'
          : esSubidaDeComprobanteDeClaseParticular(solicitud.method, solicitud.path)
            ? 'COBRAR_CLASE_PARTICULAR'
            : esSubidaDeFotoDelPanel(solicitud.method, solicitud.path) ||
                esSubidaDeFotoDeEntrenadorDelPersonal(solicitud.method, solicitud.path) ||
                esSubidaDeComprobanteDeRenovacion(solicitud.method, solicitud.path) ||
                esSubidaDeComprobanteDeSolicitudDelPanel(solicitud.method, solicitud.path)
              ? 'REGISTRAR_INSCRIPCION_Y_COBRO'
              : null;
    if (permisoDeLaRuta !== null) {
      const sesion = (solicitud as SolicitudDeAcademia).sesionAcademia;
      if (!sesion || !puede(sesion.usuario.rol, permisoDeLaRuta)) {
        respuesta.setHeader('Connection', 'close');
        siguiente();
        return;
      }
    }
    if (
      !tipos.includes(tipoDeMedio(solicitud.headers['content-type'])) ||
      !codificacionAdmitida(solicitud.headers['content-encoding'])
    ) {
      rechazar(imagenNoValida(), solicitud, respuesta, siguiente);
      return;
    }
    const largo = largoDeclarado(solicitud);
    if (largo !== null && largo > FOTO_TAMANO_MAXIMO) {
      rechazar(demasiadoGrande(), solicitud, respuesta, siguiente);
      return;
    }
    leer(solicitud, respuesta, (error?: unknown) => {
      if (error === undefined || error === null) {
        siguiente();
        return;
      }
      // Un cuerpo que pasa del límite (sin `Content-Length`) es 413; cualquier otro fallo del lector (cuerpo cortado, largo que no
      // coincide) es una imagen que no sirve.
      const tipo = (error as { type?: unknown }).type;
      rechazar(tipo === 'entity.too.large' ? demasiadoGrande() : imagenNoValida(), solicitud, respuesta, siguiente);
    });
  });
}
