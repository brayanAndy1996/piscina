// Pruebas de la deuda del arnés de la 026b que cierra la 026c (T30; spec 026, criterios 26, 27, 28, 36, 38, 42 y 49; H-4 a H-6 del plan).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { principal as principalDelInforme, generarInforme, leerPorLineas } from '../../carga/informe.mjs';
import { textoDeLaCorridaSinQr } from '../../carga/correr.mjs';
import { iteracionesPedidas } from '../../carga/k6/lib/reparto.js';
import { avisosDeLasCorridas } from '../../carga/lib/dimensionamiento.mjs';
import { motivoDeCorridaSinQr } from '../../carga/lib/hora.mjs';
import {
  analizarStat,
  arranqueDelProcesoMs,
  crearMedidorDeProcesos,
  LECTOR_DEL_SISTEMA,
  leerBtime,
  leerPss,
  localizarElPostmaster,
  prepararLaMedicion,
  servidorLocal,
  TICS_POR_SEGUNDO,
} from '../../carga/lib/recursos-pg.mjs';
import * as perfiles from '../../carga/lib/perfiles.mjs';
import * as corte from '../../carga/lib/corte.mjs';
import {
  acumuladorDeApiLog,
  armarInforme,
  avisosDeLaCorrida,
  motivoDelQrSinVerificar,
  qrLimitadoPorElTope,
  resumirPostgres,
  clasificarRuta,
  CODIGO_CUMPLE,
  datosProhibidos,
  resumirK6,
} from '../../carga/lib/informe.mjs';

const metas = {
  tipos: { qr: { p95: 300, p99: 1000 }, lectura: { p95: 500, p99: 1500 }, ingreso: { p95: 1000, p99: 2000 } },
  errores: { tasaDeInesperadosMaxima: 0.001, respuestas5xxMaximas: 0, cruceDeAcademiasMaximo: 0, deadlocksMaximos: 0 },
  estres: { muestrasMinimasPorTipoEnEscalon: 100 },
  recursos: { retrasoDelEventLoopP99Ms: 100, rssMb: 512, rssMbConSubidas: 1024 },
};

const trend = (n, p95, p99, umbrales = {}) => ({
  tipo: 'trend',
  valores: { count: n, med: 10, 'p(90)': 20, 'p(95)': p95, 'p(99)': p99, max: p99 + 5, avg: 12, min: 1 },
  umbrales,
});
const tasa = (r) => ({ tipo: 'rate', valores: { rate: r }, umbrales: {} });
const contador = (n) => ({ tipo: 'counter', valores: { count: n, rate: 1 }, umbrales: {} });
const resumen = (metricas) => ({ version: 1, escenario: 'x', duracionMs: 60_000, metricas });

const carpetaDeScripts = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'carga');
const parametrosBase = {
  escenario: 'mixto-pico',
  semilla: 2026,
  academias: 5,
  alumnos: 600,
  mesesDeHistoria: 2,
  pool: 10,
};
const armar = (parametros, metricas, extra = {}) =>
  armarInforme({
    parametros: { ...parametrosBase, ...parametros },
    k6: resumirK6(resumen(metricas), metas),
    proceso: null,
    postgres: null,
    verificacion: null,
    metas,
    ...extra,
  });

describe('9: el número de escalones del estrés ya no se llama como la lista', () => {
  it('perfiles.mjs exporta el número con otro nombre y corte.mjs conserva la lista', () => {
    expect(perfiles.NUMERO_DE_ESCALONES_DEL_ESTRES).toBe(8);
    expect(perfiles.ESCALONES_DEL_ESTRES).toBeUndefined();
    expect(Array.isArray(corte.ESCALONES_DEL_ESTRES)).toBe(true);
    expect(perfiles.NUMERO_DE_ESCALONES_DEL_ESTRES).toBe(corte.ESCALONES_DEL_ESTRES.length);
  });
});

describe('7: H-5 (una sola IP) lo resuelve la 027 y, si algo no coincide, cuenta para el código de salida (spec 027, criterio 29)', () => {
  const directa = {
    'misma_ip_respuestas{fase:D1,codigo:200}': contador(30),
    'misma_ip_respuestas{fase:D2,codigo:401}': contador(10),
    'misma_ip_respuestas{fase:D2,codigo:429}': contador(2),
    'misma_ip_respuestas{fase:D3,codigo:400}': contador(10),
    'misma_ip_respuestas{fase:D3,codigo:429}': contador(4),
    'misma_ip_respuestas{fase:D4,codigo:200}': contador(60),
    'misma_ip_respuestas{fase:D4,codigo:429}': contador(10),
    rechazos_429: contador(16),
  };
  const detrasDelProxy = {
    'misma_ip_respuestas{fase:P1,codigo:200}': contador(30),
    'misma_ip_respuestas{fase:P2,codigo:200}': contador(30),
    'misma_ip_respuestas{fase:P3,codigo:401}': contador(10),
    'misma_ip_respuestas{fase:P3,codigo:429}': contador(2),
    'misma_ip_respuestas{fase:P4,codigo:401}': contador(12),
    'misma_ip_respuestas{fase:P5,codigo:400}': contador(11),
    'misma_ip_respuestas{fase:P5,codigo:429}': contador(4),
    rechazos_429: contador(6),
  };

  it('la corrida directa que coincide con lo esperado no tiene hallazgos y dice que H-5 lo resolvió la 027', () => {
    const informe = armar({ escenario: 'misma-ip' }, directa);
    expect(informe.hallazgos).toHaveLength(0);
    expect(informe.codigo).toBe(CODIGO_CUMPLE);
    expect(informe.markdown).toContain('resuelto por la 027');
    expect(informe.json.ipCompartidaComparada.coincide).toBe(true);
  });

  it('la corrida detrás del proxy que coincide con lo esperado tampoco tiene hallazgos', () => {
    const informe = armar({ escenario: 'misma-ip', detrasDeProxy: true }, detrasDelProxy);
    expect(informe.hallazgos).toHaveLength(0);
    expect(informe.codigo).toBe(CODIGO_CUMPLE);
    expect(informe.markdown).toContain('resuelto por la 027');
    expect(informe.markdown).toContain('Corrida detrás del proxy');
  });

  it('si una fase no coincide, el hallazgo es alto, cuenta para el código de salida y H-5 no está resuelto', () => {
    const informe = armar(
      { escenario: 'misma-ip' },
      {
        ...directa,
        'misma_ip_respuestas{fase:D1,codigo:200}': contador(10),
        'misma_ip_respuestas{fase:D1,codigo:429}': contador(20),
      },
    );
    expect(informe.hallazgos).toHaveLength(1);
    expect(informe.hallazgos[0].gravedad).toBe('alta');
    expect(informe.hallazgos[0].cuentaParaElCodigo).toBe(true);
    expect(informe.hallazgos[0].medido).toContain('D1: se obtuvo 10 × 200, 20 × 429, se esperaba 30 × 200');
    expect(informe.codigo).toBe(1);
    expect(informe.markdown).toContain('(gravedad alta)');
    expect(informe.markdown).not.toContain('No cuenta para el código de salida');
    expect(informe.markdown).toContain('H-5: no resuelto');
  });

  it('un código inesperado (por ejemplo un 5xx) en una fase es una diferencia, también detrás del proxy', () => {
    const informe = armar(
      { escenario: 'misma-ip', detrasDeProxy: true },
      { ...detrasDelProxy, 'misma_ip_respuestas{fase:P4,codigo:otro}': contador(1) },
    );
    expect(informe.hallazgos.map((h) => h.gravedad)).toContain('alta');
    expect(informe.codigo).toBe(1);
  });

  it('una corrida directa leída con las fases de otra variante no coincide', () => {
    expect(armar({ escenario: 'misma-ip' }, detrasDelProxy).codigo).toBe(1);
  });

  it('un hallazgo que sí cuenta para el código no lleva esa línea', () => {
    const informe = armar({ escenario: 'mixto-pico' }, { respuestas_5xx: contador(3) });
    expect(informe.hallazgos[0].cuentaParaElCodigo).toBe(true);
    expect(informe.markdown).not.toContain('No cuenta para el código de salida');
  });
});

describe('1: las latencias de k6 son del cliente y se comparan con las del servidor (api.log)', () => {
  const linea = (metodo, url, responseTime, time = 1000) =>
    JSON.stringify({
      level: 30,
      time,
      req: { method: metodo, url, id: 1 },
      res: { statusCode: 200 },
      responseTime,
      msg: 'request completed',
    });

  it('el rótulo ya no dice «medidas en el servidor»: dice que son de k6, desde el cliente', () => {
    const informe = armar({}, { 'http_req_duration{tipo:lectura}': trend(100, 50, 90) });
    expect(informe.markdown).toContain('## Latencias por tipo (ms, medidas por k6 desde el cliente)');
    expect(informe.markdown).not.toContain('medidas en el servidor');
    expect(informe.json.latenciasDeK6).toBe('medidas por k6, desde el cliente');
  });

  describe('clasificarRuta: la misma clasificación que el arnés', () => {
    it.each([
      ['POST', '/api/a/carga-1/sesion', 'ingreso'],
      ['POST', '/api/sesion/clave', 'ingreso'],
      ['POST', '/api/asistencias/qr', 'qr'],
      ['GET', '/api/salud', 'lectura'],
      ['GET', '/api/sesion', 'lectura'],
      ['GET', '/api/mi-academia', 'lectura'],
      ['GET', '/api/mi-panel', 'lectura'],
      ['GET', '/api/mi-panel/asistencias?mes=2026-12', 'lectura'],
      ['GET', '/api/mi-panel/cierres', 'lectura'],
      ['GET', '/api/mi-carnet', 'lectura'],
      ['GET', '/api/mi-horario', 'lectura'],
      ['GET', '/api/mis-alumnos/abc-1', 'lectura'],
      ['GET', '/api/mis-alumnos/abc-1/asistencias?mes=2026-12', 'lectura'],
      ['GET', '/api/cajas/actual', 'lectura'],
      ['POST', '/api/cajas', 'escritura'],
      ['GET', '/api/alumnos/x1/renovacion?mes=2026-12', 'lectura'],
      ['POST', '/api/alumnos/x1/renovacion/cotizacion', 'lectura'],
      ['POST', '/api/alumnos/x1/renovacion/efectivo', 'escritura'],
      ['PUT', '/api/alumnos/x1/renovacion/comprobante', 'subida'],
      ['GET', '/api/pagos/pendientes', 'lectura'],
      ['POST', '/api/pagos/p1/aprobacion', 'escritura'],
      ['POST', '/api/pagos/p1/rechazo', 'escritura'],
      ['GET', '/api/a/carga-1/inscripcion/meses', 'lectura'],
      ['GET', '/api/a/carga-1/inscripcion?mes=2026-12', 'lectura'],
      ['POST', '/api/a/carga-1/inscripcion/cotizacion', 'lectura'],
      ['POST', '/api/a/carga-1/inscripcion', 'escritura'],
      ['PUT', '/api/a/carga-1/solicitudes/foto', 'subida'],
      ['PUT', '/api/a/carga-1/solicitudes/comprobante', 'subida'],
      ['POST', '/api/alumnos/x1/consentimiento-imagen', 'escritura'],
      ['PUT', '/api/alumnos/x1/foto', 'subida'],
      ['POST', '/api/multimedia/alumnos/x1', 'subida'],
    ])('%s %s es %s', (metodo, url, tipo) => {
      expect(clasificarRuta(metodo, url)).toBe(tipo);
    });

    it('lo que el arnés no pide no se clasifica, y el método importa', () => {
      expect(clasificarRuta('GET', '/api/otra-cosa')).toBeNull();
      expect(clasificarRuta('GET', '/api/asistencias/qr')).toBeNull();
      expect(clasificarRuta('DELETE', '/api/cajas')).toBeNull();
    });

    it('en misma-ip, las rutas públicas de inscripción son del tipo ingreso, como en su script de k6', () => {
      expect(clasificarRuta('POST', '/api/a/carga-1/inscripcion', 'misma-ip')).toBe('ingreso');
      expect(clasificarRuta('GET', '/api/a/carga-1/inscripcion/meses', 'misma-ip')).toBe('ingreso');
      expect(clasificarRuta('POST', '/api/a/carga-1/inscripcion', 'mixto-pico')).toBe('escritura');
    });
  });

  describe('acumuladorDeApiLog', () => {
    it('agrupa por tipo, solo dentro de la ventana de k6, e ignora las líneas que no son de una petición', () => {
      const acumulador = acumuladorDeApiLog({ desde: 1000, hasta: 2000 }, 'mixto-pico');
      for (const ms of [10, 20, 30, 40, 50]) acumulador.agregar(linea('POST', '/api/asistencias/qr', ms, 1500));
      acumulador.agregar(linea('POST', '/api/asistencias/qr', 9999, 999)); // antes de la ventana
      acumulador.agregar(linea('POST', '/api/asistencias/qr', 9999, 2001)); // después
      acumulador.agregar(linea('GET', '/api/cosa-rara', 5, 1500));
      acumulador.agregar(JSON.stringify({ level: 30, time: 1500, msg: 'Starting Nest application...' }));
      acumulador.agregar('esto no es json "responseTime"');
      acumulador.agregar('');
      const resumen = acumulador.resumen();
      expect(resumen.sinClasificar).toBe(1);
      expect(resumen.tipos).toHaveLength(1);
      expect(resumen.tipos[0]).toMatchObject({ tipo: 'qr', peticiones: 5, p50: 30, max: 50 });
      expect(resumen.tipos[0].p95).toBeCloseTo(48, 5);
    });

    it('sin peticiones clasificadas no hay resumen, y no guarda rutas ni cabeceras', () => {
      const acumulador = acumuladorDeApiLog(undefined, 'x');
      acumulador.agregar(linea('GET', '/api/cosa-rara', 5));
      expect(acumulador.resumen()).toBeNull();
      const con = acumuladorDeApiLog(undefined, 'x');
      con.agregar(linea('GET', '/api/mi-panel?token=secreto-123', 5));
      expect(JSON.stringify(con.resumen())).not.toContain('secreto');
    });
  });

  it('el informe agrega la tabla del servidor con cuánto mayor es la latencia de k6, y el json la lleva', () => {
    const acumulador = acumuladorDeApiLog(undefined, 'mixto-pico');
    for (const ms of [40, 50, 60, 80, 100]) acumulador.agregar(linea('GET', '/api/mi-panel', ms));
    const informe = armar(
      {},
      { 'http_req_duration{tipo:lectura}': trend(100, 120, 140) },
      { servidor: acumulador.resumen() },
    );
    expect(informe.markdown).toContain('### Las mismas latencias en el servidor (registro de la API, ms)');
    // p95 del servidor: 96; el de k6, 120: 25 % más. p99 del servidor: 99,2; el de k6, 140: 41 % más.
    expect(informe.markdown).toMatch(/\| lectura \| 5 \| 60 \| 96 \| 99\.2 \| 100 \| 120 \| 140 \| 25 % \| 41 % \|/);
    expect(informe.json.latenciasDelServidor[0]).toMatchObject({ tipo: 'lectura', p95MayorEnK6Pct: 25 });
    expect(datosProhibidos(informe.markdown)).toEqual([]);
  });

  it('sin api.log no hay tabla del servidor', () => {
    const informe = armar({}, { 'http_req_duration{tipo:lectura}': trend(100, 50, 90) });
    expect(informe.markdown).not.toContain('Las mismas latencias en el servidor');
    expect(informe.json.latenciasDelServidor).toBeNull();
  });

  describe('generarInforme y leerPorLineas con un api.log real', () => {
    it('no parte los caracteres de varios bytes que caen entre dos bloques de lectura', () => {
      const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'carga-026c-'));
      try {
        // Líneas de 2 bytes por carácter hasta pasar de varios bloques de 1 MiB, con la «ñ» justo en los bordes en algún momento.
        const linea = `{"msg":"${'ñ'.repeat(333)}"}`;
        const total = 8000;
        fs.writeFileSync(path.join(carpeta, 'a.log'), `${Array.from({ length: total }, () => linea).join('\n')}\n`);
        const vistas = [];
        leerPorLineas(path.join(carpeta, 'a.log'), (l) => vistas.push(l));
        expect(vistas).toHaveLength(total);
        expect(vistas.every((l) => l === linea)).toBe(true);
      } finally {
        fs.rmSync(carpeta, { recursive: true, force: true });
      }
    });

    it('lee un archivo por bloques, con una última línea sin salto, y hace la tabla en el informe de la carpeta', () => {
      const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'carga-026c-'));
      try {
        const lineas = [linea('POST', '/api/asistencias/qr', 20, 5000), linea('POST', '/api/asistencias/qr', 40, 5001)];
        fs.writeFileSync(path.join(carpeta, 'api.log'), lineas.join('\n')); // sin salto final
        const vistas = [];
        leerPorLineas(path.join(carpeta, 'api.log'), (l) => vistas.push(l));
        expect(vistas).toHaveLength(2);

        fs.writeFileSync(
          path.join(carpeta, 'parametros.json'),
          JSON.stringify({
            ...parametrosBase,
            escenario: 'qr-pico',
            ventanaDeK6: { desde: 4000, hasta: 6000 },
            inicio: '2026-12-12T10:00:00.000Z',
          }),
        );
        fs.writeFileSync(
          path.join(carpeta, 'k6-resumen.json'),
          JSON.stringify(resumen({ 'http_req_duration{tipo:qr}': trend(2, 60, 70) })),
        );
        const { markdown } = generarInforme(carpeta);
        expect(markdown).toContain('Las mismas latencias en el servidor');
        expect(markdown).toMatch(/\| qr \| 2 \| 30 \|/);
      } finally {
        fs.rmSync(carpeta, { recursive: true, force: true });
      }
    });
  });
});

describe('2: el QR no se ejerce al multiplicador pedido cuando su tope lo limita', () => {
  it('iteracionesPedidas: la cuenta de llegadas, sin tope (301 alumnos de la franja a ×1 y a ×3)', () => {
    const eventosPorHora = 301 * 6;
    expect(iteracionesPedidas(eventosPorHora, { multiplicador: 1, minutosDeLaHora: 10 })).toBe(1806);
    expect(iteracionesPedidas(eventosPorHora, { multiplicador: 3, minutosDeLaHora: 10 })).toBe(5418);
    // En una ventana de un escalón del estrés (120 s de 600): la quinta parte.
    expect(iteracionesPedidas(eventosPorHora, { multiplicador: 3, minutosDeLaHora: 10, ventana: 120 })).toBe(1084);
    expect(iteracionesPedidas(0, { multiplicador: 1, minutosDeLaHora: 10 })).toBe(1);
  });

  it('k6 anota lo pedido y lo lanzado de cada flujo con tope, con la misma cuenta que `llegadas`', () => {
    const mixto = fs.readFileSync(path.join(carpetaDeScripts, 'k6', 'mixto.js'), 'utf8');
    expect(mixto).toMatch(/pedidas,\s*\n\s*lanzadas: Math\.min\(pedidas, escenario\.rate\)/);
    expect(mixto).toMatch(/iteracionesPedidas\(eventosPorHora/);
    const comun = fs.readFileSync(path.join(carpetaDeScripts, 'k6', 'lib', 'comun.js'), 'utf8');
    expect(comun).toMatch(/const pedido = iteracionesPedidas\(eventosPorHora/);
  });

  const flujo = (escalon, pedidas, lanzadas) => ({
    flujo: 'qr',
    escalon,
    segundos: 100,
    ventana: 600,
    terminaAntes: true,
    pedidas,
    lanzadas,
  });

  it('a ×3 con 301 alumnos: se pidieron 5 418 escaneos y se hicieron los que k6 midió', () => {
    const k6 = {
      flujos: [flujo('x3', 5418, 301)],
      tipos: [{ tipo: 'qr', peticiones: 303 }],
      escalones: [],
    };
    expect(qrLimitadoPorElTope(k6)).toEqual([
      { tramo: 'x3', multiplicador: 3, pedidas: 5418, hechas: 303, porcentaje: 5.6 },
    ]);
  });

  it('sin peticiones medidas del QR, los hechos son los lanzados; sin tope que limite, no hay aviso; sin pedidas (resumen antiguo), tampoco', () => {
    expect(qrLimitadoPorElTope({ flujos: [flujo('x3', 5418, 301)], tipos: [], escalones: [] })[0].hechas).toBe(301);
    expect(qrLimitadoPorElTope({ flujos: [flujo('x1', 300, 300)], tipos: [], escalones: [] })).toEqual([]);
    expect(qrLimitadoPorElTope({ flujos: [{ flujo: 'qr', escalon: 'x3', segundos: 5, ventana: 600 }] })).toEqual([]);
    expect(qrLimitadoPorElTope({ flujos: [{ ...flujo('x3', 5418, 301), flujo: 'cobros' }] })).toEqual([]);
  });

  it('en el estrés, los hechos son los del escalón', () => {
    const k6 = {
      flujos: [flujo('x3', 1084, 37), flujo('x5', 1806, 37)],
      tipos: [{ tipo: 'qr', peticiones: 74 }],
      escalones: [
        { multiplicador: 3, tipos: [{ tipo: 'qr', peticiones: 37 }] },
        { multiplicador: 5, tipos: [{ tipo: 'lectura', peticiones: 900 }] },
      ],
    };
    const filas = qrLimitadoPorElTope(k6);
    expect(filas.map((f) => [f.multiplicador, f.pedidas, f.hechas])).toEqual([
      [3, 1084, 37],
      [5, 1806, 37],
    ]);
  });

  it('el informe lo dice con las cifras, lo lleva en el json y avisa en la consola', () => {
    const informe = armar(
      { multiplicador: 3, qr: true },
      { 'http_req_duration{tipo:qr}': trend(303, 150, 340), 'http_req_duration{tipo:lectura}': trend(100, 50, 90) },
      {},
    );
    // `armar` usa k6.flujos del resumen: el informe lee `extra.flujos`.
    const conFlujos = armarInforme({
      parametros: { ...parametrosBase, multiplicador: 3, qr: true },
      k6: resumirK6(
        {
          ...resumen({ 'http_req_duration{tipo:qr}': trend(303, 150, 340) }),
          extra: { flujos: [flujo('x3', 5418, 301)] },
        },
        metas,
      ),
      proceso: null,
      postgres: null,
      verificacion: null,
      metas,
    });
    expect(informe.json.qrFrenteAlMultiplicador).toBeNull();
    expect(conFlujos.markdown).toContain('## El QR no se ejerció al multiplicador pedido');
    expect(conFlujos.markdown).toContain('| ×3 | 5418 | 303 | 5.6 % |');
    expect(conFlujos.json.qrFrenteAlMultiplicador).toEqual([
      { tramo: 'x3', multiplicador: 3, pedidas: 5418, hechas: 303, porcentaje: 5.6 },
    ]);
    expect(conFlujos.avisos).toEqual([expect.stringContaining('se pidieron 5418 escaneos y se hicieron 303')]);
    expect(conFlujos.avisos[0]).toContain('×3');
    expect(datosProhibidos(conFlujos.markdown)).toEqual([]);
  });
});

describe('3 y 4: muestras insuficientes y la excepción de DT-36, en el informe y en la consola', () => {
  const escalon = (multiplicador, tipo, n, p95, rota = false) => ({
    [`http_req_duration{tipo:${tipo},escalon:x${multiplicador}}`]: {
      ...trend(n, p95, p95 + 100),
      umbrales: rota ? { 'p(95)<=500': false } : {},
    },
    [`http_req_failed{tipo:${tipo},escalon:x${multiplicador}}`]: tasa(0),
  });
  const estres = (metricas) => armar({ escenario: 'estres', minutos: 2, qr: false }, { ...metricas });

  it('k6 corta por un tipo con 65 muestras: el escalón rompe y el informe dice que es la excepción de DT-36', () => {
    const informe = estres({ ...escalon(1, 'lectura', 400, 100), ...escalon(20, 'lectura', 65, 900, true) });
    const k6 = informe.json.capacidad;
    expect(k6.ultimoEscalonQueCumple).toBe(1);
    expect(k6.primeroQueRompe).toBe(20);
    expect(k6.escalones[1].cortadoConPocasMuestras).toEqual([{ tipo: 'lectura', peticiones: 65 }]);
    expect(informe.markdown).toContain('Excepción de DT-36 en el escalón ×20');
    expect(informe.markdown).toContain('lectura con solo 65 peticiones');
    expect(informe.markdown).toMatch(/\| ×20 \| lectura \| 65 \|.*k6 cortó con pocas muestras: excepción de DT-36/);
    expect(informe.avisos).toEqual([expect.stringContaining('excepción de DT-36')]);
  });

  it('sin el corte de k6, el mismo tipo con 65 muestras no rompe: muestras insuficientes, sin excepción', () => {
    const informe = estres({ ...escalon(1, 'lectura', 400, 100), ...escalon(20, 'lectura', 65, 900, false) });
    expect(informe.json.capacidad.escalones[1].cortadoConPocasMuestras).toEqual([]);
    expect(informe.markdown).not.toContain('Excepción de DT-36');
    expect(informe.markdown).toContain('muestras insuficientes');
    expect(informe.avisos).toEqual([expect.stringContaining('menos de 100 peticiones de lectura 65')]);
  });

  it('con 100 o más peticiones y el corte de k6 no es una excepción', () => {
    const informe = estres({ ...escalon(1, 'lectura', 400, 100), ...escalon(20, 'lectura', 150, 900, true) });
    expect(informe.json.capacidad.escalones[1].cortadoConPocasMuestras).toEqual([]);
    expect(informe.avisos).toEqual([]);
  });

  it('avisosDeLaCorrida junta lo que hay: muestras insuficientes, excepción y QR, sin rutas ni datos', () => {
    const avisos = avisosDeLaCorrida({
      muestrasMinimasPorTipoEnEscalon: 100,
      escalones: [
        {
          multiplicador: 10,
          sinMuestras: ['qr'],
          cortadoConPocasMuestras: [],
          tipos: [{ tipo: 'qr', peticiones: 23, muestrasInsuficientes: true }],
        },
        {
          multiplicador: 20,
          sinMuestras: [],
          cortadoConPocasMuestras: [{ tipo: 'escritura', peticiones: 40 }],
          tipos: [{ tipo: 'escritura', peticiones: 40, muestrasInsuficientes: false }],
        },
      ],
      flujos: [],
    });
    expect(avisos).toHaveLength(2);
    expect(avisos[0]).toContain('Escalón ×10');
    expect(avisos[1]).toContain('Escalón ×20');
    expect(avisosDeLaCorrida({ escalones: [], flujos: [], tipos: [] })).toEqual([]);
  });

  it('generarInforme devuelve los avisos, carga:informe los imprime y el lanzador también', async () => {
    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'carga-026c-'));
    try {
      fs.writeFileSync(
        path.join(carpeta, 'parametros.json'),
        JSON.stringify({
          ...parametrosBase,
          escenario: 'estres',
          minutos: 2,
          qr: false,
          inicio: '2026-12-12T10:00:00.000Z',
        }),
      );
      fs.writeFileSync(
        path.join(carpeta, 'k6-resumen.json'),
        JSON.stringify(
          resumen({
            ...escalon(1, 'lectura', 400, 100),
            ...escalon(3, 'qr', 23, 100),
            ...escalon(3, 'lectura', 400, 100),
          }),
        ),
      );
      expect(generarInforme(carpeta).avisos).toEqual([expect.stringContaining('menos de 100 peticiones de qr 23')]);
      const registro = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      try {
        const codigo = await principalDelInforme([carpeta], { NODE_ENV: 'test' });
        expect(codigo).toBeDefined();
        const lineas = registro.mock.calls.map((c) => String(c[0]));
        expect(lineas.some((l) => l.startsWith('Aviso: Escalón ×3: menos de 100 peticiones de qr 23'))).toBe(true);
      } finally {
        registro.mockRestore();
      }
    } finally {
      fs.rmSync(carpeta, { recursive: true, force: true });
    }
    const correr = fs.readFileSync(path.join(carpetaDeScripts, 'correr.mjs'), 'utf8');
    expect(correr).toMatch(/for \(const aviso of avisos \?\? \[\]\) registrar\(`Aviso: \$\{aviso\}`\)/);
  });
});

describe('8: el QR no verificado dice cuál de los tres motivos fue', () => {
  // Miércoles 9/12/2026: 16:30 de Lima son las 21:30 UTC.
  const franja = { diaSemana: 3, hora: 16, fecha: '2026-12-09' };
  const a = (horaUtc) => new Date(`2026-12-09T${horaUtc}:00Z`);

  it('con clase, tiempo y el QR sin gastar, lleva QR (no hay motivo)', () => {
    expect(motivoDeCorridaSinQr(a('21:30'), franja, { gastado: false, duracionDeLaCorrida: 10 })).toBeNull();
  });

  it('sin clase en curso: de noche, otro día, otra hora que la franja sembrada o sin franja', () => {
    const datos = { gastado: false, duracionDeLaCorrida: 10 };
    expect(motivoDeCorridaSinQr(a('23:30'), franja, datos)).toEqual({ motivo: 'sin-clase-en-curso' });
    expect(motivoDeCorridaSinQr(a('15:00'), franja, datos)).toEqual({ motivo: 'sin-clase-en-curso' });
    expect(motivoDeCorridaSinQr(a('21:30'), null, datos)).toEqual({ motivo: 'sin-clase-en-curso' });
    expect(motivoDeCorridaSinQr(new Date('2026-12-13T21:30:00Z'), franja, datos)).toEqual({
      motivo: 'sin-clase-en-curso',
    });
    expect(motivoDeCorridaSinQr(new Date('2026-12-10T21:30:00Z'), franja, datos)).toEqual({
      motivo: 'sin-clase-en-curso',
    });
  });

  it('clase sin tiempo suficiente (DT-45): lo que queda, lo que necesita y el margen', () => {
    // 16:50 de Lima: quedan 10 minutos; el mínimo de la franja es 15.
    expect(motivoDeCorridaSinQr(a('21:50'), franja, { gastado: false, duracionDeLaCorrida: 10 })).toEqual({
      motivo: 'clase-sin-tiempo',
      minutosDeLaFranja: 10,
      minutosNecesarios: 15,
    });
    // La resistencia (30 minutos) a las 16:30 de Lima: quedan 30 y se necesitan 32.
    expect(motivoDeCorridaSinQr(a('21:30'), franja, { gastado: false, duracionDeLaCorrida: 30 })).toEqual({
      motivo: 'clase-sin-tiempo',
      minutosDeLaFranja: 30,
      minutosNecesarios: 32,
    });
  });

  it('QR de hoy ya gastado: solo si hay clase en curso; sin clase manda «sin clase en curso»', () => {
    expect(motivoDeCorridaSinQr(a('21:30'), franja, { gastado: true, duracionDeLaCorrida: 10 })).toEqual({
      motivo: 'qr-de-hoy-gastado',
    });
    expect(motivoDeCorridaSinQr(a('23:30'), franja, { gastado: true, duracionDeLaCorrida: 10 })).toEqual({
      motivo: 'sin-clase-en-curso',
    });
  });

  it('el lanzador dice cada caso con otro texto', () => {
    const textos = [
      textoDeLaCorridaSinQr({ motivo: 'sin-clase-en-curso' }),
      textoDeLaCorridaSinQr({ motivo: 'clase-sin-tiempo', minutosDeLaFranja: 10, minutosNecesarios: 15 }),
      textoDeLaCorridaSinQr({ motivo: 'qr-de-hoy-gastado' }),
    ];
    expect(new Set(textos).size).toBe(3);
    expect(textos[0]).toContain('No hay una clase en curso');
    expect(textos[1]).toContain('le quedan 10 minutos y la corrida necesita 15');
    expect(textos[2]).toContain('ya gastó el QR de hoy');
    for (const t of textos) expect(t).toContain('sin el goteo de QR');
  });

  it.each([
    ['sin-clase-en-curso', 'no había una clase en curso'],
    ['clase-sin-tiempo', 'había una clase en curso, pero sin tiempo suficiente'],
    ['qr-de-hoy-gastado', 'la siembra ya había gastado el QR de hoy'],
  ])('el informe de una corrida sin QR por «%s» lo explica', (motivoSinQr, frase) => {
    const parametros = {
      escenario: 'mixto-pico',
      qr: false,
      minutos: 10,
      motivoSinQr,
      minutosDeLaFranja: 10,
      minutosNecesariosDelQr: 15,
    };
    const informe = armar(parametros, {});
    expect(informe.markdown).toContain(frase);
    expect(informe.markdown).toContain('Meta del QR: no verificada en esta corrida (sin QR).');
    expect(informe.json.motivoDelQr).toContain(frase);
    expect(informe.json.motivoSinQr).toBe(motivoSinQr);
    // Los tres textos son distintos entre sí: no queda el genérico «no había una clase en curso con tiempo».
    expect(informe.markdown).not.toContain('no había una clase en curso con tiempo');
  });

  it('la clase sin tiempo dice los minutos que quedaban y los que hacían falta', () => {
    expect(
      motivoDelQrSinVerificar({ motivoSinQr: 'clase-sin-tiempo', minutosDeLaFranja: 10, minutosNecesariosDelQr: 15 }),
    ).toContain('quedaban 10 minutos y la corrida necesitaba 15');
  });

  it('una corrida antigua, sin el motivo anotado, lo dice en vez de inventarlo', () => {
    expect(motivoDelQrSinVerificar({})).toContain('el motivo no quedó anotado');
  });

  it('carga:dimensionar repite el motivo de cada corrida sin QR', () => {
    const informes = {
      subidas: { metaDelQr: 'no verificada', motivoDelQr: 'la siembra ya había gastado el QR de hoy' },
      'mixto-x3': { metaDelQr: 'no verificada' },
    };
    const [aviso] = avisosDeLasCorridas(informes);
    expect(aviso).toContain('subidas: la siembra ya había gastado el QR de hoy');
    const sinMotivo = avisosDeLasCorridas({ subidas: { metaDelQr: 'no verificada' } })[0];
    expect(sinMotivo).toContain('que el QR de hoy ya estuviera gastado');
    expect(sinMotivo).not.toContain('no había una clase en curso con tiempo');
  });
});

describe('5: memoria (PSS) y CPU de PostgreSQL, solo donde se pueden leer de /proc', () => {
  // `/proc/<pid>/stat`: pid (comm) estado ppid pgrp session tty tpgid flags minflt cminflt majflt cmajflt utime stime cutime cstime prioridad nice hilos itrealvalue starttime ...
  const stat = (pid, comm, ppid, utime, stime, starttime) =>
    `${pid} (${comm}) S ${ppid} 1 1 0 -1 4194560 100 0 0 0 ${utime} ${stime} 0 0 20 0 1 0 ${starttime} 1000000 500 18446744073709551615`;
  const smaps = (kb) =>
    `00400000-7fff00000000 ---p 00000000 00:00 0 [rollup]\nRss: ${kb * 2} kB\nPss: ${kb} kB\nPss_Anon: 10 kB\n`;

  /** Un /proc inventado: `archivos` por ruta; `listar` da los números de las carpetas de procesos. */
  const lectorDe = (archivos) => ({
    leer: (ruta) => archivos[ruta] ?? null,
    listar: () => [...new Set(Object.keys(archivos).map((r) => r.split('/')[2]))],
  });
  // El sistema arrancó en el segundo 1000; el postmaster (100) en el tic 500000 (5 000 s después).
  const BTIME = 1_000_000;
  const ARRANQUE = BTIME * 1000 + 5_000_000;
  const procfs = (extra = {}) => ({
    '/proc/stat': `cpu  1 2 3\nbtime ${BTIME}\n`,
    '/proc/100/stat': stat(100, 'postgres', 1, 50, 10, 500_000),
    '/proc/101/stat': stat(101, 'postgres', 100, 200, 100, 500_100),
    '/proc/102/stat': stat(102, 'postgres', 100, 100, 0, 500_200),
    '/proc/555/stat': stat(555, 'node', 1, 9999, 9999, 400_000),
    '/proc/100/smaps_rollup': smaps(30_000),
    '/proc/101/smaps_rollup': smaps(8000),
    '/proc/102/smaps_rollup': smaps(2000),
    '/proc/555/smaps_rollup': smaps(900_000),
    ...extra,
  });

  describe('lecturas puras de /proc', () => {
    it('analizarStat lee el nombre con espacios y paréntesis y los campos que importan', () => {
      expect(analizarStat(stat(7, 'postgres', 1, 12, 3, 99))).toEqual({
        pid: 7,
        comm: 'postgres',
        ppid: 1,
        utime: 12,
        stime: 3,
        starttime: 99,
      });
      expect(analizarStat(stat(8, 'raro (x) y', 4, 1, 2, 3))).toMatchObject({
        pid: 8,
        comm: 'raro (x) y',
        ppid: 4,
        utime: 1,
      });
      expect(analizarStat(null)).toBeNull();
      expect(analizarStat('basura')).toBeNull();
    });

    it('leerPss y leerBtime', () => {
      expect(leerPss(smaps(1234))).toBe(1234);
      expect(leerPss(null)).toBeNull();
      expect(leerPss('Rss: 5 kB\n')).toBeNull();
      expect(leerBtime('cpu 1\nbtime 1797094027\nprocesses 4')).toBe(1_797_094_027);
      expect(leerBtime('cpu 1')).toBeNull();
      expect(arranqueDelProcesoMs(500, 1000)).toBe(1000 * 1000 + 5000);
    });

    it('con el /proc real de Linux, analizarStat entiende el proceso actual', () => {
      if (process.platform !== 'linux') return;
      const propio = analizarStat(LECTOR_DEL_SISTEMA.leer('/proc/self/stat'));
      expect(propio?.pid).toBe(process.pid);
      expect(propio?.ppid).toBe(process.ppid);
      expect(typeof leerBtime(LECTOR_DEL_SISTEMA.leer('/proc/stat'))).toBe('number');
    });

    it('solo el loopback es un servidor de este equipo', () => {
      for (const h of ['127.0.0.1', 'localhost', '::1', '127.0.1.1', 'LOCALHOST']) expect(servidorLocal(h)).toBe(true);
      for (const h of ['db.ejemplo.test', '10.0.0.5', '192.168.1.2', '', undefined])
        expect(servidorLocal(h)).toBe(false);
    });
  });

  describe('localizar el postmaster', () => {
    it('lo halla desde el backend de la conexión del muestreo si el arranque coincide con el de PostgreSQL', () => {
      const lector = lectorDe(procfs());
      expect(localizarElPostmaster({ pidDelBackend: 101, inicioDelServidorMs: ARRANQUE + 800, lector })).toBe(100);
    });

    it('no confunde el PID de un contenedor: otro arranque, otro nombre o un proceso que no existe dan null', () => {
      const lector = lectorDe(procfs());
      expect(localizarElPostmaster({ pidDelBackend: 101, inicioDelServidorMs: ARRANQUE + 60_000, lector })).toBeNull();
      expect(localizarElPostmaster({ pidDelBackend: 555, inicioDelServidorMs: ARRANQUE, lector })).toBeNull();
      expect(localizarElPostmaster({ pidDelBackend: 999, inicioDelServidorMs: ARRANQUE, lector })).toBeNull();
      const sinBtime = lectorDe({ ...procfs(), '/proc/stat': 'cpu 1\n' });
      expect(localizarElPostmaster({ pidDelBackend: 101, inicioDelServidorMs: ARRANQUE, lector: sinBtime })).toBeNull();
    });
  });

  describe('el medidor', () => {
    it('suma el PSS del postmaster y de sus hijos, y no cuenta los demás procesos', () => {
      const m = crearMedidorDeProcesos({ postmaster: 100, lector: lectorDe(procfs()) });
      expect(m.muestrear(1000)).toEqual({ procesos: 3, pssKb: 40_000, cpuPct: null });
    });

    it('la CPU es el consumo entre dos muestras de todos los procesos, en % de un núcleo', () => {
      let archivos = procfs();
      const m = crearMedidorDeProcesos({
        postmaster: 100,
        lector: { leer: (r) => archivos[r] ?? null, listar: () => ['100', '101', '102', '103', '555'] },
      });
      m.muestrear(0);
      // 2 s después: +100 tics en el proceso 101 y +50 en el 102 (1,5 s de CPU), y nace el 103 con 20 tics (0,2 s): 1,7 s en 2 s = 85 %.
      archivos = procfs({
        '/proc/101/stat': stat(101, 'postgres', 100, 250, 150, 500_100),
        '/proc/102/stat': stat(102, 'postgres', 100, 150, 0, 500_200),
        '/proc/103/stat': stat(103, 'postgres', 100, 15, 5, 509_000),
      });
      expect(TICS_POR_SEGUNDO).toBe(100);
      expect(m.muestrear(2000)).toMatchObject({ procesos: 4, cpuPct: 85 });
    });

    it('sin permiso para el smaps_rollup, la memoria es null y la CPU se mide igual', () => {
      const archivos = procfs();
      for (const pid of [100, 101, 102]) delete archivos[`/proc/${pid}/smaps_rollup`];
      const m = crearMedidorDeProcesos({ postmaster: 100, lector: lectorDe(archivos) });
      expect(m.muestrear(0)).toMatchObject({ procesos: 3, pssKb: null });
      expect(m.muestrear(2000).cpuPct).toBe(0);
    });
  });

  describe('prepararLaMedicion: no rompe en Windows ni en Mac', () => {
    const datos = { host: '127.0.0.1', pidDelBackend: 101, inicioDelServidorMs: ARRANQUE, lector: lectorDe(procfs()) };

    it.each(['win32', 'darwin', 'freebsd'])('en %s dice que no está disponible y no toca /proc', (plataforma) => {
      const leer = vi.fn(() => null);
      const r = prepararLaMedicion({ ...datos, plataforma, lector: { leer, listar: () => [] } });
      expect(r.disponible).toBe(false);
      expect(r.motivo).toContain('solo se mide en Linux');
      expect(leer).not.toHaveBeenCalled();
    });

    it('en Linux con PostgreSQL en otra máquina o en un contenedor, tampoco', () => {
      expect(prepararLaMedicion({ ...datos, plataforma: 'linux', host: 'db.ejemplo.test' })).toMatchObject({
        disponible: false,
        motivo: 'PostgreSQL no corre en este equipo',
      });
      const r = prepararLaMedicion({ ...datos, plataforma: 'linux', inicioDelServidorMs: ARRANQUE + 99_999 });
      expect(r.disponible).toBe(false);
      expect(r.motivo).toContain('no se encontró el proceso de PostgreSQL');
    });

    it('en Linux con PostgreSQL local sí, e indica si la memoria se puede leer', () => {
      const r = prepararLaMedicion({ ...datos, plataforma: 'linux' });
      expect(r).toMatchObject({ disponible: true, pss: true });
      expect(r.medidor.muestrear(0).pssKb).toBe(40_000);
      const archivos = procfs();
      delete archivos['/proc/100/smaps_rollup'];
      delete archivos['/proc/101/smaps_rollup'];
      delete archivos['/proc/102/smaps_rollup'];
      expect(prepararLaMedicion({ ...datos, plataforma: 'linux', lector: lectorDe(archivos) })).toMatchObject({
        disponible: true,
        pss: false,
      });
    });

    it('ningún motivo lleva rutas, direcciones ni el nombre del equipo', () => {
      const motivos = [
        prepararLaMedicion({ ...datos, plataforma: 'win32' }).motivo,
        prepararLaMedicion({ ...datos, plataforma: 'linux', host: 'db.ejemplo.test' }).motivo,
        prepararLaMedicion({ ...datos, plataforma: 'linux', inicioDelServidorMs: 1 }).motivo,
      ];
      for (const m of motivos) expect(datosProhibidos(m)).toEqual([]);
    });
  });

  describe('el informe', () => {
    const muestra = (t, total = 5) => ({
      tipo: 'muestra',
      t,
      conexiones: {},
      total,
      bloqueosEnEspera: 0,
      deadlocks: 0,
      xactCommit: t,
      xactRollback: 0,
    });
    const lineas = (extra) => [
      { tipo: 'tamano', momento: 'inicio', bytes: 1048576 },
      muestra(1000),
      muestra(3000),
      ...extra,
    ];

    it('resume la PSS máxima y la CPU media y máxima, con la capacidad que anotó el muestreo', () => {
      const r = resumirPostgres(
        lineas([
          { tipo: 'capacidades', veEstados: true, recursosDelSistema: { disponible: true, pss: true } },
          { tipo: 'recursos', t: 1000, procesos: 5, pssKb: 400_000, cpuPct: null },
          { tipo: 'recursos', t: 3000, procesos: 7, pssKb: 409_600, cpuPct: 80 },
          { tipo: 'recursos', t: 5000, procesos: 6, pssKb: 405_000, cpuPct: 120.5 },
        ]),
      ).recursos;
      expect(r).toMatchObject({
        disponible: true,
        pssDisponible: true,
        procesosMaximos: 7,
        pssMaximoMb: 400,
        cpuMediaPct: 100.3,
        cpuMaximaPct: 120.5,
      });
    });

    it('en Windows o Mac (sin lecturas) lo dice, con el motivo; una corrida antigua dice que no se midió', () => {
      const win = resumirPostgres(
        lineas([
          {
            tipo: 'capacidades',
            veEstados: true,
            recursosDelSistema: {
              disponible: false,
              pss: false,
              motivo: 'solo se mide en Linux (en Windows y en Mac PostgreSQL suele correr en Docker)',
            },
          },
        ]),
      ).recursos;
      expect(win).toMatchObject({ disponible: false, pssDisponible: false, cpuMediaPct: null });
      expect(win.motivo).toContain('solo se mide en Linux');
      const vieja = resumirPostgres(lineas([{ tipo: 'capacidades', veEstados: true }])).recursos;
      expect(vieja.motivo).toContain('versión anterior del arnés');
    });

    it('con la CPU medida pero sin permiso para la memoria, da la CPU y dice por qué falta la memoria', () => {
      const r = resumirPostgres(
        lineas([
          {
            tipo: 'capacidades',
            veEstados: true,
            recursosDelSistema: {
              disponible: true,
              pss: false,
              motivoDeLaPss: 'sin permiso para leer la memoria de los procesos de PostgreSQL (corren con otro usuario)',
            },
          },
          { tipo: 'recursos', t: 3000, procesos: 7, pssKb: null, cpuPct: 50 },
        ]),
      ).recursos;
      expect(r).toMatchObject({ disponible: true, pssDisponible: false, cpuMediaPct: 50 });
      expect(r.motivoDeLaPss).toContain('sin permiso');
    });

    it('el informe muestra las dos filas, con la cifra o con «no disponible: motivo», sin datos prohibidos', () => {
      const conDatos = armar(
        {},
        {},
        {
          postgres: resumirPostgres(
            lineas([
              { tipo: 'capacidades', veEstados: true, recursosDelSistema: { disponible: true, pss: true } },
              { tipo: 'recursos', t: 3000, procesos: 7, pssKb: 409_600, cpuPct: 80 },
            ]),
          ),
        },
      );
      expect(conDatos.markdown).toContain('| Memoria de PostgreSQL, PSS máxima (MB) | 400 |');
      expect(conDatos.markdown).toContain('| CPU de PostgreSQL, media y máxima (% de un núcleo) | 80 y 80 |');
      expect(datosProhibidos(conDatos.markdown)).toEqual([]);
      const sin = armar(
        {},
        {},
        {
          postgres: resumirPostgres(
            lineas([
              {
                tipo: 'capacidades',
                veEstados: true,
                recursosDelSistema: { disponible: false, pss: false, motivo: 'solo se mide en Linux' },
              },
            ]),
          ),
        },
      );
      expect(sin.markdown).toContain(
        '| Memoria de PostgreSQL, PSS máxima (MB) | no disponible: solo se mide en Linux |',
      );
      expect(sin.markdown).toContain(
        '| CPU de PostgreSQL, media y máxima (% de un núcleo) | no disponible: solo se mide en Linux |',
      );
      expect(sin.json.postgres.recursos.disponible).toBe(false);
    });
  });
});
