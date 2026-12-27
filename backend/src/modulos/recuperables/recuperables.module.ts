import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria';
import { AgendaService } from './agenda.service';
import { ClasesExtraController } from './extras.controller';
import { ExtrasService } from './extras.service';
import { ClasesPorCompletarController } from './por-completar.controller';
import { PorCompletarService } from './por-completar.service';
import {
  RecuperablesController,
  RecuperablesDelAlumnoController,
  RecuperacionesAgendadasController,
} from './recuperables.controller';
import { RecuperablesService } from './recuperables.service';

/**
 * Las clases recuperables (spec 018a): el administrador convierte las clases no usadas del mes anterior de un alumno en recuperables con fecha límite y motivo, y recepción las ve en su ficha. El
 * marcado de la asistencia y el panel del alumno leen con las funciones de `index.ts` (sin Nest); no importan este módulo (DT-13).
 */
@Module({
  imports: [AuditoriaModule],
  controllers: [
    RecuperablesDelAlumnoController,
    ClasesExtraController,
    RecuperablesController,
    RecuperacionesAgendadasController,
    ClasesPorCompletarController,
  ],
  providers: [RecuperablesService, AgendaService, ExtrasService, PorCompletarService],
})
export class RecuperablesModule {}
