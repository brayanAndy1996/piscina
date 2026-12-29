import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria';
import { AutenticacionModule } from '../autenticacion';
import { OpcionesDeAsistenciaService } from './asistencia/opciones-asistencia.service';
import { ReportesDeAsistenciaService } from './asistencia/reportes-asistencia.service';
import { ReportesDeOperacionService } from './asistencia/reportes-operacion.service';
import { ColaDeExportacion, ColaDeExportacionConImagenes } from './exportacion/cola';
import { GENERADOR_EXCEL_REPORTE, GENERADOR_PDF_REPORTE, type GeneradorDeReporte } from './exportacion/documento';
import { generarExcelDeReporte } from './exportacion/excel';
import { ExportacionService } from './exportacion/exportacion.service';
import { generarPdfDeReporte } from './exportacion/pdf';
import { EXPORTACION_CON_IMAGENES, InscripcionesEnLineaController } from './inscripciones-en-linea.controller';
import { InscripcionesEnLineaService } from './inscripciones-en-linea.service';
import { OpcionesDeReportesService } from './opciones.service';
import { ReportesController } from './reportes.controller';
import { ReportesDeAsistenciaController } from './reportes-asistencia.controller';
import { ReportesService } from './reportes.service';

/**
 * Los reportes de dinero (spec 033): R1, R2 y R3 (033a) y R8, R9 y R14 (033b) con sus opciones de filtro y la base de exportación a Excel y PDF que reutilizan la 034 y la 036, y los de
 * asistencia y mensualidades (spec 034): R4, R5 y R7 (034a) con sus opciones y los de operación R10, R11, R13 y R15 (034b), en su propio controlador y con `VER_REPORTES_ASISTENCIA`.
 * «Inscripciones en línea» (044) tiene su controlador, su servicio y una segunda `ExportacionService` con su propia cola; es el único que escribe (la auditoría de cada
 * descarga). Los demás son de solo lectura: usan las lecturas públicas de `caja`, `pagos` y `pagos-entrenadores` y las funciones de `pagos` (sus `index.ts`). Los generadores se proveen con tokens para que las pruebas de integración los reemplacen
 * (`overrideProvider(GENERADOR_EXCEL_REPORTE)`); `ColaDeExportacion` es una sola por proceso, distinta de la del PDF del cierre. Importa `AutenticacionModule` para volver
 * a comprobar la sesión cuando una descarga recibe su turno. La base y el reloj son globales.
 */
@Module({
  imports: [AuditoriaModule, AutenticacionModule],
  controllers: [ReportesController, ReportesDeAsistenciaController, InscripcionesEnLineaController],
  // La consulta de la auditoría (036b) descarga su Excel con la misma cola y los mismos generadores.
  exports: [ExportacionService],
  providers: [
    ReportesService,
    OpcionesDeReportesService,
    ReportesDeAsistenciaService,
    ReportesDeOperacionService,
    OpcionesDeAsistenciaService,
    ExportacionService,
    ColaDeExportacion,
    InscripcionesEnLineaService,
    ColaDeExportacionConImagenes,
    {
      provide: EXPORTACION_CON_IMAGENES,
      useFactory: (cola: ColaDeExportacionConImagenes, excel: GeneradorDeReporte, pdf: GeneradorDeReporte) =>
        new ExportacionService(cola, excel, pdf),
      inject: [ColaDeExportacionConImagenes, GENERADOR_EXCEL_REPORTE, GENERADOR_PDF_REPORTE],
    },
    { provide: GENERADOR_EXCEL_REPORTE, useValue: { generar: generarExcelDeReporte } },
    { provide: GENERADOR_PDF_REPORTE, useValue: { generar: generarPdfDeReporte } },
  ],
})
export class ReportesModule {}
