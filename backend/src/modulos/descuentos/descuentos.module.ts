import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria';
import { DescuentosController } from './descuentos.controller';
import { DescuentosService } from './descuentos.service';

/** Códigos de descuento de cada academia (spec 015): porcentaje o monto fijo, con fechas, límite de usos y planes. */
@Module({
  imports: [AuditoriaModule],
  controllers: [DescuentosController],
  providers: [DescuentosService],
  exports: [DescuentosService],
})
export class DescuentosModule {}
