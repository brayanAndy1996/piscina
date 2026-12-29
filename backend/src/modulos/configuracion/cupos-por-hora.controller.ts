import { Body, Controller, Get, Put, Req } from '@nestjs/common';
import { type CuposPorHora, type GuardarCuposPorHora, guardarCuposPorHoraSchema } from '@aquagestion/contratos';
import type { Request } from 'express';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { CuposPorHoraService } from './cupos-por-hora.service';

/**
 * Los cupos por hora de la piscina (spec 038b, criterios 17 y 18). Solo el administrador (`CONFIGURAR_PLANES_HORARIOS_AFORO`, sin filas nuevas en la matriz); el Superadmin no entra (D-29). La academia sale
 * siempre de la sesión: ninguna ruta la recibe en la dirección, la consulta o el cuerpo, y el esquema es estricto.
 */
@Controller('configuracion/cupos-por-hora')
export class CuposPorHoraController {
  constructor(private readonly servicio: CuposPorHoraService) {}

  @Get()
  @Permiso('CONFIGURAR_PLANES_HORARIOS_AFORO')
  leer(@SesionActual() sesion: SesionVerificada): Promise<CuposPorHora> {
    return this.servicio.leer(sesion.usuario.academiaId);
  }

  @Put()
  @Permiso('CONFIGURAR_PLANES_HORARIOS_AFORO')
  guardar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(guardarCuposPorHoraSchema)) datos: GuardarCuposPorHora,
    @Req() solicitud: Request,
  ): Promise<CuposPorHora> {
    return this.servicio.guardar(sesion, datos, solicitud.ip ?? null);
  }
}
