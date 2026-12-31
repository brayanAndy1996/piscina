import { Body, Controller, Delete, Get, HttpCode, Param, Put, Req, UseGuards } from '@nestjs/common';
import {
  type ColoresDeAcademia,
  coloresDeAcademiaSchema,
  type FondoTipo,
  type FormaDeFondo,
  type RespuestaApariencia,
} from '@aquagestion/contratos';
import type { Request } from 'express';
import { tipoDeMedio } from '../../comun/http/cuerpo-imagen';
import { ValidarCon } from '../../comun/validacion';
import { SesionPlataformaGuard, SuperadminActual, type SuperadminAutenticado } from '../academias';
import { AparienciaService } from './apariencia.service';
import { FondosService } from './fondos.service';

/**
 * La apariencia de cada academia desde la plataforma (spec 048, D-44.6): solo el Superadmin. El prefijo `/api/plataforma` ya
 * exige su sesión y responde `no-store`. La academia sale solo del id de la dirección.
 */
@Controller('plataforma/academias/:id/apariencia')
@UseGuards(SesionPlataformaGuard)
export class AparienciaPlataformaController {
  constructor(
    private readonly servicio: AparienciaService,
    private readonly fondos: FondosService,
  ) {}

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

  // Las formas van como rutas literales: cualquier otra es un 404 sin tocar la base. El tipo, la codificación y el tamaño de la
  // imagen ya los decidió el lector binario (`cuerpo-imagen.ts`).
  @Put('fondos/escritorio')
  @HttpCode(200)
  subirEscritorio(
    @Param('id') academiaId: string,
    @SuperadminActual() superadmin: SuperadminAutenticado,
    @Req() solicitud: Request,
  ): Promise<RespuestaApariencia> {
    return this.subir(academiaId, 'escritorio', superadmin, solicitud);
  }

  @Put('fondos/celular')
  @HttpCode(200)
  subirCelular(
    @Param('id') academiaId: string,
    @SuperadminActual() superadmin: SuperadminAutenticado,
    @Req() solicitud: Request,
  ): Promise<RespuestaApariencia> {
    return this.subir(academiaId, 'celular', superadmin, solicitud);
  }

  /** Sin cuerpo: uno que venga no se lee. Idempotente. */
  @Delete('fondos/escritorio')
  @HttpCode(204)
  quitarEscritorio(
    @Param('id') academiaId: string,
    @SuperadminActual() superadmin: SuperadminAutenticado,
    @Req() solicitud: Request,
  ): Promise<void> {
    return this.fondos.quitar(academiaId, 'escritorio', superadmin.id, solicitud.ip ?? null);
  }

  @Delete('fondos/celular')
  @HttpCode(204)
  quitarCelular(
    @Param('id') academiaId: string,
    @SuperadminActual() superadmin: SuperadminAutenticado,
    @Req() solicitud: Request,
  ): Promise<void> {
    return this.fondos.quitar(academiaId, 'celular', superadmin.id, solicitud.ip ?? null);
  }

  private subir(
    academiaId: string,
    forma: FormaDeFondo,
    superadmin: SuperadminAutenticado,
    solicitud: Request,
  ): Promise<RespuestaApariencia> {
    const cuerpo: unknown = solicitud.body;
    const imagen = Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.alloc(0);
    const tipo: FondoTipo = tipoDeMedio(solicitud.headers['content-type']) === 'image/png' ? 'image/png' : 'image/jpeg';
    return this.fondos.subir(academiaId, forma, imagen, tipo, superadmin.id, solicitud.ip ?? null);
  }
}
