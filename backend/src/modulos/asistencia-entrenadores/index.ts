// Contrato público del módulo de la asistencia de los entrenadores (spec 035a):
//   crearQrDeEntrenador(tx, entrenadorId, ahora)      el QR de una cuenta de entrenador nueva, en su misma transacción (usuarios).
//   PendientesService.registrarAntesDeUnCambio(id)    guarda las seguidas y las faltas ya terminadas antes de cambiar o desactivar una clase o a un entrenador (criterio 18).
//   PendientesService.registrarDeTodas()              la vuelta de la tarea `faltas`.
//   QrEntrenadorService.miQr(academiaId, id)          «Mi QR» del panel del entrenador.
export { AsistenciaEntrenadoresModule } from './asistencia-entrenadores.module';
export { PendientesService } from './pendientes.service';
export { crearQrDeEntrenador } from './qr';
export { QrEntrenadorService } from './qr.service';
