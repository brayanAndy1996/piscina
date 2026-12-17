import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ErrorNegocio } from '../../comun/errores';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { tipoDeError } from '../../infraestructura/correo';
import { BaseDatos, type AcademiaResuelta } from '../../infraestructura/prisma';

/** Lo que responde la dirección pública del logo: la imagen, o «sin cambios» si el navegador ya tiene la versión vigente. */
export type LogoPublico =
  | { readonly tipo: 'imagen'; readonly etag: string; readonly png: Buffer }
  | { readonly tipo: 'sin-cambios'; readonly etag: string };

/** 404 `NO_ENCONTRADO`: academia sin logo o con un archivo que no se puede leer (la web muestra el distintivo genérico). */
function logoNoEncontrado(): ErrorNegocio {
  return new ErrorNegocio(404, 'NO_ENCONTRADO', 'No se encontró el recurso solicitado.');
}

/**
 * ¿Alguna de las `ETag` de `If-None-Match` es la vigente? Comparación débil, como manda la norma para `If-None-Match`: se ignora `W/`. `*` coincide con cualquier versión
 * existente. Una lista se separa por comas; lo que no tiene la forma de una `ETag` entre comillas nunca coincide.
 */
export function coincideConLaVigente(ifNoneMatch: string | undefined, etag: string): boolean {
  if (ifNoneMatch === undefined) return false;
  for (const candidata of ifNoneMatch.split(',')) {
    const valor = candidata.trim();
    if (valor === '*') return true;
    if ((valor.startsWith('W/') ? valor.slice(2) : valor) === etag) return true;
  }
  return false;
}

/**
 * La dirección pública del logo (spec 022a, criterios 14 a 20): `GET /api/a/{nombreCorto}/logo`. El archivo sale solo de la fila de `logos_academia` leída con la academia del nombre
 * corto: la ruta no recibe ninguna clave, nombre de archivo, versión, id ni ruta del cliente, y el almacén vuelve a exigir la carpeta de esa academia. Es de solo lectura: una transacción
 * corta de la academia sin bloqueos y, después de cerrarla, el archivo.
 */
@Injectable()
export class LogoPublicoService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(ALMACEN_ARCHIVOS) private readonly almacen: AlmacenArchivos,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(LogoPublicoService.name);
  }

  async obtener(academia: AcademiaResuelta, ifNoneMatch: string | undefined): Promise<LogoPublico> {
    const filas = await this.baseDatos.conAcademia(
      academia.id,
      (tx) =>
        tx.cliente.$queryRaw<{ clave: string; version: string }[]>`
        SELECT clave, version::text AS version FROM logos_academia
         WHERE academia_id = ${tx.academiaId}::uuid AND clave IS NOT NULL`,
    );
    const fila = filas[0];
    if (!fila) throw logoNoEncontrado();

    const etag = `"${fila.version}"`;
    if (coincideConLaVigente(ifNoneMatch, etag)) return { tipo: 'sin-cambios', etag };

    try {
      return { tipo: 'imagen', etag, png: await this.almacen.leer(academia.id, fila.clave) };
    } catch (error) {
      // Nunca la clave ni la ruta (el error del almacén las lleva): solo la academia y el tipo del error.
      this.registro.warn(
        { academiaId: academia.id, error: { tipo: tipoDeError(error) } },
        'No se pudo leer el logo de la academia',
      );
      throw logoNoEncontrado();
    }
  }
}
