// El manifiesto de la siembra visto desde k6 (spec 026, criterio 19). Los alumnos van en un `SharedArray` (una sola copia en memoria para
// todos los usuarios virtuales); lo pequeño (clave, academias, franja pico) se lee aparte. Se debe llamar desde el contexto de inicio.
import { SharedArray } from 'k6/data';
import { rutaParaOpen } from './ruta.js';

/**
 * @param {string} ruta ruta del `manifiesto.json`
 * @returns {{ meta: { claveDeCarga: string, franjaPico: object | null, hoy: string, academias: Array<{ nombreCorto: string, apellidosMaternos: string[], secretarias: string[] }> }, alumnos: SharedArray }}
 */
export function cargarManifiesto(ruta) {
  const archivo = rutaParaOpen(ruta);
  const meta = new SharedArray('meta', () => {
    const m = JSON.parse(open(archivo));
    return [
      {
        claveDeCarga: m.claveDeCarga,
        franjaPico: m.franjaPico,
        hoy: m.hoy,
        academias: m.academias.map((a) => ({
          nombreCorto: a.nombreCorto,
          apellidosMaternos: a.apellidosMaternos,
          secretarias: a.cuentas.filter((c) => c.rol === 'SECRETARIA').map((c) => c.dni),
        })),
      },
    ];
  })[0];
  // Un alumno por elemento, con lo mínimo que usan los escenarios.
  const alumnos = new SharedArray('alumnos', () => {
    const m = JSON.parse(open(archivo));
    const filas = [];
    for (const academia of m.academias) {
      for (const a of academia.alumnos) {
        filas.push({
          academia: academia.nombreCorto,
          qr: a.qr,
          enFranjaPico: a.enFranjaPico,
          mensualidad: a.mensualidad,
        });
      }
    }
    return filas;
  });
  return { meta, alumnos };
}
