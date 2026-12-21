import type { Socket } from 'node:net';
import type { Request, Response } from 'express';

/**
 * `true` si la conexión de una descarga ya se cerró (criterios 55 a y 55 h, DT-20): la respuesta se cerró sin terminar de enviarse, o el socket de
 * la petición está destruido, ya terminó su lectura (leyó el FIN del cliente) o ya no admite escritura. Con `httpAllowHalfOpen = false`, Node
 * responde a un FIN con `socket.end()`, así que una descarga viva nunca está en ese estado. No se mira la lectura de la petición
 * (`solicitud.readableEnded`, `solicitud.complete`: son `true` en cualquier `GET` ya leído) ni `solicitud.destroyed` solo: en Node 22 puede ser
 * `true` después de leer una petición sin cuerpo (plan 2.13). La condición es sobre el socket.
 */
export function conexionCerrada(solicitud: Request, respuesta: Response): boolean {
  const socket = solicitud.socket as Socket | null;
  return (
    respuesta.destroyed ||
    (respuesta.closed && !respuesta.writableFinished) ||
    socket?.destroyed === true ||
    socket?.readableEnded === true ||
    socket?.writable === false
  );
}
