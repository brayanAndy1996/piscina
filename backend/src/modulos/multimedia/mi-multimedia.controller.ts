import { Controller, Get, Header, Param, Res } from '@nestjs/common';
import type { MiMultimedia } from '@aquagestion/contratos';
import type { Response } from 'express';
import { exigirCeldaDelPermiso } from '../autenticacion/alcance';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { LecturaService, type ParteDelArchivo } from './lectura.service';
import { responderConImagen } from './responder-imagen';

/**
 * La galería del alumno y del apoderado, en el panel (spec 014, criterios 3, 18 y 19; RN-19, RN-29, D-14): `GET /api/mi-panel/multimedia` y los dos archivos de cada foto, de
 * `VER_MULTIMEDIA` con alcance `PROPIO` (solo el `ALUMNO`: el administrador, la secretaria y el entrenador reciben 403). El alumno sale solo de la sesión (`leerAlumnoDeLaSesion`): un
 * `?id=`, `?alumnoId=`, `?usuarioId=`, `?academiaId=`, un cuerpo o una cabecera se ignoran. Solo `GET`: otros métodos son una ruta inexistente (404) y `HEAD` también (`/mi-panel` está en
 * `PREFIJOS_SIN_HEAD`). `no-store`. Ve todas las fotos `VISIBLE` de su alumno, de cualquier autor y mes (DR-7).
 */
@Controller('mi-panel')
export class MiMultimediaController {
  constructor(private readonly lectura: LecturaService) {}

  @Get('multimedia')
  @Permiso('VER_MULTIMEDIA')
  @Header('Cache-Control', 'no-store')
  leer(@SesionActual() sesion: SesionVerificada): Promise<MiMultimedia> {
    exigirCeldaDelPermiso(sesion, 'VER_MULTIMEDIA', 'PROPIO');
    return this.lectura.deLaSesion(sesion.usuario.academiaId, sesion.usuario.id);
  }

  @Get('multimedia/:id/archivo')
  @Permiso('VER_MULTIMEDIA')
  async archivo(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Res() respuesta: Response,
  ): Promise<void> {
    await this.servir(sesion, id, 'archivo', respuesta);
  }

  @Get('multimedia/:id/miniatura')
  @Permiso('VER_MULTIMEDIA')
  async miniatura(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Res() respuesta: Response,
  ): Promise<void> {
    await this.servir(sesion, id, 'miniatura', respuesta);
  }

  private async servir(
    sesion: SesionVerificada,
    id: string,
    parte: ParteDelArchivo,
    respuesta: Response,
  ): Promise<void> {
    exigirCeldaDelPermiso(sesion, 'VER_MULTIMEDIA', 'PROPIO');
    const imagen = await this.lectura.archivo(
      sesion.usuario.academiaId,
      { audiencia: 'ALUMNO', usuarioId: sesion.usuario.id },
      id,
      parte,
    );
    responderConImagen(respuesta, imagen);
  }
}
