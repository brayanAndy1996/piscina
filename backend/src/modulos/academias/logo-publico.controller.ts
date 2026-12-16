import { Controller, Get, Headers, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { AcademiaResuelta } from '../../infraestructura/prisma';
import { LogoPublicoService } from './logo-publico.service';
import { ResolverAcademiaPipe } from './resolver-academia.pipe';

/**
 * `GET` y `HEAD /api/a/{nombreCorto}/logo` (spec 022a, criterios 14 a 20): el logo vigente de la academia, sin sesión. El único parámetro es el nombre corto: la consulta se ignora y
 * ninguna otra dirección debajo de esta existe. Responde con el objeto de Express (sin el serializador JSON) con una `ETag` fuerte `"{version}"` y `Cache-Control: no-cache`:
 * el navegador puede guardar la imagen pero pregunta cada vez, así que un cambio o una suspensión se ven en la siguiente carga. `HEAD` lo atiende Express con este mismo manejador.
 */
@Controller('a')
export class LogoPublicoController {
  constructor(private readonly servicio: LogoPublicoService) {}

  @Get(':nombreCorto/logo')
  async obtener(
    @Param('nombreCorto', ResolverAcademiaPipe) academia: AcademiaResuelta,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res() respuesta: Response,
  ): Promise<void> {
    const logo = await this.servicio.obtener(academia, ifNoneMatch);
    // El middleware de `/api/a` puso `no-store` en toda respuesta: la imagen y el 304 llevan `no-cache`.
    respuesta.setHeader('Cache-Control', 'no-cache');
    respuesta.setHeader('ETag', logo.etag);
    if (logo.tipo === 'sin-cambios') {
      respuesta.status(304).end();
      return;
    }
    respuesta.setHeader('Content-Type', 'image/png');
    respuesta.setHeader('X-Content-Type-Options', 'nosniff');
    respuesta.setHeader('Content-Disposition', 'inline; filename="logo.png"');
    respuesta.setHeader('Content-Length', String(logo.png.length));
    respuesta.status(200).end(logo.png);
  }
}
