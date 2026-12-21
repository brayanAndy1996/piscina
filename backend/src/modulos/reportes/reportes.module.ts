import { Module } from '@nestjs/common';
import { AutenticacionModule } from '../autenticacion';
import { ColaDeExportacion } from './exportacion/cola';
import { GENERADOR_EXCEL_REPORTE, GENERADOR_PDF_REPORTE } from './exportacion/documento';
import { generarExcelDeReporte } from './exportacion/excel';
import { ExportacionService } from './exportacion/exportacion.service';
import { generarPdfDeReporte } from './exportacion/pdf';
import { OpcionesDeReportesService } from './opciones.service';
import { ReportesController } from './reportes.controller';
import { ReportesService } from './reportes.service';

/**
 * Los reportes de dinero (spec 033): R1, R2 y R3 (033a) y R8, R9 y R14 (033b) con sus opciones de filtro y la base de exportación a Excel y PDF que reutilizan la 034 y la 036.
 * Solo lectura: usa las lecturas públicas de `caja`, `pagos` y `pagos-entrenadores` y las funciones de `pagos` (sus `index.ts`). Los generadores se proveen con tokens para que las pruebas de integración los reemplacen
 * (`overrideProvider(GENERADOR_EXCEL_REPORTE)`); `ColaDeExportacion` es una sola por proceso, distinta de la del PDF del cierre. Importa `AutenticacionModule` para volver
 * a comprobar la sesión cuando una descarga recibe su turno. La base y el reloj son globales.
 */
@Module({
  imports: [AutenticacionModule],
  controllers: [ReportesController],
  providers: [
    ReportesService,
    OpcionesDeReportesService,
    ExportacionService,
    ColaDeExportacion,
    { provide: GENERADOR_EXCEL_REPORTE, useValue: { generar: generarExcelDeReporte } },
    { provide: GENERADOR_PDF_REPORTE, useValue: { generar: generarPdfDeReporte } },
  ],
})
export class ReportesModule {}
