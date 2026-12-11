// Escenario `subidas` (spec 026, criterios 34 y 47): 1, 4, 8 y 16 subidas a la vez de cada tipo de imagen (la foto de celular, la peor-caso de casi 40
// megapíxeles y la captura de Yape), cada combinación un tramo de la misma duración, y antes un tramo sin subidas que es la base de comparación. En
// paralelo, en todos los tramos: un goteo de ingresos (uno cada 2 s) y, si hay una clase en curso (`QR_DISPONIBLE=1`), un goteo de escaneos de QR (uno por
// segundo), para medir cuánto sube su p99 con las subidas (criterio 47). Cada subida de un usuario virtual sigue a la anterior sin pausa: el número de
// usuarios virtuales es el de subidas a la vez. Los JPEG alternan la foto del panel y la multimedia del entrenador (1 de cada 5, mientras haya
// cupo mensual); la captura de Yape (PNG) va como foto del panel.
//
// Parámetros (variables de entorno de k6, que pone el lanzador): ESCENARIO, BASE_URL, MANIFIESTO, METAS, IMAGENES, CARPETA, MINUTOS (todo el escenario),
// QR_DISPONIBLE.
import exec from 'k6/execution';
import { Counter } from 'k6/metrics';
import './lib/aislamiento.js';
import { alumnosPorAcademia, cargarManifiesto } from './lib/manifiesto.js';
import { cargarImagenes } from './lib/imagenes.js';
import { umbrales, umbralesDeContadores, umbralesDeRutas } from './lib/metas.js';
import { mapaDeResumen, ESTADISTICAS } from './lib/resumen.js';
import { ingresar, iniciarSesion, sesionDelUsuarioVirtual } from './lib/sesion.js';
import { alAzar, BASE, ESCENARIO, intercalar, MINUTOS } from './lib/comun.js';
import { escanear } from './lib/escaneo.js';
import {
  CONTADORES_DE_SUBIDAS,
  registrarConsentimientos,
  RUTAS_DE_SUBIDAS,
  subirFotoDelPanel,
  subirMultimedia,
} from './lib/subidas.js';

const VUS_POR_TRAMO = [1, 4, 8, 16];
const IMAGENES = ['foto-celular', 'foto-peor-caso', 'captura-yape'];
const ALUMNOS_CON_CONSENTIMIENTO_POR_ACADEMIA = 30;
const QR_DISPONIBLE = __ENV.QR_DISPONIBLE === '1';

// Un tramo sin subidas (la base) y 12 con ellas: la duración total se reparte por igual.
const TRAMOS = [{ vus: 0, imagen: 'ninguna' }];
for (const vus of VUS_POR_TRAMO) for (const imagen of IMAGENES) TRAMOS.push({ vus, imagen });
const SEGUNDOS_DEL_TRAMO = Math.max(20, Math.floor((MINUTOS * 60) / TRAMOS.length));

const { meta, alumnos } = cargarManifiesto(__ENV.MANIFIESTO || '../../../resultados-carga/estado/manifiesto.json');
const imagenes = cargarImagenes();
const porAcademia = {};
for (const academia of meta.academias) porAcademia[academia.nombreCorto] = academia;
const vigentes = alumnosPorAcademia(meta, alumnos, (a) => a.mensualidad === 'VIGENTE');
const franja = intercalar(alumnosPorAcademia(meta, alumnos, (a) => a.enFranjaPico && a.mensualidad === 'VIGENTE'));
const paraIngresar = intercalar(alumnosPorAcademia(meta, alumnos, (a) => !a.debeCambiarClave));
const academias = meta.academias.map((a) => a.nombreCorto);
const etiquetaDe = (tramo) => `${tramo.vus}-${tramo.imagen}`;

const tramoIngresos = new Counter('ingresos_del_goteo');

function escenarios() {
  const todos = {};
  TRAMOS.forEach((tramo, i) => {
    const inicio = i * SEGUNDOS_DEL_TRAMO;
    const comunes = { startTime: `${inicio}s`, tags: { vus: String(tramo.vus), imagen: tramo.imagen } };
    if (tramo.vus > 0) {
      todos[`subir_${etiquetaDe(tramo)}`] = {
        executor: 'constant-vus',
        exec: 'subirImagen',
        vus: tramo.vus,
        duration: `${SEGUNDOS_DEL_TRAMO}s`,
        env: { IMAGEN: tramo.imagen },
        ...comunes,
      };
    }
    // El goteo de ingresos: uno cada 2 s, desde 8 usuarios virtuales (cada uno, a lo más 8 por minuto: el ingreso admite 10 por IP).
    todos[`ingresos_${etiquetaDe(tramo)}`] = {
      executor: 'constant-arrival-rate',
      exec: 'goteoDeIngresos',
      rate: Math.floor(SEGUNDOS_DEL_TRAMO / 2),
      timeUnit: `${SEGUNDOS_DEL_TRAMO}s`,
      duration: `${SEGUNDOS_DEL_TRAMO}s`,
      preAllocatedVUs: 8,
      maxVUs: 12,
      ...comunes,
    };
    if (QR_DISPONIBLE && franja.length > 0) {
      todos[`qr_${etiquetaDe(tramo)}`] = {
        executor: 'constant-arrival-rate',
        exec: 'goteoDeQr',
        rate: SEGUNDOS_DEL_TRAMO,
        timeUnit: `${SEGUNDOS_DEL_TRAMO}s`,
        duration: `${SEGUNDOS_DEL_TRAMO}s`,
        preAllocatedVUs: 5,
        maxVUs: 30,
        ...comunes,
      };
    }
  });
  return todos;
}

function umbralesDeLosTramos() {
  const u = {};
  for (const tramo of TRAMOS) {
    for (const tipo of ['subida', 'ingreso', 'qr']) {
      u[`http_req_duration{tipo:${tipo},vus:${tramo.vus},imagen:${tramo.imagen}}`] = ['p(95)>=0'];
      u[`http_reqs{tipo:${tipo},vus:${tramo.vus},imagen:${tramo.imagen}}`] = ['count>=0'];
    }
  }
  return u;
}

export const options = {
  scenarios: escenarios(),
  thresholds: {
    // Las metas de latencia son de la corrida con subidas: la del QR y la del ingreso no se juzgan aquí sino contra el tramo base (criterio 47).
    ...umbrales(['subida'], ESCENARIO),
    // Las asistencias que el goteo de QR crea, por academia: la verificación posterior las compara con la base.
    ...Object.fromEntries(academias.map((a) => [`creados{academia:${a}}`, ['count>=0']])),
    ...umbralesDeContadores(CONTADORES_DE_SUBIDAS, academias),
    ...umbralesDeRutas(RUTAS_DE_SUBIDAS),
    ...umbralesDeLosTramos(),
  },
  summaryTrendStats: ESTADISTICAS,
  userAgent: 'k6-carga',
};

/**
 * La secretaria de cada academia entra (5 ingresos desde una IP: el límite es 10 por minuto) y la secretaria registra el consentimiento
 * de imagen de los primeros alumnos que ese entrenador tiene este mes.
 */
export function setup() {
  const sesiones = {};
  const conMultimedia = {};
  for (const academia of meta.academias) {
    const nombre = academia.nombreCorto;
    const secretaria = iniciarSesion(BASE, nombre, academia.secretarias[0], meta.claveDeCarga, {
      escenario: ESCENARIO,
    });
    if (!secretaria) throw new Error(`No se pudo iniciar la sesión de la secretaria de ${nombre}.`);
    sesiones[nombre] = { secretaria, entrenadorDni: null };
    // Los alumnos vigentes que tienen una clase con entrenador conocido: de ellos, los que reciben consentimiento.
    const candidatos = [];
    for (const alumno of vigentes[nombre]) {
      const dni = academia.entrenadorDeClase[alumno.clases[0]];
      if (dni) candidatos.push({ alumno, entrenador: dni });
      if (candidatos.length >= ALUMNOS_CON_CONSENTIMIENTO_POR_ACADEMIA) break;
    }
    const entrenadorDni = candidatos.length > 0 ? candidatos[0].entrenador : null;
    if (entrenadorDni) {
      // El entrenador entra después, desde la IP de cada usuario virtual: así el `setup` no gasta los 10 ingresos por minuto de su IP.
      sesiones[nombre].entrenadorDni = entrenadorDni;
      const suyos = candidatos.filter((c) => c.entrenador === entrenadorDni).map((c) => c.alumno);
      registrarConsentimientos(secretaria, nombre, suyos);
      conMultimedia[nombre] = suyos.map((a) => a.id);
    } else {
      conMultimedia[nombre] = [];
    }
  }
  return { sesiones, conMultimedia };
}

/** Un usuario virtual sube sin pausa: la foto del panel de un alumno y, los JPEG de cada quinta, la multimedia del entrenador. */
export function subirImagen(datos) {
  const nombreDeImagen = __ENV.IMAGEN;
  const imagen = imagenes.obtener(nombreDeImagen);
  const academia = academias[(exec.vu.idInTest + exec.vu.iterationInScenario) % academias.length];
  const sesion = datos.sesiones[academia];
  const etiquetas = { imagen: nombreDeImagen };
  const multimedia = datos.conMultimedia[academia];
  const esJpeg = imagen.tipo === 'image/jpeg';
  if (esJpeg && multimedia.length > 0 && exec.vu.iterationInScenario % 5 === 4) {
    const alumnoId = alAzar(multimedia);
    const alumno = vigentes[academia].find((a) => a.id === alumnoId);
    const cookie = sesion.entrenadorDni
      ? sesionDelUsuarioVirtual(BASE, academia, sesion.entrenadorDni, meta.claveDeCarga, { escenario: ESCENARIO })
      : null;
    if (alumno && cookie) {
      subirMultimedia({ cookie, academia, alumno, imagen });
      return;
    }
  }
  const alumno = alAzar(vigentes[academia]);
  subirFotoDelPanel({ cookie: sesion.secretaria, academia, alumno, imagen, etiquetas });
}

export function goteoDeIngresos() {
  const { academia, elemento: alumno } = paraIngresar[exec.scenario.iterationInTest % paraIngresar.length];
  ingresar(BASE, academia, alumno.dni, meta.claveDeCarga, { etiquetas: { escenario: ESCENARIO } });
  tramoIngresos.add(1, { academia });
}

export function goteoDeQr(datos) {
  const indice = exec.scenario.iterationInTest;
  const { academia, elemento: alumno } = franja[indice % franja.length];
  escanear({
    cookie: datos.sesiones[academia].secretaria,
    academia,
    alumno,
    apellidosMaternos: porAcademia[academia].apellidosMaternos,
  });
}

export function handleSummary(data) {
  return mapaDeResumen(data, ESCENARIO, __ENV.CARPETA);
}
