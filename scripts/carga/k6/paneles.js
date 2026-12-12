// Escenario `paneles` (spec 026, criterio 35): la hora pico del panel del alumno o apoderado (unas 150 visitas por hora, 4 peticiones cada una, ×MULTIPLICADOR)
// y los entrenadores de la franja pico (cada uno abre su horario, una clase y 2 fichas), comprimidos en `MINUTOS` minutos. Cada visita es de un
// alumno distinto y cada usuario virtual guarda su propia sesión (entra desde su IP). Comprueba que cada panel sea del alumno que entró.
//
// Parámetros (variables de entorno de k6, que pone el lanzador): ESCENARIO, BASE_URL, MANIFIESTO, METAS, CARPETA, MULTIPLICADOR, MINUTOS.
import exec from 'k6/execution';
import { alumnosPorAcademia, cargarManifiesto } from './lib/manifiesto.js';
import { umbrales, umbralesDeContadores, umbralesDeRutas } from './lib/metas.js';
import { mapaDeResumen, ESTADISTICAS } from './lib/resumen.js';
import { ESCENARIO, intercalar, llegadas } from './lib/comun.js';
import {
  CONTADORES_DE_PANELES,
  RUTAS_DE_PANELES,
  visitarComoEntrenador,
  visitarPanelDelAlumno,
} from './lib/paneles.js';
import { fraccion } from './lib/cobros.js';

const VISITAS_POR_HORA = 150;

const { meta, alumnos } = cargarManifiesto(__ENV.MANIFIESTO || '../../../resultados-carga/estado/manifiesto.json');
const porAcademia = {};
for (const academia of meta.academias) porAcademia[academia.nombreCorto] = academia;
// Visitan el panel los alumnos que ya cambiaron su clave (los que no, primero deben cambiarla: es el escenario `ingreso-masivo`).
const pool = intercalar(alumnosPorAcademia(meta, alumnos, (a) => a.mensualidad === 'VIGENTE' && !a.debeCambiarClave));
const entrenadores = intercalar(
  Object.fromEntries(meta.academias.map((a) => [a.nombreCorto, a.entrenadores.slice(0, 3)])),
);

export const options = {
  scenarios: {
    alumnos: llegadas('visitaDeAlumno', VISITAS_POR_HORA, { tope: pool.length, vusPrevistos: 30, vusMaximos: 300 }),
    // Los 3 entrenadores de cada academia, una visita cada uno (antes de la franja pico).
    entrenadores: llegadas('visitaDeEntrenador', entrenadores.length, {
      tope: entrenadores.length,
      vusPrevistos: 15,
      vusMaximos: 100,
    }),
  },
  thresholds: {
    ...umbrales(['lectura', 'ingreso'], ESCENARIO),
    ...umbralesDeContadores(
      CONTADORES_DE_PANELES,
      meta.academias.map((a) => a.nombreCorto),
    ),
    ...umbralesDeRutas(RUTAS_DE_PANELES),
  },
  summaryTrendStats: ESTADISTICAS,
  userAgent: 'k6-carga',
};

export function visitaDeAlumno() {
  const indice = exec.scenario.iterationInTest;
  if (indice >= pool.length) return;
  const { academia, elemento: alumno } = pool[indice];
  visitarPanelDelAlumno({
    academia,
    apellidosMaternos: porAcademia[academia].apellidosMaternos,
    alumno,
    clave: meta.claveDeCarga,
    conCarnet: fraccion(indice, 0.6180339887) < 0.3,
  });
}

export function visitaDeEntrenador() {
  const indice = exec.scenario.iterationInTest;
  if (indice >= entrenadores.length) return;
  const { academia, elemento: dni } = entrenadores[indice];
  visitarComoEntrenador({
    academia,
    apellidosMaternos: porAcademia[academia].apellidosMaternos,
    entrenadorDni: dni,
    clave: meta.claveDeCarga,
  });
}

export function handleSummary(data) {
  return mapaDeResumen(data, ESCENARIO, __ENV.CARPETA);
}
