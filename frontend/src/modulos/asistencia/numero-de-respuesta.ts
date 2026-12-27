/**
 * Un número distinto por cada respuesta (el objeto que devuelve la API o que arma la pantalla): es la `key` del ícono. Cada resultado nuevo,
 * aunque sea del mismo color, vuelve a montar el ícono y repite su animación sin desmontar el `article` (DT-44). Cada objeto conserva su número
 * mientras se vuelve a dibujar.
 */
const NUMERO_DE_RESPUESTA = new WeakMap<object, number>();
let ultimoNumero = 0;

export function numeroDeRespuesta(respuesta: object): number {
  let numero = NUMERO_DE_RESPUESTA.get(respuesta);
  if (numero === undefined) {
    ultimoNumero += 1;
    numero = ultimoNumero;
    NUMERO_DE_RESPUESTA.set(respuesta, numero);
  }
  return numero;
}
