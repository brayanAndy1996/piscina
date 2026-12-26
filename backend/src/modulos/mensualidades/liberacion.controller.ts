import { Body, Controller, HttpCode, Param, Post, Req } from '@nestjs/common';
import { type LiberarMeses, liberarMesesSchema, type RespuestaLiberarMeses } from '@aquagestion/contratos';
import type { Request } from 'express';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { LiberacionService } from './liberacion.service';

/**
 * «Liberar meses» pagados (spec 039c, criterio 45; P-4). Es una excepción del administrador (`EXCEPCIONES_ADMINISTRADOR`, DT-7): la secretaria, el entrenador y el alumno, 403. La academia sale siempre de la sesión
 * y el esquema es estricto. El `{id}` no pasa por pipes: uno que no es UUID responde el mismo 404 que uno que no existe o es de otra academia, después del cuerpo. `HEAD` responde 404 (`/alumnos`).
 */
@Controller('alumnos')
export class LiberacionController {
  constructor(private readonly liberacion: LiberacionService) {}

  @Post(':id/meses-pagados/liberacion')
  @HttpCode(200)
  @Permiso('EXCEPCIONES_ADMINISTRADOR')
  liberar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(liberarMesesSchema)) datos: LiberarMeses,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaLiberarMeses> {
    return this.liberacion.liberar(sesion, id, datos, solicitud.ip ?? null);
  }
}
