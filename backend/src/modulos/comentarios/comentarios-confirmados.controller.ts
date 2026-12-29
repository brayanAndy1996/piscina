import { Controller, Get, Header, Param } from '@nestjs/common';
import type { ComentariosDelPanel, ComentariosDelPersonal } from '@aquagestion/contratos';
import { exigirCeldaDelPermiso } from '../autenticacion/alcance';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { ComentariosConfirmadosService } from './comentarios-confirmados.service';

/**
 * Los comentarios confirmados (spec 041a, criterios 26 y 28): `GET /api/alumnos/{id}/comentarios` para el personal (`VER_FICHA_ALUMNO` con `TODO`: el entrenador y el alumno, 403) y
 * `GET /api/mi-panel/comentarios` para la familia (`VER_CARNET` con `PROPIO`, sin ningún id). Solo `GET`. `no-store`; `HEAD` responde 404.
 */
@Controller()
export class ComentariosConfirmadosController {
  constructor(private readonly comentarios: ComentariosConfirmadosService) {}

  @Get('alumnos/:id/comentarios')
  @Permiso('VER_FICHA_ALUMNO')
  @Header('Cache-Control', 'no-store')
  delPersonal(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<ComentariosDelPersonal> {
    exigirCeldaDelPermiso(sesion, 'VER_FICHA_ALUMNO', 'TODO');
    return this.comentarios.delPersonal(sesion.usuario.academiaId, id);
  }

  @Get('mi-panel/comentarios')
  @Permiso('VER_CARNET')
  @Header('Cache-Control', 'no-store')
  delAlumno(@SesionActual() sesion: SesionVerificada): Promise<ComentariosDelPanel> {
    exigirCeldaDelPermiso(sesion, 'VER_CARNET', 'PROPIO');
    return this.comentarios.delAlumno(sesion.usuario.academiaId, sesion.usuario.id);
  }
}
