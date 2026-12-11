// El medidor del proceso de la API (spec 026, criterio 24, DT-7). El lanzador lo precarga con `node --require`: cada segundo escribe una línea
// en el archivo de `CARGA_MEDIDOR_ARCHIVO` con el CPU del proceso (usuario y sistema, en % de un núcleo), la memoria (`rss`, `heapUsed`,
// `external`, `arrayBuffers`, en bytes) y el retraso del event loop (p50, p99 y máximo, en milisegundos). No registra peticiones, cuerpos,
// direcciones ni datos de personas, y no cambia nada de la API: solo observa.
'use strict';

const fs = require('node:fs');
const { monitorEventLoopDelay } = require('node:perf_hooks');

const ruta = process.env.CARGA_MEDIDOR_ARCHIVO;
delete process.env.CARGA_MEDIDOR_ARCHIVO;

if (ruta) {
  const descriptor = fs.openSync(ruta, 'a');
  const retraso = monitorEventLoopDelay({ resolution: 10 });
  retraso.enable();
  let cpuAnterior = process.cpuUsage();
  let horaAnterior = process.hrtime.bigint();

  const redondear = (n) => Math.round(n * 100) / 100;
  // El histograma mide el retraso del temporizador de 10 ms completo: lo que pasa de esos 10 ms es el retraso del event loop.
  const RESOLUCION_MS = 10;
  const nsAMs = (ns) => Math.max(0, redondear(ns / 1e6 - RESOLUCION_MS));

  const temporizador = setInterval(() => {
    const ahora = process.hrtime.bigint();
    const transcurridoUs = Number(ahora - horaAnterior) / 1e3;
    const cpu = process.cpuUsage(cpuAnterior);
    cpuAnterior = process.cpuUsage();
    horaAnterior = ahora;
    const memoria = process.memoryUsage();
    const linea = {
      t: Date.now(),
      cpuUsuario: redondear((cpu.user / transcurridoUs) * 100),
      cpuSistema: redondear((cpu.system / transcurridoUs) * 100),
      rss: memoria.rss,
      heapUsed: memoria.heapUsed,
      external: memoria.external,
      arrayBuffers: memoria.arrayBuffers,
      retrasoP50: nsAMs(retraso.percentile(50)),
      retrasoP99: nsAMs(retraso.percentile(99)),
      retrasoMax: nsAMs(retraso.max),
    };
    retraso.reset();
    try {
      fs.writeSync(descriptor, `${JSON.stringify(linea)}\n`);
    } catch {
      // Si el archivo ya no se puede escribir, la API sigue: medir nunca debe tumbarla.
    }
  }, 1000);
  temporizador.unref();
}
