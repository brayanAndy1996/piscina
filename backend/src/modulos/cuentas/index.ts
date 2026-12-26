// Contrato público del módulo de cuentas (spec 043a):
//   estadoDeLaCuenta / puedeReactivarse   la regla pura del aviso, el bloqueo y la reactivación.
//   leerCuentaDelAlumno(tx, alumnoId, ahora)   la cuenta de un alumno, sin bloqueos.
//   guardarBloqueoSiCorresponde(tx, alumnoId, ahora)   la llama quien va a escribir un pago de un alumno ya bloqueado con `FOR UPDATE`.
export { guardarBloqueoSiCorresponde } from './bloqueo';
export { CuentasModule } from './cuentas.module';
export { estadoDeLaCuenta, puedeReactivarse } from './dominio/cuenta';
export { evaluarCuenta, hechosDeCuentaSql, hechosDeLaFila, leerCuentaDelAlumno } from './lectura';
