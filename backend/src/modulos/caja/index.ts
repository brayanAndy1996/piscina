// Contrato público del módulo de caja para las historias siguientes (spec 006, "Interfaces del backend" y "Reglas para las historias
// siguientes"; cambiado por la 030, D-39: cada persona tiene su caja). Sin Nest, dentro de la transacción de quien llama (que ya llamó a
// `bloquearActorVigente` y bloqueó antes sus demás filas: la caja se bloquea AL FINAL). Todo movimiento entra a la caja ABIERTA de quien opera
// (`usuarioId`, el actor ya bloqueado) y nunca a la de otra persona; sin caja propia no se cobra, no se verifica ni se paga desde caja:
//   registrarIngresoEnCaja(tx, ingreso, ahora)  la 007 y la 016: todo cobro en efectivo y toda verificación de Yape o transferencia registra su
//     ingreso aquí, antes de confirmar. Lanza 409 SIN_CAJA_ABIERTA o CAJA_DE_OTRO_DIA: la transacción completa se revierte. Un pago entra una
//     sola vez a la caja (`pagoId` único). Solo los conceptos de un cobro (`CONCEPTOS_COBRO`): el `AJUSTE` lanza `RangeError`.
//   registrarEgresoEnCaja(tx, egreso, ahora)    la ruta de egresos (`concepto` por omisión `EGRESO_MENOR`; `PAGO_ENTRENADOR` solo desde la 019). La caja
//     `cajaId` tiene que ser de `usuarioId`: la de otra persona responde el 404 de una caja inexistente.
//   registrarEgresoEnCajaAbierta(tx, egreso, ahora)  la 019 (pago a un entrenador desde caja, RN-35): bloquea la caja ABIERTA de `usuarioId`, como el
//     ingreso, y lanza 409 SIN_CAJA_ABIERTA si no tiene; después sigue como `registrarEgresoEnCaja` con esa caja. Quien llama inserta en la misma
//     transacción el pago que apunta al egreso (la base lo exige al confirmar).
//   sumarIngresosPorMetodo(tx, desde, hasta)    la 032 (dashboard): los ingresos por método de las cajas de la academia con `fecha` entre dos días, como `Decimal`, sin bloqueos.
//   leerCajaAbierta(tx, usuarioId, ahora)       lectura sin bloqueo de la caja abierta de esa persona, para avisar "abre tu caja" sin decidir con ella.
//   alcanceDeCajas(rol)                         el alcance de un rol sobre las cajas (`TODO`, `SU_CAJA` o `NADA`), salido de la matriz de permisos: lo usan el historial, el resumen del día y el dashboard (032).
// El ajuste (`registrarAjusteEnCaja`) es interno del módulo: solo lo usa la ruta `POST /api/cajas/{id}/ajustes` y no se exporta.
// El PDF del cierre (006b):
//   generarPdfCierre(datos, senal?)  pura respecto de la base; arma el PDF por tramos y se puede abandonar con una señal (`AbortError`).
//   GENERADOR_PDF_CIERRE             el token con el que `CajaModule` provee el generador (las pruebas lo reemplazan).
//   ColaPdfCierre, LIMITES_PDF_CIERRE  la cola por proceso que limita las generaciones a la vez y las descargas por persona y por academia (429).
//   textoParaPdf(texto)              deja un texto de usuario seguro para la fuente estándar (solo Latin-1, sin cambiar la estructura del PDF).
//   Tramos, conexionCerrada, errorDeAborto y esErrorDeAborto  lo que comparten el PDF del cierre y los archivos de los reportes (033): ceder el bucle por tramos, ver si el cliente cortó y abandonar una generación.
//   ColaDeGeneracion(limites)        la cola genérica de la que `ColaPdfCierre` es el caso del cierre; la 033 tiene la suya para las exportaciones de los reportes.
// Las lecturas por rango de la 033 (reportes de dinero), solo lectura y con el alcance de quien lee (`condicionDeAlcance`): `leerIngresosAgregadosPorRango`,
//   `leerEgresosAgregadosPorRango`, `contarIngresosPorRango`, `leerIngresosConDetallePorRango`, `contarCajasPorRango` y `leerCajasPorRango`; y los cobros con el monto ajustado de R1 y R9 (039): `leerMontosAjustadosPorRango`, `contarCobrosAjustadosPorRango` y `leerCobrosAjustadosPorRango`;
//   y las inscripciones en línea pagadas (044): `contarInscripcionesEnLineaPorDia` y `leerInscripcionesEnLineaPorRango`, con el DNI, un celular y las claves del comprobante y de la foto.
export { type AlcanceDeCajas, alcanceDeCajas, condicionDeAlcance } from './alcance';
export { CajaModule } from './caja.module';
export { CajasService } from './cajas.service';
export { instalarHeadSinRutasDeCaja, PREFIJOS_SIN_HEAD } from './head-sin-ruta';
export {
  type ConceptoEgreso,
  type ConceptoIngreso,
  type EgresoEnCaja,
  type IngresoEnCaja,
  leerCajaAbierta,
  type MetodoPago,
  type MovimientoRegistrado,
  registrarEgresoEnCaja,
  registrarEgresoEnCajaAbierta,
  registrarIngresoEnCaja,
} from './movimientos';
export { type IngresosPorMetodo, sumarIngresosPorMetodo } from './ingresos';
export {
  type DatosPdfCierre,
  GENERADOR_PDF_CIERRE,
  type GeneradorPdfCierre,
  generarPdfCierre,
  Tramos,
} from './pdf/cierre-pdf';
export {
  ColaDeGeneracion,
  ColaPdfCierre,
  LIMITES_PDF_CIERRE,
  type LimitesDeCola,
  type LiberarTurno,
  type SolicitanteDeTurno,
} from './pdf/cola-pdf';
export { errorDeAborto, esErrorDeAborto } from './pdf/aborto';
export { conexionCerrada } from './pdf/conexion';
export { calcularDiferencia, type Diferencias } from './dominio/esperado';
export { diferenciasDelCierre, filaDelCierreDeCaja, montosDelCierre } from './dominio/cierre';
export {
  esperadoDeCaja,
  sumarTotalesDelDia,
  totalesDeCierresATexto,
  type CajaParaTotales,
} from './dominio/resumen-del-dia';
export {
  type AlcanceDeLectura,
  contarCajasPorRango,
  contarCobrosAjustadosPorRango,
  contarIngresosPorRango,
  contarInscripcionesEnLineaPorDia,
  type FilaDeCajaDelRango,
  type FilaDeCobro,
  type FilaDeCobroAjustado,
  type FilaDeEgresoAgregado,
  type FilaDeIngresoAgregado,
  type FilaDeInscripcionEnLinea,
  type FilaDeMontosAjustados,
  type FiltrosDeCobrosAjustados,
  type FiltrosDeEgresosPorRango,
  type FiltrosDeIngresosPorRango,
  leerCajasPorRango,
  leerCobrosAjustadosPorRango,
  leerEgresosAgregadosPorRango,
  leerIngresosAgregadosPorRango,
  leerIngresosConDetallePorRango,
  leerInscripcionesEnLineaPorRango,
  leerMontosAjustadosPorRango,
  type RangoDeLectura,
} from './lecturas-por-rango';
export { textoParaPdf } from './pdf/texto-pdf';
