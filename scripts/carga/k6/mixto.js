// Escenarios mixtos (spec 026, criterios 38 y 46): `mixto-pico`, `resistencia` y `estres`. Todo lo de la hora pico a la vez: el QR de la franja (si hay una
// clase en curso), las renovaciones y su verificación (cobros), las inscripciones públicas, las visitas a los paneles del alumno y del entrenador y las
// subidas de fotos. Cada flujo llega al ritmo de su hora pico comprimida en 10 minutos (como en los escenarios sueltos) por el multiplicador del tramo:
//   - `mixto-pico`: un solo tramo de `MINUTOS` minutos a `MULTIPLICADOR` (por defecto ×1; la corrida de ×3 es `--multiplicador 3`).
//   - `resistencia`: lo mismo a ×2 durante 30 minutos (`--minutos`): la RSS y las conexiones no deben crecer sin límite.
//   - `estres`: escalones de 2 minutos a ×1, ×3, ×5, ×10, ×20, ×40, ×80 y ×160, cada uno con su etiqueta `escalon`. Cada meta de latencia y de errores es un
//     umbral con corte inmediato en su escalón (`umbralesDeEscalon`): la corrida para en el primero que no cumple y la capacidad es el escalón anterior.
//     El QR (con tope de peticiones: cada alumno de la franja se escanea una vez) solo se observa, sin corte: el informe lo juzga si el escalón tiene muestras suficientes.
// Lo que se gasta (alumnos que renuevan, alumnos que se escanean) se reparte entre los tramos en partes iguales; cuando se acaba, ese flujo termina antes
// (su tasa por segundo es la pedida) y el resto de la carga sigue: paneles, ingresos y subidas se repiten con los mismos alumnos.
//
// Parámetros (variables de entorno de k6, que pone el lanzador): ESCENARIO, BASE_URL, MANIFIESTO, METAS, IMAGENES, CARPETA, MULTIPLICADOR, MINUTOS, QR_DISPONIBLE.
import exec from 'k6/execution';
import './lib/aislamiento.js';
import { cargarManifiesto, posicionesPorAcademia } from './lib/manifiesto.js';
import { cargarImagenes } from './lib/imagenes.js';
import {
  umbrales,
  esperaDelEscalon,
  umbralesDeContadores,
  umbralesDeEscalon,
  umbralesDeObservacionDelEstres,
  umbralesDeRutas,
} from './lib/metas.js';
import { iteracionesPedidas, parte } from './lib/reparto.js';
import { mapaDeResumen, ESTADISTICAS } from './lib/resumen.js';
import { iniciarSesion, sesionDelUsuarioVirtual } from './lib/sesion.js';
import { alAzar, BASE, ESCENARIO, intercalar, llegadas, MINUTOS, MULTIPLICADOR } from './lib/comun.js';
import {
  abrirCajaDeHoy,
  comprobarCajas,
  CONTADORES_DE_COBROS,
  fraccion,
  renovar,
  RUTAS_DE_COBROS,
} from './lib/cobros.js';
import { CONTADORES_DE_INSCRIPCIONES, inscribir, RUTAS_DE_INSCRIPCIONES } from './lib/inscripciones.js';
import {
  CONTADORES_DE_PANELES,
  RUTAS_DE_PANELES,
  visitarComoEntrenador,
  visitarPanelDelAlumno,
} from './lib/paneles.js';
import { escanear } from './lib/escaneo.js';
import {
  CONTADORES_DE_SUBIDAS,
  registrarConsentimientos,
  RUTAS_DE_SUBIDAS,
  subirFotoDelPanel,
  subirMultimedia,
} from './lib/subidas.js';

// El ritmo de cada flujo: lo que pasa en una hora pico (perfil P-3), todo comprimido en 10 minutos.
const MINUTOS_DE_LA_HORA = 10;
const POR_HORA = { cobros: 100, inscripciones: 40, paneles: 150, entrenadores: 30, subidas: 60 };
const ESCALONES_DEL_ESTRES = [1, 3, 5, 10, 20, 40, 80, 160];
// Cada escalón dura `MINUTOS` minutos (2 por defecto).
const SEGUNDOS_DEL_ESCALON = MINUTOS * 60;
const ALUMNOS_CON_CONSENTIMIENTO_POR_ACADEMIA = 30;
const QR_DISPONIBLE = __ENV.QR_DISPONIBLE === '1';
const ES_ESTRES = ESCENARIO === 'estres';
// Tope de usuarios virtuales de los flujos que llevan imágenes: cada usuario decodifica las que usa (hasta 9 MB) y con miles la memoria de k6 se agota.
const VUS_DE_INSCRIPCIONES = 400;
const VUS_CON_IMAGENES_COBROS = 100;
const VUS_DE_SUBIDAS = 60;

const TRAMOS = ES_ESTRES
  ? ESCALONES_DEL_ESTRES.map((m, i) => ({
      m,
      nombre: `x${m}`,
      inicio: i * SEGUNDOS_DEL_ESCALON,
      ventana: SEGUNDOS_DEL_ESCALON,
    }))
  : [{ m: MULTIPLICADOR, nombre: `x${MULTIPLICADOR}`, inicio: 0, ventana: MINUTOS * 60 }];

const { meta, alumnos } = cargarManifiesto(__ENV.MANIFIESTO || '../../../resultados-carga/estado/manifiesto.json');
const imagenes = cargarImagenes();
const porAcademia = {};
for (const academia of meta.academias) porAcademia[academia.nombreCorto] = academia;
const academias = meta.academias.map((a) => a.nombreCorto);
// Solo posiciones en el `SharedArray` (números), no copias de los alumnos: esto se ejecuta en cada usuario virtual y son cientos.
const vigentes = posicionesPorAcademia(meta, alumnos, (a) => a.mensualidad === 'VIGENTE');
const vencidos = intercalar(posicionesPorAcademia(meta, alumnos, (a) => a.mensualidad === 'VENCIDA'));
const franja = intercalar(posicionesPorAcademia(meta, alumnos, (a) => a.enFranjaPico && a.mensualidad === 'VIGENTE'));
const paraPaneles = intercalar(
  posicionesPorAcademia(meta, alumnos, (a) => a.mensualidad === 'VIGENTE' && !a.debeCambiarClave),
);
const entrenadores = intercalar(
  Object.fromEntries(meta.academias.map((a) => [a.nombreCorto, a.entrenadores.slice(0, 3)])),
);
// Los eventos por hora pico del goteo de QR: toda la franja pico, 6 veces en la hora comprimida de 10 minutos (el tope, uno por alumno, lo limita).
const EVENTOS_POR_HORA_DEL_QR = franja.length * (60 / MINUTOS_DE_LA_HORA);
const academiasPorTamano = intercalar(
  Object.fromEntries(
    meta.academias.map((a) => [a.nombreCorto, new Array(Math.max(1, a.entrenadores.length)).fill(a.nombreCorto)]),
  ),
).map((x) => x.academia);

function escenarios() {
  const todos = {};
  TRAMOS.forEach((t, i) => {
    const comunes = (extra) => ({
      extra: {
        startTime: `${t.inicio}s`,
        tags: { escalon: t.nombre },
        env: { PARTE: String(i), PARTES: String(TRAMOS.length) },
        ...extra,
      },
      multiplicador: t.m,
      minutosDeLaHora: MINUTOS_DE_LA_HORA,
      ventana: t.ventana,
    });
    todos[`cobros_${t.nombre}`] = llegadas('renovarUno', POR_HORA.cobros, {
      ...comunes(),
      tope: parte(vencidos, i, TRAMOS.length).length,
      vusPrevistos: 20,
      vusMaximos: VUS_CON_IMAGENES_COBROS,
    });
    todos[`inscripciones_${t.nombre}`] = llegadas('inscribirUno', POR_HORA.inscripciones, {
      ...comunes(),
      // Cada usuario virtual sale de su IP y el formulario admite 10 envíos por hora por IP: a lo más 8 inscripciones por usuario virtual, y como mucho
      // `VUS_DE_INSCRIPCIONES` usuarios (cada uno guarda sus imágenes en memoria): pasado eso, el flujo termina antes y sigue a su tasa por segundo.
      tope: 8 * VUS_DE_INSCRIPCIONES,
      vusPrevistos: Math.min(
        VUS_DE_INSCRIPCIONES,
        Math.max(5, Math.ceil((POR_HORA.inscripciones * t.m * (t.ventana / (MINUTOS_DE_LA_HORA * 60))) / 8)),
      ),
      vusMaximos: VUS_DE_INSCRIPCIONES,
    });
    todos[`paneles_${t.nombre}`] = llegadas('visitaDeAlumno', POR_HORA.paneles, {
      ...comunes(),
      porVu: 8,
      vusPrevistos: 20,
      vusMaximos: 400,
    });
    todos[`entrenadores_${t.nombre}`] = llegadas('visitaDeEntrenador', POR_HORA.entrenadores, {
      ...comunes(),
      porVu: 8,
      vusPrevistos: 5,
      vusMaximos: 100,
    });
    todos[`subidas_${t.nombre}`] = llegadas('subirUna', POR_HORA.subidas, {
      ...comunes(),
      vusPrevistos: 10,
      vusMaximos: VUS_DE_SUBIDAS,
    });
    if (QR_DISPONIBLE && franja.length > 0) {
      todos[`qr_${t.nombre}`] = llegadas('escanearUno', EVENTOS_POR_HORA_DEL_QR, {
        ...comunes(),
        tope: parte(franja, i, TRAMOS.length).length,
        vusPrevistos: 10,
        vusMaximos: 100,
      });
    }
  });
  return todos;
}

const TIPOS = QR_DISPONIBLE
  ? ['qr', 'lectura', 'escritura', 'subida', 'ingreso']
  : ['lectura', 'escritura', 'subida', 'ingreso'];
const CONTADORES = [
  ...CONTADORES_DE_COBROS,
  ...CONTADORES_DE_INSCRIPCIONES,
  ...CONTADORES_DE_PANELES,
  ...CONTADORES_DE_SUBIDAS,
];
const RUTAS = [...RUTAS_DE_COBROS, ...RUTAS_DE_INSCRIPCIONES, ...RUTAS_DE_PANELES, ...RUTAS_DE_SUBIDAS];

function metasDelEscenario() {
  if (!ES_ESTRES) return umbrales(TIPOS, ESCENARIO);
  // En el estrés no hay metas globales: cada escalón tiene las suyas y la corrida se corta en el primero que no cumple.
  const u = {
    // Un cruce entre academias corta la corrida de inmediato: no es una meta de capacidad sino un fallo del aislamiento (el lanzador lo distingue).
    cruce_academia: [{ threshold: 'count<=0', abortOnFail: true }],
    respuestas_5xx: ['count>=0'],
    rechazos_429: ['count>=0'],
    checks: ['rate>=0'],
  };
  // Cada escalón con sus 30 s de calentamiento propios: `delayAbortEval` cuenta desde el inicio de la prueba, así que se le suma el inicio del escalón.
  for (const t of TRAMOS) Object.assign(u, umbralesDeEscalon(TIPOS, t.nombre, esperaDelEscalon(t.inicio)));
  // Y, solo para dejarlas en el resumen (sin meta ni corte), las latencias, los errores y los códigos de toda la corrida: el informe tiene sus tablas por tipo y por código.
  Object.assign(u, umbralesDeObservacionDelEstres(TIPOS, ESCENARIO));
  return u;
}

/**
 * Las iteraciones que k6 no pudo lanzar por falta de usuarios virtuales (`dropped_iterations`), en total y por escalón: si hay, la carga que llegó al servidor
 * fue menor que la pedida y ese escalón (o la corrida) no es representativo: es el límite del arnés, no del servidor. El informe lo dice.
 */
function umbralesDeIteracionesNoLanzadas() {
  const u = { dropped_iterations: ['count>=0'] };
  if (ES_ESTRES) for (const t of TRAMOS) u[`dropped_iterations{escalon:${t.nombre}}`] = ['count>=0'];
  return u;
}

/** Los escenarios de k6 (aparte de `options`: en `handleSummary`, `options` ya no es este objeto). */
const ESCENARIOS = escenarios();

export const options = {
  scenarios: ESCENARIOS,
  thresholds: {
    ...metasDelEscenario(),
    // Las asistencias que el goteo de QR crea, por academia: la verificación posterior las compara con la base.
    ...Object.fromEntries(academias.map((a) => [`creados{academia:${a}}`, ['count>=0']])),
    ...umbralesDeContadores(CONTADORES, academias),
    ...umbralesDeRutas(RUTAS),
    ...umbralesDeIteracionesNoLanzadas(),
  },
  summaryTrendStats: ESTADISTICAS,
  userAgent: 'k6-carga',
};

/** La secretaria de cada academia entra, abre la caja de hoy y registra el consentimiento de imagen de los alumnos de la multimedia. */
export function setup() {
  const sesiones = {};
  for (const academia of meta.academias) {
    const nombre = academia.nombreCorto;
    const secretaria = iniciarSesion(BASE, nombre, academia.secretarias[0], meta.claveDeCarga, {
      escenario: ESCENARIO,
    });
    if (!secretaria) throw new Error(`No se pudo iniciar la sesión de la secretaria de ${nombre}.`);
    if (!abrirCajaDeHoy(secretaria, nombre)) throw new Error(`No se pudo abrir la caja de ${nombre}.`);
    const candidatos = [];
    for (const posicion of vigentes[nombre]) {
      const alumno = alumnos[posicion];
      const dni = academia.entrenadorDeClase[alumno.clases[0]];
      if (dni) candidatos.push({ alumno, posicion, entrenador: dni });
      if (candidatos.length >= ALUMNOS_CON_CONSENTIMIENTO_POR_ACADEMIA) break;
    }
    const entrenadorDni = candidatos.length > 0 ? candidatos[0].entrenador : null;
    let conMultimedia = [];
    if (entrenadorDni) {
      conMultimedia = candidatos.filter((c) => c.entrenador === entrenadorDni).map((c) => c.posicion);
      registrarConsentimientos(
        secretaria,
        nombre,
        candidatos.filter((c) => c.entrenador === entrenadorDni).map((c) => c.alumno),
      );
    }
    sesiones[nombre] = { secretaria, entrenadorDni, conMultimedia };
  }
  if (vencidos.length === 0) throw new Error('No hay alumnos sin mensualidad del mes para renovar.');
  return { sesiones };
}

const parteActual = () => ({ i: Number(__ENV.PARTE || 0), n: Number(__ENV.PARTES || 1) });

export function renovarUno(datos) {
  const { i, n } = parteActual();
  const lista = parte(vencidos, i, n);
  const indice = exec.scenario.iterationInTest;
  if (indice >= lista.length) return;
  const { academia, elemento: posicion } = lista[indice];
  const alumno = alumnos[posicion];
  const comprobante = fraccion(indice, 0.6180339887) < 0.6;
  renovar({
    cookie: datos.sesiones[academia].secretaria,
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

export function inscribirUno() {
  const indice = exec.scenario.iterationInTest;
  const academia = academiasPorTamano[indice % academiasPorTamano.length];
  inscribir({
    academia,
    apellidosMaternos: porAcademia[academia].apellidosMaternos,
    hoy: meta.hoy,
    conFoto: fraccion(indice, 0.6180339887) < 0.5,
    conComprobante: fraccion(indice, 0.7548776662) < 0.6,
    imagenes,
  });
}

export function visitaDeAlumno() {
  const { i } = parteActual();
  const { academia, elemento: posicion } = paraPaneles[(i * 7919 + exec.scenario.iterationInTest) % paraPaneles.length];
  const alumno = alumnos[posicion];
  visitarPanelDelAlumno({
    academia,
    apellidosMaternos: porAcademia[academia].apellidosMaternos,
    alumno,
    clave: meta.claveDeCarga,
    conCarnet: fraccion(exec.scenario.iterationInTest, 0.6180339887) < 0.3,
  });
}

export function visitaDeEntrenador() {
  const { academia, elemento: dni } = entrenadores[exec.scenario.iterationInTest % entrenadores.length];
  visitarComoEntrenador({
    academia,
    apellidosMaternos: porAcademia[academia].apellidosMaternos,
    entrenadorDni: dni,
    clave: meta.claveDeCarga,
  });
}

export function subirUna(datos) {
  const indice = exec.scenario.iterationInTest;
  const academia = academias[indice % academias.length];
  const sesion = datos.sesiones[academia];
  const nombre = ['foto-celular', 'captura-yape', 'foto-peor-caso'][indice % 3];
  const imagen = imagenes.obtener(nombre);
  if (imagen.tipo === 'image/jpeg' && sesion.conMultimedia.length > 0 && indice % 5 === 4) {
    const alumno = alumnos[alAzar(sesion.conMultimedia)];
    const cookie = sesion.entrenadorDni
      ? sesionDelUsuarioVirtual(BASE, academia, sesion.entrenadorDni, meta.claveDeCarga, { escenario: ESCENARIO })
      : null;
    if (alumno && cookie) {
      subirMultimedia({ cookie, academia, alumno, imagen });
      return;
    }
  }
  subirFotoDelPanel({ cookie: sesion.secretaria, academia, alumno: alumnos[alAzar(vigentes[academia])], imagen });
}

export function escanearUno(datos) {
  const { i, n } = parteActual();
  const lista = parte(franja, i, n);
  const indice = exec.scenario.iterationInTest;
  if (indice >= lista.length) return;
  const { academia, elemento: posicion } = lista[indice];
  const alumno = alumnos[posicion];
  escanear({
    cookie: datos.sesiones[academia].secretaria,
    academia,
    alumno,
    apellidosMaternos: porAcademia[academia].apellidosMaternos,
  });
}

export function teardown(datos) {
  const secretarias = {};
  for (const academia of Object.keys(datos.sesiones)) secretarias[academia] = datos.sesiones[academia].secretaria;
  comprobarCajas(secretarias);
}

/**
 * Cuándo termina cada flujo con tope (los alumnos por renovar y los que se escanean se acaban): la duración real de su escenario frente a la ventana
 * que tenía. El informe de la resistencia y del estrés lo muestra.
 */
function flujosConTope() {
  const flujos = [];
  for (const t of TRAMOS) {
    for (const flujo of ['cobros', 'qr', 'inscripciones']) {
      const escenario = ESCENARIOS[`${flujo}_${t.nombre}`];
      if (!escenario) continue;
      const segundos = Number(String(escenario.duration).replace('s', ''));
      // `pedidas` es lo que pide el multiplicador del tramo y `lanzadas`, lo que el tope deja hacer (`rate` es el total de iteraciones del escenario): si el tope
      // lo limita, el flujo no se ejerce al multiplicador pedido y el informe lo dice (por ejemplo, el QR, con un solo escaneo por alumno de la franja).
      const eventosPorHora = flujo === 'qr' ? EVENTOS_POR_HORA_DEL_QR : POR_HORA[flujo];
      const pedidas = iteracionesPedidas(eventosPorHora, {
        multiplicador: t.m,
        minutosDeLaHora: MINUTOS_DE_LA_HORA,
        ventana: t.ventana,
      });
      flujos.push({
        flujo,
        escalon: t.nombre,
        segundos,
        ventana: t.ventana,
        terminaAntes: segundos < t.ventana,
        pedidas,
        lanzadas: Math.min(pedidas, escenario.rate),
      });
    }
  }
  return flujos;
}

export function handleSummary(data) {
  return mapaDeResumen(data, ESCENARIO, __ENV.CARPETA, { flujos: flujosConTope() });
}
