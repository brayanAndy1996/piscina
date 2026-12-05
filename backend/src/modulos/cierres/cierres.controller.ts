import { Body, Controller, Get, HttpCode, Param, Post, Put, Req, Res } from '@nestjs/common';
import {
  anularCierreSchema,
  type AnularCierre,
  asignarRecuperacionSchema,
  type AsignarRecuperacion,
  consultaCierresSchema,
  type ConsultaCierres,
  type DetalleCierre,
  registrarCierreSchema,
  type RegistrarCierre,
  type RespuestaCierre,
  type RespuestaCierres,
  type RespuestaRecuperacion,
} from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { consultaCruda } from '../../comun/http/parametro-crudo';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { CierresService } from './cierres.service';
import { RecuperacionesService } from './recuperaciones.service';

/**
 * Los días de cierre (spec 017a; HU-41, RN-33). Solo el `ADMIN` (`REGISTRAR_DIAS_CIERRE`, sección 2.1); la secretaria, el entrenador y el alumno reciben 403 y el Superadmin no tiene ruta aquí (D-29).
 * La academia sale siempre de la sesión: ninguna ruta la recibe en la dirección, la consulta o el cuerpo, y los esquemas son estrictos. Orden de las comprobaciones (el de 002): sesión → academia
 * activa → cambio obligatorio → permiso → cuerpo y parámetros → recurso. El `{id}` no pasa por pipes: uno que no es UUID responde el mismo 404 que uno que no existe o es de otra academia. `HEAD`
 * responde 404 (`/cierres` está en `PREFIJOS_SIN_HEAD`).
 */
@Controller('cierres')
export class CierresController {
  constructor(
    private readonly cierres: CierresService,
    private readonly recuperaciones: RecuperacionesService,
  ) {}

  /** `GET /api/cierres` (criterio 11): una lectura; no bloquea, no escribe y no audita. */
  @Get()
  @Permiso('REGISTRAR_DIAS_CIERRE')
  listar(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request): Promise<RespuestaCierres> {
    const consulta: ConsultaCierres = new ValidarCon(consultaCierresSchema).transform(consultaCruda(solicitud));
    return this.cierres.listar(sesion.usuario.academiaId, consulta);
  }

  /** 201 con el cierre nuevo; 200 con el mismo cierre si repite la clave y el pedido (doble clic o reintento, criterio 7). */
  @Post()
  @Permiso('REGISTRAR_DIAS_CIERRE')
  async registrar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(registrarCierreSchema)) datos: RegistrarCierre,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<RespuestaCierre> {
    const resultado = await this.cierres.registrar(sesion, datos, solicitud.ip ?? null);
    respuesta.status(resultado.creado ? 201 : 200);
    return { cierre: resultado.cierre };
  }

  /** `GET /api/cierres/{id}` (criterio 12). */
  @Get(':id')
  @Permiso('REGISTRAR_DIAS_CIERRE')
  detalle(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<DetalleCierre> {
    return this.cierres.detalle(sesion.usuario.academiaId, id);
  }

  @Post(':id/anulacion')
  @HttpCode(200)
  @Permiso('REGISTRAR_DIAS_CIERRE')
  async anular(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(anularCierreSchema)) datos: AnularCierre,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaCierre> {
    return { cierre: await this.cierres.anular(sesion, id, datos, solicitud.ip ?? null) };
  }

  /**
   * `PUT /api/cierres/{id}/recuperaciones/{claseId}` (017b, criterios 25 y 26): asigna o cambia la recuperación de una clase afectada. Idempotente por contenido: 200 siempre, con `{ recuperacion }`.
   * Ni el `{id}` ni el `{claseId}` pasan por pipes: uno que no es UUID responde el mismo 404 que uno que no existe o es de otra academia.
   */
  @Put(':id/recuperaciones/:claseId')
  @HttpCode(200)
  @Permiso('REGISTRAR_DIAS_CIERRE')
  asignarRecuperacion(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(asignarRecuperacionSchema)) datos: AsignarRecuperacion,
    @Param('id') id: string,
    @Param('claseId') claseId: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaRecuperacion> {
    return this.recuperaciones.asignar(sesion, id, claseId, datos, solicitud.ip ?? null);
  }
}
