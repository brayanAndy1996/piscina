import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria';
import { ConfiguracionController } from './configuracion.controller';
import { ConfiguracionService } from './configuracion.service';
import { LogoController } from './logo.controller';
import { LogoService } from './logo.service';

/** Configuración de cada academia (spec 003): tolerancia, días "por vencer", prioridad, bloqueo del ingreso y teléfono, más el logo (spec 022a). */
@Module({
  imports: [AuditoriaModule],
  controllers: [ConfiguracionController, LogoController],
  providers: [ConfiguracionService, LogoService],
  exports: [ConfiguracionService],
})
export class ConfiguracionModule {}
