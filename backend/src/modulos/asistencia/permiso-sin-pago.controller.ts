import { Body, Controller, Delete, Header, HttpCode, Param, Post, Put, Req } from '@nestjs/common';
import {
  type AvisarAsistenciasSinPago,
  avisarAsistenciasSinPagoSchema,
  type AvisoDeAsistenciasSinPago,
  type CambiarPermisoSinPago,
  cambiarPermisoSinPagoSchema,
  type PermisoSinPago,
  type RetiroDePermisoSinPago,
} from '@aquagestion/contratos';
import type { Request } from 'express';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { PermisoSinPagoService } from './permiso-sin-pago.service';
import { SinPagoService } from './sin-pago.service';

/**
 * El permiso para asistir sin pagar y «Ya avisé» (spec 043b, criterios 23, 24, 32 y 36): todo con `REGISTRAR_INSCRIPCION_Y_COBRO` (`ADMIN` y `SECRETARIA`). La academia sale siempre de la sesión y los
 * esquemas son estrictos. `HEAD` responde 404 (`/alumnos` está en `PREFIJOS_SIN_HEAD`).
 */
@Controller('alumnos/:id')
export class PermisoSinPagoController {
  constructor(
    private readonly permisos: PermisoSinPagoService,
    private readonly sinPago: SinPagoService,
  ) {}

  @Put('permiso-sin-pago')
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  @Header('Cache-Control', 'no-store')
  activar(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body(new ValidarCon(cambiarPermisoSinPagoSchema)) datos: CambiarPermisoSinPago,
    @Req() solicitud: Request,
  ): Promise<PermisoSinPago> {
    return this.permisos.activar(sesion, id, datos.tope, solicitud.ip ?? null);
  }

  @Delete('permiso-sin-pago')
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  @Header('Cache-Control', 'no-store')
  retirar(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RetiroDePermisoSinPago> {
    return this.permisos.retirar(sesion, id, solicitud.ip ?? null);
  }

  @Post('asistencias-sin-pago/aviso')
  @HttpCode(200)
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  @Header('Cache-Control', 'no-store')
  avisar(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body(new ValidarCon(avisarAsistenciasSinPagoSchema)) datos: AvisarAsistenciasSinPago,
    @Req() solicitud: Request,
  ): Promise<AvisoDeAsistenciasSinPago> {
    return this.sinPago.avisar(sesion, id, datos.asistenciaIds, solicitud.ip ?? null);
  }
}
