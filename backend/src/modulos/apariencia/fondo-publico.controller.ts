import { Controller, Get, Headers, Param, Res } from '@nestjs/common';
import type { FormaDeFondo } from '@aquagestion/contratos';
import type { Response } from 'express';
import type { AcademiaResuelta } from '../../infraestructura/prisma';
import { ResolverAcademiaPipe } from '../academias';
import { FondoPublicoService } from './fondo-publico.service';

/**
 * `GET` y `HEAD /api/a/{nombreCorto}/fondo/{forma}` (spec 048b, criterios 30 y 31): la imagen vigente de esa forma, sin sesión. El único parámetro es el nombre corto: las dos
 * formas son rutas literales (cualquier otra cosa es un 404 sin tocar la base) y la consulta se ignora. Responde con el objeto de Express (sin el serializador JSON) con una `ETag`
 * fuerte `"{version}"` y `Cache-Control: no-cache`, como el logo: un cambio o una suspensión se ven en la siguiente carga. `HEAD` lo atiende Express con este mismo manejador.
 */
@Controller('a')
export class FondoPublicoController {
  constructor(private readonly servicio: FondoPublicoService) {}

  @Get(':nombreCorto/fondo/escritorio')
  escritorio(
    @Param('nombreCorto', ResolverAcademiaPipe) academia: AcademiaResuelta,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.responder(academia, 'escritorio', ifNoneMatch, respuesta);
  }

  @Get(':nombreCorto/fondo/celular')
  celular(
    @Param('nombreCorto', ResolverAcademiaPipe) academia: AcademiaResuelta,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.responder(academia, 'celular', ifNoneMatch, respuesta);
  }

  private async responder(
    academia: AcademiaResuelta,
    forma: FormaDeFondo,
    ifNoneMatch: string | undefined,
    respuesta: Response,
  ): Promise<void> {
    const fondo = await this.servicio.obtener(academia, forma, ifNoneMatch);
    // El middleware de `/api/a` puso `no-store` en toda respuesta: la imagen y el 304 llevan `no-cache`.
    respuesta.setHeader('Cache-Control', 'no-cache');
    respuesta.setHeader('ETag', fondo.etag);
    if (fondo.tipo === 'sin-cambios') {
      respuesta.status(304).end();
      return;
    }
    respuesta.setHeader('Content-Type', 'image/jpeg');
    respuesta.setHeader('X-Content-Type-Options', 'nosniff');
    respuesta.setHeader('Content-Disposition', 'inline; filename="fondo.jpg"');
    respuesta.setHeader('Content-Length', String(fondo.jpeg.length));
    respuesta.status(200).end(fondo.jpeg);
  }
}
