import { Controller, Get, Header } from '@nestjs/common';
import type { RespuestaMisPagos } from '@aquagestion/contratos';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { PagosEntrenadoresService } from './pagos-entrenadores.service';

/**
 * Los pagos que el entrenador recibió (spec 019, criterio 20; HU-39): `GET /api/mis-pagos` sin ningún id. El entrenador sale solo de la sesión: un `?entrenadorId=`, `?id=`, un cuerpo o una cabecera se ignoran
 * (criterio 6). `VER_PAGOS_RECIBIDOS` con alcance `PROPIO`: el administrador, la secretaria y el alumno reciben 403 y el Superadmin no tiene ruta aquí (D-29). Solo `GET`: otros métodos son una ruta inexistente
 * (404) y `HEAD` también (`/mis-pagos` está en `PREFIJOS_SIN_HEAD`). Respuesta con `Cache-Control: no-store`; la respuesta nunca lleva el origen, la caja, quién registró ni el motivo de una anulación (DR-11, RNF-05).
 */
@Controller('mis-pagos')
export class MisPagosController {
  constructor(private readonly servicio: PagosEntrenadoresService) {}

  @Get()
  @Permiso('VER_PAGOS_RECIBIDOS')
  @Header('Cache-Control', 'no-store')
  async leer(@SesionActual() sesion: SesionVerificada): Promise<RespuestaMisPagos> {
    return { pagos: await this.servicio.misPagos(sesion) };
  }
}
