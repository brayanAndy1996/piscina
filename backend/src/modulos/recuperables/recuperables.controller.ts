import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import {
  type AgendarRecuperacion,
  agendarRecuperacionSchema,
  type AnularRecuperables,
  anularRecuperablesSchema,
  type CancelarRecuperacion,
  cancelarRecuperacionSchema,
  type DetalleClaseRecuperable,
  fechaSchema,
  type HabilitarRecuperables,
  habilitarRecuperablesSchema,
  type OfertaDeRecuperacion,
  type RecuperablesDelAlumno,
  type RespuestaClaseRecuperable,
  type RespuestaRecuperacionAgendada,
} from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { AgendaService } from './agenda.service';
import { RecuperablesService } from './recuperables.service';

/**
 * Las clases recuperables de un alumno (spec 018a; HU-35, RN-23): la ficha de recepción (`AGENDAR_RECUPERACION`: `ADMIN` y `SECRETARIA`) y habilitar (`HABILITAR_CLASES_RECUPERABLES`: `ADMIN` y, desde la 045b, `SECRETARIA`).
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

/**
 * En la dirección, `claseId` es un texto cualquiera: uno que no es UUID responde el mismo 404 que uno que no existe o es de otra academia (criterio 23). El contrato compartido (`agendarRecuperacionSchema`)
 * sigue exigiendo un UUID; el resto del cuerpo es el mismo, estricto.
 */
const agendarEnLaDireccionSchema = agendarRecuperacionSchema.extend({ claseId: z.string('La clase no es válida.') });

/**
 * `/api/clases-recuperables/{id}`: la anulación (criterio 8: `HABILITAR_CLASES_RECUPERABLES`, `ADMIN` y, desde la 045b, `SECRETARIA`) y, desde la 018b, el detalle, la oferta y agendar (criterios 24 y 25, `AGENDAR_RECUPERACION`:
 * `ADMIN` y `SECRETARIA`). `/clases-recuperables` está en `PREFIJOS_SIN_HEAD`.
 */
@Controller('clases-recuperables')
export class RecuperablesController {
  constructor(
    private readonly recuperables: RecuperablesService,
    private readonly agenda: AgendaService,
  ) {}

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

  /** `GET /api/clases-recuperables/{id}` (criterio 24): la habilitación con sus agendadas. Una lectura, sin bloqueos ni auditoría. */
  @Get(':id')
  @Permiso('AGENDAR_RECUPERACION')
  @Header('Cache-Control', 'no-store')
  detalle(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<DetalleClaseRecuperable> {
    return this.agenda.detalle(sesion.usuario.academiaId, id);
  }

  /** `GET /api/clases-recuperables/{id}/oferta?fecha=AAAA-MM-DD` (criterio 24): las clases en que se puede agendar ese día. Una lectura, sin bloqueos ni auditoría. */
  @Get(':id/oferta')
  @Permiso('AGENDAR_RECUPERACION')
  @Header('Cache-Control', 'no-store')
  oferta(
    @SesionActual() sesion: SesionVerificada,
    @Query('fecha', new ValidarCon(fechaSchema)) fecha: string,
    @Param('id') id: string,
  ): Promise<OfertaDeRecuperacion> {
    return this.agenda.oferta(sesion.usuario.academiaId, id, fecha);
  }

  /** `POST /api/clases-recuperables/{id}/recuperaciones` (criterio 25): 201 con la agendada nueva; 200 con la misma si repite la clave y el pedido. */
  @Post(':id/recuperaciones')
  @Permiso('AGENDAR_RECUPERACION')
  async agendar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(agendarEnLaDireccionSchema)) datos: AgendarRecuperacion,
    @Param('id') id: string,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<RespuestaRecuperacionAgendada> {
    const resultado = await this.agenda.agendar(sesion, id, datos, solicitud.ip ?? null);
    respuesta.status(resultado.creada ? 201 : 200);
    return { recuperacionAgendada: resultado.recuperacionAgendada };
  }
}

/** `POST /api/recuperaciones-agendadas/{id}/cancelacion` (criterio 26): `AGENDAR_RECUPERACION`. `/recuperaciones-agendadas` está en `PREFIJOS_SIN_HEAD`. */
@Controller('recuperaciones-agendadas')
export class RecuperacionesAgendadasController {
  constructor(private readonly agenda: AgendaService) {}

  @Post(':id/cancelacion')
  @HttpCode(200)
  @Permiso('AGENDAR_RECUPERACION')
  async cancelar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(cancelarRecuperacionSchema)) datos: CancelarRecuperacion,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaRecuperacionAgendada> {
    return { recuperacionAgendada: await this.agenda.cancelar(sesion, id, datos, solicitud.ip ?? null) };
  }
}
