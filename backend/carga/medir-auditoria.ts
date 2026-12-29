// Spec 036, criterio 20 (T11): mide la consulta de la auditoría sobre la base de carga, ya llena con `registros-auditoria.ts`, pidiendo a la API compilada de verdad
// (con el rol de la API). Imprime, por cada caso, el tiempo del medio y el del peor de varias peticiones, y lo que tarda registrar una operación con los índices nuevos y
// con los de antes (la tabla sin ellos se arma y se deshace en una transacción).
// Antes: `npm run build -w @aquagestion/backend`. Uso: tsx backend/carga/medir-auditoria.ts [--repeticiones 7] [--estado carpeta] [--puerto 3790]
import { type ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { crearClienteDelDueno, enAcademia } from '../src/cli/conexion';
import { hoyEnLima } from '../src/comun/fechas';
import { leerEntornoDeCarga } from './entorno-carga';
import { APELLIDO_DE_LA_PERSONA_PESADA, APELLIDO_DEL_ALUMNO_PESADO } from './registros-auditoria';
import type { Manifiesto } from './sembrar';

interface Cuerpo {
  operaciones?: { id: string }[];
  hayMas?: boolean;
}

const RAIZ = path.resolve(__dirname, '..');

/** La API compilada sobre la base de carga, con el rol de la API, hasta que responda. */
export async function arrancarApi(urlApp: string, puerto: number): Promise<{ api: ChildProcess; origen: string }> {
  const api = spawn(process.execPath, [path.join(RAIZ, 'dist', 'main.js')], {
    cwd: RAIZ,
    env: {
      ...process.env,
      DATABASE_URL_APP: urlApp,
      PUERTO_API: String(puerto),
      TAREAS_PROGRAMADAS: 'inactivas',
      NODE_ENV: 'test',
    },
    stdio: 'ignore',
  });
  const origen = `http://127.0.0.1:${puerto}`;
  for (let intento = 0; intento < 100; intento += 1) {
    await new Promise((seguir) => setTimeout(seguir, 100));
    const responde = await fetch(`${origen}/api/salud`).then(
      (respuesta) => respuesta.ok,
      () => false,
    );
    if (responde) return { api, origen };
  }
  api.kill();
  throw new Error('La API no respondió. ¿Está compilada (npm run build -w @aquagestion/backend)?');
}

export const medianaDe = (tiempos: readonly number[]): number =>
  [...tiempos].sort((a, b) => a - b)[Math.floor(tiempos.length / 2)] ?? 0;

async function principal(argv: readonly string[]): Promise<void> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      repeticiones: { type: 'string', default: '7' },
      estado: { type: 'string' },
      puerto: { type: 'string', default: '3790' },
    },
    strict: true,
  });
  const repeticiones = Number(values.repeticiones);
  const carga = leerEntornoDeCarga();
  const manifiesto = JSON.parse(
    fs.readFileSync(path.join(values.estado ?? path.join('resultados-carga', 'estado'), 'manifiesto.json'), 'utf8'),
  ) as Manifiesto;
  const { api, origen } = await arrancarApi(carga.urlApp, Number(values.puerto));
  const dueno = crearClienteDelDueno(carga.urlCarga, { max: 2 });
  try {
    const academia = manifiesto.academias.slice().sort((a, b) => a.nombreCorto.localeCompare(b.nombreCorto))[0]!;
    const admin = academia.cuentas.find((cuenta) => cuenta.rol === 'ADMIN')!;
    const sesion = await fetch(`${origen}/api/a/${academia.nombreCorto}/sesion`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ usuario: admin.dni, clave: manifiesto.claveDeCarga }),
    });
    if (!sesion.ok) throw new Error(`No se pudo iniciar sesión (${sesion.status}).`);
    const cookie = (sesion.headers.getSetCookie()[0] ?? '').split(';')[0]!;
    const { pesada, alumno } = await enAcademia(dueno, academia.id, async (tx) => ({
      pesada: (
        await tx.$queryRaw<{ id: string }[]>`
          SELECT id::text AS id FROM usuarios WHERE academia_id = ${academia.id}::uuid AND apellidos = ${APELLIDO_DE_LA_PERSONA_PESADA}`
      )[0]!.id,
      alumno: (
        await tx.$queryRaw<{ id: string }[]>`
          SELECT id::text AS id FROM alumnos WHERE academia_id = ${academia.id}::uuid AND apellidos = ${APELLIDO_DEL_ALUMNO_PESADO}`
      )[0]!.id,
    }));

    const pedir = async (ruta: string): Promise<{ cuerpo: Cuerpo; ms: number }> => {
      const inicio = performance.now();
      const respuesta = await fetch(`${origen}${ruta}`, { headers: { cookie } });
      const cuerpo = (await respuesta.json()) as Cuerpo;
      const ms = performance.now() - inicio;
      if (!respuesta.ok) throw new Error(`${ruta}: ${respuesta.status} ${JSON.stringify(cuerpo)}`);
      return { cuerpo, ms };
    };

    const hoy = hoyEnLima(new Date());
    const inicioDeDoceMeses = hoyEnLima(new Date(Date.now() - 363 * 24 * 3600 * 1000));
    const rango = `desde=${inicioDeDoceMeses}&hasta=${hoy}`;
    // Una página lejana: el registro que está a tres cuartos del año.
    const [lejano] = await enAcademia(
      dueno,
      academia.id,
      (tx) => tx.$queryRaw<{ id: string }[]>`
        SELECT id::text AS id FROM auditoria WHERE academia_id = ${academia.id}::uuid AND fecha_hora < now() - interval '270 days'
         ORDER BY fecha_hora DESC, id DESC LIMIT 1`,
    );
    const casos: [string, string][] = [
      ['sin filtros', ''],
      ['tipo Pagos', '&tipo=PAGOS'],
      ['tipo Configuración (poco frecuente)', '&tipo=CONFIGURACION'],
      ['tipo Otras (sin resultados)', '&tipo=OTRAS'],
      ['quien: persona con 100 000 en el año', `&quien=${pesada}`],
      ['quien: WEB', '&quien=WEB'],
      ['quien: AQUAGESTION', '&quien=AQUAGESTION'],
      ['quien: SISTEMA', '&quien=SISTEMA'],
      ['quien: nadie (sin resultados)', `&quien=${randomUUID()}`],
      ['alumno con 1 000 objetos', `&alumnoId=${alumno}`],
      ['alumno inexistente', `&alumnoId=${randomUUID()}`],
      ['quien + tipo poco frecuente', `&quien=${pesada}&tipo=CLASES_PARTICULARES`],
      ['quien + «Otras» (sin resultados)', `&quien=${pesada}&tipo=OTRAS`],
      ['alumno + tipo', `&alumnoId=${alumno}&tipo=APROBACIONES`],
      ['los tres filtros', `&alumnoId=${alumno}&quien=${pesada}&tipo=PAGOS`],
      ['los tres filtros (sin resultados)', `&alumnoId=${alumno}&quien=${pesada}&tipo=OTRAS`],
    ];
    console.log('Lista de 12 meses (ms): mediana / peor');
    for (const [nombre, filtros] of casos) {
      for (const [pagina, despuesDe] of [
        ['primera', ''],
        ['lejana', `&despuesDe=${lejano!.id}`],
      ] as const) {
        const tiempos: number[] = [];
        let filas = 0;
        for (let i = 0; i < repeticiones; i += 1) {
          const { cuerpo, ms } = await pedir(`/api/auditoria?${rango}${filtros}${despuesDe}`);
          tiempos.push(ms);
          filas = cuerpo.operaciones?.length ?? 0;
        }
        console.log(
          `  ${nombre}, ${pagina}: ${medianaDe(tiempos).toFixed(0)} / ${Math.max(...tiempos).toFixed(0)} (${filas} filas)`,
        );
      }
    }
    const { cuerpo } = await pedir(`/api/auditoria?${rango}`);
    for (const [nombre, ruta] of [
      ['detalle', `/api/auditoria/${cuerpo.operaciones![0]!.id}`],
      ['opciones', '/api/auditoria/opciones'],
    ] as const) {
      const tiempos: number[] = [];
      for (let i = 0; i < repeticiones; i += 1) tiempos.push((await pedir(ruta)).ms);
      console.log(`  ${nombre}: ${medianaDe(tiempos).toFixed(0)} / ${Math.max(...tiempos).toFixed(0)}`);
    }
    await medirElRegistro(dueno, academia.id);
  } finally {
    await dueno.$disconnect();
    api.kill();
  }
}

/** Los índices que había antes de la 036: para comparar lo que tarda insertar. */
const INDICES_NUEVOS = [
  'auditoria_academia_id_fecha_hora_id_idx',
  'auditoria_academia_id_actor_id_fecha_hora_id_idx',
  'auditoria_academia_id_accion_fecha_hora_id_idx',
  'auditoria_academia_id_entidad_entidad_id_fecha_hora_id_idx',
];
const INSERCIONES = 2_000;

class Deshacer extends Error {}

async function medirElRegistro(dueno: ReturnType<typeof crearClienteDelDueno>, academiaId: string): Promise<void> {
  console.log(`Registrar una operación (ms por inserción, ${INSERCIONES} seguidas):`);
  for (const [nombre, antes] of [
    ['con los índices de antes', true],
    ['con los índices nuevos', false],
  ] as const) {
    let ms = 0;
    await dueno
      .$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT pg_catalog.set_config('app.academia_id', ${academiaId}, true)`;
          if (antes) {
            for (const indice of INDICES_NUEVOS) await tx.$executeRawUnsafe(`DROP INDEX "${indice}"`);
            await tx.$executeRawUnsafe(
              'CREATE INDEX "auditoria_de_antes" ON "auditoria"("academia_id", "fecha_hora" DESC)',
            );
          }
          const inicio = performance.now();
          for (let i = 0; i < INSERCIONES; i += 1) {
            await tx.$executeRaw`
              INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, actor_id, accion, entidad, entidad_id, datos_despues)
              VALUES (gen_random_uuid(), ${academiaId}::uuid, now(), 'USUARIO'::tipo_actor, gen_random_uuid(), 'PAGO_REGISTRADO', 'pago', ${randomUUID()},
                      '{"metodo":"EFECTIVO","monto":"120.00"}'::jsonb)`;
          }
          ms = (performance.now() - inicio) / INSERCIONES;
          // Nada de esto queda: ni las filas ni el cambio de índices.
          throw new Deshacer();
        },
        { timeout: 300_000, maxWait: 30_000 },
      )
      .catch((error: unknown) => {
        if (!(error instanceof Deshacer)) throw error;
      });
    console.log(`  ${nombre}: ${ms.toFixed(3)}`);
  }
}

if (require.main === module) {
  principal(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
