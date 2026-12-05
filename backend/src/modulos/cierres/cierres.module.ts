import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria';
import { CierresController } from './cierres.controller';
import { CierresService } from './cierres.service';
import { RecuperacionesService } from './recuperaciones.service';

/**
 * Días de cierre (spec 017a): el administrador registra cuándo cierra la piscina y lo anula antes de que empiece. El módulo de la asistencia y el de las clases particulares leen los cierres con las
 * funciones de `index.ts` (sin Nest) y toman el consultivo compartido; no importan este módulo (DT-11).
 */
@Module({
  imports: [AuditoriaModule],
  controllers: [CierresController],
  providers: [CierresService, RecuperacionesService],
})
export class CierresModule {}
