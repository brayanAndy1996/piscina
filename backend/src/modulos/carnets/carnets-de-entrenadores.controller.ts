import { Controller, Get, HttpCode, Param, Put, Req, Res } from '@nestjs/common';
import type { CarnetDeEntrenador, CarnetsDeEntrenadores } from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { exigirAlcanceDelCarnet, responderConPdf } from '../alumnos';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { CarnetEntrenadorService } from './carnet-entrenador.service';
import { FotoEntrenadorService } from './foto-entrenador.service';
import { imagenDeLaSolicitud } from './subir-foto';

/**
 * Los carnets de los entrenadores para el personal (spec 047a, criterios 4, 5, 10 y 15): `VER_CARNET` con alcance `TODO` para ver (el `ALUMNO` recibe 403; el `ENTRENADOR` no tiene el permiso) y
 * `REGISTRAR_INSCRIPCION_Y_COBRO` para poner la foto, los mismos que con los alumnos (DT-2). El alcance va antes de mirar el id; el `{id}` no pasa por pipes: lo valida el servicio y todo lo que no es un
 * entrenador activo de la academia es el mismo 404.
 */
@Controller('carnets/entrenadores')
export class CarnetsDeEntrenadoresController {
  constructor(
    private readonly carnets: CarnetEntrenadorService,
    private readonly foto: FotoEntrenadorService,
  ) {}

  /** Declarada antes que `:id`. */
  @Get()
  @Permiso('VER_CARNET')
  lista(@SesionActual() sesion: SesionVerificada): Promise<CarnetsDeEntrenadores> {
    exigirAlcanceDelCarnet(sesion, 'TODO');
    return this.carnets.lista(sesion.usuario.academiaId);
  }

  @Get(':id')
  @Permiso('VER_CARNET')
  carnet(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<CarnetDeEntrenador> {
    exigirAlcanceDelCarnet(sesion, 'TODO');
    return this.carnets.leer(sesion.usuario.academiaId, id);
  }

  @Get(':id/pdf')
  @Permiso('VER_CARNET')
  async pdf(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Res() respuesta: Response,
  ): Promise<void> {
    exigirAlcanceDelCarnet(sesion, 'TODO');
    responderConPdf(respuesta, await this.carnets.pdf(sesion.usuario.academiaId, id));
  }

  @Put(':id/foto')
  @HttpCode(204)
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  async subirFoto(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<void> {
    const { cuerpo, tipo } = imagenDeLaSolicitud(solicitud);
    await this.foto.subir(sesion, id, cuerpo, tipo, 'PERSONAL', solicitud.ip ?? null);
  }
}
