import { Module } from '@nestjs/common';
import { BusquedaDelEntrenadorService } from '../alumnos';
import { AsistenciaModule } from '../asistencia';
import { AsistenciaEntrenadoresModule } from '../asistencia-entrenadores';
import { AsistenciaDeHoyService } from './asistencia-de-hoy.service';
import { FichaDelEntrenadorService } from './ficha-del-entrenador.service';
import { MiHorarioController } from './mi-horario.controller';
import { MiHorarioService } from './mi-horario.service';
import { MisAlumnosController } from './mis-alumnos.controller';
import { MisCierresService } from './mis-cierres.service';
import { MisClasesParticularesService } from './mis-clases-particulares.service';
import { MisPropuestasController } from './mis-propuestas.controller';
import { MisPropuestasService } from './mis-propuestas.service';
import { MisRecuperacionesService } from './mis-recuperaciones.service';

/**
 * El panel del entrenador (spec 012; HU-18, HU-20): su horario, la ficha y el buscador de alumnos (041a) y la asistencia del mes de sus alumnos; desde la 016b, también sus clases particulares; y (025b) su asistencia de hoy; desde la 035a, también su QR (`asistencia-entrenadores`) y, desde la 035b, «Mi asistencia». Importa de `alumnos` («sus alumnos» y la ficha),
 * `asistencia` (la consulta del mes) sus funciones públicas; nadie importa este módulo (DT-13). El reloj, el almacén de archivos y la base son globales.
 */
@Module({
  imports: [AsistenciaModule, AsistenciaEntrenadoresModule],
  controllers: [MiHorarioController, MisAlumnosController, MisPropuestasController],
  providers: [
    MiHorarioService,
    FichaDelEntrenadorService,
    BusquedaDelEntrenadorService,
    MisClasesParticularesService,
    MisCierresService,
    MisRecuperacionesService,
    AsistenciaDeHoyService,
    MisPropuestasService,
  ],
})
export class PanelEntrenadorModule {}
