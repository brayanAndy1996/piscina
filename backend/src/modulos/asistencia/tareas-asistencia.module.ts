import { Module } from '@nestjs/common';
import { AsistenciaEntrenadoresModule } from '../asistencia-entrenadores';
import { AsistenciaModule } from './asistencia.module';
import { FaltasTarea } from './faltas.tarea';

/**
 * Las tareas programadas de la asistencia (spec 009b, criterios 23 y 33): la de faltas, que desde la 035a registra también las seguidas y las faltas de los entrenadores (DT-6). `AppModule` lo carga, junto con `ScheduleModule.forRoot()`, solo
 * con `TAREAS_PROGRAMADAS=activas`; con `inactivas` ni la tarea ni el planificador existen.
 */
@Module({ imports: [AsistenciaModule, AsistenciaEntrenadoresModule], providers: [FaltasTarea] })
export class TareasAsistenciaModule {}
