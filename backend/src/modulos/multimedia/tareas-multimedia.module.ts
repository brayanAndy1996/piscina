import { Module } from '@nestjs/common';
import { LimpiezaMultimediaTarea } from './limpieza.tarea';
import { MultimediaModule } from './multimedia.module';

/**
 * Las tareas programadas de multimedia (spec 014, criterio 25): la limpieza. `AppModule` lo carga, junto con `ScheduleModule.forRoot()`, solo con `TAREAS_PROGRAMADAS=activas`; con
 * `inactivas` ni la tarea ni el planificador existen. El servicio (`LimpiezaMultimediaService`) está en `MultimediaModule`, que siempre se carga.
 */
@Module({ imports: [MultimediaModule], providers: [LimpiezaMultimediaTarea] })
export class TareasMultimediaModule {}
