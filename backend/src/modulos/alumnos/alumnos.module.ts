import { Module } from '@nestjs/common';
import { AlumnosController } from './alumnos.controller';
import { BusquedaService } from './busqueda.service';
import { CarnetService } from './carnet.service';
import { ClasesDeLaListaService } from './clases-de-la-lista.service';
import { FichaController } from './ficha.controller';
import { FichaService } from './ficha.service';
import { FotoAlumnoService } from './foto-alumno.service';
import { ListaDeAlumnosService } from './lista.service';
import { MiCarnetController } from './mi-carnet.controller';
import { GENERADOR_PDF_CARNET, generarPdfCarnet } from './pdf/carnet-pdf';

/**
 * Los alumnos y su carnet digital (spec 008a): el carnet con su QR, el PDF, la regeneración del QR y la búsqueda; y (008b) la foto del alumno desde el panel; y (012) la ficha completa para recepción; y (025a) la lista de alumnos con filtros; y (025b) su vista por clase y las clases para filtrar y contar. El generador del PDF se provee con
 * un token para que las pruebas de integración lo reemplacen con `overrideProvider(GENERADOR_PDF_CARNET)` (criterio 12). El almacén de archivos y el
 * reloj son globales.
 */
@Module({
  controllers: [AlumnosController, FichaController, MiCarnetController],
  providers: [
    CarnetService,
    FichaService,
    BusquedaService,
    FotoAlumnoService,
    ListaDeAlumnosService,
    ClasesDeLaListaService,
    { provide: GENERADOR_PDF_CARNET, useValue: { generar: generarPdfCarnet } },
  ],
  exports: [CarnetService],
})
export class AlumnosModule {}
