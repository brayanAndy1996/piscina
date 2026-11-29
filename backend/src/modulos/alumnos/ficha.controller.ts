import { Controller, Get, Header, Param } from '@nestjs/common';
import type { FichaDelPersonal } from '@aquagestion/contratos';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { exigirAlcanceDeLaFicha } from './alcance';
import { FichaService } from './ficha.service';

/**
 * La ficha completa del alumno para el personal (spec 012, criterio 21; RN-21, DR-6): `GET /api/alumnos/{id}/ficha`, de `VER_FICHA_ALUMNO` con alcance `TODO` (administrador y
 * secretaria). La academia sale de la sesión. Orden de las comprobaciones (el de 002): sesión → academia activa → cambio obligatorio → permiso → alcance → alumno (404, el mismo de la
 * 008). Respuesta con `Cache-Control: no-store`: lleva datos de salud y de menores (Ley 29733). `HEAD` responde 404 (`/alumnos` está en `PREFIJOS_SIN_HEAD`).
 */
@Controller('alumnos')
export class FichaController {
  constructor(private readonly fichas: FichaService) {}

  @Get(':id/ficha')
  @Permiso('VER_FICHA_ALUMNO')
  @Header('Cache-Control', 'no-store')
  leer(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<FichaDelPersonal> {
    exigirAlcanceDeLaFicha(sesion);
    return this.fichas.leer(sesion.usuario.academiaId, id);
  }
}
