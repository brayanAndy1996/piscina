import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PinoLogger } from 'nestjs-pino';
import { errorParaRegistro } from '../../infraestructura/prisma';
import { LimpiezaMultimediaService } from './limpieza.service';

/** Cada 15 minutos, en el segundo 0 (spec 014, criterio 25; DT-15). */
export const PROGRAMACION_DE_LA_LIMPIEZA = '0 */15 * * * *';
export const NOMBRE_DE_LA_TAREA_DE_LIMPIEZA = 'limpieza-multimedia';

/**
 * La tarea programada de la limpieza de multimedia (spec 014, criterio 25; DT-15, DT-20; D-25): corre `LimpiezaMultimediaService.limpiar` cada 15 minutos y una vez al arrancar
 * (si el servidor estuvo apagado, descarta las subidas que quedaron a medias y borra los archivos pendientes). Solo se carga con `TAREAS_PROGRAMADAS=activas`
 * (`TareasMultimediaModule`), junto con `ScheduleModule`: con `inactivas` no hay ninguna tarea y las pruebas llaman al servicio directamente. Una bandera en memoria evita que dos
 * vueltas del mismo proceso se pisen; entre instancias lo ordena el bloqueo consultivo por academia del servicio.
 */
@Injectable()
export class LimpiezaMultimediaTarea implements OnApplicationBootstrap {
  private enCurso = false;

  constructor(
    private readonly limpieza: LimpiezaMultimediaService,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(LimpiezaMultimediaTarea.name);
  }

  onApplicationBootstrap(): void {
    // Sin esperar: el arranque de la API no depende de la base ni de la tarea. `vuelta` nunca rechaza; el `catch` es solo por si algo escapa.
    this.vuelta().catch((error: unknown) => {
      this.registro.error(
        { err: errorParaRegistro(error) },
        'La vuelta de arranque de la limpieza de multimedia falló',
      );
    });
  }

  @Cron(PROGRAMACION_DE_LA_LIMPIEZA, { name: NOMBRE_DE_LA_TAREA_DE_LIMPIEZA })
  async alCumplirse(): Promise<void> {
    await this.vuelta();
  }

  /** Una vuelta que nunca lanza: el servicio ya registra el error de cada academia; esto cubre lo que escape de él. */
  private async vuelta(): Promise<void> {
    if (this.enCurso) return;
    this.enCurso = true;
    try {
      await this.limpieza.limpiar();
    } catch (error) {
      this.registro.error({ err: errorParaRegistro(error) }, 'La vuelta de la limpieza de multimedia falló');
    } finally {
      this.enCurso = false;
    }
  }
}
