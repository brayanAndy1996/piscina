import { Controller, Get } from '@nestjs/common';
import type { RespuestaConsumoDeAlumnos } from '@aquagestion/contratos';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { LimiteAlumnosService } from './limite-alumnos.service';

/**
 * El consumo de alumnos de la academia (spec 049, criterio 19). La academia sale siempre de la sesión. Solo `ADMIN` y `SECRETARIA`
 * (`REGISTRAR_INSCRIPCION_Y_COBRO`). No hay ruta de la academia que cambie el límite.
 */
@Controller('limite-alumnos')
export class LimiteAlumnosController {
  constructor(private readonly servicio: LimiteAlumnosService) {}

  @Get()
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  consumo(@SesionActual() sesion: SesionVerificada): Promise<RespuestaConsumoDeAlumnos> {
    return this.servicio.consumo(sesion.usuario.academiaId);
  }
}
