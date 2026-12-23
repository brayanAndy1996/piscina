import type { Response } from 'express';
import type { PinoLogger } from 'nestjs-pino';
import { ErrorNegocio } from '../../comun/errores';
import type { AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { tipoDeError } from '../../infraestructura/correo';
import type { TransaccionAcademia } from '../../infraestructura/prisma';

// La lectura del QR de Yape (lote 037b, criterios 6.5 a 6.7), que comparten la imagen del personal, la imagen pública con el token y el aviso del seguimiento.

/** El único 404 del QR: el mismo cuerpo sin QR, con el archivo ilegible y, en la dirección pública, con un token que no sirve. */
export function qrNoEncontrado(): ErrorNegocio {
  return new ErrorNegocio(404, 'NO_ENCONTRADO', 'No se encontró el recurso solicitado.');
}

/** La clave del archivo del QR vigente de `tx.academiaId`, o `null` si no tiene. Sin bloqueos. */
export async function leerClaveDelQr(tx: TransaccionAcademia): Promise<string | null> {
  const filas = await tx.cliente.$queryRaw<{ clave: string }[]>`
    SELECT clave FROM qrs_yape_academia WHERE academia_id = ${tx.academiaId}::uuid AND clave IS NOT NULL`;
  return filas[0]?.clave ?? null;
}

/**
 * El PNG del QR vigente. `leerClave` lee la clave (o `null` si no corresponde mostrarlo) en su propia transacción corta, y el archivo se lee después de cerrarla. Entre las dos
 * lecturas el administrador pudo cambiar el QR, y el archivo anterior se borra al confirmar: si no se puede leer, se vuelve a leer la clave una sola vez y, si es otra, se sirve
 * esa. Un archivo vigente que no se puede leer es 404, con un aviso sin la clave ni la ruta (el error del almacén las lleva).
 */
export async function leerImagenDelQr(
  dependencias: { almacen: AlmacenArchivos; registro: PinoLogger },
  academiaId: string,
  leerClave: () => Promise<string | null>,
): Promise<Buffer> {
  const clave = await leerClave();
  if (clave === null) throw qrNoEncontrado();
  try {
    return await dependencias.almacen.leer(academiaId, clave);
  } catch (primerError) {
    let error = primerError;
    const vigente = await leerClave();
    if (vigente === null) throw qrNoEncontrado();
    if (vigente !== clave) {
      try {
        return await dependencias.almacen.leer(academiaId, vigente);
      } catch (segundoError) {
        error = segundoError;
      }
    }
    dependencias.registro.warn(
      { academiaId, error: { tipo: tipoDeError(error) } },
      'No se pudo leer el QR de Yape de la academia',
    );
    throw qrNoEncontrado();
  }
}

/** Responde la imagen con sus cabeceras (criterio 6.5), sin el serializador JSON: nadie la guarda en caché ni la usa desde otro origen. */
export function enviarImagenDelQr(respuesta: Response, png: Buffer): void {
  respuesta.setHeader('Content-Type', 'image/png');
  respuesta.setHeader('Cache-Control', 'no-store');
  respuesta.setHeader('X-Content-Type-Options', 'nosniff');
  respuesta.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  respuesta.setHeader('Content-Disposition', 'inline; filename="qr-yape.png"');
  respuesta.setHeader('Content-Length', String(png.length));
  respuesta.status(200).end(png);
}
