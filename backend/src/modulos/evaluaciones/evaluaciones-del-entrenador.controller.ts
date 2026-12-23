import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, Req, Res } from '@nestjs/common';
import {
  guardarEvaluacionSchema,
  type ProgresoDelEntrenador,
  recomendarNivelSchema,
  type RespuestaEvaluacion,
  type RespuestaRecomendacion,
} from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { ValidarCon } from '../../comun/validacion';
import { exigirCeldaDelPermiso } from '../autenticacion/alcance';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { EvaluacionService } from './evaluacion.service';
import { ProgresoService } from './progreso.service';
import { RecomendacionService } from './recomendacion.service';

/**
 * Lo que el entrenador hace con un alumno visible (spec 013, criterios 3, 4, 7 a 12, 14 y 15, con la 041a, criterios 2, 12 a 17 y 27; HU-21): ver su progreso
 * (`GET /api/mis-alumnos/{id}/evaluaciones`), enviar la evaluación del mes (`PUT …/evaluacion`, queda pendiente) y recomendar un cambio de nivel (`POST …/recomendacion-nivel`). Las
 * tres son de `EDITAR_RENDIMIENTO` con alcance `CON_APROBACION`: el
 * `ADMIN`, la `SECRETARIA` y el `ALUMNO` reciben 403 `SIN_PERMISO`. El entrenador y la academia salen de la sesión: ninguna ruta los recibe en la dirección, la consulta, las
 * cabeceras o el cuerpo (los esquemas son estrictos). Orden de las comprobaciones (el de 002): sesión → academia activa → cambio obligatorio → permiso → alcance → cuerpo y
 * parámetros (400) → recurso (404, el de la 008). El cuerpo se valida a mano, después del alcance, para que ese orden sea el del criterio 3. El `{id}` no pasa por pipes: lo
 * valida la lectura. Respuestas con `Cache-Control: no-store`. No hay ruta con el id de una evaluación o de una recomendación (DT-3): el entrenador no las retira ni las cambia
 * (DR-6). `HEAD` responde 404 (`/mis-alumnos` está en `PREFIJOS_SIN_HEAD`).
 */
@Controller('mis-alumnos')
export class EvaluacionesDelEntrenadorController {
  private readonly validarEvaluacion = new ValidarCon(guardarEvaluacionSchema);
  private readonly validarRecomendacion = new ValidarCon(recomendarNivelSchema);

  constructor(
    private readonly progreso: ProgresoService,
    private readonly evaluaciones: EvaluacionService,
    private readonly recomendaciones: RecomendacionService,
  ) {}

  @Get(':id/evaluaciones')
  @Permiso('EDITAR_RENDIMIENTO')
  @Header('Cache-Control', 'no-store')
  leer(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<ProgresoDelEntrenador> {
    exigirCeldaDelPermiso(sesion, 'EDITAR_RENDIMIENTO', 'CON_APROBACION');
    return this.progreso.delEntrenador(sesion.usuario.academiaId, sesion.usuario.id, id);
  }

  @Put(':id/evaluacion')
  @HttpCode(200)
  @Permiso('EDITAR_RENDIMIENTO')
  @Header('Cache-Control', 'no-store')
  guardar(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body() cuerpo: unknown,
    @Req() solicitud: Request,
  ): Promise<RespuestaEvaluacion> {
    exigirCeldaDelPermiso(sesion, 'EDITAR_RENDIMIENTO', 'CON_APROBACION');
    const datos = this.validarEvaluacion.transform(cuerpo);
    return this.evaluaciones.guardar(sesion, id, datos, solicitud.ip ?? null);
  }

  /** 201 con la recomendación creada; 200 con la misma si ya estaba (un doble clic no duplica, criterio 14). */
  @Post(':id/recomendacion-nivel')
  @Permiso('EDITAR_RENDIMIENTO')
  @Header('Cache-Control', 'no-store')
  async recomendar(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body() cuerpo: unknown,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<RespuestaRecomendacion> {
    exigirCeldaDelPermiso(sesion, 'EDITAR_RENDIMIENTO', 'CON_APROBACION');
    const datos = this.validarRecomendacion.transform(cuerpo);
    const resultado = await this.recomendaciones.recomendar(sesion, id, datos, solicitud.ip ?? null);
    respuesta.status(resultado.creada ? 201 : 200);
    return resultado.respuesta;
  }
}
