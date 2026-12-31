import { Body, Controller, Get, Param, Put, Req, UseGuards } from '@nestjs/common';
import {
  type CambiarLimiteDeAlumnos,
  cambiarLimiteDeAlumnosSchema,
  type RespuestaLimiteDeAlumnos,
} from '@aquagestion/contratos';
import type { Request } from 'express';
import { ValidarCon } from '../../comun/validacion';
import { SesionPlataformaGuard, SuperadminActual, type SuperadminAutenticado } from '../academias';
import { LimiteAlumnosService } from './limite-alumnos.service';

/**
 * El límite de alumnos desde la plataforma (spec 049, D-44.10): solo el Superadmin. El prefijo `/api/plataforma` ya exige su sesión
 * y responde `no-store`. La academia sale solo del id de la dirección.
 */
@Controller('plataforma/academias/:id/limite-alumnos')
@UseGuards(SesionPlataformaGuard)
export class LimitePlataformaController {
  constructor(private readonly servicio: LimiteAlumnosService) {}

  @Get()
  consultar(@Param('id') academiaId: string): Promise<RespuestaLimiteDeAlumnos> {
    return this.servicio.consultar(academiaId);
  }

  @Put()
  cambiar(
    @Param('id') academiaId: string,
    @Body(new ValidarCon(cambiarLimiteDeAlumnosSchema)) datos: CambiarLimiteDeAlumnos,
    @SuperadminActual() superadmin: SuperadminAutenticado,
    @Req() solicitud: Request,
  ): Promise<RespuestaLimiteDeAlumnos> {
    return this.servicio.cambiar(academiaId, datos.limite, superadmin.id, solicitud.ip ?? null);
  }
}
