// Cómo se reparte entre los tramos y las iteraciones lo que se gasta (alumnos que renuevan, alumnos que se escanean). Son funciones puras, sin los módulos de
// k6, para poder probarlas con Vitest.

/** La parte `i` de `n` de una lista: cada tramo trabaja con sus propios elementos. */
export function parte(lista, i, n) {
  return lista.slice(Math.floor((lista.length * i) / n), Math.floor((lista.length * (i + 1)) / n));
}

/**
 * La posición, dentro de la lista de alumnos por renovar de un tramo de `largo` alumnos, del alumno que usa el turno `turno` (el número de iteración del
 * tramo) como comprobante de renovación. Cada turno da una posición distinta que ningún otro turno usa: la lista se parte en dos mitades, la primera
 * para los turnos pares y la segunda para los impares. Así, si la inscripción de un turno impar falla y cae a renovación, no renueva al alumno del turno
 * par de al lado (la API respondería 409 `YA_RENOVADO`, correctamente, y k6 lo contaría como inesperado). Devuelve `-1` si el turno ya no tiene alumno.
 * @param {number} turno
 * @param {number} largo
 */
export function indiceDeRenovacion(turno, largo) {
  const mitad = Math.ceil(largo / 2);
  const k = Math.floor(turno / 2);
  if (turno % 2 === 0) return k < mitad ? k : -1;
  return mitad + k < largo ? mitad + k : -1;
}

/**
 * Los alumnos de la franja pico que un tramo escanea en el goteo de QR: una parte de la franja que ningún otro tramo usa (cada alumno se marca una sola
 * vez por día: un segundo escaneo es un 409 «ya marcada»). Así todos los tramos del goteo reciben la misma clase de respuesta, el 201 de una asistencia
 * nueva, y comparar su latencia es comparar lo mismo.
 */
export function franjaDelTramo(franja, tramo, tramos) {
  return parte(franja, tramo, tramos);
}

/**
 * Cuántas iteraciones pide un flujo de llegadas en su ventana, sin tope: `eventosPorHora × multiplicador` por cada hora pico comprimida en `minutosDeLaHora`
 * (la ventana dura `ventana` segundos y la hora comprimida, `minutosDeLaHora × 60 × fraccionDeTiempo`). Es la cuenta de `llegadas` (`comun.js`) y también la que el
 * informe compara con lo que de verdad se hizo cuando un tope (alumnos por renovar, alumnos de la franja) lo limita.
 * @param {number} eventosPorHora
 * @param {{ multiplicador: number, minutosDeLaHora: number, ventana?: number, fraccionDeTiempo?: number }} opciones `ventana` por defecto es la hora comprimida
 */
export function iteracionesPedidas(eventosPorHora, opciones) {
  const compresion = opciones.minutosDeLaHora * 60 * (opciones.fraccionDeTiempo || 1);
  const tasa = (eventosPorHora * opciones.multiplicador) / compresion;
  const ventana = opciones.ventana === undefined ? compresion : opciones.ventana;
  return Math.max(1, Math.round(tasa * ventana));
}
