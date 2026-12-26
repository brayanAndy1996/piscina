// Contrato público del módulo de cuentas (spec 043a):
// La sesión, los pagos y las mensualidades importan las funciones sueltas de su archivo (`dominio/cuenta`, `lectura` y `bloqueo`), para no crear un ciclo.
export { CuentasModule } from './cuentas.module';
