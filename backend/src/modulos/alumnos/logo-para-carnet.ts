import type { PinoLogger } from 'nestjs-pino';
import type { AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { tipoDeError } from '../../infraestructura/correo';

const MENSAJE_DE_LOGO = 'No se pudo leer el logo de la academia para el carnet';

/**
 * Los bytes del logo de la academia para el PDF del carnet (spec 022b, criterio 31), o `null` si la academia no tiene logo o el archivo no se puede leer (el PDF sale sin logo).
 * Se lee del almacén con la academia de la sesión y **fuera de toda transacción**, como la foto (DT-6 de la 008). Si falla, queda un `warn` solo con la academia y el tipo del
 * error: el mensaje del error lleva la ruta del archivo y la clave no se registra.
 */
export async function leerLogoParaCarnet(
  almacen: AlmacenArchivos,
  registro: PinoLogger,
  academiaId: string,
  clave: string | null,
): Promise<Buffer | null> {
  if (clave === null) return null;
  try {
    return await almacen.leer(academiaId, clave);
  } catch (error) {
    registro.warn({ academiaId, error: { tipo: tipoDeError(error) } }, MENSAJE_DE_LOGO);
    return null;
  }
}
