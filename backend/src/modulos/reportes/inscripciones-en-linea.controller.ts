import { Controller, Get, Header, Inject, Req, Res } from '@nestjs/common';
import type { RespuestaInscripcionesEnLinea } from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { consultaCruda } from '../../comun/http/parametro-crudo';
import { Permiso } from '../autenticacion/permiso.decorator';
import { SesionAcademiaService } from '../autenticacion/sesion-academia.service';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { atenderDescarga } from './exportacion/descarga';
import { ExportacionService } from './exportacion/exportacion.service';
import { InscripcionesEnLineaService } from './inscripciones-en-linea.service';

/** El token de la segunda `ExportacionService`, la de las descargas con imágenes, con su propia cola (044, DT-6). */
export const EXPORTACION_CON_IMAGENES = Symbol('EXPORTACION_CON_IMAGENES');

/**
 * «Inscripciones en línea» (spec 044): la pantalla en JSON y el Excel; no hay PDF (DT-3). `VER_REPORTES_FINANCIEROS` con alcance `TODO` (la secretaria, 403). Las rutas son
 * literales y solo `GET` (`/reportes` está en `PREFIJOS_SIN_HEAD`), todas con `Cache-Control: no-store`. El orden de las comprobaciones es el de `ReportesController`.
 */
@Controller('reportes/inscripciones-en-linea')
export class InscripcionesEnLineaController {
  constructor(
    private readonly inscripciones: InscripcionesEnLineaService,
    @Inject(EXPORTACION_CON_IMAGENES) private readonly exportacion: ExportacionService,
    private readonly sesiones: SesionAcademiaService,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(InscripcionesEnLineaController.name);
  }

  @Get()
  @Permiso('VER_REPORTES_FINANCIEROS')
  @Header('Cache-Control', 'no-store')
  leer(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request): Promise<RespuestaInscripcionesEnLinea> {
    return this.inscripciones.leerEnJson(sesion, consultaCruda(solicitud));
  }

  @Get('xlsx')
  @Permiso('VER_REPORTES_FINANCIEROS')
  xlsx(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request, @Res() respuesta: Response): Promise<void> {
    const definicion = this.inscripciones.definicion();
    return atenderDescarga({
      solicitud,
      respuesta,
      registro: this.registro,
      contexto: { usuarioId: sesion.usuario.id, academiaId: sesion.usuario.academiaId },
      generar: (senal) =>
        this.exportacion.exportar(sesion, definicion, consultaCruda(solicitud), 'xlsx', {
          senal,
          volverAVerificar: () => this.sesiones.volverAVerificar(solicitud, definicion.permiso),
          ip: solicitud.ip ?? null,
        }),
    });
  }
}
