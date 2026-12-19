import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import {
  cambiarNivelSchema,
  type CambiarNivel,
  type ConsultaCambioDeNivel,
  consultaCambioDeNivelSchema,
  type OpcionesCambioDeNivel,
  type RespuestaCambiarNivel,
} from '@aquagestion/contratos';
import type { Request } from 'express';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { CambioDeNivelDirectoService } from './cambio-de-nivel-directo.service';

/**
 * El cambio de nivel directo por recepción (lote 029, criterios 2.1 a 2.4; HU-21, sección 2.1): `GET` y `POST /api/alumnos/{id}/cambio-de-nivel`. Las dos rutas son de
 * `MODIFICAR_HORARIO_ALUMNO` (`ADMIN` y `SECRETARIA`, DT-2): el entrenador y el alumno reciben 403 `SIN_PERMISO`. La academia y quien cambia salen de la sesión: ninguna ruta
 * recibe una y `?academiaId=` no cambia nada. Orden de las comprobaciones (el de 002): sesión → academia activa → cambio obligatorio → permiso → cuerpo o consulta (400) → operación
 * (404, 409). El `{id}` no pasa por pipes: uno que no es UUID responde el mismo 404 que uno que no existe. `HEAD` responde 404 (`/alumnos` está en `PREFIJOS_SIN_HEAD`).
 * Respuestas con `Cache-Control: no-store`.
 */
@Controller('alumnos')
export class CambioDeNivelDirectoController {
  constructor(private readonly cambio: CambioDeNivelDirectoService) {}

  @Get(':id/cambio-de-nivel')
  @Permiso('MODIFICAR_HORARIO_ALUMNO')
  @Header('Cache-Control', 'no-store')
  leer(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Query(new ValidarCon(consultaCambioDeNivelSchema)) consulta: ConsultaCambioDeNivel,
  ): Promise<OpcionesCambioDeNivel> {
    return this.cambio.leer(sesion.usuario.academiaId, id, consulta.nivel);
  }

  @Post(':id/cambio-de-nivel')
  @HttpCode(200)
  @Permiso('MODIFICAR_HORARIO_ALUMNO')
  @Header('Cache-Control', 'no-store')
  cambiar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(cambiarNivelSchema)) datos: CambiarNivel,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaCambiarNivel> {
    return this.cambio.cambiar(sesion, id, datos, solicitud.ip ?? null);
  }
}
