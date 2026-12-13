import { Module } from '@nestjs/common';
import { AsistenciaModule } from '../asistencia';
import { AsistenciaDeHoyService } from './asistencia-de-hoy.service';
import { FichaDelEntrenadorService } from './ficha-del-entrenador.service';
import { MiHorarioController } from './mi-horario.controller';
import { MiHorarioService } from './mi-horario.service';
import { MisAlumnosController } from './mis-alumnos.controller';
import { MisCierresService } from './mis-cierres.service';
import { MisClasesParticularesService } from './mis-clases-particulares.service';
import { MisRecuperacionesService } from './mis-recuperaciones.service';

/**
 * El panel del entrenador (spec 012; HU-18, HU-20): su horario, la ficha de sus alumnos y su asistencia del mes, todo de solo lectura; desde la 016b, también sus clases particulares; y (025b) su asistencia de hoy. Importa de `alumnos` («sus alumnos» y la ficha),
 * `asistencia` (la consulta del mes) sus funciones públicas; nadie importa este módulo (DT-13). El reloj, el almacén de archivos y la base son globales.
 */
@Module({
  imports: [AsistenciaModule],
  controllers: [MiHorarioController, MisAlumnosController],
  providers: [
    MiHorarioService,
    FichaDelEntrenadorService,
    MisClasesParticularesService,
    MisCierresService,
    MisRecuperacionesService,
    AsistenciaDeHoyService,
  ],
})
export class PanelEntrenadorModule {}
