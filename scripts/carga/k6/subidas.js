// Escenario `subidas` (spec 026, criterios 34 y 47): 1, 4, 8 y 16 subidas a la vez de cada tipo de imagen (la foto de celular, la peor-caso de casi 40
// megapíxeles y la captura de Yape), cada combinación un tramo de la misma duración, y antes un tramo sin subidas que es la base de comparación. En
// paralelo, en todos los tramos: un goteo de ingresos (uno cada 2 s) y, si hay una clase en curso con tiempo para toda la corrida (`QR_DISPONIBLE=1`), un goteo
// de escaneos de QR (cada tramo escanea a los alumnos de la franja que le tocan, repartidos en su duración, y solo vale el 201: un 409 es un fallo), para medir
// cuánto sube su p99 con las subidas (criterio 47). Cada subida de un usuario virtual sigue a la anterior sin pausa: el número de
// usuarios virtuales es el de subidas a la vez. Cada imagen va por las rutas que la usan de verdad (criterio 34, DR-8):
//   - Los JPEG (foto de celular y peor caso): 1 de cada 5 es multimedia del entrenador (mientras haya cupo mensual), 1 de cada 5 es la foto de una
//     inscripción pública (`PUT /api/a/{academia}/solicitudes/foto`, tras el formulario y el envío) y el resto la foto del panel.
//   - La captura de Yape (PNG): un comprobante, la mitad de la renovación de un alumno sin mensualidad (`PUT /api/alumnos/{id}/renovacion/comprobante`,
//     queda pendiente) y la otra mitad de una inscripción pública (`PUT /api/a/{academia}/solicitudes/comprobante`). Solo si ya no quedan alumnos sin
//     mensualidad ni cupo de inscripciones por IP, la captura va como foto del panel (y se cuenta aparte: `capturas_como_foto_del_panel`).
// Las rutas públicas tienen su límite por IP (10 envíos y 10 comprobantes o fotos por hora): cada usuario virtual sale de su IP (`K6_LOCAL_IPS`) y
// hace como mucho 8 inscripciones.
//
// Parámetros (variables de entorno de k6, que pone el lanzador): ESCENARIO, BASE_URL, MANIFIESTO, METAS, IMAGENES, CARPETA, MINUTOS (todo el escenario),
// QR_DISPONIBLE.
import exec from 'k6/execution';
import { Counter } from 'k6/metrics';
import './lib/aislamiento.js';
import { alumnosPorAcademia, cargarManifiesto } from './lib/manifiesto.js';
import { CONTADORES_DE_COBROS, renovar, RUTAS_DE_COBROS } from './lib/cobros.js';
import { CONTADORES_DE_INSCRIPCIONES, inscribir, RUTAS_DE_INSCRIPCIONES } from './lib/inscripciones.js';
import { cargarImagenes } from './lib/imagenes.js';
import { umbrales, umbralesDeContadores, umbralesDeRutas } from './lib/metas.js';
import { mapaDeResumen, ESTADISTICAS } from './lib/resumen.js';
import { ingresar, iniciarSesion, sesionDelUsuarioVirtual } from './lib/sesion.js';
import { alAzar, BASE, ESCENARIO, intercalar, MINUTOS } from './lib/comun.js';
import { escanear } from './lib/escaneo.js';
import { franjaDelTramo, indiceDeRenovacion, parte } from './lib/reparto.js';
import {
  capturaComoFotoDelPanel,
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
/** Las inscripciones que como mucho hace un usuario virtual (el formulario público admite 10 envíos por hora por IP). */
const INSCRIPCIONES_POR_VU = 8;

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
const vencidos = intercalar(alumnosPorAcademia(meta, alumnos, (a) => a.mensualidad === 'VENCIDA'));
const academias = meta.academias.map((a) => a.nombreCorto);
const etiquetaDe = (tramo) => `${tramo.vus}-${tramo.imagen}`;

const tramoIngresos = new Counter('ingresos_del_goteo');
/** Las inscripciones que ya hizo este usuario virtual (cada uno tiene su IP y su propio límite). */
let inscripcionesDeEsteVu = 0;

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
        env: { IMAGEN: tramo.imagen, PARTE: String(i) },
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
    // El goteo de QR (criterio 47). Cada tramo escanea a sus propios alumnos de la franja (ninguno se repite entre tramos): todos los escaneos son
    // asistencias nuevas (201) y la latencia del tramo base y la de los tramos con subidas se comparan entre respuestas del mismo tipo. Si se
    // recorriera la misma franja en cada tramo, el base daría los 201 y los demás solo 409 «ya marcada», que no cuestan lo mismo. Cada tramo da tantos
    // escaneos como alumnos le tocan, repartidos en toda su duración.
    const alumnosDelQr = franjaDelTramo(franja, i, TRAMOS.length).length;
    if (QR_DISPONIBLE && alumnosDelQr > 0) {
      todos[`qr_${etiquetaDe(tramo)}`] = {
        executor: 'constant-arrival-rate',
        exec: 'goteoDeQr',
        rate: alumnosDelQr,
        timeUnit: `${SEGUNDOS_DEL_TRAMO}s`,
        duration: `${SEGUNDOS_DEL_TRAMO}s`,
        preAllocatedVUs: 5,
        maxVUs: 30,
        ...comunes,
        env: { PARTE: String(i) },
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
    ...umbralesDeContadores(
      [...CONTADORES_DE_SUBIDAS, ...CONTADORES_DE_COBROS, ...CONTADORES_DE_INSCRIPCIONES],
      academias,
    ),
    ...umbralesDeRutas([...RUTAS_DE_SUBIDAS, ...RUTAS_DE_COBROS, ...RUTAS_DE_INSCRIPCIONES]),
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

/** Una inscripción pública con foto o con comprobante, si a este usuario virtual todavía le queda cupo de su IP. Devuelve `true` si quedó registrada. */
function inscripcionPublica(academia, conComprobante) {
  if (inscripcionesDeEsteVu >= INSCRIPCIONES_POR_VU) return false;
  inscripcionesDeEsteVu += 1;
  return inscribir({
    academia,
    apellidosMaternos: porAcademia[academia].apellidosMaternos,
    hoy: meta.hoy,
    conFoto: !conComprobante,
    conComprobante,
    nombreDeFoto: __ENV.IMAGEN,
    imagenes,
  });
}

/** El comprobante de la renovación de un alumno sin mensualidad (queda pendiente), si todavía quedan de este tramo. Devuelve `true` si lo subió. */
function comprobanteDeRenovacion(datos, imagen, turno) {
  const lista = parte(vencidos, Number(__ENV.PARTE || 0), TRAMOS.length);
  // Cada turno tiene su propio alumno (los pares y los impares no comparten): un alumno no se renueva dos veces en el mes (409).
  const indice = indiceDeRenovacion(turno, lista.length);
  if (indice < 0) return false;
  const { academia, elemento: alumno } = lista[indice];
  return (
    renovar({
      cookie: datos.sesiones[academia].secretaria,
      academia,
      apellidosMaternos: porAcademia[academia].apellidosMaternos,
      alumno,
      hoy: meta.hoy,
      medio: 'comprobante',
      sinResolver: true,
      imagen,
    }) === true
  );
}

/**
 * Un usuario virtual sube sin pausa por la ruta que corresponde a su imagen (ver arriba). `iterationInTest` es el número de iteración de todo el tramo:
 * así el reparto entre rutas es el mismo con 1 o con 16 usuarios virtuales.
 */
export function subirImagen(datos) {
  const nombreDeImagen = __ENV.IMAGEN;
  const imagen = imagenes.obtener(nombreDeImagen);
  const academia = academias[(exec.vu.idInTest + exec.vu.iterationInScenario) % academias.length];
  const sesion = datos.sesiones[academia];
  const etiquetas = { imagen: nombreDeImagen };
  const turno = exec.scenario.iterationInTest;
  if (imagen.tipo === 'image/png') {
    // La captura de Yape es un comprobante: la mitad de una renovación, la otra mitad de una inscripción pública (y cada una cae en la otra si se agota).
    const deRenovacion = turno % 2 === 0;
    if (deRenovacion && comprobanteDeRenovacion(datos, imagen, turno)) return;
    if (inscripcionPublica(academia, true)) return;
    if (!deRenovacion && comprobanteDeRenovacion(datos, imagen, turno)) return;
    capturaComoFotoDelPanel.add(1, { academia });
    subirFotoDelPanel({ cookie: sesion.secretaria, academia, alumno: alAzar(vigentes[academia]), imagen, etiquetas });
    return;
  }
  const multimedia = datos.conMultimedia[academia];
  if (multimedia.length > 0 && exec.vu.iterationInScenario % 5 === 4) {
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
  if (exec.vu.iterationInScenario % 5 === 2 && inscripcionPublica(academia, false)) return;
  const alumno = alAzar(vigentes[academia]);
  subirFotoDelPanel({ cookie: sesion.secretaria, academia, alumno, imagen, etiquetas });
}

export function goteoDeIngresos() {
  const { academia, elemento: alumno } = paraIngresar[exec.scenario.iterationInTest % paraIngresar.length];
  ingresar(BASE, academia, alumno.dni, meta.claveDeCarga, { etiquetas: { escenario: ESCENARIO } });
  tramoIngresos.add(1, { academia });
}

export function goteoDeQr(datos) {
  const lista = franjaDelTramo(franja, Number(__ENV.PARTE || 0), TRAMOS.length);
  const indice = exec.scenario.iterationInTest;
  if (indice >= lista.length) return;
  const { academia, elemento: alumno } = lista[indice];
  escanear({
    cookie: datos.sesiones[academia].secretaria,
    academia,
    alumno,
    apellidosMaternos: porAcademia[academia].apellidosMaternos,
    // Solo asistencias nuevas: un 409 (la clase terminó, o el alumno ya estaba marcado) es barato y falsearía la comparación de la interferencia.
    esperados: [201],
  });
}

export function handleSummary(data) {
  return mapaDeResumen(data, ESCENARIO, __ENV.CARPETA);
}
