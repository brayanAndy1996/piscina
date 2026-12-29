// Qué mes pide el arnés al renovar o inscribir. Son funciones puras, sin los módulos de k6, para poder probarlas con Vitest.

/** El mes `AAAA-MM` que sigue a `mes`. */
export function mesSiguiente(mes) {
  const anio = Number(mes.slice(0, 4));
  const numero = Number(mes.slice(5, 7));
  return numero === 12 ? `${anio + 1}-01` : `${anio}-${String(numero + 1).padStart(2, '0')}`;
}

/**
 * El mes que se renueva hoy (`AAAA-MM-DD`, en Lima). El arnés elige los días al azar: solo si después de hoy quedan 7 días o más del mes es seguro que
 * cualquier horario tiene al menos una clase. Con menos, la API respondería 409 `SIN_CLASES_EN_EL_MES` (correctamente) y k6 lo contaría como
 * inesperado, así que se renueva el mes siguiente.
 */
export function mesARenovar(hoy) {
  const mes = hoy.slice(0, 7);
  // El día 0 del mes siguiente es el último de este (en `Date.UTC` el mes empieza en 0).
  const ultimoDia = new Date(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)), 0)).getUTCDate();
  return ultimoDia - Number(hoy.slice(8, 10)) >= 7 ? mes : mesSiguiente(mes);
}
