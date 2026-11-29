import { Controller, Get, Header } from '@nestjs/common';
import type { MiHorario } from '@aquagestion/contratos';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { exigirAlcanceDelEntrenador } from './alcance';
import { MiHorarioService } from './mi-horario.service';

/**
 * El horario del entrenador (spec 012, criterio 10; HU-18): `GET /api/mi-horario` sin ningún id. El entrenador sale solo de la sesión: un `?entrenadorId=`, `?usuarioId=`,
 * `?academiaId=`, `?claseId=`, un cuerpo o una cabecera se ignoran (criterio 3). `VER_FICHA_ALUMNO` con alcance `SUS_ALUMNOS`. Orden de las comprobaciones (el de 002): sesión → academia
 * activa → cambio obligatorio → permiso → alcance. Respuesta con `Cache-Control: no-store` (DT-14). Solo `GET`: otros métodos son una ruta inexistente (404) y `HEAD` también
 * (`/mi-horario` está en `PREFIJOS_SIN_HEAD`).
 */
@Controller('mi-horario')
export class MiHorarioController {
  constructor(private readonly horario: MiHorarioService) {}

  @Get()
  @Permiso('VER_FICHA_ALUMNO')
  @Header('Cache-Control', 'no-store')
  leer(@SesionActual() sesion: SesionVerificada): Promise<MiHorario> {
    exigirAlcanceDelEntrenador(sesion, 'VER_FICHA_ALUMNO');
    return this.horario.leer(sesion.usuario.academiaId, sesion.usuario.id);
  }
}
