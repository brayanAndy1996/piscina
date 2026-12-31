import { Module } from '@nestjs/common';
import { AcademiasModule } from '../academias';
import { AuditoriaModule } from '../auditoria';
import { LimiteAlumnosController } from './limite-alumnos.controller';
import { LimiteAlumnosService } from './limite-alumnos.service';
import { LimitePlataformaController } from './limite-plataforma.controller';

/**
 * El límite de alumnos por academia (spec 049). El conteo y el bloqueo (`conteo.ts` y `bloqueo.ts`, sin Nest) los usa la inscripción.
 */
@Module({
  imports: [AcademiasModule, AuditoriaModule],
  controllers: [LimiteAlumnosController, LimitePlataformaController],
  providers: [LimiteAlumnosService],
})
export class LimiteAlumnosModule {}
