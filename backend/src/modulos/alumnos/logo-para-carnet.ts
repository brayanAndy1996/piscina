import { FOTO_PIXELES_MAXIMOS } from '@aquagestion/contratos';
import type { PinoLogger } from 'nestjs-pino';
import sharp from 'sharp';
import type { AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { tipoDeError } from '../../infraestructura/correo';

const MENSAJE_DE_LOGO = 'No se pudo leer el logo de la academia para el carnet';
const FIRMA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Firma de PNG y cada trozo (longitud, tipo, datos y CRC) dentro del archivo, hasta `IEND`. */
function esPngDeTrozosCompletos(bytes: Buffer): boolean {
  if (!bytes.subarray(0, FIRMA_PNG.length).equals(FIRMA_PNG)) return false;
  let posicion = FIRMA_PNG.length;
  while (posicion + 12 <= bytes.length) {
    const largo = bytes.readUInt32BE(posicion);
    if (largo > bytes.length - posicion - 12) return false;
    if (bytes.toString('latin1', posicion + 4, posicion + 8) === 'IEND') return true;
    posicion += 12 + largo;
  }
  return false;
}

/**
 * Los bytes del logo de la academia para el PDF del carnet (spec 022b, criterio 31), o `null` si la academia no tiene logo o el archivo no se puede leer (el PDF sale sin logo).
 * Se lee del almacén con la academia de la sesión y **fuera de toda transacción**, como la foto (DT-6 de la 008). Si falla, queda un `warn` solo con la academia y el tipo del
 * error: el mensaje del error lleva la ruta del archivo y la clave no se registra.
 *
 * «No se puede leer» incluye un archivo dañado (047, «Sin logo»), por eso se decodifica entero antes de entregarlo: `pdfkit` descomprime un PNG con transparencia en una llamada
 * de retorno, donde un error no se puede atrapar y tumba el proceso; y sin transparencia lo copia tal cual al PDF, que sale con un dorso vacío. Además se revisan los trozos
 * del PNG, porque `sharp` acepta longitudes imposibles que a `pdfkit` lo dejan en un bucle sin fin. Los bytes se entregan sin tocar.
 */
export async function leerLogoParaCarnet(
  almacen: AlmacenArchivos,
  registro: PinoLogger,
  academiaId: string,
  clave: string | null,
): Promise<Buffer | null> {
  if (clave === null) return null;
  try {
    const bytes = await almacen.leer(academiaId, clave);
    if (!esPngDeTrozosCompletos(bytes)) throw new TypeError('El logo no es un PNG de trozos completos');
    await sharp(bytes, { failOn: 'warning', limitInputPixels: FOTO_PIXELES_MAXIMOS }).raw().toBuffer();
    return bytes;
  } catch (error) {
    registro.warn({ academiaId, error: { tipo: tipoDeError(error) } }, MENSAJE_DE_LOGO);
    return null;
  }
}
