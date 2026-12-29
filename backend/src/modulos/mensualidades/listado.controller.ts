import { Controller, Get, Header, Req } from '@nestjs/common';
import {
  consultaListadoMensualidadesSchema,
  type ConsultaListadoMensualidades,
  type ListadoMensualidades,
  type MensualidadesAparte,
} from '@aquagestion/contratos';
import type { Request } from 'express';
import { consultaCruda } from '../../comun/http/parametro-crudo';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { MensualidadesAparteService } from './aparte.service';
import { ListadoDeMensualidadesService } from './listado.service';

/**
 * El listado de mensualidades de recepción (spec 010b, criterios 25 y 26; HU-11): `GET /api/mensualidades`. Es de `REGISTRAR_INSCRIPCION_Y_COBRO`
 * (`ADMIN` y `SECRETARIA`, DT-9). La academia sale siempre de la sesión: la ruta no recibe ninguna, y un parámetro que la API no define es un 400. Orden de
 * las comprobaciones (el de 002): sesión → academia activa → cambio obligatorio → permiso → parámetros → listado. `HEAD` responde 404 (`/mensualidades`
 * está en `PREFIJOS_SIN_HEAD`). `GET /api/mensualidades/aparte` (043a, criterio 19) da «Por empezar» y «Por reactivar» con el mismo permiso y sin parámetros.
 */
@Controller('mensualidades')
export class ListadoDeMensualidadesController {
  private readonly validar = new ValidarCon(consultaListadoMensualidadesSchema);

  constructor(
    private readonly listado: ListadoDeMensualidadesService,
    private readonly listasAparte: MensualidadesAparteService,
  ) {}

  @Get('aparte')
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  @Header('Cache-Control', 'no-store')
  aparte(@SesionActual() sesion: SesionVerificada): Promise<MensualidadesAparte> {
    return this.listasAparte.listar(sesion.usuario.academiaId);
  }

  @Get()
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  listar(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request): Promise<ListadoMensualidades> {
    const consulta: ConsultaListadoMensualidades = this.validar.transform(consultaCruda(solicitud));
    return this.listado.listar(sesion.usuario.academiaId, consulta);
  }
}
