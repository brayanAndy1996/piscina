import { Controller, Get, Header, Param, Req, Res } from '@nestjs/common';
import type {
  DetalleDeAuditoria,
  RespuestaAuditoria,
  RespuestaDatosAnteriores,
  RespuestaOpcionesDeAuditoria,
} from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { consultaCruda } from '../../comun/http/parametro-crudo';
import { IdDeRuta } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import { SesionAcademiaService } from '../autenticacion/sesion-academia.service';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { atenderDescarga, ExportacionService } from '../reportes';
import { DatosAnterioresService } from './datos-anteriores.service';
import { DetalleDeAuditoriaService } from './detalle.service';
import { ExportacionDeAuditoriaService } from './exportacion.service';
import { ListaDeAuditoriaService } from './lista.service';
import { OpcionesDeAuditoriaService } from './opciones.service';

/**
 * La consulta de la auditoría (spec 036; RN-22, RNF-06, D-42 punto 6). Solo `GET`: no hay ninguna ruta que edite ni borre registros (criterio 1; el Excel y los
 * datos anteriores agregan el suyo, 036b), y `HEAD`
 * responde 404 (`/auditoria` está en `PREFIJOS_SIN_HEAD`). Todo pide `VER_AUDITORIA`, solo del administrador; el Superadmin no tiene sesión de academia (401). La
 * academia sale siempre de la sesión. Orden: sesión → academia → cambio de clave → permiso (middleware y guard) → parámetros → lectura (criterio 3).
 */
@Controller('auditoria')
export class ConsultaAuditoriaController {
  constructor(
    private readonly lista: ListaDeAuditoriaService,
    private readonly detalles: DetalleDeAuditoriaService,
    private readonly opciones: OpcionesDeAuditoriaService,
    private readonly anteriores: DatosAnterioresService,
    private readonly archivos: ExportacionDeAuditoriaService,
    private readonly exportacion: ExportacionService,
    private readonly sesiones: SesionAcademiaService,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(ConsultaAuditoriaController.name);
  }

  @Get()
  @Permiso('VER_AUDITORIA')
  @Header('Cache-Control', 'no-store')
  leerLista(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request): Promise<RespuestaAuditoria> {
    return this.lista.leer(sesion, consultaCruda(solicitud));
  }

  /** Antes que `:id`. */
  @Get('opciones')
  @Permiso('VER_AUDITORIA')
  @Header('Cache-Control', 'no-store')
  leerOpciones(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
  ): Promise<RespuestaOpcionesDeAuditoria> {
    return this.opciones.leer(sesion, consultaCruda(solicitud));
  }

  /** Antes que `:id`. El orden de las comprobaciones y la descarga son los de los reportes (036b, criterios 25 y 28). */
  @Get('xlsx')
  @Permiso('VER_AUDITORIA')
  xlsx(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request, @Res() respuesta: Response): Promise<void> {
    const definicion = this.archivos.definicion();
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

  @Get(':id/datos-anteriores')
  @Permiso('VER_AUDITORIA')
  @Header('Cache-Control', 'no-store')
  leerDatosAnteriores(
    @SesionActual() sesion: SesionVerificada,
    @Param('id', IdDeRuta) id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaDatosAnteriores> {
    return this.anteriores.leer(sesion, id, solicitud.ip ?? null);
  }

  @Get(':id')
  @Permiso('VER_AUDITORIA')
  @Header('Cache-Control', 'no-store')
  leerDetalle(
    @SesionActual() sesion: SesionVerificada,
    @Param('id', IdDeRuta) id: string,
  ): Promise<DetalleDeAuditoria> {
    return this.detalles.leer(sesion, id);
  }
}
