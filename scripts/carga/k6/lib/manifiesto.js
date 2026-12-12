// El manifiesto de la siembra visto desde k6 (spec 026, criterio 19). Los alumnos van en un `SharedArray` (una sola copia en memoria para
// todos los usuarios virtuales); lo pequeño (clave, academias, franja pico) se lee aparte. Se debe llamar desde el contexto de inicio.
import { SharedArray } from 'k6/data';
import { rutaParaOpen } from './ruta.js';

/**
 * @param {string} ruta ruta del `manifiesto.json`
 * @returns {{ meta: { claveDeCarga: string, franjaPico: object | null, hoy: string, academias: Array<{ nombreCorto: string, apellidosMaternos: string[], secretarias: string[], entrenadores: string[], entrenadoresDeLaFranja: string[], entrenadorDeClase: Record<string, string> }> }, alumnos: SharedArray }}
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
          entrenadores: a.cuentas.filter((c) => c.rol === 'ENTRENADOR').map((c) => c.dni),
          entrenadorDeClase: a.entrenadorDeClase || {},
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
          id: a.id,
          dni: a.dni,
          nombres: a.nombres,
          apellidos: a.apellidos,
          nivel: a.nivel,
          clases: a.clases,
          qr: a.qr,
          enFranjaPico: a.enFranjaPico,
          mensualidad: a.mensualidad,
          debeCambiarClave: a.debeCambiarClave,
        });
      }
    }
    return filas;
  });
  return { meta, alumnos };
}

/** Los alumnos de cada academia (nombre corto -> filas) que cumplen una condición. */
export function alumnosPorAcademia(meta, alumnos, condicion) {
  const porAcademia = {};
  for (const academia of meta.academias) porAcademia[academia.nombreCorto] = [];
  for (let i = 0; i < alumnos.length; i += 1) {
    const alumno = alumnos[i];
    if (!condicion || condicion(alumno)) porAcademia[alumno.academia].push(alumno);
  }
  return porAcademia;
}

/** Una porción de una lista, por fracciones (0 a 1): sirve para repartir un grupo de alumnos entre escenarios que corren a la vez. */
export function porcion(lista, desde, hasta) {
  return lista.slice(Math.floor(lista.length * desde), Math.floor(lista.length * hasta));
}

/**
 * Lo mismo que `alumnosPorAcademia`, pero con la posición de cada alumno en el `SharedArray` en lugar de una copia: cada acceso a `alumnos[i]` copia el
 * objeto, así que una lista de miles de alumnos por usuario virtual agota la memoria cuando hay cientos de usuarios (estrés). Se lee con `alumnos[posicion]`.
 */
export function posicionesPorAcademia(meta, alumnos, condicion) {
  const porAcademia = {};
  for (const academia of meta.academias) porAcademia[academia.nombreCorto] = [];
  for (let i = 0; i < alumnos.length; i += 1) {
    const alumno = alumnos[i];
    if (!condicion || condicion(alumno)) porAcademia[alumno.academia].push(i);
  }
  return porAcademia;
}
