// Escenario `inscripciones` (spec 026, criterio 33): el día pico de inscripciones concentrado en `MINUTOS` minutos (unas 40 por hora, ×MULTIPLICADOR): el
// 50 % con foto y el 60 % con comprobante, cada una desde su propia IP de origen (un usuario virtual por inscripción, con `K6_LOCAL_IPS`), más las
// renovaciones de recepción de los alumnos sin mensualidad del mes. Nunca más inscritos que el cupo de la hora: lo comprueba la verificación posterior.
//
// Parámetros (variables de entorno de k6, que pone el lanzador): ESCENARIO, BASE_URL, MANIFIESTO, METAS, IMAGENES, CARPETA, MULTIPLICADOR, MINUTOS.
import { sleep } from 'k6';
import exec from 'k6/execution';
import { alumnosPorAcademia, cargarManifiesto, porcion } from './lib/manifiesto.js';
import { cargarImagenes } from './lib/imagenes.js';
import { umbrales, umbralesDeContadores, umbralesDeRutas } from './lib/metas.js';
import { mapaDeResumen, ESTADISTICAS } from './lib/resumen.js';
import { iniciarSesion } from './lib/sesion.js';
import { BASE, ESCENARIO, intercalar, llegadas, MINUTOS, MULTIPLICADOR } from './lib/comun.js';
import {
  abrirCajaDeHoy,
  comprobarCajas,
  CONTADORES_DE_COBROS,
  fraccion,
  renovar,
  RUTAS_DE_COBROS,
} from './lib/cobros.js';
import { CONTADORES_DE_INSCRIPCIONES, inscribir, RUTAS_DE_INSCRIPCIONES } from './lib/inscripciones.js';

const INSCRIPCIONES_POR_HORA = 40;
const RENOVACIONES_POR_HORA = 30;

const { meta, alumnos } = cargarManifiesto(__ENV.MANIFIESTO || '../../../resultados-carga/estado/manifiesto.json');
const imagenes = cargarImagenes(['foto-celular', 'captura-yape']);
const porAcademia = {};
for (const academia of meta.academias) porAcademia[academia.nombreCorto] = academia;
const vencidos = alumnosPorAcademia(meta, alumnos, (a) => a.mensualidad === 'VENCIDA');
for (const academia of Object.keys(vencidos)) {
  vencidos[academia] = porcion(vencidos[academia], Number(__ENV.POOL_DESDE || 0), Number(__ENV.POOL_HASTA || 1));
}
const pool = intercalar(vencidos);
// Las inscripciones se reparten entre las academias en proporción a su tamaño.
const academiasPorTamano = intercalar(
  Object.fromEntries(
    meta.academias.map((a) => [
      a.nombreCorto,
      new Array(Math.max(1, Math.round(a.entrenadores.length))).fill(a.nombreCorto),
    ]),
  ),
).map((x) => x.academia);

const totalInscripciones = Math.max(1, Math.round(INSCRIPCIONES_POR_HORA * MULTIPLICADOR));
const segundos = MINUTOS * 60;

export const options = {
  scenarios: {
    // Un usuario virtual por inscripción: cada una sale de su propia IP y entra en un instante al azar de la ventana.
    inscripciones: {
      executor: 'per-vu-iterations',
      exec: 'inscribirUno',
      vus: totalInscripciones,
      iterations: 1,
      maxDuration: `${segundos + 600}s`,
    },
    renovaciones: llegadas('renovarUno', RENOVACIONES_POR_HORA, {
      tope: pool.length,
      vusPrevistos: 10,
      vusMaximos: 100,
    }),
  },
  thresholds: {
    ...umbrales(['lectura', 'escritura', 'subida'], ESCENARIO),
    ...umbralesDeContadores(
      [...CONTADORES_DE_COBROS, ...CONTADORES_DE_INSCRIPCIONES],
      meta.academias.map((a) => a.nombreCorto),
    ),
    ...umbralesDeRutas([...RUTAS_DE_INSCRIPCIONES, ...RUTAS_DE_COBROS]),
  },
  summaryTrendStats: ESTADISTICAS,
  userAgent: 'k6-carga',
};

/** La secretaria de cada academia entra una vez y abre la caja de hoy (las renovaciones cobran). */
export function setup() {
  const sesiones = {};
  for (const academia of meta.academias) {
    const nombre = academia.nombreCorto;
    const cookie = iniciarSesion(BASE, nombre, academia.secretarias[0], meta.claveDeCarga, { escenario: ESCENARIO });
    if (!cookie) throw new Error(`No se pudo iniciar la sesión de la secretaria de ${nombre}.`);
    if (!abrirCajaDeHoy(cookie, nombre)) throw new Error(`No se pudo abrir la caja de ${nombre}.`);
    sesiones[nombre] = cookie;
  }
  return { sesiones };
}

export function inscribirUno() {
  // El usuario virtual N es la inscripción N: la academia sale del reparto y el instante, del azar dentro de la ventana.
  const indice = exec.vu.idInTest - 1;
  const academia = academiasPorTamano[indice % academiasPorTamano.length];
  sleep(Math.random() * Math.max(1, segundos * 0.9));
  inscribir({
    academia,
    apellidosMaternos: porAcademia[academia].apellidosMaternos,
    hoy: meta.hoy,
    conFoto: fraccion(indice, 0.6180339887) < 0.5,
    conComprobante: fraccion(indice, 0.7548776662) < 0.6,
    imagenes,
  });
}

export function renovarUno(datos) {
  const indice = exec.scenario.iterationInTest;
  if (indice >= pool.length) return;
  const { academia, elemento: alumno } = pool[indice];
  const comprobante = fraccion(indice, 0.6180339887) < 0.6;
  renovar({
    cookie: datos.sesiones[academia],
    academia,
    apellidosMaternos: porAcademia[academia].apellidosMaternos,
    alumno,
    hoy: meta.hoy,
    // Con la ventana de renovación abierta, una parte de las renovaciones es del mes siguiente (010d): `renovar` lo ve en la oferta.
    medio: comprobante ? 'comprobante' : 'efectivo',
    rechazar: false,
    repetir: false,
    imagen: comprobante ? imagenes.obtener('captura-yape') : undefined,
  });
}

export function teardown(datos) {
  comprobarCajas(datos.sesiones);
}

export function handleSummary(data) {
  return mapaDeResumen(data, ESCENARIO, __ENV.CARPETA);
}
