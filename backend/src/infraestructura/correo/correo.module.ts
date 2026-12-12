import { type DynamicModule, Module } from '@nestjs/common';
import type { Entorno } from '../entorno';
import { ENVIADOR_CORREO } from './enviador-correo';
import { EnviadorCorreoDesactivado } from './enviador-correo-desactivado';
import { EnviadorCorreoSimulado } from './enviador-correo-simulado';

/**
 * Registra el enviador de correo de forma global según `CORREO_PROVEEDOR` (spec 028, D-37): `simulado` (D-19) o `ninguno`, que no hace
 * nada. Con el proveedor real se suma un valor y una rama aquí, sin tocar los servicios. Las pruebas lo reemplazan con
 * `overrideProvider(ENVIADOR_CORREO).useValue(...)`.
 */
@Module({})
export class CorreoModule {
  static registrar(entorno: Entorno): DynamicModule {
    return {
      module: CorreoModule,
      global: true,
      providers: [
        {
          provide: ENVIADOR_CORREO,
          useClass: entorno.CORREO_PROVEEDOR === 'simulado' ? EnviadorCorreoSimulado : EnviadorCorreoDesactivado,
        },
      ],
      exports: [ENVIADOR_CORREO],
    };
  }
}
