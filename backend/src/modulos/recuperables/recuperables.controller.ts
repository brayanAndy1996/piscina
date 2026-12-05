import { Body, Controller, Get, Header, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import {
  type AnularRecuperables,
  anularRecuperablesSchema,
  type HabilitarRecuperables,
  habilitarRecuperablesSchema,
  type RecuperablesDelAlumno,
  type RespuestaClaseRecuperable,
} from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { RecuperablesService } from './recuperables.service';

/**
 * Las clases recuperables de un alumno (spec 018a; HU-35, RN-23): la ficha de recepción (`AGENDAR_RECUPERACION`: `ADMIN` y `SECRETARIA`) y habilitar (`HABILITAR_CLASES_RECUPERABLES`: solo `ADMIN`).
 * Cuelgan de `/alumnos`, así que `HEAD` responde 404 (`/alumnos` está en `PREFIJOS_SIN_HEAD`). La academia sale siempre de la sesión: ninguna ruta la recibe en la dirección, la consulta o el cuerpo, y
 * los esquemas son estrictos. Orden de las comprobaciones (el de 002): sesión → academia activa → cambio obligatorio → permiso → cuerpo y parámetros → recurso. El `{id}` no pasa por pipes: uno que no
 * es UUID responde el mismo 404 que uno que no existe, es de otra academia o es de un `CLIENTE`.
 */
@Controller('alumnos')
export class RecuperablesDelAlumnoController {
  constructor(private readonly recuperables: RecuperablesService) {}

  /** `GET /api/alumnos/{id}/clases-recuperables` (criterio 11): el mes anterior y las habilitaciones; una lectura, sin bloqueos ni auditoría. */
  @Get(':id/clases-recuperables')
  @Permiso('AGENDAR_RECUPERACION')
  @Header('Cache-Control', 'no-store')
  ficha(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<RecuperablesDelAlumno> {
    return this.recuperables.ficha(sesion.usuario.academiaId, id);
  }

  /** 201 con la habilitación nueva; 200 con la misma si repite la clave y el pedido (doble clic o reintento). */
  @Post(':id/clases-recuperables')
  @Permiso('HABILITAR_CLASES_RECUPERABLES')
  async habilitar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(habilitarRecuperablesSchema)) datos: HabilitarRecuperables,
    @Param('id') id: string,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<RespuestaClaseRecuperable> {
    const resultado = await this.recuperables.habilitar(sesion, id, datos, solicitud.ip ?? null);
    respuesta.status(resultado.creada ? 201 : 200);
    return { claseRecuperable: resultado.claseRecuperable };
  }
}

/** `POST /api/clases-recuperables/{id}/anulacion` (criterio 8): solo el `ADMIN` (`HABILITAR_CLASES_RECUPERABLES`). `/clases-recuperables` está en `PREFIJOS_SIN_HEAD`. */
@Controller('clases-recuperables')
export class RecuperablesController {
  constructor(private readonly recuperables: RecuperablesService) {}

  @Post(':id/anulacion')
  @HttpCode(200)
  @Permiso('HABILITAR_CLASES_RECUPERABLES')
  async anular(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(anularRecuperablesSchema)) datos: AnularRecuperables,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaClaseRecuperable> {
    return { claseRecuperable: await this.recuperables.anular(sesion, id, datos, solicitud.ip ?? null) };
  }
}
