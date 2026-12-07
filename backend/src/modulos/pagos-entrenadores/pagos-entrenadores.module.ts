import { Module } from '@nestjs/common';
import { MisPagosController } from './mis-pagos.controller';
import { PagosEntrenadoresController } from './pagos-entrenadores.controller';
import { PagosEntrenadoresService } from './pagos-entrenadores.service';

/**
 * Pagos a entrenadores (spec 019; HU-39, RN-31, RN-35): el administrador deja constancia de cada pago en efectivo a un entrenador, desde la caja abierta (crea su egreso, `registrarEgresoEnCajaAbierta`) o por
 * fuera de ella, y el entrenador lo ve como «Cancelado» en «Mis pagos». Usa las funciones de la caja sin Nest; nadie importa este módulo (DT-12). La base, el reloj y la auditoría (`insertarEnAuditoriaDeAcademia`)
 * no necesitan importarse.
 */
@Module({
  controllers: [PagosEntrenadoresController, MisPagosController],
  providers: [PagosEntrenadoresService],
})
export class PagosEntrenadoresModule {}
