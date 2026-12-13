import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { EstadoCorreo } from '@aquagestion/contratos';
import type { Response } from 'express';
import { correoActivo } from '../../infraestructura/correo';
import { ENTORNO, type Entorno } from '../../infraestructura/entorno';

@Controller('salud/correo')
export class EstadoCorreoController {
  constructor(@Inject(ENTORNO) private readonly entorno: Entorno) {}

  /** Público y sin academia (spec 028, DT-5). Solo dice si el correo está activo; nunca se guarda en caché. */
  @Get()
  obtener(@Res({ passthrough: true }) respuesta: Response): EstadoCorreo {
    respuesta.setHeader('Cache-Control', 'no-store');
    return { activo: correoActivo(this.entorno) };
  }
}
