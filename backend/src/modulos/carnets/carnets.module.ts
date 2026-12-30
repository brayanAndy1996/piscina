import { Module } from '@nestjs/common';
import { generarPdfCarnetEntrenador } from '../alumnos';
import { CarnetEntrenadorService } from './carnet-entrenador.service';
import { CarnetsDeEntrenadoresController } from './carnets-de-entrenadores.controller';
import { FotoEntrenadorService } from './foto-entrenador.service';
import { GENERADOR_PDF_CARNET_ENTRENADOR } from './generador-entrenador';
import { MiCarnetEntrenadorController } from './mi-carnet-entrenador.controller';

/**
 * Los carnets que no son de un alumno (spec 047a): el del entrenador, propio y visto por el personal, y su foto (DT-4). Un módulo aparte para no hacer que todo lo que importa `alumnos` dependa de él. El
 * generador del PDF se provee con un token para que las pruebas de integración lo reemplacen.
 */
@Module({
  controllers: [MiCarnetEntrenadorController, CarnetsDeEntrenadoresController],
  providers: [
    CarnetEntrenadorService,
    FotoEntrenadorService,
    { provide: GENERADOR_PDF_CARNET_ENTRENADOR, useValue: { generar: generarPdfCarnetEntrenador } },
  ],
})
export class CarnetsModule {}
