// Qué significa que k6 termine con el código 99 («umbrales sin cumplir») en el estrés (spec 026, criterio 38). Lo mismo da 99 un corte por una meta de
// latencia o de errores (lo esperado: la capacidad es el escalón anterior) que un cruce entre academias (un fallo del aislamiento, crítico): el
// lanzador los distingue por el resumen de k6 y solo en el primer caso tolera que la base tenga de más (lo que estaba en vuelo al cortar).

/** Los escalones del estrés (los mismos de `k6/mixto.js`: una prueba lo comprueba). */
export const ESCALONES_DEL_ESTRES = [1, 3, 5, 10, 20, 40, 80, 160];

/** Los umbrales de metas de un escalón: `http_req_duration{tipo:qr,escalon:x5}` y `http_req_failed{tipo:qr,escalon:x5}`. */
const UMBRAL_DE_META = /^http_req_(?:duration|failed)\{tipo:[a-z]+(?:,escalon:x\d+)?\}$/;

/**
 * Clasifica el resumen de una corrida de estrés que k6 terminó con el código 99.
 * @param {{ duracionMs?: number | null, metricas?: Record<string, { valores?: Record<string, number>, umbrales?: Record<string, boolean> }> }} resumen
 * @param {{ minutosPorEscalon: number, escalones?: number }} opciones
 * @returns {{ cruce: boolean, metaRota: boolean, cortada: boolean, toleraCorte: boolean }}
 *   `toleraCorte` es `true` solo si hubo un corte real por una meta de latencia o de errores y no hubo un cruce entre academias.
 */
export function clasificarCorteDelEstres(resumen, { minutosPorEscalon, escalones = ESCALONES_DEL_ESTRES.length }) {
  const metricas = resumen?.metricas ?? {};
  const cruceMedido = metricas['cruce_academia'];
  const cruce =
    (cruceMedido?.valores?.count ?? 0) > 0 || Object.values(cruceMedido?.umbrales ?? {}).some((ok) => ok === false);
  const metaRota = Object.entries(metricas).some(
    ([nombre, m]) => UMBRAL_DE_META.test(nombre) && Object.values(m.umbrales ?? {}).some((ok) => ok === false),
  );
  const completaMs = escalones * minutosPorEscalon * 60 * 1000;
  const cortada = typeof resumen?.duracionMs === 'number' && resumen.duracionMs < completaMs;
  return { cruce, metaRota, cortada, toleraCorte: !cruce && metaRota };
}
