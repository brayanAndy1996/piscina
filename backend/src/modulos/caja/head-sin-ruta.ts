import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { FiltroErrores } from '../../comun/filtros/filtro-errores';
import { responderError } from '../../comun/filtros/responder-error';
import { noEncontrado } from './errores';

/**
 * Las direcciones bajo `/api` sin `HEAD`: la caja (006), los pagos (007b, DT-9 de 006), los alumnos y el carnet (008a, criterio 18; también la
 * renovación de la 010a, que cuelga de `/alumnos`), la asistencia (009a, criterio 18) y las mensualidades y las matrículas (010: el listado y el
 * cambio de horario de la 010b y la 010c), el panel del alumno (011, criterio 16), el del entrenador (012, criterio 18: `/mi-horario` y `/mis-alumnos`) y los cambios de nivel (013, criterio 25: `/cambios-de-nivel`; las evaluaciones cuelgan de `/mis-alumnos`, `/alumnos` y `/mi-panel`) y las fotos (014, criterio 26: `/multimedia`; el consentimiento y la galería cuelgan de `/alumnos` y `/mi-panel`) y las clases particulares (016, criterio 4: `/clases-particulares`) y los días de cierre (017a, criterio 4: `/cierres`) y las clases recuperables (018a, criterio 2: `/clases-recuperables`; la ficha cuelga de `/alumnos` y el panel, de `/mi-panel`) y la agenda de recuperación (018b, criterio 25: `/recuperaciones-agendadas`) y los pagos a entrenadores (019, criterio 4: `/pagos-entrenadores` y `/mis-pagos`) y el dashboard del administrador (032, criterio 1: `/dashboard`) y los reportes de dinero (033, criterio 2: `/reportes`) y la cuenta del alumno (043a: `/mi-cuenta`) y «Clases por completar» (045b, criterio 31: `/clases-por-completar`) y la auditoría (036, criterio 3: `/auditoria`) y los carnets (047a: `/mi-carnet-entrenador` y `/carnets`).
 */
export const PREFIJOS_SIN_HEAD: readonly string[] = [
  '/cajas',
  '/pagos',
  '/alumnos',
  '/mi-carnet',
  // El carnet del entrenador y las rutas de carnets (047a, criterio 8): `HEAD` no lee fotos ni arma PDF.
  '/mi-carnet-entrenador',
  '/carnets',
  '/mi-panel',
  '/mi-horario',
  '/mis-alumnos',
  '/asistencias',
  // La asistencia de los entrenadores (035a, criterio 20): el prefijo de arriba no la cubre.
  '/asistencias-entrenadores',
  '/mensualidades',
  '/matriculas',
  '/cambios-de-nivel',
  '/multimedia',
  '/clases-particulares',
  '/cierres',
  '/clases-recuperables',
  '/recuperaciones-agendadas',
  '/pagos-entrenadores',
  '/mis-pagos',
  '/dashboard',
  '/reportes',
  // La imagen del QR de Yape para recepción (037b, criterio 6.5): `HEAD` no lee el archivo.
  '/qr-yape',
  // La bandeja de aprobaciones y «Mis propuestas» (041a, criterio 30).
  '/aprobaciones',
  '/mis-propuestas',
  // La cuenta del alumno (043a, criterio 17).
  '/mi-cuenta',
  // «Clases por completar» (045b, criterio 31). El aviso del alumno cuelga de `/mi-panel`.
  '/clases-por-completar',
  // La consulta de la auditoría (036, criterio 3): tampoco sus opciones ni su detalle.
  '/auditoria',
];

/**
 * Cada prefijo y lo que cuelga de él, con o sin barra final, sin distinguir mayúsculas (como el enrutador). Los caracteres especiales de las
 * expresiones regulares del prefijo se escapan.
 */
function patronDeLosPrefijos(prefijos: readonly string[]): RegExp {
  const alternativas = prefijos.map((prefijo) => prefijo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return new RegExp(`^(?:${alternativas})(?:/.*)?$`, 'i');
}

/**
 * `HEAD` no existe en las rutas de la caja ni en las de los pagos (spec 006b, criterio 50; amplía el criterio 23 y PQ15; DT-9; 007b, criterio
 * 46: `/api/pagos`, con el comprobante y la bandeja). Express atiende un `HEAD` con el
 * manejador del `GET` de la misma dirección: sin esto, `HEAD /api/cajas/{id}/cierres/{numero}/pdf` generaría el PDF y las otras tres lecturas
 * de la caja (`/api/cajas`, `/api/cajas/actual` y `/api/cajas/{id}`) se ejecutarían sin sus cabeceras de descarga ni su cuerpo.
 *
 * Es un middleware de Express y no `@Head()` en el controlador porque debe responder igual que `PATCH` sobre esas direcciones (404
 * `NO_ENCONTRADO`) para cualquier rol: con `@Head()` pasaría por el guard de permisos y el `ENTRENADOR` recibiría 403. Se instala en
 * `configurarApp` después de `instalarProteccionDeAcademia` (sin sesión, con el cambio de contraseña pendiente o con la academia suspendida
 * responde lo mismo que `PATCH`, porque esa protección ya respondió) y antes de que Nest registre sus rutas. Responde con el filtro de errores:
 * el mismo JSON y las mismas cabeceras (`no-store`) del 404 de siempre, sin cuerpo (un `HEAD` nunca lo tiene) y sin tocar el servicio, la base,
 * el generador del PDF ni la auditoría.
 */
export function instalarHeadSinRutasDeCaja(
  app: NestExpressApplication,
  prefijoApi: string,
  prefijos: readonly string[] = PREFIJOS_SIN_HEAD,
): void {
  const filtro = app.get(FiltroErrores, { strict: false });
  const rutaSinHead = patronDeLosPrefijos(prefijos);

  app.use(`/${prefijoApi}`, (solicitud: Request, respuesta: Response, siguiente: NextFunction) => {
    if (solicitud.method === 'HEAD' && rutaSinHead.test(solicitud.path)) {
      responderError(filtro, noEncontrado(), solicitud, respuesta, siguiente);
      return;
    }
    siguiente();
  });
}
