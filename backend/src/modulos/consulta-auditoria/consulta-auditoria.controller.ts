import { Controller, Get, Header, Param, Req } from '@nestjs/common';
import type { DetalleDeAuditoria, RespuestaAuditoria, RespuestaOpcionesDeAuditoria } from '@aquagestion/contratos';
import type { Request } from 'express';
import { consultaCruda } from '../../comun/http/parametro-crudo';
import { IdDeRuta } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { DetalleDeAuditoriaService } from './detalle.service';
import { ListaDeAuditoriaService } from './lista.service';
import { OpcionesDeAuditoriaService } from './opciones.service';

/**
 * La consulta de la auditoría (spec 036; RN-22, RNF-06, D-42 punto 6). Solo `GET`: no hay ninguna ruta que escriba, edite ni borre registros (criterio 1), y `HEAD`
 * responde 404 (`/auditoria` está en `PREFIJOS_SIN_HEAD`). Todo pide `VER_AUDITORIA`, solo del administrador; el Superadmin no tiene sesión de academia (401). La
 * academia sale siempre de la sesión. Orden: sesión → academia → cambio de clave → permiso (middleware y guard) → parámetros → lectura (criterio 3).
 */
@Controller('auditoria')
export class ConsultaAuditoriaController {
  constructor(
    private readonly lista: ListaDeAuditoriaService,
    private readonly detalles: DetalleDeAuditoriaService,
    private readonly opciones: OpcionesDeAuditoriaService,
  ) {}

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
