import { Body, Controller, Get, Header, HttpCode, Param, Post, Req } from '@nestjs/common';
import {
  aprobarCambioNivelSchema,
  type BandejaCambiosDeNivel,
  rechazarCambioNivelSchema,
  type RespuestaAprobacion,
  type RespuestaRecomendacion,
} from '@aquagestion/contratos';
import type { Request } from 'express';
import { ValidarCon } from '../../comun/validacion';
import { exigirCeldaDelPermiso } from '../autenticacion/alcance';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { CambioDeNivelService } from './cambio-de-nivel.service';

/**
 * La bandeja de cambios de nivel de recepción (spec 013, criterios 3 y 16 a 19; HU-21, D-07, RNF-06): `GET /api/cambios-de-nivel` y la resolución de una recomendación,
 * `POST /api/cambios-de-nivel/{id}/aprobacion` y `.../rechazo`. Son de `MODIFICAR_HORARIO_ALUMNO` (`ADMIN` y `SECRETARIA`, DT-2): el entrenador, que recomienda pero no
 * resuelve, y el alumno reciben 403 `SIN_PERMISO`. La academia y quien resuelve salen de la sesión. Orden de las comprobaciones (el de 002): sesión → academia activa → cambio
 * obligatorio → permiso → alcance → cuerpo (400; se valida a mano, después del alcance) → recurso (404). El `{id}` no pasa por pipes. Respuestas con `Cache-Control: no-store`.
 * `HEAD` responde 404 (`/cambios-de-nivel` está en `PREFIJOS_SIN_HEAD`). Los parámetros de consulta se ignoran.
 */
@Controller('cambios-de-nivel')
export class CambiosDeNivelController {
  private readonly validarAprobacion = new ValidarCon(aprobarCambioNivelSchema);
  private readonly validarRechazo = new ValidarCon(rechazarCambioNivelSchema);

  constructor(private readonly cambios: CambioDeNivelService) {}

  @Get()
  @Permiso('MODIFICAR_HORARIO_ALUMNO')
  @Header('Cache-Control', 'no-store')
  bandeja(@SesionActual() sesion: SesionVerificada): Promise<BandejaCambiosDeNivel> {
    exigirCeldaDelPermiso(sesion, 'MODIFICAR_HORARIO_ALUMNO', 'TODO');
    return this.cambios.bandeja(sesion.usuario.academiaId);
  }

  @Post(':id/aprobacion')
  @HttpCode(200)
  @Permiso('MODIFICAR_HORARIO_ALUMNO')
  @Header('Cache-Control', 'no-store')
  aprobar(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body() cuerpo: unknown,
    @Req() solicitud: Request,
  ): Promise<RespuestaAprobacion> {
    exigirCeldaDelPermiso(sesion, 'MODIFICAR_HORARIO_ALUMNO', 'TODO');
    this.validarAprobacion.transform(cuerpo);
    return this.cambios.aprobar(sesion, id, solicitud.ip ?? null);
  }

  @Post(':id/rechazo')
  @HttpCode(200)
  @Permiso('MODIFICAR_HORARIO_ALUMNO')
  @Header('Cache-Control', 'no-store')
  rechazar(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body() cuerpo: unknown,
    @Req() solicitud: Request,
  ): Promise<RespuestaRecomendacion> {
    exigirCeldaDelPermiso(sesion, 'MODIFICAR_HORARIO_ALUMNO', 'TODO');
    const datos = this.validarRechazo.transform(cuerpo);
    return this.cambios.rechazar(sesion, id, datos, solicitud.ip ?? null);
  }
}
