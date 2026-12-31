import { Module } from '@nestjs/common';
import { AcademiasModule } from '../academias';
import { AuditoriaModule } from '../auditoria';
import { AparienciaPlataformaController } from './apariencia-plataforma.controller';
import { AparienciaService } from './apariencia.service';

/** La apariencia por academia (spec 048): colores que elige el Superadmin. La lectura sin Nest (`lectura.ts`) la usan otros módulos. */
@Module({
  imports: [AcademiasModule, AuditoriaModule],
  controllers: [AparienciaPlataformaController],
  providers: [AparienciaService],
})
export class AparienciaModule {}
