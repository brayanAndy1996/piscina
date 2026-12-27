import { Body, Controller, HttpCode, Param, Post, Req } from '@nestjs/common';
import {
  type QrEntrenadorRegenerado,
  type RegenerarQrEntrenador,
  regenerarQrEntrenadorSchema,
} from '@aquagestion/contratos';
import type { Request } from 'express';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { QrEntrenadorService } from './qr.service';

/**
 * La asistencia de los entrenadores para recepción (spec 035a, criterio 20): todas piden `REGISTRAR_ASISTENCIA` (`ADMIN` y `SECRETARIA`); el entrenador no se marca solo. La academia sale siempre de la sesión y los
 * esquemas son estrictos. `HEAD` responde 404 (`/asistencias-entrenadores` está en `PREFIJOS_SIN_HEAD`) y `no-store` lo pone la protección de las rutas de academia.
 */
@Controller('asistencias-entrenadores')
export class AsistenciaEntrenadoresController {
  constructor(private readonly qr: QrEntrenadorService) {}

  @Post('entrenadores/:id/qr')
  @HttpCode(200)
  @Permiso('REGISTRAR_ASISTENCIA')
  regenerarQr(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body(new ValidarCon(regenerarQrEntrenadorSchema)) datos: RegenerarQrEntrenador,
    @Req() solicitud: Request,
  ): Promise<QrEntrenadorRegenerado> {
    return this.qr.regenerar(sesion, id.toLowerCase(), datos, solicitud.ip ?? null);
  }
}
