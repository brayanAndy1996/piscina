// Contrato público del módulo de la asistencia de los entrenadores (spec 035a):
//   crearQrDeEntrenador(tx, entrenadorId, ahora)      el QR de una cuenta de entrenador nueva, en su misma transacción (usuarios).
//   PendientesService.registrarAntesDeUnCambio(id, c) antes de cambiar o desactivar una clase o a un entrenador, guarda las seguidas y las faltas ya terminadas y lo del titular de antes en la sesión en curso (criterio 18).
//   PendientesService.registrarDeTodas()              la vuelta de la tarea `faltas`.
//   QrEntrenadorService.miQr(academiaId, id)          «Mi QR» del panel del entrenador.
export { AsistenciaEntrenadoresModule } from './asistencia-entrenadores.module';
export { PendientesService } from './pendientes.service';
export { crearQrDeEntrenador } from './qr';
export { QrEntrenadorService } from './qr.service';
