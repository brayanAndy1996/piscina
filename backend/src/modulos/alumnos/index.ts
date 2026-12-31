// Contrato público del módulo de alumnos para las historias siguientes (spec 008, "Interfaces del backend"):
//   nuevoTokenQr()        el token aleatorio del QR del carnet (32 bytes en base64url, 43 caracteres); lo usa `confirmarPagoEnTransaccion` al pasar un
//                         cliente a alumno. El contenido del QR es `AQ1:` + el token (`contenidoQr` y `tokenDelContenidoQr`, de `@aquagestion/contratos`):
//                         la asistencia (009) lo lee con `tokenDelContenidoQr` y busca por `(academia_id, qr_token)` en la academia de la sesión.
//   leerFotoComoData()    la foto del alumno como `data:image/jpeg;base64,…` (o `null`), leída del almacén fuera de la transacción; la usan el carnet y la asistencia (009).
//   leerAlumnoDeLaSesion(tx, usuarioId)  el alumno de la cuenta de la sesión en la academia de `tx` (spec 011): 404 sin alumno, error interno si hubiera más de uno.
//   GENERADOR_PDF_CARNET  el token con el que `AlumnosModule` provee el generador del PDF (las pruebas lo reemplazan).
export { AlumnosModule } from './alumnos.module';
export { CarnetService, type CriterioDeCarnet } from './carnet.service';
export { nuevoTokenQr } from './dominio/token-qr';
export {
  type DatosPdfCarnet,
  type DatosPdfCarnetEntrenador,
  GENERADOR_PDF_CARNET,
  type GeneradorPdfCarnet,
  generarPdfCarnet,
  generarPdfCarnetEntrenador,
} from './pdf/carnet-pdf';
export { responderConPdf } from './pdf/responder-pdf';
export { type ColoresDelCarnet, coloresDelCarnet } from './pdf/tarjeta';
export { exigirAlcanceDelCarnet } from './alcance';
export { leerLogoParaCarnet } from './logo-para-carnet';
export { leerFotoComoData } from './foto-como-data';
//   La lectura y el armado del carnet, y las piezas del dibujo de la tarjeta, para «descargar todos» (047b): una sola lectura y una sola tarjeta.
export { armarCarnet, leerAlumnosParaCarnet, leerMatriculasParaCarnet } from './lectura-del-carnet';
export {
  abrirRecursos,
  ALTO_TARJETA_MM,
  ANCHO_TARJETA_MM,
  type ColoresDelCarnet,
  dibujarDorso,
  dibujarFrente,
  MARGEN_DE_CORTE_MM,
  PT_POR_MM,
  type Tarjeta,
} from './pdf/tarjeta';
export { alumnoNoEncontrado } from './errores';
export { type AlumnoDeLaSesion, leerAlumnoDeLaSesion } from './alumno-de-la-sesion';
//   leerClasesDelEntrenador / leerAlumnosDelEntrenador / leerAlumnoDelEntrenador (spec 012): «sus alumnos», la única fuente de quiénes son los alumnos de un entrenador (RN-18).
//   Toda ruta que deje al entrenador leer o escribir algo de un alumno (012, 013, 014) decide con ellas, en la misma transacción; un alumno que no es suyo es el 404 de la 008.
//   leerFichaMedica / leerApoderado / leerAlumnosConAvisoMedico (spec 012): filas de la ficha, que cada servicio recorta a su esquema.
export {
  type AlumnoDelEntrenador,
  type AlumnoDelEntrenadorEnClase,
  type ClaseDelEntrenador,
  leerAlumnoDelEntrenador,
  leerAlumnosDelEntrenador,
  leerClasesDelEntrenador,
  type MesDelEntrenador,
} from './alumnos-del-entrenador';
export {
  type FilaDelApoderado,
  leerAlumnosConAvisoMedico,
  leerApoderado,
  leerDatosMedicosDelEntrenador,
  leerFichaMedica,
  leerNombreDelApoderado,
} from './ficha';
//   leerAlumnoVisible (spec 041a, criterio 2): cualquier alumno de la academia que no es cliente ni inactivo; la ficha, las evaluaciones y los comentarios del entrenador deciden con él.
export { type AlumnoVisible, leerAlumnoVisible } from './alumno-visible';
//   BusquedaDelEntrenadorService (spec 041a, criterios 6 y 7): lo provee `PanelEntrenadorModule`.
export { BusquedaDelEntrenadorService } from './busqueda-del-entrenador.service';
