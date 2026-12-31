import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule, type OpcionesApp } from './app.module';
import { esFondoSinCuerpoJson, esSubidaDeImagen, instalarLectorDeImagen } from './comun/http/cuerpo-imagen';
import { instalarLectorDeCuerpos } from './comun/http/cuerpos';
import { ERROR_NO_ENCONTRADO } from './comun/filtros/filtro-errores';
import { ENTORNO, type Entorno } from './infraestructura/entorno';
import { AvisosDeLimites, instalarProteccionDePrefijos } from './modulos/academias';
import { esCierreDeSesion, instalarProteccionDeAcademia } from './modulos/autenticacion';
import { instalarHeadSinRutasDeCaja, PREFIJOS_SIN_HEAD } from './modulos/caja';

/** Prefijo de toda la API: la web ocupa `/` y la API `/api` en el mismo dominio (D-25). */
export const PREFIJO_API = 'api';

/**
 * Configuración común de la aplicación HTTP: prefijo `/api`, cabeceras de `helmet`, sin CORS (la web y la API
 * comparten dominio), sin `X-Powered-By` ni ETag, y cierre ordenado. Las pruebas de integración la aplican a su
 * propia aplicación. Devuelve la aplicación ya inicializada.
 */
export async function configurarApp<T extends INestApplication>(app: T): Promise<T> {
  const express = app as unknown as NestExpressApplication;
  express.setGlobalPrefix(PREFIJO_API);
  // Proxies de confianza (spec 027, criterios 3 a 10): Express resuelve `req.ip` con la lista (solo `X-Forwarded-For`, de derecha a izquierda)
  // y toda la API la usa. Nunca `true` ni una cantidad de saltos. Se aplica antes de instalar los límites; una prueba puede cambiarla después.
  const entorno = express.get<Entorno>(ENTORNO, { strict: false });
  const proxiesDeConfianza = [...entorno.PROXIES_DE_CONFIANZA];
  express.set('trust proxy', proxiesDeConfianza.length > 0 ? proxiesDeConfianza : false);
  express
    .get(AvisosDeLimites, { strict: false })
    .arranque(proxiesDeConfianza.length, entorno.NODE_ENV === 'production');
  express.use(helmet());
  express.disable('x-powered-by');
  express.disable('etag');
  // Antes de `init()`: así se ejecutan antes que el lector del cuerpo y que las rutas de Nest (sesión y `no-store`).
  instalarProteccionDePrefijos(express, PREFIJO_API);
  // Las rutas de academia (todo `/api/*` salvo salud, plataforma y `/a`): sesión, academia activa y cambio obligatorio (spec 002).
  instalarProteccionDeAcademia(express, PREFIJO_API);
  // `HEAD` no existe en las rutas de la caja (spec 006b, criterio 50) ni en las de los pagos (007b, criterio 46): 404 como `PATCH`, para
  // cualquier rol, antes de las rutas de Nest.
  instalarHeadSinRutasDeCaja(express, PREFIJO_API, PREFIJOS_SIN_HEAD);
  // Después de los de los prefijos: sin sesión, 401 antes de mirar el cuerpo; el tipo de contenido se rechaza antes de
  // leerlo y el lector JSON es el único (criterios 74 y 75).
  // La foto de la solicitud (`PUT /api/a/{nombreCorto}/solicitudes/foto`, 005b), el comprobante de pago (`…/solicitudes/comprobante`, 007b) y,
  // desde la 008b, la foto del panel (`PUT /api/alumnos/{id}/foto` y `PUT /api/solicitudes/{id}/foto`, con sesión) tienen su propio lector
  // binario, que decide el tipo, la codificación y el tamaño antes de buscar la academia (en las del panel, tras la sesión y solo si el rol
  // tiene el permiso); va después de los límites por conexión (que cuentan antes de leer el cuerpo) y antes del lector JSON, que no las toca.
  instalarLectorDeImagen(express, PREFIJO_API);
  // `DELETE /api/sesion` no lee el cuerpo: cierra la sesión con cualquier cuerpo (criterio 54). Tampoco las fotos ni el comprobante, que ya lo leyó el suyo, ni las imágenes de fondo (048b).
  instalarLectorDeCuerpos(
    express,
    PREFIJO_API,
    (solicitud, ruta) =>
      esCierreDeSesion(solicitud.method, ruta) ||
      esSubidaDeImagen(solicitud.method, ruta) ||
      esFondoSinCuerpoJson(solicitud.method, ruta),
  );
  express.enableShutdownHooks();
  await express.init();
  // Nest solo atiende lo que está bajo el prefijo `/api`: lo demás (por ejemplo `GET /salud`) lo contesta aquí,
  // después de las rutas de Nest, con el mismo formato de error.
  express.use((_solicitud: Request, respuesta: Response) => {
    respuesta.status(404).json(ERROR_NO_ENCONTRADO);
  });
  return app;
}

/** Crea la aplicación de producción y desarrollo. No escucha: eso lo hace `main.ts`. */
export async function crearApp(entorno: Entorno, opciones: OpcionesApp = {}): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.registrar(entorno, opciones), {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  return configurarApp(app);
}
