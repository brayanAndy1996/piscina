// Escenario `ingreso-masivo` (spec 026, criterio 36): el primer ingreso de los alumnos (el 10 % con cambio de clave pendiente: ingreso y cambio de clave) y
// el ingreso del resto, cada uno desde su IP (`K6_LOCAL_IPS`). Son 2 000 ingresos en la hora, comprimidos en `MINUTOS` minutos y ×MULTIPLICADOR; si la siembra
// tiene menos alumnos, los que hay. Cada usuario virtual es una IP y entra a un ritmo de unos 8 por minuto, por debajo del límite de 10 por minuto por IP del
// ingreso: lo que se mide con la IP compartida es `misma-ip`. Argon2 es lo que más cuesta aquí (criterio 48).
//
// Parámetros (variables de entorno de k6, que pone el lanzador): ESCENARIO, BASE_URL, MANIFIESTO, METAS, CARPETA, MULTIPLICADOR, MINUTOS.
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import exec from 'k6/execution';
import { alumnosPorAcademia, cargarManifiesto } from './lib/manifiesto.js';
import { umbrales, umbralesDeContadores, umbralesDeRutas } from './lib/metas.js';
import { mapaDeResumen, ESTADISTICAS } from './lib/resumen.js';
import './lib/aislamiento.js';
import { ingresar } from './lib/sesion.js';
import { BASE, ESCENARIO, intercalar, llamar, MINUTOS, MULTIPLICADOR } from './lib/comun.js';

const INGRESOS_EN_LA_HORA = 2000;
// Un usuario virtual (una IP) entra una vez cada 7,5 s: 8 por minuto, bajo el límite de 10 por minuto.
const SEGUNDOS_ENTRE_INGRESOS = 7.5;

const ingresosOk = new Counter('ingresos_ok');
const clavesCambiadas = new Counter('claves_cambiadas');
const CONTADORES = ['ingresos_ok', 'claves_cambiadas'];
const RUTAS = ['ingreso', 'cambio-clave'];

const { meta, alumnos } = cargarManifiesto(__ENV.MANIFIESTO || '../../../resultados-carga/estado/manifiesto.json');
// Primero los de cambio de clave pendiente (el primer ingreso de verdad) y luego el resto, repartidos entre academias por tamaño.
const pendientes = intercalar(alumnosPorAcademia(meta, alumnos, (a) => a.debeCambiarClave));
const resto = intercalar(alumnosPorAcademia(meta, alumnos, (a) => !a.debeCambiarClave));
const pedido = Math.max(1, Math.round(INGRESOS_EN_LA_HORA * MULTIPLICADOR));
const total = Math.min(pedido, pendientes.length + resto.length);
// Los de clave pendiente son el 10 % de los que entran (o todos los que hay, si son menos).
const cuantosPendientes = Math.min(pendientes.length, Math.max(1, Math.round(total * 0.1)));
const cola = [...pendientes.slice(0, cuantosPendientes), ...resto.slice(0, total - cuantosPendientes)];
// Mezcla estable: cada décimo es uno de clave pendiente.
const orden = [];
{
  let p = 0;
  let r = cuantosPendientes;
  for (let i = 0; i < cola.length; i += 1) {
    if (p < cuantosPendientes && (i % 10 === 0 || r >= cola.length)) orden.push(cola[p++]);
    else if (r < cola.length) orden.push(cola[r++]);
    else orden.push(cola[p++]);
  }
}
// La corrida dura lo que dura su tasa pedida (como en `llegadas`): si hay menos alumnos que ingresos pedidos, se acorta en la misma proporción.
const segundos = Math.max(30, Math.round(MINUTOS * 60 * (orden.length / pedido)));
const usuarios = Math.max(1, Math.ceil((orden.length * SEGUNDOS_ENTRE_INGRESOS) / segundos));

export const options = {
  scenarios: {
    ingresos: {
      executor: 'shared-iterations',
      exec: 'ingresarUno',
      vus: usuarios,
      iterations: orden.length,
      maxDuration: `${segundos + 600}s`,
    },
  },
  thresholds: {
    ...umbrales(['ingreso'], ESCENARIO),
    ...umbralesDeContadores(
      CONTADORES,
      meta.academias.map((a) => a.nombreCorto),
    ),
    ...umbralesDeRutas(RUTAS),
  },
  summaryTrendStats: ESTADISTICAS,
  userAgent: 'k6-carga',
};

export function ingresarUno() {
  // Cada usuario virtual empieza en un instante al azar de su primer intervalo, para que no entren todos juntos al arrancar.
  if (exec.vu.iterationInScenario === 0) sleep(Math.random() * SEGUNDOS_ENTRE_INGRESOS);
  const indice = exec.scenario.iterationInTest;
  if (indice >= orden.length) return;
  const { academia, elemento: alumno } = orden[indice];
  const { cookie, cuerpo } = ingresar(BASE, academia, alumno.dni, meta.claveDeCarga, {
    etiquetas: { escenario: ESCENARIO },
  });
  const entro = check(cookie, { 'el ingreso da la cookie': (c) => c !== null }, { academia });
  if (entro) {
    ingresosOk.add(1, { academia });
    const pendiente = cuerpo && cuerpo.usuario ? cuerpo.usuario.debeCambiarClave : alumno.debeCambiarClave;
    if (pendiente) {
      const respuesta = llamar('POST', '/api/sesion/clave', {
        cookie,
        json: { claveActual: meta.claveDeCarga, claveNueva: `${meta.claveDeCarga}-nueva-${alumno.dni}` },
        tipo: 'ingreso',
        academia,
        endpoint: 'cambio-clave',
      });
      if (check(respuesta, { 'el cambio de clave da 200': (r) => r.status === 200 }, { academia }))
        clavesCambiadas.add(1, { academia });
    }
  }
  sleep(SEGUNDOS_ENTRE_INGRESOS);
}

export function handleSummary(data) {
  return mapaDeResumen(data, ESCENARIO, __ENV.CARPETA);
}
