import { Controller, Get, Header } from '@nestjs/common';
import type { MisPropuestas } from '@aquagestion/contratos';
import { exigirCeldaDelPermiso } from '../autenticacion/alcance';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { MisPropuestasService } from './mis-propuestas.service';

/**
 * `GET /api/mis-propuestas` (spec 041a, criterio 29): de `EDITAR_RENDIMIENTO` con `CON_APROBACION`; el entrenador sale de la sesión y ningún parámetro cambia la respuesta. `no-store`;
 * `HEAD` responde 404 (`/mis-propuestas` está en `PREFIJOS_SIN_HEAD`).
 */
@Controller('mis-propuestas')
export class MisPropuestasController {
  constructor(private readonly propuestas: MisPropuestasService) {}

  @Get()
  @Permiso('EDITAR_RENDIMIENTO')
  @Header('Cache-Control', 'no-store')
  leer(@SesionActual() sesion: SesionVerificada): Promise<MisPropuestas> {
    exigirCeldaDelPermiso(sesion, 'EDITAR_RENDIMIENTO', 'CON_APROBACION');
    return this.propuestas.leer(sesion.usuario.academiaId, sesion.usuario.id);
  }
}
