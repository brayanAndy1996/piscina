import type { Response } from 'express';

/**
 * Responde los bytes de una foto o de su miniatura (spec 014, criterio 19): `image/jpeg` con las cabeceras de una imagen que no se guarda en ninguna caché ni se interpreta como
 * otra cosa, y que ningún otro origen puede incrustar (como `GET /api/pagos/{id}/comprobante`, 007b).
 */
export function responderConImagen(respuesta: Response, imagen: Buffer): void {
  respuesta.setHeader('Content-Type', 'image/jpeg');
  respuesta.setHeader('Cache-Control', 'no-store');
  respuesta.setHeader('X-Content-Type-Options', 'nosniff');
  respuesta.setHeader('Content-Disposition', 'inline');
  respuesta.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  respuesta.setHeader('Content-Length', String(imagen.length));
  respuesta.status(200).end(imagen);
}
