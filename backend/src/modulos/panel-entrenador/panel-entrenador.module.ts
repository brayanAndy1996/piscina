import { Module } from '@nestjs/common';
import { AsistenciaModule } from '../asistencia';
import { FichaDelEntrenadorService } from './ficha-del-entrenador.service';
import { MiHorarioController } from './mi-horario.controller';
import { MiHorarioService } from './mi-horario.service';
import { MisAlumnosController } from './mis-alumnos.controller';

/**
 * El panel del entrenador (spec 012; HU-18, HU-20): su horario, la ficha de sus alumnos y su asistencia del mes, todo de solo lectura. Importa de `alumnos` («sus alumnos» y la ficha),
 * `asistencia` (la consulta del mes) y `mensualidades` (los meses) sus funciones públicas; nadie importa este módulo (DT-13). El reloj, el almacén de archivos y la base son globales.
 */
@Module({
  imports: [AsistenciaModule],
  controllers: [MiHorarioController, MisAlumnosController],
  providers: [MiHorarioService, FichaDelEntrenadorService],
})
export class PanelEntrenadorModule {}
