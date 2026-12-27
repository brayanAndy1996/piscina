import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import {
  type AnularAsistenciaEntrenador,
  anularAsistenciaEntrenadorSchema,
  type AsistenciaEntrenadorAnulada,
  type ConsultaDiaDeEntrenadores,
  consultaDiaDeEntrenadoresSchema,
  type DiaDeEntrenadores,
  type QrEntrenadorRegenerado,
  type RegenerarQrEntrenador,
  regenerarQrEntrenadorSchema,
  type RegistrarAsistenciaEntrenadorManual,
  registrarAsistenciaEntrenadorManualSchema,
  type RegistrarAsistenciaEntrenadorQr,
  registrarAsistenciaEntrenadorQrSchema,
  type ResultadoAsistenciaEntrenador,
} from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { AnulacionService } from './anulacion.service';
import { DiaDeEntrenadoresService } from './dia.service';
import { type MarcadoDeEntrenador, MarcadoEntrenadorService } from './marcado.service';
import { QrEntrenadorService } from './qr.service';

/**
 * La asistencia de los entrenadores para recepción (spec 035a, criterio 20): todas piden `REGISTRAR_ASISTENCIA` (`ADMIN` y `SECRETARIA`); el entrenador no se marca solo. La academia sale siempre de la sesión y los
 * esquemas son estrictos. `HEAD` responde 404 (`/asistencias-entrenadores` está en `PREFIJOS_SIN_HEAD`) y `no-store` lo pone la protección de las rutas de academia.
 */
@Controller('asistencias-entrenadores')
export class AsistenciaEntrenadoresController {
  constructor(
    private readonly marcado: MarcadoEntrenadorService,
    private readonly anulacion: AnulacionService,
    private readonly dia: DiaDeEntrenadoresService,
    private readonly qr: QrEntrenadorService,
  ) {}

  /** 201 con el resultado; 200 con `repetida: true` si repite la clave. */
  @Post('qr')
  @Permiso('REGISTRAR_ASISTENCIA')
  async leerQr(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(registrarAsistenciaEntrenadorQrSchema)) datos: RegistrarAsistenciaEntrenadorQr,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<ResultadoAsistenciaEntrenador> {
    const marcado = await this.marcado.marcarPorQr(
      sesion,
      datos.contenido,
      datos.claveIdempotencia,
      solicitud.ip ?? null,
    );
    return responder(respuesta, marcado);
  }

  @Post('manual')
  @Permiso('REGISTRAR_ASISTENCIA')
  async registrarAMano(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(registrarAsistenciaEntrenadorManualSchema)) datos: RegistrarAsistenciaEntrenadorManual,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<ResultadoAsistenciaEntrenador> {
    const marcado = await this.marcado.registrarAMano(sesion, datos, solicitud.ip ?? null);
    return responder(respuesta, marcado);
  }

  @Post(':id/anulacion')
  @HttpCode(200)
  @Permiso('REGISTRAR_ASISTENCIA')
  anular(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body(new ValidarCon(anularAsistenciaEntrenadorSchema)) datos: AnularAsistenciaEntrenador,
    @Req() solicitud: Request,
  ): Promise<AsistenciaEntrenadorAnulada> {
    return this.anulacion.anular(sesion, id.toLowerCase(), datos.motivo, solicitud.ip ?? null);
  }

  @Get()
  @Permiso('REGISTRAR_ASISTENCIA')
  @Header('Cache-Control', 'no-store')
  elDia(
    @SesionActual() sesion: SesionVerificada,
    @Query(new ValidarCon(consultaDiaDeEntrenadoresSchema)) consulta: ConsultaDiaDeEntrenadores,
  ): Promise<DiaDeEntrenadores> {
    return this.dia.leer(sesion.usuario.academiaId, consulta.fecha);
  }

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

function responder(respuesta: Response, marcado: MarcadoDeEntrenador): ResultadoAsistenciaEntrenador {
  respuesta.status(marcado.creado ? 201 : 200);
  return marcado.resultado;
}
