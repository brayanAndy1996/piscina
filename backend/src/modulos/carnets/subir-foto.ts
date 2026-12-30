import type { FotoTipo } from '@aquagestion/contratos';
import type { Request } from 'express';
import { tipoDeMedio } from '../../comun/http/cuerpo-imagen';

/** Los bytes y el tipo que dejó el lector binario (`cuerpo-imagen.ts`), que ya comprobó que el tipo es uno de `FOTO_TIPOS`. Sin cuerpo, un `Buffer` vacío (400). */
export function imagenDeLaSolicitud(solicitud: Request): { readonly cuerpo: Buffer; readonly tipo: FotoTipo } {
  const cuerpo: unknown = solicitud.body;
  return {
    cuerpo: Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.alloc(0),
    tipo: tipoDeMedio(solicitud.headers['content-type']) === 'image/png' ? 'image/png' : 'image/jpeg',
  };
}
