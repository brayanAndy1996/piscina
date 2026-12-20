import { Controller, Get, Header, Req } from '@nestjs/common';
import { consultaDashboardSchema, type RespuestaDashboard } from '@aquagestion/contratos';
import type { Request } from 'express';
import { consultaCruda } from '../../comun/http/parametro-crudo';
import { ValidarCon } from '../../comun/validacion';
import { sinPermiso } from '../autenticacion/errores-de-acceso';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { alcanceDeCajas } from '../caja';
import { DashboardService } from './dashboard.service';

/**
 * El dashboard del administrador (spec 032, criterios 1 a 3 y 6; HU-32, D-42 punto 2): `GET /api/dashboard`. Pide `VER_REPORTES_FINANCIEROS` y, antes de leer
 * la dirección, que la celda del rol sea `TODO` (`alcanceDeCajas`, la misma función del historial y del resumen del día, DT-1): la secretaria (`SU_CAJA`) o una
 * celda vacía responden 403 `SIN_PERMISO`. La academia sale siempre de la sesión: la ruta no recibe ningún parámetro y cualquiera es un 400. Orden de las
 * comprobaciones: sesión → academia activa → cambio obligatorio → permiso → alcance → parámetros → lectura. Responde con `Cache-Control: no-store`. `HEAD` y los
 * demás métodos responden 404 (`/dashboard` está en `PREFIJOS_SIN_HEAD`). No escribe ni audita.
 */
@Controller('dashboard')
export class DashboardController {
  private readonly validar = new ValidarCon(consultaDashboardSchema);

  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @Permiso('VER_REPORTES_FINANCIEROS')
  @Header('Cache-Control', 'no-store')
  leer(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request): Promise<RespuestaDashboard> {
    if (alcanceDeCajas(sesion.usuario.rol) !== 'TODO') throw sinPermiso();
    this.validar.transform(consultaCruda(solicitud));
    return this.dashboard.leer(sesion);
  }
}
