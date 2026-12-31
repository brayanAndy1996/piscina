import { Controller, Get, Header, Req, Res } from '@nestjs/common';
import type { ResumenDeCarnets } from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { consultaCruda } from '../../comun/http/parametro-crudo';
import { exigirAlcanceDelCarnet } from '../alumnos';
import { Permiso } from '../autenticacion/permiso.decorator';
import { SesionAcademiaService } from '../autenticacion/sesion-academia.service';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { atenderDescarga } from '../reportes';
import { DescargaDeCarnetsService } from './descarga-de-carnets.service';

/**
 * «Descargar todos los carnets» (spec 047b, criterios 32 a 40): solo `GET` (`/carnets` está en `PREFIJOS_SIN_HEAD`), aunque la descarga escriba su auditoría (DT-11).
 * `VER_CARNET` con alcance `TODO`: el `ALUMNO` recibe 403 y el `ENTRENADOR` no tiene el permiso.
 */
@Controller('carnets')
export class DescargaDeCarnetsController {
  constructor(
    private readonly descarga: DescargaDeCarnetsService,
    private readonly sesiones: SesionAcademiaService,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(DescargaDeCarnetsController.name);
  }

  @Get('resumen')
  @Permiso('VER_CARNET')
  @Header('Cache-Control', 'no-store')
  resumen(@SesionActual() sesion: SesionVerificada): Promise<ResumenDeCarnets> {
    exigirAlcanceDelCarnet(sesion, 'TODO');
    return this.descarga.resumen(sesion.usuario.academiaId);
  }

  @Get('pdf')
  @Permiso('VER_CARNET')
  pdf(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request, @Res() respuesta: Response): Promise<void> {
    return atenderDescarga({
      solicitud,
      respuesta,
      registro: this.registro,
      contexto: { usuarioId: sesion.usuario.id, academiaId: sesion.usuario.academiaId },
      generar: (senal) =>
        this.descarga.descargar(sesion, consultaCruda(solicitud), {
          senal,
          volverAVerificar: () => this.sesiones.volverAVerificar(solicitud, 'VER_CARNET'),
          ip: solicitud.ip ?? null,
        }),
    });
  }
}
