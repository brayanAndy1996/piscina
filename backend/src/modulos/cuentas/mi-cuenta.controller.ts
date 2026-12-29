import { Controller, Get, Header } from '@nestjs/common';
import type { MiCuenta } from '@aquagestion/contratos';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { exigirAlcancePropio } from '../panel-alumno/alcance';
import { CuentasService } from './cuentas.service';

/**
 * `GET /api/mi-cuenta` (spec 043a, criterios 6, 17 y 18; D-14): la cuenta del `ALUMNO` de la sesión, sin ningún id. Es una de las pocas rutas que responden con la cuenta bloqueada. `VER_CARNET` con
 * alcance `PROPIO` (los demás roles, 403). `HEAD` responde 404 (`/mi-cuenta` está en `PREFIJOS_SIN_HEAD`).
 */
@Controller('mi-cuenta')
export class MiCuentaController {
  constructor(private readonly cuentas: CuentasService) {}

  @Get()
  @Permiso('VER_CARNET')
  @Header('Cache-Control', 'no-store')
  miCuenta(@SesionActual() sesion: SesionVerificada): Promise<MiCuenta> {
    exigirAlcancePropio(sesion, 'VER_CARNET');
    return this.cuentas.miCuenta(sesion.usuario.academiaId, sesion.usuario.id);
  }
}
