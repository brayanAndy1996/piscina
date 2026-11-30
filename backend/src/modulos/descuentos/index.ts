// Contrato público del módulo de descuentos para las historias siguientes (spec 015, «Reglas para las historias siguientes»). Sin Nest, dentro de la transacción de quien llama:
//   exigirDescuento(tx, { texto, planId, alumnoId?, ahora, excluirMatriculaId? })  bloquea el código, lo valida y lo devuelve (409 `DESCUENTO_NO_APLICABLE` si no se acepta).
//   cotizarDescuento(tx, …)                       la misma validación sin bloquear ni escribir (la cotización).
//   exigirUsoAlVolverAPagar(tx, matricula, ahora) al cobrar o subir otro comprobante tras un rechazo: el uso se vuelve a pedir con el código bloqueado.
//   bloquearDescuentos(tx, ids)                   `FOR UPDATE` de uno o dos códigos por id, en una sola sentencia (el orden de bloqueos del criterio 30).
//   contarUsos(tx, descuentoId, ahora, …)         los usos de un código y del alumno.
//   escribirDescuentoAplicado(tx, matriculaId, descuento | null, ahora)  el descuento aplicado de una matrícula (las tres columnas a la vez).
// El total de una matrícula sale siempre de `totalACobrar` con el descuento aplicado (criterio 13): nadie recalcula el descuento por su cuenta.
export {
  bloquearDescuentos,
  buscarIdPorTexto,
  contarUsos,
  cotizarDescuento,
  type DescuentoLeido,
  type DescuentoParaEscribir,
  escribirDescuentoAplicado,
  exigirDescuento,
  exigirUsoAlVolverAPagar,
  paraEscribir,
  validarDescuento,
} from './aplicacion';
export { descuentoNoAplicable } from './errores';
export { DescuentosModule } from './descuentos.module';
