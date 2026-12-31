import { Inject, Injectable } from '@nestjs/common';
import type { FormaDeFondo } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { ErrorNegocio } from '../../comun/errores';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { tipoDeError } from '../../infraestructura/correo';
import { BaseDatos, type AcademiaResuelta } from '../../infraestructura/prisma';
import { coincideConLaVigente } from '../academias';

/** Lo que responde la dirección pública de un fondo: la imagen, o «sin cambios» si el navegador ya tiene la versión vigente. */
export type FondoPublico =
  | { readonly tipo: 'imagen'; readonly etag: string; readonly jpeg: Buffer }
  | { readonly tipo: 'sin-cambios'; readonly etag: string };

/** 404 `NO_ENCONTRADO`: sin imagen de esa forma o con un archivo que no se puede leer (la web deja el fondo liso). */
function fondoNoEncontrado(): ErrorNegocio {
  return new ErrorNegocio(404, 'NO_ENCONTRADO', 'No se encontró el recurso solicitado.');
}

/**
 * La dirección pública de las imágenes de fondo (spec 048b, criterios 30 a 33): `GET /api/a/{nombreCorto}/fondo/{forma}`. El archivo sale solo de la fila de `fondos_academia`
 * leída con la academia del nombre corto: la ruta no recibe ninguna clave, nombre de archivo, versión, id ni ruta del cliente, y el almacén vuelve a exigir la carpeta de esa
 * academia. Es de solo lectura: una transacción corta de la academia sin bloqueos y, después de cerrarla, el archivo.
 */
@Injectable()
export class FondoPublicoService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(ALMACEN_ARCHIVOS) private readonly almacen: AlmacenArchivos,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(FondoPublicoService.name);
  }

  async obtener(
    academia: AcademiaResuelta,
    forma: FormaDeFondo,
    ifNoneMatch: string | undefined,
  ): Promise<FondoPublico> {
    const filas = await this.baseDatos.conAcademia(
      academia.id,
      (tx) =>
        tx.cliente.$queryRaw<{ clave: string; version: string }[]>`
        SELECT clave, version::text AS version FROM fondos_academia
         WHERE academia_id = ${tx.academiaId}::uuid AND forma = ${forma} AND clave IS NOT NULL`,
    );
    const fila = filas[0];
    if (!fila) throw fondoNoEncontrado();

    const etag = `"${fila.version}"`;
    if (coincideConLaVigente(ifNoneMatch, etag)) return { tipo: 'sin-cambios', etag };

    try {
      return { tipo: 'imagen', etag, jpeg: await this.almacen.leer(academia.id, fila.clave) };
    } catch (error) {
      // Nunca la clave ni la ruta (el error del almacén las lleva): solo la academia y el tipo del error.
      this.registro.warn(
        { academiaId: academia.id, error: { tipo: tipoDeError(error) } },
        'No se pudo leer la imagen de fondo de la academia',
      );
      throw fondoNoEncontrado();
    }
  }
}
