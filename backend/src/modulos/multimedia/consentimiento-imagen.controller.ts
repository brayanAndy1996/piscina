import { Body, Controller, Get, Header, Param, Post, Req, Res } from '@nestjs/common';
import {
  type ConsentimientoImagen,
  registrarConsentimientoImagenSchema,
  type RespuestaConsentimientoImagen,
} from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { ValidarCon } from '../../comun/validacion';
import { exigirCeldaDelPermiso } from '../autenticacion/alcance';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { ConsentimientoService } from './consentimiento.service';

/**
 * El consentimiento de imagen de un alumno, para recepción (spec 014, criterios 3, 23 y 24; D-07, DR-5, DR-6): consultarlo y registrar una autorización o una revocación.
 * Las dos rutas son de `REGISTRAR_INSCRIPCION_Y_COBRO` con alcance `TODO` (el administrador y la secretaria): el `ENTRENADOR` y el `ALUMNO` reciben 403 `SIN_PERMISO`. Orden de las
 * comprobaciones: sesión → academia activa → cambio obligatorio → permiso → alcance → cuerpo (400) → recurso (404, el de la 008). El cuerpo se valida a mano, después del alcance.
 * El alumno sale de la dirección y la academia y quien registra, de la sesión. `HEAD` responde 404 (`/alumnos` está en `PREFIJOS_SIN_HEAD`). Respuestas con `Cache-Control: no-store`.
 */
@Controller('alumnos')
export class ConsentimientoImagenController {
  private readonly validarRegistro = new ValidarCon(registrarConsentimientoImagenSchema);

  constructor(private readonly consentimiento: ConsentimientoService) {}

  @Get(':id/consentimiento-imagen')
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  @Header('Cache-Control', 'no-store')
  consultar(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<ConsentimientoImagen> {
    exigirCeldaDelPermiso(sesion, 'REGISTRAR_INSCRIPCION_Y_COBRO', 'TODO');
    return this.consentimiento.consultar(sesion.usuario.academiaId, id);
  }

  /** 201 con el vigente nuevo; 200 con el mismo si ya estaba así (un doble clic no duplica, criterio 24). */
  @Post(':id/consentimiento-imagen')
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  @Header('Cache-Control', 'no-store')
  async registrar(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body() cuerpo: unknown,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<RespuestaConsentimientoImagen> {
    exigirCeldaDelPermiso(sesion, 'REGISTRAR_INSCRIPCION_Y_COBRO', 'TODO');
    const datos = this.validarRegistro.transform(cuerpo);
    const resultado = await this.consentimiento.registrar(sesion, id, datos.aceptado, solicitud.ip ?? null);
    respuesta.status(resultado.creada ? 201 : 200);
    return resultado.respuesta;
  }
}
