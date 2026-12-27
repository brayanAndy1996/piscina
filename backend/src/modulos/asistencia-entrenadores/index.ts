// Contrato público del módulo de la asistencia de los entrenadores (spec 035a):
//   crearQrDeEntrenador(tx, entrenadorId, ahora)      el QR de una cuenta de entrenador nueva, en su misma transacción (usuarios).
//   QrEntrenadorService.miQr(academiaId, id)          «Mi QR» del panel del entrenador.
export { AsistenciaEntrenadoresModule } from './asistencia-entrenadores.module';
export { crearQrDeEntrenador } from './qr';
export { QrEntrenadorService } from './qr.service';
