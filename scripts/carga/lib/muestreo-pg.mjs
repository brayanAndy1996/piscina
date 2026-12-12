// El muestreo de PostgreSQL durante una corrida (spec 026, criterio 25, DT-8): cada 2 segundos, con el dueño de la base de carga, las
// conexiones por usuario y estado, los bloqueos en espera, los `deadlocks`, `xact_commit` y `xact_rollback`; al inicio y al final, el tamaño
// de la base; y, si `pg_stat_statements` está disponible, las 10 consultas con más tiempo total (sin parámetros). Escribe un JSON por línea. Además, solo en Linux y con
// PostgreSQL en este equipo, la memoria (PSS) y la CPU de sus procesos (`recursos-pg.mjs`); en los demás casos el informe dice «no disponible» y por qué.
import fs from 'node:fs';
import pg from 'pg';
import { prepararLaMedicion } from './recursos-pg.mjs';

const INTERVALO_POR_DEFECTO_MS = 2000;

/**
 * Reinicia las estadísticas de `pg_stat_statements` solo de la base de carga (`userid` 0 = todos los usuarios, `queryid` 0 = todas las
 * consultas): sin argumentos borraría las del clúster entero, también las de las bases de desarrollo y de pruebas.
 */
export const SQL_DE_REINICIO_DE_ESTADISTICAS =
  'SELECT pg_stat_statements_reset(0, (SELECT oid FROM pg_catalog.pg_database WHERE datname = pg_catalog.current_database()), 0)';

/** Los estados que el informe distingue; cualquier otro se suma a `otro`. */
const ESTADOS = ['active', 'idle', 'idle in transaction'];
const ESTADO_DESCONOCIDO = 'desconocido';

export function clasificarEstado(estado) {
  if (estado === null || estado === undefined) return ESTADO_DESCONOCIDO;
  return ESTADOS.includes(estado) ? estado : 'otro';
}

/**
 * Convierte las filas de `pg_stat_activity` agrupadas en `{ usuario: { estado: cantidad } }` y el total. Pura, para las pruebas.
 * @param {Array<{ usuario: string | null, estado: string | null, n: number }>} filas
 */
export function resumirConexiones(filas) {
  const porUsuario = {};
  let total = 0;
  for (const fila of filas) {
    const usuario = fila.usuario ?? 'sistema';
    const estado = clasificarEstado(fila.estado);
    porUsuario[usuario] ??= {};
    porUsuario[usuario][estado] = (porUsuario[usuario][estado] ?? 0) + Number(fila.n);
    total += Number(fila.n);
  }
  return { porUsuario, total };
}

/**
 * Empieza el muestreo. Devuelve `{ detener }`: `detener()` toma la última muestra, escribe el tamaño final y las consultas más pesadas, y
 * cierra la conexión. Nunca lanza: un fallo del muestreo se anota en el archivo y no tumba la corrida.
 * @param {{ carga: { host: string, puerto: number, usuario: string, clave: string, base: string }, archivo: string, intervaloMs?: number }} opciones
 */
export async function iniciarMuestreo({ carga, archivo, intervaloMs = INTERVALO_POR_DEFECTO_MS }) {
  const salida = fs.openSync(archivo, 'a');
  const escribir = (objeto) => {
    try {
      fs.writeSync(salida, `${JSON.stringify(objeto)}\n`);
    } catch {
      // El archivo de la corrida ya no se puede escribir: no hay nada más que hacer aquí.
    }
  };
  const cliente = new pg.Client({
    host: carga.host,
    port: carga.puerto,
    user: carga.usuario,
    password: carga.clave,
    database: carga.base,
    connectionTimeoutMillis: 5000,
    application_name: 'carga-muestreo',
  });
  cliente.on('error', () => undefined);
  await cliente.connect();
  await cliente.query('SET search_path = pg_catalog, public, pg_temp');

  let estadisticasDisponibles = false;
  try {
    const r = await cliente.query(`SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'pg_stat_statements'`);
    estadisticasDisponibles = r.rowCount === 1;
    // Sin la extensión, o sin permiso para reiniciarla, el muestreo sigue sin las consultas más pesadas (el informe lo dice).
    if (estadisticasDisponibles) await cliente.query(SQL_DE_REINICIO_DE_ESTADISTICAS);
  } catch {
    estadisticasDisponibles = false;
  }

  // La memoria y la CPU de los procesos de PostgreSQL, si se pueden leer de `/proc` (solo Linux y con el servidor en este equipo).
  let recursos;
  try {
    const r = await cliente.query(
      `SELECT pg_catalog.pg_backend_pid() AS pid, (extract(epoch FROM pg_catalog.pg_postmaster_start_time()) * 1000)::bigint AS inicio`,
    );
    recursos = prepararLaMedicion({
      plataforma: process.platform,
      host: carga.host,
      pidDelBackend: Number(r.rows[0].pid),
      inicioDelServidorMs: Number(r.rows[0].inicio),
    });
  } catch {
    recursos = { disponible: false, motivo: 'no se pudo leer el arranque del servidor' };
  }
  const recursosDelSistema = recursos.disponible
    ? {
        disponible: true,
        pss: recursos.pss,
        motivoDeLaPss: recursos.pss
          ? null
          : 'sin permiso para leer la memoria de los procesos de PostgreSQL (corren con otro usuario)',
      }
    : { disponible: false, pss: false, motivo: recursos.motivo };

  // Sin `pg_read_all_stats` el dueño no ve el estado de las conexiones de otros roles (la API usa `aquagestion_app`): el informe lo dice.
  try {
    const r = await cliente.query(`SELECT pg_catalog.pg_has_role(current_user, 'pg_read_all_stats', 'member') AS ve`);
    escribir({
      tipo: 'capacidades',
      veEstados: r.rows[0].ve === true,
      estadisticasDeConsultas: estadisticasDisponibles,
      recursosDelSistema,
    });
  } catch {
    escribir({
      tipo: 'capacidades',
      veEstados: false,
      estadisticasDeConsultas: estadisticasDisponibles,
      recursosDelSistema,
    });
  }

  const tamano = async (momento) => {
    const r = await cliente.query('SELECT pg_catalog.pg_database_size(pg_catalog.current_database())::bigint AS bytes');
    escribir({ tipo: 'tamano', momento, t: Date.now(), bytes: Number(r.rows[0].bytes) });
  };

  const muestrear = async () => {
    try {
      const conexiones = await cliente.query(
        `SELECT usename::text AS usuario, state::text AS estado, count(*)::int AS n
           FROM pg_catalog.pg_stat_activity
          WHERE datname = pg_catalog.current_database() AND pid <> pg_catalog.pg_backend_pid()
          GROUP BY 1, 2`,
      );
      const bloqueos = await cliente.query(
        `SELECT count(*)::int AS n FROM pg_catalog.pg_locks
          WHERE NOT granted AND database = (SELECT oid FROM pg_catalog.pg_database WHERE datname = pg_catalog.current_database())`,
      );
      const base = await cliente.query(
        `SELECT deadlocks::bigint AS deadlocks, xact_commit::bigint AS commits, xact_rollback::bigint AS rollbacks
           FROM pg_catalog.pg_stat_database WHERE datname = pg_catalog.current_database()`,
      );
      const { porUsuario, total } = resumirConexiones(conexiones.rows);
      escribir({
        tipo: 'muestra',
        t: Date.now(),
        conexiones: porUsuario,
        total,
        bloqueosEnEspera: bloqueos.rows[0].n,
        deadlocks: Number(base.rows[0]?.deadlocks ?? 0),
        xactCommit: Number(base.rows[0]?.commits ?? 0),
        xactRollback: Number(base.rows[0]?.rollbacks ?? 0),
      });
      if (recursos.disponible) {
        const t = Date.now();
        const { procesos, pssKb, cpuPct } = recursos.medidor.muestrear(t);
        escribir({ tipo: 'recursos', t, procesos, pssKb, cpuPct });
      }
    } catch (error) {
      escribir({
        tipo: 'error',
        t: Date.now(),
        mensaje: error instanceof Error ? error.message.slice(0, 200) : 'error',
      });
    }
  };

  await tamano('inicio');
  await muestrear();
  let enCurso = Promise.resolve();
  const temporizador = setInterval(() => {
    enCurso = enCurso.then(muestrear);
  }, intervaloMs);

  return {
    async detener() {
      clearInterval(temporizador);
      try {
        await enCurso;
        await muestrear();
        await tamano('fin');
        if (estadisticasDisponibles) {
          const r = await cliente.query(
            `SELECT query::text AS consulta, calls::bigint AS llamadas, total_exec_time::float8 AS total_ms
               FROM pg_stat_statements WHERE dbid = (SELECT oid FROM pg_catalog.pg_database WHERE datname = pg_catalog.current_database())
              ORDER BY total_exec_time DESC LIMIT 10`,
          );
          escribir({
            tipo: 'consultas',
            disponible: true,
            top: r.rows.map((f) => ({
              consulta: f.consulta.slice(0, 200),
              llamadas: Number(f.llamadas),
              totalMs: Math.round(f.total_ms),
            })),
          });
        } else {
          escribir({ tipo: 'consultas', disponible: false, top: [] });
        }
      } catch {
        escribir({ tipo: 'error', t: Date.now(), mensaje: 'no se pudo cerrar el muestreo' });
      } finally {
        await cliente.end().catch(() => undefined);
        fs.closeSync(salida);
      }
    },
  };
}
