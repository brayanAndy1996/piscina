import { Module } from '@nestjs/common';
import { CuentaDelAlumnoController } from './cuenta-del-alumno.controller';
import { CuentasService } from './cuentas.service';
import { MiCuentaController } from './mi-cuenta.controller';

/**
 * La cuenta del alumno y la falta de pago (spec 043a): `mi-cuenta`, la cuenta de la ficha y «Reactivar cuenta». El cálculo (`dominio/cuenta.ts`) y sus lecturas (`lectura.ts` y `bloqueo.ts`) no
 * importan de `autenticacion`: la sesión y el pago importan esas funciones sueltas, así no hay ciclo de módulos. El reloj y la base son globales.
 */
@Module({
  controllers: [MiCuentaController, CuentaDelAlumnoController],
  providers: [CuentasService],
})
export class CuentasModule {}
