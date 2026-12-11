// Las rutas que k6 pasa a `open()` van con `/`, también en Windows: el lanzador manda rutas absolutas del sistema (`C:\...`).
/** @param {string} ruta */
export function rutaParaOpen(ruta) {
  return String(ruta).replace(/\\/g, '/');
}
