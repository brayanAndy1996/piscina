import { Module } from '@nestjs/common';
import { ConsultaAuditoriaController } from './consulta-auditoria.controller';
import { DetalleDeAuditoriaService } from './detalle.service';
import { ListaDeAuditoriaService } from './lista.service';
import { OpcionesDeAuditoriaService } from './opciones.service';

/**
 * Consultar la auditoría (spec 036, DT-10): aparte de `auditoria`, que solo registra, para que `reportes` (que ya lo importa) y este módulo no formen un ciclo. La base
 * y el reloj son globales.
 */
@Module({
  controllers: [ConsultaAuditoriaController],
  providers: [ListaDeAuditoriaService, DetalleDeAuditoriaService, OpcionesDeAuditoriaService],
})
export class ConsultaAuditoriaModule {}
