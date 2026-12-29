import { Body, Controller, Get, Header, HttpCode, Param, Post, Req } from '@nestjs/common';
import {
  aprobarPropuestaSchema,
  type BandejaDeAprobaciones,
  consultaDeAprobacionesSchema,
  motivoDeResolucionSchema,
  type ResolucionDePropuesta,
} from '@aquagestion/contratos';
import type { Request } from 'express';
import { parametroCrudo } from '../../comun/http/parametro-crudo';
import { ValidarCon } from '../../comun/validacion';
import { exigirCeldaDelPermiso } from '../autenticacion/alcance';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { BandejaService } from './bandeja.service';
import { ResolucionService } from './resolucion.service';

/**
 * La bandeja de aprobaciones de recepción y sus resoluciones (spec 041a, criterios 14 y 20 a 24, y 041b, criterios 41 y 42): `GET /api/aprobaciones` y
 * `POST /api/aprobaciones/{evaluaciones|comentarios|fotos}/{id}/…`.
 * Todas son de `APROBAR_PROPUESTAS` (`ADMIN` y `SECRETARIA`). La academia y quien resuelve salen de la sesión; la tabla sale de la ruta. Orden: sesión → academia → cambio de clave →
 * permiso → celda → cuerpo y parámetros → recurso. Nadie cambia el contenido al aprobar: un campo de más es 400. Los cambios de nivel se resuelven en sus rutas de siempre. `no-store`;
 * `HEAD` responde 404 (`/aprobaciones` está en `PREFIJOS_SIN_HEAD`).
 */
@Controller('aprobaciones')
export class AprobacionesController {
  private readonly validarConsulta = new ValidarCon(consultaDeAprobacionesSchema);
  private readonly validarAprobacion = new ValidarCon(aprobarPropuestaSchema);
  private readonly validarMotivo = new ValidarCon(motivoDeResolucionSchema);

  constructor(
    private readonly bandeja: BandejaService,
    private readonly resoluciones: ResolucionService,
  ) {}

  @Get()
  @Permiso('APROBAR_PROPUESTAS')
  @Header('Cache-Control', 'no-store')
  leer(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request): Promise<BandejaDeAprobaciones> {
    exigirCeldaDelPermiso(sesion, 'APROBAR_PROPUESTAS', 'TODO');
    const { tipo } = this.validarConsulta.transform({ tipo: parametroCrudo(solicitud, 'tipo') });
    return this.bandeja.leer(sesion.usuario.academiaId, tipo);
  }

  @Post('evaluaciones/:id/aprobacion')
  @HttpCode(200)
  @Permiso('APROBAR_PROPUESTAS')
  @Header('Cache-Control', 'no-store')
  aprobarEvaluacion(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body() cuerpo: unknown,
    @Req() solicitud: Request,
  ): Promise<ResolucionDePropuesta> {
    exigirCeldaDelPermiso(sesion, 'APROBAR_PROPUESTAS', 'TODO');
    this.validarAprobacion.transform(cuerpo);
    return this.resoluciones.aprobarEvaluacion(sesion, id, solicitud.ip ?? null);
  }

  @Post('evaluaciones/:id/rechazo')
  @HttpCode(200)
  @Permiso('APROBAR_PROPUESTAS')
  @Header('Cache-Control', 'no-store')
  rechazarEvaluacion(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body() cuerpo: unknown,
    @Req() solicitud: Request,
  ): Promise<ResolucionDePropuesta> {
    exigirCeldaDelPermiso(sesion, 'APROBAR_PROPUESTAS', 'TODO');
    const { motivo } = this.validarMotivo.transform(cuerpo);
    return this.resoluciones.rechazarEvaluacion(sesion, id, motivo, solicitud.ip ?? null);
  }

  @Post('comentarios/:id/aprobacion')
  @HttpCode(200)
  @Permiso('APROBAR_PROPUESTAS')
  @Header('Cache-Control', 'no-store')
  aprobarComentario(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body() cuerpo: unknown,
    @Req() solicitud: Request,
  ): Promise<ResolucionDePropuesta> {
    exigirCeldaDelPermiso(sesion, 'APROBAR_PROPUESTAS', 'TODO');
    this.validarAprobacion.transform(cuerpo);
    return this.resoluciones.aprobarComentario(sesion, id, solicitud.ip ?? null);
  }

  @Post('comentarios/:id/rechazo')
  @HttpCode(200)
  @Permiso('APROBAR_PROPUESTAS')
  @Header('Cache-Control', 'no-store')
  rechazarComentario(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body() cuerpo: unknown,
    @Req() solicitud: Request,
  ): Promise<ResolucionDePropuesta> {
    exigirCeldaDelPermiso(sesion, 'APROBAR_PROPUESTAS', 'TODO');
    const { motivo } = this.validarMotivo.transform(cuerpo);
    return this.resoluciones.rechazarComentario(sesion, id, motivo, solicitud.ip ?? null);
  }

  @Post('comentarios/:id/anulacion')
  @HttpCode(200)
  @Permiso('APROBAR_PROPUESTAS')
  @Header('Cache-Control', 'no-store')
  anularComentario(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body() cuerpo: unknown,
    @Req() solicitud: Request,
  ): Promise<ResolucionDePropuesta> {
    exigirCeldaDelPermiso(sesion, 'APROBAR_PROPUESTAS', 'TODO');
    const { motivo } = this.validarMotivo.transform(cuerpo);
    return this.resoluciones.anularComentario(sesion, id, motivo, solicitud.ip ?? null);
  }

  @Post('fotos/:id/aprobacion')
  @HttpCode(200)
  @Permiso('APROBAR_PROPUESTAS')
  @Header('Cache-Control', 'no-store')
  aprobarFoto(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body() cuerpo: unknown,
    @Req() solicitud: Request,
  ): Promise<ResolucionDePropuesta> {
    exigirCeldaDelPermiso(sesion, 'APROBAR_PROPUESTAS', 'TODO');
    this.validarAprobacion.transform(cuerpo);
    return this.resoluciones.aprobarFoto(sesion, id, solicitud.ip ?? null);
  }

  @Post('fotos/:id/rechazo')
  @HttpCode(200)
  @Permiso('APROBAR_PROPUESTAS')
  @Header('Cache-Control', 'no-store')
  rechazarFoto(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body() cuerpo: unknown,
    @Req() solicitud: Request,
  ): Promise<ResolucionDePropuesta> {
    exigirCeldaDelPermiso(sesion, 'APROBAR_PROPUESTAS', 'TODO');
    const { motivo } = this.validarMotivo.transform(cuerpo);
    return this.resoluciones.rechazarFoto(sesion, id, motivo, solicitud.ip ?? null);
  }
}
