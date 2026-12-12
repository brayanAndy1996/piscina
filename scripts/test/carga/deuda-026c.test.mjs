// Pruebas de la deuda del arnés de la 026b que cierra la 026c (T30; spec 026, criterios 26, 27, 28, 36, 38, 42 y 49; H-4 a H-6 del plan).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generarInforme, leerPorLineas } from '../../carga/informe.mjs';
import * as perfiles from '../../carga/lib/perfiles.mjs';
import * as corte from '../../carga/lib/corte.mjs';
import {
  acumuladorDeApiLog,
  armarInforme,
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

const contador = (n) => ({ tipo: 'counter', valores: { count: n, rate: 1 }, umbrales: {} });
const resumen = (metricas) => ({ version: 1, escenario: 'x', duracionMs: 60_000, metricas });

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

describe('7: H-5 (una sola IP) es alta y no cuenta para el código de salida', () => {
  const metricas = {
    'misma_ip_respuestas{fase:1,codigo:200}': contador(10),
    'misma_ip_respuestas{fase:1,codigo:429}': contador(20),
    'misma_ip_respuestas{fase:2,codigo:200}': contador(10),
    'misma_ip_respuestas{fase:2,codigo:429}': contador(20),
    'misma_ip_respuestas{fase:3,codigo:400}': contador(10),
    'misma_ip_respuestas{fase:4,codigo:200}': contador(60),
    rechazos_429: contador(54),
  };

  it('el hallazgo tiene gravedad alta, sigue sin contar para el código y el informe lo dice', () => {
    const informe = armar({ escenario: 'misma-ip' }, metricas);
    expect(informe.hallazgos).toHaveLength(1);
    expect(informe.hallazgos[0].gravedad).toBe('alta');
    expect(informe.hallazgos[0].cuentaParaElCodigo).toBe(false);
    expect(informe.codigo).toBe(CODIGO_CUMPLE);
    expect(informe.markdown).toContain('(gravedad alta)');
    expect(informe.markdown).toContain('No cuenta para el código de salida');
  });

  it('un hallazgo que sí cuenta para el código no lleva esa línea', () => {
    const informe = armar({ escenario: 'mixto-pico' }, { respuestas_5xx: contador(3) });
    expect(informe.hallazgos[0].cuentaParaElCodigo).toBe(true);
    expect(informe.markdown).not.toContain('No cuenta para el código de salida');
  });
});

describe('1: las latencias de k6 son del cliente y se comparan con las del servidor (api.log)', () => {
  const trend = (n, p95, p99) => ({
    tipo: 'trend',
    valores: { count: n, med: 10, 'p(90)': 20, 'p(95)': p95, 'p(99)': p99, max: p99 + 5, avg: 12, min: 1 },
    umbrales: {},
  });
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
