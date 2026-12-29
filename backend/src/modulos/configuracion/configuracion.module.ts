import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria';
import { ConfiguracionController } from './configuracion.controller';
import { ConfiguracionService } from './configuracion.service';
import { CuposPorHoraController } from './cupos-por-hora.controller';
import { CuposPorHoraService } from './cupos-por-hora.service';
import { LogoController } from './logo.controller';
import { LogoService } from './logo.service';
import { QrYapeConfiguracionController, QrYapeController } from './qr-yape.controller';
import { QrYapeService } from './qr-yape.service';

/** Configuración de cada academia (spec 003): tolerancia, días "por vencer", prioridad, bloqueo del ingreso y teléfono, más el logo (spec 022a), el QR de Yape (lote 037b) y los cupos por hora (038b). */
@Module({
  imports: [AuditoriaModule],
  controllers: [
    ConfiguracionController,
    CuposPorHoraController,
    LogoController,
    QrYapeConfiguracionController,
    QrYapeController,
  ],
  providers: [ConfiguracionService, CuposPorHoraService, LogoService, QrYapeService],
  exports: [ConfiguracionService],
})
export class ConfiguracionModule {}
