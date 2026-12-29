// Multimedia por alumno y mes: fotos, consentimiento de imagen y galería (spec 014a). Lo importan `AppModule` y `AprobacionesModule` (041b: aprobar y rechazar fotos).
export { ArchivosEnDosPasos, type FotoConArchivos } from './archivos-en-dos-pasos';
export { sinConsentimientoDeImagen } from './errores';
export { leerConsentimientoVigente } from './lectura';
export {
  type FotoParaResolver,
  type FotoPendiente,
  leerFotoParaResolver,
  leerFotosPendientes,
  leerPadresDeLaFoto,
  marcarFotoAprobada,
  marcarFotoRechazada,
} from './resolucion-de-fotos';
export { LimpiezaMultimediaService } from './limpieza.service';
export { MultimediaModule } from './multimedia.module';
export { TareasMultimediaModule } from './tareas-multimedia.module';
