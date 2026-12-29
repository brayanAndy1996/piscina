import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria';
import { AutenticacionModule } from '../autenticacion';
import { ReportesModule } from '../reportes';
import { ConsultaAuditoriaController } from './consulta-auditoria.controller';
import { DatosAnterioresService } from './datos-anteriores.service';
import { DetalleDeAuditoriaService } from './detalle.service';
import { ExportacionDeAuditoriaService } from './exportacion.service';
import { ListaDeAuditoriaService } from './lista.service';
import { OpcionesDeAuditoriaService } from './opciones.service';

/**
 * Consultar la auditoría (spec 036, DT-10): aparte de `auditoria`, que solo registra, para que `reportes` (que ya lo importa) y este módulo no formen un ciclo. La base
 * y el reloj son globales. De `reportes` usa la exportación (misma cola y mismos generadores) y de `autenticacion`, la nueva comprobación de la sesión (036b).
 */
@Module({
  imports: [AuditoriaModule, AutenticacionModule, ReportesModule],
  controllers: [ConsultaAuditoriaController],
  providers: [
    ListaDeAuditoriaService,
    DetalleDeAuditoriaService,
    OpcionesDeAuditoriaService,
    DatosAnterioresService,
    ExportacionDeAuditoriaService,
  ],
})
export class ConsultaAuditoriaModule {}
