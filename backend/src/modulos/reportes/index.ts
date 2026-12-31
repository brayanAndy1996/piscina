// Reportes de asistencia y mensualidades (spec 034a: R4, R5 y R7 con `opciones-asistencia`; 034b suma R10, R11, R13 y R15), en `ReportesDeAsistenciaController`, y reportes de dinero (spec 033): R1 «Ingresos y finanzas», R2 «Ingresos diarios» y R3 «Cierres de caja» con sus opciones de filtro (033a), R8 «Pagos por Yape y transferencia»,
// R14 «Pagos a entrenadores» (033b) y R9 «Ajustes de monto» (039), y la base de exportación a
// Excel y PDF que reutilizan la 034 y la 036 (sin Nest las funciones de documento y los generadores):
//   DocumentoDeReporte                el modelo común que arma la función de documento de cada reporte y leen los dos generadores.
//   GENERADOR_EXCEL_REPORTE y GENERADOR_PDF_REPORTE  los tokens de los generadores (las pruebas los reemplazan); `generarExcelDeReporte` y `generarPdfDeReporte` son los reales.
//   ColaDeExportacion                 la cola por proceso de las exportaciones (2 a la vez, 8 en espera, 2 por persona y 4 por academia). «Inscripciones en línea» (044),
//                                     con imágenes, tiene la suya (`ColaDeExportacionConImagenes`: 1, 4, 1 y 2).
//   DefinicionDeReporte               lo que cada reporte aporta a la exportación (034, DT-5): permiso, resolución de la consulta, lectura, documento y nombre en el archivo.
//   ExportacionService.exportar(...)  turno, nueva comprobación de la sesión, lectura, documento, generación y nombre del archivo, para la definición que se le pase.
//   atenderDescarga(...)              la respuesta de una descarga abandonable, con las cabeceras escritas con el `Buffer` completo.
export {
  ColaDeExportacion,
  ColaDeExportacionConImagenes,
  LIMITES_DE_EXPORTACION,
  LIMITES_DE_EXPORTACION_CON_IMAGENES,
} from './exportacion/cola';
export type { ContextoDelArchivo, DefinicionDeReporte } from './exportacion/definicion';
export { atenderDescarga } from './exportacion/descarga';
export {
  type CeldaDeReporte,
  type ColumnaDeReporte,
  type DocumentoDeReporte,
  type FiltroEnPalabras,
  GENERADOR_EXCEL_REPORTE,
  GENERADOR_PDF_REPORTE,
  type GeneradorDeReporte,
  type HojaDeReporte,
  type TablaDeReporte,
  type TipoDeColumna,
} from './exportacion/documento';
export { generarExcelDeReporte } from './exportacion/excel';
export {
  type ArchivoExportado,
  ExportacionService,
  type FormatoDeArchivo,
  type OpcionesDeLaExportacion,
} from './exportacion/exportacion.service';
export { fechaCorta, fechaYHoraEnLima, textoDeGeneracion, textoDelPeriodo } from './exportacion/formato';
export { conPlazo, LecturaSinRespuesta, PLAZO_DE_LECTURA_MS } from './exportacion/plazos';
export { generarPdfDeReporte } from './exportacion/pdf';
export { reporteDemasiadoGrande } from './errores';
export { ReportesModule } from './reportes.module';
