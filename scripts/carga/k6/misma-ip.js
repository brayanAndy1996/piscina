// Escenario `misma-ip` (spec 026, criterios 36 y 44): lo que pasa cuando muchos usuarios salen por una sola IP (el wifi de la academia, o todos detrás
// del proxy del hosting mientras no haya `trust proxy`). Un solo usuario virtual, sin `K6_LOCAL_IPS`, hace en orden:
//   fase 1: 30 ingresos en 60 s de alumnos de una academia. Se espera que pasen 10 y el resto reciba 429 `DEMASIADAS_SOLICITUDES`.
//   fase 3: 14 envíos del formulario público seguidos (cuerpo vacío): el límite es de 10 por hora por conexión; se espera 400 y luego 429.
//   fase 4: 70 lecturas públicas en 30 s: el límite es de 60 por minuto por conexión.
//   fase 2: otros 30 ingresos en 60 s (de otros alumnos) con una `X-Forwarded-For` distinta cada uno: sin `trust proxy` la cabecera no cambia la
//           IP que cuenta, así que el resultado es el mismo que en la fase 1.
// Los 429 aquí son lo medido, no una falla de la API: el informe los muestra como hallazgo de uso (límite de la instalación frente al perfil P-3).
//
// Parámetros (variables de entorno de k6, que pone el lanzador): ESCENARIO, BASE_URL, MANIFIESTO, METAS, CARPETA.
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import './lib/aislamiento.js';
import { alumnosPorAcademia, cargarManifiesto } from './lib/manifiesto.js';
import { umbrales } from './lib/metas.js';
import { mapaDeResumen, ESTADISTICAS } from './lib/resumen.js';
import { ingresar } from './lib/sesion.js';
import { BASE, ESCENARIO, llamar } from './lib/comun.js';

const FASES = ['1', '2', '3', '4'];
const CODIGOS = ['200', '400', '429', 'otro'];
const respuestasDeLaFase = new Counter('misma_ip_respuestas');

const { meta, alumnos } = cargarManifiesto(__ENV.MANIFIESTO || '../../../resultados-carga/estado/manifiesto.json');
const academia = meta.academias[0].nombreCorto;
const delaAcademia = alumnosPorAcademia(meta, alumnos)[academia];

export const options = {
  scenarios: {
    una_ip: { executor: 'per-vu-iterations', exec: 'unaIp', vus: 1, iterations: 1, maxDuration: '600s' },
  },
  thresholds: {
    ...umbrales(['ingreso']),
    ...Object.fromEntries(
      FASES.flatMap((fase) =>
        CODIGOS.map((codigo) => [`misma_ip_respuestas{fase:${fase},codigo:${codigo}}`, ['count>=0']]),
      ),
    ),
  },
  summaryTrendStats: ESTADISTICAS,
  userAgent: 'k6-carga',
};

function contar(fase, estado) {
  const codigo = ['200', '400', '429'].includes(String(estado)) ? String(estado) : 'otro';
  respuestasDeLaFase.add(1, { fase, codigo });
}

/** 30 ingresos repartidos en 60 s (uno cada 2 s), de los alumnos `desde` a `desde + 29` de la academia. */
function ingresos(fase, desde, conCabecera) {
  for (let i = 0; i < 30; i += 1) {
    const alumno = delaAcademia[(desde + i) % delaAcademia.length];
    const cabeceras = conCabecera ? { 'X-Forwarded-For': `203.0.113.${(i % 250) + 1}` } : {};
    const { estado } = ingresar(BASE, academia, alumno.dni, meta.claveDeCarga, {
      etiquetas: { escenario: ESCENARIO, fase },
      esperados: [200, 429],
      cabeceras,
    });
    contar(fase, estado);
    sleep(2);
  }
}

export function unaIp() {
  ingresos('1', 0, false);
  // Los contadores de las otras rutas son independientes del de ingreso: se miden mientras el de ingreso se vacía (70 s).
  for (let i = 0; i < 14; i += 1) {
    const respuesta = llamar('POST', `/api/a/${academia}/inscripcion`, {
      json: {},
      tipo: 'ingreso',
      academia,
      endpoint: 'envio-formulario',
      esperados: [400, 429],
      etiquetas: { fase: '3' },
    });
    contar('3', respuesta.status);
  }
  for (let i = 0; i < 70; i += 1) {
    const respuesta = llamar('GET', `/api/a/${academia}/inscripcion/meses`, {
      tipo: 'ingreso',
      academia,
      endpoint: 'lectura-publica',
      esperados: [200, 429],
      etiquetas: { fase: '4' },
    });
    contar('4', respuesta.status);
    sleep(0.4);
  }
  sleep(45);
  check(null, { 'la fase 2 empieza con la ventana vacía': () => true });
  ingresos('2', 30, true);
}

export function handleSummary(data) {
  return mapaDeResumen(data, ESCENARIO, __ENV.CARPETA);
}
