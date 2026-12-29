import { Module } from '@nestjs/common';
import { ArchivosEnDosPasos } from './archivos-en-dos-pasos';
import { BorradoService } from './borrado.service';
import { ConsentimientoService } from './consentimiento.service';
import { ConsentimientoImagenController } from './consentimiento-imagen.controller';
import { LecturaService } from './lectura.service';
import { LimpiezaMultimediaService } from './limpieza.service';
import { MiMultimediaController } from './mi-multimedia.controller';
import { MultimediaController } from './multimedia.controller';
import { SubidaService } from './subida.service';

/**
 * Multimedia por alumno y mes: fotos, consentimiento de imagen y galería (spec 014a; HU-22, RN-19, RNF-05, D-07, D-14, D-19). Tiene sus propios controladores en los prefijos
 * `multimedia`, `mi-panel` y `alumnos` (DT-1). Importa de `alumnos` («sus alumnos» y el alumno de la sesión), `autenticacion` (el actor vigente y la celda), `auditoria` y `comun` sus
 * funciones públicas; lo importan `AppModule`, `TareasMultimediaModule` (la tarea de limpieza) y `AprobacionesModule` (041b: el borrado de los archivos de una foto rechazada). El
 * reloj, la base y el almacén son globales.
 * `LimpiezaMultimediaService` está aquí, siempre cargado: las pruebas lo llaman directamente con `TAREAS_PROGRAMADAS=inactivas`.
 */
@Module({
  controllers: [MultimediaController, MiMultimediaController, ConsentimientoImagenController],
  providers: [
    ArchivosEnDosPasos,
    SubidaService,
    LecturaService,
    BorradoService,
    ConsentimientoService,
    LimpiezaMultimediaService,
  ],
  // La tarea programada (`TareasMultimediaModule`) usa el servicio de la limpieza; la bandeja (`AprobacionesModule`), los pasos de archivo.
  exports: [LimpiezaMultimediaService, ArchivosEnDosPasos],
})
export class MultimediaModule {}
