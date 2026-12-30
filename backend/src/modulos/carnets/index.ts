// Contrato público del módulo de carnets (spec 047a):
//   GENERADOR_PDF_CARNET_ENTRENADOR  el token con el que `CarnetsModule` provee el generador del PDF del carnet del entrenador (las pruebas lo reemplazan).
export { CarnetsModule } from './carnets.module';
export { GENERADOR_PDF_CARNET_ENTRENADOR, type GeneradorPdfCarnetEntrenador } from './generador-entrenador';
