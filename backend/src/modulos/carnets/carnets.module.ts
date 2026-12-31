import { Module } from '@nestjs/common';
import { generarPdfCarnetEntrenador } from '../alumnos';
import { AutenticacionModule } from '../autenticacion';
import { CarnetEntrenadorService } from './carnet-entrenador.service';
import { CarnetsDeEntrenadoresController } from './carnets-de-entrenadores.controller';
import { ColaDeCarnets } from './cola-de-carnets';
import { DescargaDeCarnetsController } from './descarga-de-carnets.controller';
import { DescargaDeCarnetsService } from './descarga-de-carnets.service';
import { FotoEntrenadorService } from './foto-entrenador.service';
import { GENERADOR_PDF_CARNETS } from './generador-del-lote';
import { GENERADOR_PDF_CARNET_ENTRENADOR } from './generador-entrenador';
import { MiCarnetEntrenadorController } from './mi-carnet-entrenador.controller';
import { generarPdfCarnets } from './pdf/carnets-lote-pdf';

/**
 * Los carnets que no son de un alumno (spec 047a): el del entrenador, propio y visto por el personal, y su foto (DT-4). Un módulo aparte para no hacer que todo lo que importa `alumnos` dependa de él. El
 * generador del PDF se provee con un token para que las pruebas de integración lo reemplacen.
 */
@Module({
  // `AutenticacionModule`, para volver a comprobar la sesión cuando la descarga de todos recibe su turno (047b).
  imports: [AutenticacionModule],
  controllers: [MiCarnetEntrenadorController, CarnetsDeEntrenadoresController, DescargaDeCarnetsController],
  providers: [
    CarnetEntrenadorService,
    FotoEntrenadorService,
    { provide: GENERADOR_PDF_CARNET_ENTRENADOR, useValue: { generar: generarPdfCarnetEntrenador } },
    DescargaDeCarnetsService,
    ColaDeCarnets,
    { provide: GENERADOR_PDF_CARNETS, useValue: { generar: generarPdfCarnets } },
  ],
})
export class CarnetsModule {}
