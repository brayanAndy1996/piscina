import { Controller, Get, Header } from '@nestjs/common';
import type { ClasesPorCompletar } from '@aquagestion/contratos';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { PorCompletarService } from './por-completar.service';

/**
 * «Clases por completar» (spec 045b, criterio 31): `ADMIN` y `SECRETARIA` (`AGENDAR_RECUPERACION`). Solo `GET`; `HEAD` responde 404 (`/clases-por-completar` está en `PREFIJOS_SIN_HEAD`). La academia sale
 * siempre de la sesión: no recibe ningún parámetro.
 */
@Controller('clases-por-completar')
export class ClasesPorCompletarController {
  constructor(private readonly porCompletar: PorCompletarService) {}

  @Get()
  @Permiso('AGENDAR_RECUPERACION')
  @Header('Cache-Control', 'no-store')
  listas(@SesionActual() sesion: SesionVerificada): Promise<ClasesPorCompletar> {
    return this.porCompletar.listas(sesion.usuario.academiaId);
  }
}
