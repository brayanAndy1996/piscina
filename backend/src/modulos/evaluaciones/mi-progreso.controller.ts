import { Controller, Get, Header } from '@nestjs/common';
import type { MiProgreso } from '@aquagestion/contratos';
import { exigirCeldaDelPermiso } from '../autenticacion/alcance';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { ProgresoService } from './progreso.service';

/**
 * Mi progreso, en el panel del alumno y del apoderado (spec 013, criterios 3, 21 y 23; D-08, D-13, D-14): `GET /api/mi-panel/progreso`, de `VER_CARNET` con alcance `PROPIO`
 * (solo el `ALUMNO`). El alumno sale solo de la sesión: un `?id=`, `?alumnoId=`, `?usuarioId=`, `?academiaId=`, un cuerpo o una cabecera se ignoran. Solo `GET`: otros métodos son
 * una ruta inexistente (404) y `HEAD` también (`/mi-panel` está en `PREFIJOS_SIN_HEAD`). `no-store`.
 */
@Controller('mi-panel')
export class MiProgresoController {
  constructor(private readonly progreso: ProgresoService) {}

  @Get('progreso')
  @Permiso('VER_CARNET')
  @Header('Cache-Control', 'no-store')
  leer(@SesionActual() sesion: SesionVerificada): Promise<MiProgreso> {
    exigirCeldaDelPermiso(sesion, 'VER_CARNET', 'PROPIO');
    return this.progreso.delAlumno(sesion.usuario.academiaId, sesion.usuario.id);
  }
}
