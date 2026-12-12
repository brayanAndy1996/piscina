// Escenario `cobros` (spec 026, criterio 32): la hora pico del día pico de renovaciones comprimida en `MINUTOS` minutos (unas 100 renovaciones entre las
// academias, ×MULTIPLICADOR): el 60 % con comprobante (Yape o transferencia) y su aprobación desde la bandeja, el 40 % en efectivo, y alrededor del 5 %
// de rechazos. Cada renovación es de un alumno sin mensualidad del mes. La caja de cada academia la abre su secretaria al empezar. Al final, la
// verificación posterior (criterio 41) comprueba con la base que la caja cuadra y que no hubo duplicados.
//
// Parámetros (variables de entorno de k6, que pone el lanzador): ESCENARIO, BASE_URL, MANIFIESTO, METAS, IMAGENES, CARPETA, MULTIPLICADOR, MINUTOS.
import exec from 'k6/execution';
import { alumnosPorAcademia, cargarManifiesto, porcion } from './lib/manifiesto.js';
import { cargarImagenes } from './lib/imagenes.js';
import { umbrales, umbralesDeContadores, umbralesDeRutas } from './lib/metas.js';
import { mapaDeResumen, ESTADISTICAS } from './lib/resumen.js';
import { iniciarSesion } from './lib/sesion.js';
import { BASE, ESCENARIO, intercalar, llegadas } from './lib/comun.js';
import {
  abrirCajaDeHoy,
  comprobarCajas,
  CONTADORES_DE_COBROS,
  fraccion,
  renovar,
  RUTAS_DE_COBROS,
} from './lib/cobros.js';

const RENOVACIONES_POR_HORA = 100;

const { meta, alumnos } = cargarManifiesto(__ENV.MANIFIESTO || '../../../resultados-carga/estado/manifiesto.json');
const imagenes = cargarImagenes(['captura-yape']);
const porAcademia = {};
for (const academia of meta.academias) porAcademia[academia.nombreCorto] = academia;
const vencidos = alumnosPorAcademia(meta, alumnos, (a) => a.mensualidad === 'VENCIDA');
for (const academia of Object.keys(vencidos)) {
  vencidos[academia] = porcion(vencidos[academia], Number(__ENV.POOL_DESDE || 0), Number(__ENV.POOL_HASTA || 1));
}
const pool = intercalar(vencidos);

export const options = {
  scenarios: {
    renovaciones: llegadas('renovarUno', RENOVACIONES_POR_HORA, {
      tope: pool.length,
      vusPrevistos: 20,
      vusMaximos: 100,
    }),
  },
  thresholds: {
    ...umbrales(['lectura', 'escritura', 'subida'], ESCENARIO),
    ...umbralesDeContadores(
      CONTADORES_DE_COBROS,
      meta.academias.map((a) => a.nombreCorto),
    ),
    ...umbralesDeRutas(RUTAS_DE_COBROS),
  },
  summaryTrendStats: ESTADISTICAS,
  userAgent: 'k6-carga',
};

/** La secretaria de cada academia entra una vez y abre la caja de hoy. */
export function setup() {
  const sesiones = {};
  for (const academia of meta.academias) {
    const nombre = academia.nombreCorto;
    const cookie = iniciarSesion(BASE, nombre, academia.secretarias[0], meta.claveDeCarga, { escenario: ESCENARIO });
    if (!cookie) throw new Error(`No se pudo iniciar la sesión de la secretaria de ${nombre}.`);
    if (!abrirCajaDeHoy(cookie, nombre)) throw new Error(`No se pudo abrir la caja de ${nombre}.`);
    sesiones[nombre] = cookie;
  }
  if (pool.length === 0) throw new Error('No hay alumnos sin mensualidad del mes para renovar.');
  return { sesiones };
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
    medio: comprobante ? 'comprobante' : 'efectivo',
    rechazar: comprobante && fraccion(indice, 0.7548776662) < 0.08,
    repetir: !comprobante && fraccion(indice, 0.5698402909) < 0.05,
    imagen: comprobante ? imagenes.obtener('captura-yape') : undefined,
  });
}

export function teardown(datos) {
  comprobarCajas(datos.sesiones);
}

export function handleSummary(data) {
  return mapaDeResumen(data, ESCENARIO, __ENV.CARPETA);
}
