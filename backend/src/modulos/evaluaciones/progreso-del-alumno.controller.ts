import { Controller, Get, Header, Param } from '@nestjs/common';
import type { ProgresoDelPersonal } from '@aquagestion/contratos';
import { exigirCeldaDelPermiso } from '../autenticacion/alcance';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { ProgresoService } from './progreso.service';

/**
 * El progreso de un alumno en la ficha de recepción (spec 013, criterios 3 y 24; HU-21, DR-9): `GET /api/alumnos/{id}/progreso`, de `VER_FICHA_ALUMNO` con alcance `TODO`
 * (`ADMIN` y `SECRETARIA`). El entrenador (`DATOS_LIMITADOS`, que usa `/api/mis-alumnos/{id}/evaluaciones`) y el alumno reciben 403 `SIN_PERMISO`. Solo lectura. Orden: sesión →
 * academia activa → cambio obligatorio → permiso → alcance → alumno (404: no es UUID, no existe, es de otra academia o es un `CLIENTE`). `no-store`; `HEAD` responde 404
 * (`/alumnos` está en `PREFIJOS_SIN_HEAD`).
 */
@Controller('alumnos')
export class ProgresoDelAlumnoController {
  constructor(private readonly progreso: ProgresoService) {}

  @Get(':id/progreso')
  @Permiso('VER_FICHA_ALUMNO')
  @Header('Cache-Control', 'no-store')
  leer(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<ProgresoDelPersonal> {
    exigirCeldaDelPermiso(sesion, 'VER_FICHA_ALUMNO', 'TODO');
    return this.progreso.delPersonal(sesion.usuario.academiaId, id);
  }
}
