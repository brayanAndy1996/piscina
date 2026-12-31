import { Body, Controller, Get, Param, Put, Req, UseGuards } from '@nestjs/common';
import { type ColoresDeAcademia, coloresDeAcademiaSchema, type RespuestaApariencia } from '@aquagestion/contratos';
import type { Request } from 'express';
import { ValidarCon } from '../../comun/validacion';
import { SesionPlataformaGuard, SuperadminActual, type SuperadminAutenticado } from '../academias';
import { AparienciaService } from './apariencia.service';

/**
 * La apariencia de cada academia desde la plataforma (spec 048, D-44.6): solo el Superadmin. El prefijo `/api/plataforma` ya
 * exige su sesión y responde `no-store`. La academia sale solo del id de la dirección.
 */
@Controller('plataforma/academias/:id/apariencia')
@UseGuards(SesionPlataformaGuard)
export class AparienciaPlataformaController {
  constructor(private readonly servicio: AparienciaService) {}

  @Get()
  consultar(@Param('id') academiaId: string): Promise<RespuestaApariencia> {
    return this.servicio.consultar(academiaId);
  }

  @Put('colores')
  guardar(
    @Param('id') academiaId: string,
    @Body(new ValidarCon(coloresDeAcademiaSchema)) datos: ColoresDeAcademia,
    @SuperadminActual() superadmin: SuperadminAutenticado,
    @Req() solicitud: Request,
  ): Promise<RespuestaApariencia> {
    return this.servicio.guardarColores(academiaId, datos, superadmin.id, solicitud.ip ?? null);
  }
}
