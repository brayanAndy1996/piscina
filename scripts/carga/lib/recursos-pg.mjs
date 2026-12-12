// La memoria (PSS) y la CPU de los procesos de PostgreSQL durante una corrida (spec 026, criterio 25 y H-6 del plan). Sin herramientas externas: se leen de `/proc`, que
// solo existe en Linux, y solo si PostgreSQL corre en este mismo equipo. En Windows y en Mac (y con PostgreSQL en Docker o en otro equipo) el informe dice «no disponible».
//
// - PSS (`Pss` de `/proc/<pid>/smaps_rollup`): la memoria proporcional de cada proceso (lo compartido se reparte entre los que lo usan), que sumada da lo que PostgreSQL
//   ocupa de verdad; la RSS de cada backend contaría varias veces `shared_buffers`. Leer el `smaps_rollup` de un proceso de otro usuario necesita permiso (root o el mismo
//   usuario): sin él, la CPU se mide igual y la memoria queda «no disponible».
// - CPU (`utime` y `stime` de `/proc/<pid>/stat`, en tics del reloj, 100 por segundo en Linux): el consumo entre dos muestras de todos los procesos de PostgreSQL, en % de un
//   núcleo. Un proceso que termina entre dos muestras (un backend que se cierra) se pierde en su último intervalo: la cifra es un poco menor que la real.
//
// Los procesos son el postmaster y sus hijos (cada backend y los de segundo plano). El postmaster se encuentra desde el PID de la conexión del muestreo
// (`pg_backend_pid()`): su padre. Para no confundir el PID de un contenedor con el de un proceso de este equipo, se comprueba que el proceso se llame `postgres` y que
// haya empezado cuando PostgreSQL dice que arrancó (`pg_postmaster_start_time()`).
import fs from 'node:fs';

/** Los tics del reloj por segundo de `utime` y `stime` (`CLK_TCK`): 100 en todos los Linux habituales; leerlo con `getconf` pediría una herramienta externa. */
export const TICS_POR_SEGUNDO = 100;
/** Cuánto pueden diferir el arranque del proceso y el que dice PostgreSQL para darlos por el mismo (milisegundos). */
export const TOLERANCIA_DEL_ARRANQUE_MS = 3000;

/**
 * Lo que se lee de `/proc`: `leer(ruta)` da el texto de un archivo o `null` si no existe o no hay permiso; `listar(ruta)` los nombres de una carpeta.
 * @typedef {{ leer: (ruta: string) => string | null, listar: (ruta: string) => string[] }} LectorDeProc
 */

/** @type {LectorDeProc} */
export const LECTOR_DEL_SISTEMA = {
  leer(ruta) {
    try {
      return fs.readFileSync(ruta, 'utf8');
    } catch {
      return null;
    }
  },
  listar(ruta) {
    try {
      return fs.readdirSync(ruta);
    } catch {
      return [];
    }
  },
};

/**
 * Lee `/proc/<pid>/stat`. El nombre (`comm`) va entre paréntesis y puede llevar espacios y paréntesis: se busca el último `)`. Los campos que siguen empiezan en el 3
 * (`state`): `ppid` es el 4, `utime` el 14, `stime` el 15 y `starttime` el 22.
 * @param {string | null} texto
 * @returns {{ pid: number, comm: string, ppid: number, utime: number, stime: number, starttime: number } | null}
 */
export function analizarStat(texto) {
  if (typeof texto !== 'string') return null;
  const abre = texto.indexOf('(');
  const cierra = texto.lastIndexOf(')');
  if (abre < 0 || cierra < abre) return null;
  const pid = Number(texto.slice(0, abre).trim());
  const campos = texto
    .slice(cierra + 1)
    .trim()
    .split(/\s+/);
  // campos[0] es el campo 3 (`state`): el campo n está en campos[n - 3].
  const ppid = Number(campos[1]);
  const utime = Number(campos[11]);
  const stime = Number(campos[12]);
  const starttime = Number(campos[19]);
  if (![pid, ppid, utime, stime, starttime].every(Number.isFinite)) return null;
  return { pid, comm: texto.slice(abre + 1, cierra), ppid, utime, stime, starttime };
}

/**
 * La memoria proporcional (`Pss:`) de un `smaps_rollup`, en kB, o `null` si no se pudo leer o no trae la línea.
 * @param {string | null} texto
 */
export function leerPss(texto) {
  if (typeof texto !== 'string') return null;
  const m = /^Pss:\s+(\d+)\s+kB$/m.exec(texto);
  return m ? Number(m[1]) : null;
}

/** El instante (milisegundos desde 1970) en que arrancó un proceso: el arranque del sistema (`btime` de `/proc/stat`) más su `starttime` en tics. */
export function arranqueDelProcesoMs(starttime, btimeSegundos) {
  return btimeSegundos * 1000 + (starttime / TICS_POR_SEGUNDO) * 1000;
}

/** El `btime` de `/proc/stat` (segundos desde 1970) o `null`. */
export function leerBtime(texto) {
  if (typeof texto !== 'string') return null;
  const m = /^btime\s+(\d+)$/m.exec(texto);
  return m ? Number(m[1]) : null;
}

/** ¿El servidor de PostgreSQL está en este equipo? Solo si el cliente se conecta por una dirección de loopback. */
export function servidorLocal(host) {
  const h = String(host ?? '')
    .trim()
    .toLowerCase();
  return h === 'localhost' || h === '::1' || h === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(h);
}

/**
 * El PID del postmaster, desde el PID del backend de la conexión del muestreo, o `null` si no es un PostgreSQL de este equipo (lo que se ve en `/proc` no es lo que
 * la base dice). Comprueba el nombre del proceso del backend y del postmaster, y que el postmaster arrancó cuando PostgreSQL dice.
 * @param {{ pidDelBackend: number, inicioDelServidorMs: number, lector: LectorDeProc }} datos
 */
export function localizarElPostmaster({ pidDelBackend, inicioDelServidorMs, lector }) {
  const backend = analizarStat(lector.leer(`/proc/${pidDelBackend}/stat`));
  if (!backend || !backend.comm.startsWith('postgres')) return null;
  const postmaster = analizarStat(lector.leer(`/proc/${backend.ppid}/stat`));
  if (!postmaster || !postmaster.comm.startsWith('postgres')) return null;
  const btime = leerBtime(lector.leer('/proc/stat'));
  if (btime === null) return null;
  const arranque = arranqueDelProcesoMs(postmaster.starttime, btime);
  if (Math.abs(arranque - inicioDelServidorMs) > TOLERANCIA_DEL_ARRANQUE_MS) return null;
  return postmaster.pid;
}

/**
 * Los procesos de PostgreSQL ahora: el postmaster y todos los que cuelgan de él, con sus tics de CPU. `pss` es la suma de la memoria proporcional en kB, o `null` si
 * ningún `smaps_rollup` se pudo leer (sin permiso).
 * @param {number} postmaster
 * @param {LectorDeProc} lector
 * @returns {{ procesos: Map<number, number>, pssKb: number | null }}
 */
export function leerLosProcesos(postmaster, lector) {
  const procesos = new Map();
  let pssKb = null;
  for (const nombre of lector.listar('/proc')) {
    if (!/^\d+$/.test(nombre)) continue;
    const pid = Number(nombre);
    const stat = analizarStat(lector.leer(`/proc/${pid}/stat`));
    // El postmaster y sus hijos (los backends y los procesos de segundo plano): los demás procesos del sistema no cuentan.
    if (!stat || (pid !== postmaster && stat.ppid !== postmaster)) continue;
    procesos.set(pid, stat.utime + stat.stime);
    const pss = leerPss(lector.leer(`/proc/${pid}/smaps_rollup`));
    if (pss !== null) pssKb = (pssKb ?? 0) + pss;
  }
  return { procesos, pssKb };
}

/**
 * El medidor de los procesos de PostgreSQL. `muestrear(t)` lee `/proc` y da `{ procesos, pssKb, cpuPct }` (`cpuPct` es `null` en la primera muestra, que no tiene con qué
 * compararse, y si no pasó tiempo); lo que se llama con `t` en milisegundos.
 * @param {{ postmaster: number, lector?: LectorDeProc }} datos
 */
export function crearMedidorDeProcesos({ postmaster, lector = LECTOR_DEL_SISTEMA }) {
  /** @type {Map<number, number> | null} */
  let anterior = null;
  let tAnterior = 0;
  return {
    muestrear(t) {
      const { procesos, pssKb } = leerLosProcesos(postmaster, lector);
      let cpuPct = null;
      if (anterior !== null && t > tAnterior) {
        let tics = 0;
        for (const [pid, actuales] of procesos) {
          // Un proceso nuevo desde la muestra anterior gastó todos sus tics en este intervalo.
          tics += Math.max(0, actuales - (anterior.get(pid) ?? 0));
        }
        cpuPct = Math.round((tics / TICS_POR_SEGUNDO / ((t - tAnterior) / 1000)) * 100 * 10) / 10;
      }
      anterior = procesos;
      tAnterior = t;
      return { procesos: procesos.size, pssKb, cpuPct };
    },
  };
}

/**
 * Prepara la medición para una corrida: `{ disponible: true, medidor, pss }` o `{ disponible: false, motivo }` (siempre una frase para el informe, sin rutas ni
 * nombres del equipo).
 * @param {{ plataforma: string, host: string, pidDelBackend: number, inicioDelServidorMs: number, lector?: LectorDeProc }} datos
 */
export function prepararLaMedicion({
  plataforma,
  host,
  pidDelBackend,
  inicioDelServidorMs,
  lector = LECTOR_DEL_SISTEMA,
}) {
  if (plataforma !== 'linux') {
    return {
      disponible: false,
      motivo: 'solo se mide en Linux (en Windows y en Mac PostgreSQL suele correr en Docker o en una máquina virtual)',
    };
  }
  if (!servidorLocal(host)) return { disponible: false, motivo: 'PostgreSQL no corre en este equipo' };
  const postmaster = localizarElPostmaster({ pidDelBackend, inicioDelServidorMs, lector });
  if (postmaster === null) {
    return {
      disponible: false,
      motivo:
        'no se encontró el proceso de PostgreSQL en este equipo (corre en un contenedor o con otro sistema de procesos)',
    };
  }
  const medidor = crearMedidorDeProcesos({ postmaster, lector });
  const prueba = leerLosProcesos(postmaster, lector);
  return { disponible: true, medidor, pss: prueba.pssKb !== null };
}
