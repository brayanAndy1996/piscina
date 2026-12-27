import type { Socket } from 'node:net';
import { HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { PinoLogger } from 'nestjs-pino';
import { errorParaRegistro } from '../../../infraestructura/prisma';
import { conexionCerrada, esErrorDeAborto } from '../../caja';
import type { ArchivoExportado } from './exportacion.service';
import { cortarSiNoAvanza, PLAZO_DE_ENVIO_MS } from './plazos';

/**
 * Atiende la descarga de un archivo armado en memoria y abandonable (spec 033, criterio 37; calcado del PDF del cierre, 006b criterios 51 y 55). Lo reutilizan la 034 y la 036.
 *
 * Al entrar se mira si la conexión ya se cerró y, en el mismo paso síncrono, se escucha el `close` de la respuesta y del socket (una petición en pipelining): si el cliente
 * corta antes de que la respuesta termine de enviarse, se activa la señal que `generar` pasa a la cola y al generador. Esa descarga no escribe nada, no audita y no se
 * registra como un 500: a lo sumo, una línea `info`. Las cabeceras se escriben con el `Buffer` ya completo (si el generador falla, el error sube antes de escribir nada y
 * el filtro global responde el 500 JSON). Antes de escribir se vuelve a mirar la conexión, sin un `await` entre la comprobación y la escritura. Los oyentes se quitan siempre.
 * Un cliente que deja de recibir durante `PLAZO_DE_ENVIO_MS` pierde la conexión: así el archivo no queda en memoria sin fin (044, criterio 13).
 */
export async function atenderDescarga(opciones: {
  readonly solicitud: Request;
  readonly respuesta: Response;
  readonly registro: PinoLogger;
  readonly contexto: { readonly usuarioId: string; readonly academiaId: string };
  readonly generar: (senal: AbortSignal) => Promise<ArchivoExportado>;
}): Promise<void> {
  const { solicitud, respuesta, registro, contexto } = opciones;
  const controlador = new AbortController();
  const socket = solicitud.socket as Socket | null;
  if (conexionCerrada(solicitud, respuesta)) {
    registro.info(contexto, 'Descarga de un reporte abandonada antes de empezar');
    return;
  }
  const abandonada = (): boolean => controlador.signal.aborted || conexionCerrada(solicitud, respuesta);
  const cortar = (): void => {
    if (!respuesta.writableFinished) controlador.abort();
  };
  respuesta.once('close', cortar);
  socket?.once('close', cortar);
  try {
    const archivo = await opciones.generar(controlador.signal);
    if (abandonada()) {
      controlador.abort();
      registro.info(contexto, 'Descarga de un reporte abandonada por el cliente');
      return;
    }
    respuesta.status(200);
    respuesta.setHeader('Content-Type', archivo.tipo);
    respuesta.setHeader('Content-Disposition', `attachment; filename="${archivo.nombreArchivo}"`);
    respuesta.setHeader('Content-Length', String(archivo.contenido.length));
    respuesta.setHeader('Cache-Control', 'no-store');
    cortarSiNoAvanza(respuesta, PLAZO_DE_ENVIO_MS);
    respuesta.end(archivo.contenido);
  } catch (error) {
    // Con la conexión cerrada nunca se escribe en la respuesta, tampoco un JSON de error: el error no llega al filtro global.
    if (!abandonada()) throw error;
    controlador.abort();
    if (esErrorDeAborto(error) || (error instanceof HttpException && error.getStatus() < 500)) {
      registro.info(contexto, 'Descarga de un reporte abandonada por el cliente');
    } else {
      registro.error(
        { ...contexto, err: errorParaRegistro(error) },
        'Error al generar el archivo de una descarga abandonada',
      );
    }
  } finally {
    respuesta.off('close', cortar);
    socket?.off('close', cortar);
  }
}
