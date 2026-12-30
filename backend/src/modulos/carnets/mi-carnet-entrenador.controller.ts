import { Controller, Get, HttpCode, Put, Req, Res } from '@nestjs/common';
import type { CarnetDeEntrenador } from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { responderConPdf } from '../alumnos';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { CarnetEntrenadorService } from './carnet-entrenador.service';
import { FotoEntrenadorService } from './foto-entrenador.service';
import { imagenDeLaSolicitud } from './subir-foto';

/**
 * El carnet propio del entrenador (spec 047a, criterios 3, 9 y 15). Ninguna ruta recibe un id: el entrenador es el de la sesión, en la academia de la sesión; un `?id=`, un `?entrenadorId=`, una cabecera o
 * un cuerpo se ignoran. El permiso `MI_CARNET_DE_ENTRENADOR` solo lo tiene el `ENTRENADOR`, así que el guard basta. `HEAD` responde 404.
 */
@Controller('mi-carnet-entrenador')
export class MiCarnetEntrenadorController {
  constructor(
    private readonly carnets: CarnetEntrenadorService,
    private readonly foto: FotoEntrenadorService,
  ) {}

  @Get()
  @Permiso('MI_CARNET_DE_ENTRENADOR')
  carnet(@SesionActual() sesion: SesionVerificada): Promise<CarnetDeEntrenador> {
    return this.carnets.leer(sesion.usuario.academiaId, sesion.usuario.id);
  }

  @Get('pdf')
  @Permiso('MI_CARNET_DE_ENTRENADOR')
  async pdf(@SesionActual() sesion: SesionVerificada, @Res() respuesta: Response): Promise<void> {
    responderConPdf(respuesta, await this.carnets.pdf(sesion.usuario.academiaId, sesion.usuario.id));
  }

  /** La única escritura nueva que se le abre al entrenador (criterio 9): su foto, sin aprobación. */
  @Put('foto')
  @HttpCode(204)
  @Permiso('MI_CARNET_DE_ENTRENADOR')
  async subirFoto(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request): Promise<void> {
    const { cuerpo, tipo } = imagenDeLaSolicitud(solicitud);
    await this.foto.subir(sesion, sesion.usuario.id, cuerpo, tipo, 'PROPIA', solicitud.ip ?? null);
  }
}
