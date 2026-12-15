// Escenarios de QR (spec 026, criterio 31): `qr-nominal`, `qr-pico` y `qr-spike`. Los alumnos de la franja pico se escanean con
// `POST /api/asistencias/qr` desde las sesiones de las secretarias de su academia (los dispositivos de recepción), con una clave de
// idempotencia nueva por escaneo y 201 esperado. El 5 % de los escaneos repite la clave (doble lectura) y espera 200 con `repetida: true`;
// el 2 % usa el QR de un alumno vencido y espera el rechazo 409. Cada persona de una respuesta debe ser de la academia de la sesión.
//
// Parámetros (variables de entorno de k6, que pone el lanzador): ESCENARIO, BASE_URL, MANIFIESTO, METAS, CARPETA,
// MINUTOS_DISPONIBLES (lo que queda de la franja) y MULTIPLICADOR (solo `qr-pico`; por defecto 3).
import { check, sleep } from 'k6';
import http from 'k6/http';
import { comprobarPersona } from './lib/aislamiento.js';
import { cargarManifiesto } from './lib/manifiesto.js';
import { umbrales } from './lib/metas.js';
import { mapaDeResumen, ESTADISTICAS } from './lib/resumen.js';
import { contarRechazos, iniciarSesion } from './lib/sesion.js';
import { Counter } from 'k6/metrics';
import exec from 'k6/execution';

const ESCENARIO = __ENV.ESCENARIO || 'qr-nominal';
const BASE = __ENV.BASE_URL || 'http://127.0.0.1:3100';
const MARGEN_MIN = 3;
const MINUTOS_DISPONIBLES = Number(__ENV.MINUTOS_DISPONIBLES || 30);
const MULTIPLICADOR = Number(__ENV.MULTIPLICADOR || 3);
const ALUMNOS_POR_DISPOSITIVO_UMBRAL = 400;
const SEGUNDOS_ENTRE_ESCANEOS_DE_UN_DISPOSITIVO = 3;

export const creados = new Counter('creados');

const { meta, alumnos } = cargarManifiesto(__ENV.MANIFIESTO || '../../../resultados-carga/estado/manifiesto.json');

// Lo que cada academia tiene en la franja pico, y los alumnos con mensualidad vencida para el rechazo esperado.
const porAcademia = {};
for (const academia of meta.academias)
  porAcademia[academia.nombreCorto] = { ...academia, franja: [], vencidos: [], total: 0 };
for (const alumno of alumnos) {
  const entrada = porAcademia[alumno.academia];
  entrada.total += 1;
  if (alumno.enFranjaPico && alumno.mensualidad === 'VIGENTE') entrada.franja.push(alumno);
  else if (alumno.mensualidad === 'VENCIDA') entrada.vencidos.push(alumno);
}
const academiasConFranja = meta.academias.filter((a) => porAcademia[a.nombreCorto].franja.length > 0);

/** Los dispositivos de recepción de una academia: 2 en las de 400 alumnos o más, 1 en las demás (perfil P-3). */
function dispositivosDe(academia) {
  return porAcademia[academia].total >= ALUMNOS_POR_DISPOSITIVO_UMBRAL ? 2 : 1;
}

/** Las fases de llegada, en segundos: 80 % en la primera y 20 % en la segunda (criterio 31), escaladas al tiempo que queda. */
function fases() {
  if (ESCENARIO === 'qr-pico') {
    const total = Math.max(2, Math.min(10, MINUTOS_DISPONIBLES - MARGEN_MIN));
    const f = total / 10;
    return [(10 * f * 60) / MULTIPLICADOR, (20 * f * 60) / MULTIPLICADOR].map((s) => Math.max(1, Math.round(s)));
  }
  const total = Math.max(5, Math.min(30, MINUTOS_DISPONIBLES - MARGEN_MIN));
  const f = total / 30;
  return [Math.round(10 * f * 60), Math.round(20 * f * 60)];
}

function escenarios() {
  const todos = {};
  if (ESCENARIO === 'qr-spike') {
    const vus = academiasConFranja.reduce((suma, a) => suma + porAcademia[a.nombreCorto].franja.length, 0);
    todos.spike = {
      executor: 'per-vu-iterations',
      exec: 'escanearSpike',
      vus: Math.max(1, vus),
      iterations: 1,
      maxDuration: '3m',
    };
    return todos;
  }
  const [segundos1, segundos2] = fases();
  for (const academia of academiasConFranja) {
    const nombre = academia.nombreCorto;
    const n = porAcademia[nombre].franja.length;
    const primera = Math.ceil(n * 0.8);
    let duracion1 = segundos1;
    // El tope de los dispositivos (un escaneo cada 3 s como mucho) solo rige en ×1.
    if (ESCENARIO === 'qr-nominal') {
      const minimo = Math.ceil((primera * SEGUNDOS_ENTRE_ESCANEOS_DE_UN_DISPOSITIVO) / dispositivosDe(nombre));
      duracion1 = Math.max(duracion1, minimo);
    }
    todos[`${nombre}_fase1`] = {
      executor: 'constant-arrival-rate',
      exec: 'escanearLlegada',
      rate: primera,
      timeUnit: `${duracion1}s`,
      duration: `${duracion1}s`,
      preAllocatedVUs: 5,
      maxVUs: 150,
      env: { ACADEMIA: nombre, DESPLAZAMIENTO: '0', LIMITE: String(primera) },
    };
    if (n - primera > 0) {
      todos[`${nombre}_fase2`] = {
        executor: 'constant-arrival-rate',
        exec: 'escanearLlegada',
        rate: n - primera,
        timeUnit: `${segundos2}s`,
        duration: `${segundos2}s`,
        startTime: `${duracion1}s`,
        preAllocatedVUs: 5,
        maxVUs: 150,
        env: { ACADEMIA: nombre, DESPLAZAMIENTO: String(primera), LIMITE: String(n) },
      };
    }
  }
  return todos;
}

export const options = {
  scenarios: escenarios(),
  thresholds: umbrales(
    ['qr', 'ingreso'],
    ESCENARIO,
    meta.academias.map((a) => a.nombreCorto),
  ),
  summaryTrendStats: ESTADISTICAS,
  discardResponseBodies: false,
  noConnectionReuse: false,
  userAgent: 'k6-carga',
};

/** Las sesiones de los dispositivos de recepción: cada secretaria entra una vez (criterio 31). */
export function setup() {
  if (!meta.franjaPico) {
    throw new Error(
      'La siembra no tiene franja pico: hoy no hay clases en curso. Siembra de nuevo en horario de clases de Lima.',
    );
  }
  if (academiasConFranja.length === 0) throw new Error('Ninguna academia tiene alumnos vigentes en la franja pico.');
  const sesiones = {};
  for (const academia of academiasConFranja) {
    const nombre = academia.nombreCorto;
    sesiones[nombre] = [];
    const dispositivos = Math.min(dispositivosDe(nombre), academia.secretarias.length);
    for (let i = 0; i < dispositivos; i += 1) {
      const cookie = iniciarSesion(BASE, nombre, academia.secretarias[i], meta.claveDeCarga, { escenario: ESCENARIO });
      if (!cookie) throw new Error(`No se pudo iniciar la sesión de un dispositivo de ${nombre}.`);
      sesiones[nombre].push(cookie);
    }
  }
  return { sesiones };
}

function uuid() {
  const hex = '0123456789abcdef';
  let texto = '';
  for (let i = 0; i < 36; i += 1) {
    if (i === 8 || i === 13 || i === 18 || i === 23) texto += '-';
    else if (i === 14) texto += '4';
    else if (i === 19) texto += hex[8 + Math.floor(Math.random() * 4)];
    else texto += hex[Math.floor(Math.random() * 16)];
  }
  return texto;
}

function marcar(cookie, academia, contenido, clave, esperado, tipoDeCaso) {
  const respuesta = http.post(`${BASE}/api/asistencias/qr`, JSON.stringify({ contenido, claveIdempotencia: clave }), {
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    tags: { tipo: 'qr', escenario: ESCENARIO, academia, caso: tipoDeCaso },
    responseCallback: http.expectedStatuses(esperado),
  });
  contarRechazos(respuesta, { academia });
  return respuesta;
}

function cuerpoDe(respuesta) {
  try {
    return respuesta.json();
  } catch {
    return null;
  }
}

/** Un escaneo completo de un alumno de la franja, con la doble lectura y el rechazo esperado al azar. */
function escaneo(datos, academia, alumno, indice) {
  const sesiones = datos.sesiones[academia];
  const cookie = sesiones[indice % sesiones.length];
  const apellidosMaternos = porAcademia[academia].apellidosMaternos;
  const etiquetas = { academia, escenario: ESCENARIO };
  const clave = uuid();
  const respuesta = marcar(cookie, academia, alumno.qr, clave, 201, 'normal');
  const cuerpo = cuerpoDe(respuesta);
  check(respuesta, { 'escaneo 201': (r) => r.status === 201 }, etiquetas);
  if (respuesta.status === 201) {
    creados.add(1, { academia, tipo: 'asistencia' });
    if (cuerpo && cuerpo.alumno) comprobarPersona(cuerpo.alumno, apellidosMaternos, etiquetas);
    if (Math.random() < 0.05) {
      const repetida = marcar(cookie, academia, alumno.qr, clave, 200, 'doble-lectura');
      const cuerpoRepetida = cuerpoDe(repetida);
      check(
        repetida,
        {
          'doble lectura 200 con repetida': (r) =>
            r.status === 200 && cuerpoRepetida !== null && cuerpoRepetida.repetida === true,
        },
        etiquetas,
      );
    }
  }
  const vencidos = porAcademia[academia].vencidos;
  if (vencidos.length > 0 && Math.random() < 0.02) {
    const vencido = vencidos[Math.floor(Math.random() * vencidos.length)];
    const rechazo = marcar(cookie, academia, vencido.qr, uuid(), 409, 'vencido');
    const cuerpoRechazo = cuerpoDe(rechazo);
    check(rechazo, { 'vencido rechazado 409': (r) => r.status === 409 }, etiquetas);
    if (cuerpoRechazo && cuerpoRechazo.detalles && cuerpoRechazo.detalles.alumno) {
      comprobarPersona(cuerpoRechazo.detalles.alumno, apellidosMaternos, etiquetas);
    }
  }
}

/** `qr-nominal` y `qr-pico`: la iteración N de una fase escanea al alumno N (más el desplazamiento de la fase). */
export function escanearLlegada(datos) {
  const academia = __ENV.ACADEMIA;
  const franja = porAcademia[academia].franja;
  const indice = Number(__ENV.DESPLAZAMIENTO) + exec.scenario.iterationInTest;
  // k6 puede arrancar una iteración de más en el borde de una fase: cada alumno se escanea una sola vez.
  if (indice >= Number(__ENV.LIMITE) || indice >= franja.length) return;
  escaneo(datos, academia, franja[indice], indice);
}

/** `qr-spike`: un usuario virtual por alumno de la franja de las academias, todos dentro de 30 s. */
export function escanearSpike(datos) {
  let posicion = exec.vu.idInTest - 1;
  for (const academia of academiasConFranja) {
    const franja = porAcademia[academia.nombreCorto].franja;
    if (posicion < franja.length) {
      sleep(Math.random() * 30);
      escaneo(datos, academia.nombreCorto, franja[posicion], posicion);
      return;
    }
    posicion -= franja.length;
  }
}

export function handleSummary(data) {
  return mapaDeResumen(data, ESCENARIO, __ENV.CARPETA);
}
