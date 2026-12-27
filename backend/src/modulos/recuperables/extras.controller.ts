import { Body, Controller, Get, Header, Param, Post, Req, Res } from '@nestjs/common';
import {
  type CambiarClasesExtra,
  cambiarClasesExtraSchema,
  type ClasesExtraDelAlumno,
  type OfertaDeClasesExtra,
} from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { ExtrasService } from './extras.service';

/**
 * Las clases extra de un alumno (spec 045a; D-43 punto 15): `ADMIN` y `SECRETARIA` (`AGENDAR_RECUPERACION`, criterio 19). Cuelgan de `/alumnos`, así que `HEAD` responde 404. La academia sale siempre de la
 * sesión: ninguna ruta la recibe en la dirección, la consulta o el cuerpo, y el esquema es estricto. El `{id}` no pasa por pipes: uno que no es UUID responde el mismo 404 que uno que no existe.
 */
@Controller('alumnos')
export class ClasesExtraController {
  constructor(private readonly extras: ExtrasService) {}

  @Get(':id/clases-extra')
  @Permiso('AGENDAR_RECUPERACION')
  @Header('Cache-Control', 'no-store')
  ver(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<ClasesExtraDelAlumno> {
    return this.extras.ver(sesion.usuario.academiaId, id);
  }

  @Get(':id/clases-extra/oferta')
  @Permiso('AGENDAR_RECUPERACION')
  @Header('Cache-Control', 'no-store')
  oferta(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<OfertaDeClasesExtra> {
    return this.extras.oferta(sesion.usuario.academiaId, id);
  }

  /** 201 si asignó; 200 si solo quitó o si es el reintento del mismo pedido. La respuesta es la del primer `GET`. */
  @Post(':id/clases-extra')
  @Permiso('AGENDAR_RECUPERACION')
  @Header('Cache-Control', 'no-store')
  async cambiar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(cambiarClasesExtraSchema)) datos: CambiarClasesExtra,
    @Param('id') id: string,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<ClasesExtraDelAlumno> {
    const resultado = await this.extras.cambiar(sesion, id, datos, solicitud.ip ?? null);
    respuesta.status(resultado.asignadas ? 201 : 200);
    return resultado.respuesta;
  }
}
