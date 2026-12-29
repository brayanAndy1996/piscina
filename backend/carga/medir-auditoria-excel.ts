// Spec 036, criterio 29 (T22): mide el Excel de la auditoría y «Ver datos anteriores» sobre la base de carga, ya llena con `registros-auditoria.ts`, pidiendo a la
// API compilada de verdad (con el rol de la API). Para el Excel deja 5 000 registros de todas las clases en enero de 2019 (donde no hay nada más) y, para los datos
// anteriores, miles de ediciones de alumnos, las dos cosas sin estadísticas. Mientras se arma cada archivo pide sin parar la lista a otra academia y anota lo que
// más esperó.
// Antes: `npm run build -w @aquagestion/backend`. Uso: tsx backend/carga/medir-auditoria-excel.ts [--repeticiones 5] [--ediciones 100000] [--puerto 3791]
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { crearClienteDelDueno, enAcademia } from '../src/cli/conexion';
import { hoyEnLima } from '../src/comun/fechas';
import { leerEntornoDeCarga } from './entorno-carga';
import { arrancarApi, medianaDe } from './medir-auditoria';
import type { Manifiesto } from './sembrar';

const FILAS = 5_000;
const LOTE = 10_000;
const ENERO = 'desde=2019-01-01&hasta=2019-01-31';

const ANTES = JSON.stringify({
  'alumno.dni': '11111111',
  'alumno.telefono': '987000111',
  'alumno.direccion': 'Av. Los Pinos 123',
  'fichaMedica.alergias': 'Dato de la carga',
});

async function principal(argv: readonly string[]): Promise<void> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      repeticiones: { type: 'string', default: '5' },
      ediciones: { type: 'string', default: '100000' },
      estado: { type: 'string' },
      puerto: { type: 'string', default: '3791' },
    },
    strict: true,
  });
  const repeticiones = Number(values.repeticiones);
  const ediciones = Number(values.ediciones);
  const carga = leerEntornoDeCarga();
  const manifiesto = JSON.parse(
    fs.readFileSync(path.join(values.estado ?? path.join('resultados-carga', 'estado'), 'manifiesto.json'), 'utf8'),
  ) as Manifiesto;
  const dueno = crearClienteDelDueno(carga.urlCarga, { max: 2 });
  const academias = manifiesto.academias.slice().sort((a, b) => a.nombreCorto.localeCompare(b.nombreCorto));
  const [primera, segunda] = [academias[0]!, academias[1]!];

  // Los 5 000 de enero de 2019 (copias de registros al azar, con algo de datos en todos) y las ediciones de alumnos. Cada paso en su transacción, que es corta.
  const enLaPrimera = <T>(trabajo: Parameters<typeof enAcademia<T>>[2]): Promise<T> =>
    enAcademia(dueno, primera.id, trabajo);
  await enLaPrimera((tx) => tx.$executeRaw`ALTER TABLE cambios_datos_alumno SET (autovacuum_enabled = false)`);
  const [ya] = await enLaPrimera(
    (tx) => tx.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM auditoria WHERE academia_id = ${primera.id}::uuid AND fecha_hora < TIMESTAMPTZ '2020-01-01'`,
  );
  if (ya!.n === 0) {
    await enLaPrimera(
      (tx) => tx.$executeRaw`
        INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, actor_id, accion, entidad, entidad_id, datos_antes, datos_despues, motivo, ip)
        SELECT gen_random_uuid(), a.academia_id, TIMESTAMPTZ '2019-01-02 00:00-05' + random() * interval '27 days', a.actor_tipo, a.actor_id, a.accion,
               a.entidad, a.entidad_id, a.datos_antes,
               coalesce(a.datos_despues, '{"estado": "CONFIRMADA", "fecha": "2019-01-15", "monto": "120.00"}'::jsonb), 'Motivo de la carga', a.ip
          FROM (SELECT * FROM auditoria TABLESAMPLE BERNOULLI (2) WHERE academia_id = ${primera.id}::uuid LIMIT ${FILAS}::int) AS a`,
    );
    for (let hechas = 0; hechas < ediciones; hechas += LOTE) {
      await enLaPrimera(
        (tx) => tx.$executeRaw`
          WITH alumnos_de_aqui AS (
            SELECT id, row_number() OVER () - 1 AS n, count(*) OVER () AS total FROM alumnos WHERE academia_id = ${primera.id}::uuid
          ), nuevas AS (
            INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, accion, entidad, entidad_id, datos_despues)
            SELECT gen_random_uuid(), ${primera.id}::uuid, now() - random() * interval '300 days', 'SISTEMA', 'ALUMNO_DATOS_EDITADOS', 'alumno',
                   al.id::text, '{"campos": ["alumno.dni", "alumno.telefono", "alumno.direccion", "fichaMedica.alergias"]}'::jsonb
              FROM generate_series(1, ${Math.min(LOTE, ediciones - hechas)}::int) AS g
              JOIN alumnos_de_aqui al ON al.n = g % al.total
            RETURNING id, entidad_id
          )
          INSERT INTO cambios_datos_alumno (id, academia_id, auditoria_id, alumno_id, valores_antes, valores_despues, creado_en)
          SELECT gen_random_uuid(), ${primera.id}::uuid, n.id, n.entidad_id::uuid, ${ANTES}::jsonb, ${ANTES}::jsonb, now() FROM nuevas n`,
      );
    }
  }
  const [{ total }, edicion] = await enLaPrimera(async (tx) => {
    const [cuenta] = await tx.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS total FROM auditoria WHERE academia_id = ${primera.id}::uuid AND fecha_hora < TIMESTAMPTZ '2020-01-01'`;
    const filas = await tx.$queryRaw<{ id: string }[]>`
      SELECT auditoria_id::text AS id FROM cambios_datos_alumno TABLESAMPLE BERNOULLI (5) WHERE academia_id = ${primera.id}::uuid LIMIT 100`;
    return [cuenta!, filas.map((fila) => fila.id)] as const;
  });
  console.log(`Registros de enero de 2019: ${total}; ediciones para consultar: ${edicion.length}`);
  await dueno.$disconnect();

  const { api, origen } = await arrancarApi(carga.urlApp, Number(values.puerto));
  try {
    const entrar = async (academia: (typeof academias)[number]): Promise<string> => {
      const admin = academia.cuentas.find((cuenta) => cuenta.rol === 'ADMIN')!;
      const sesion = await fetch(`${origen}/api/a/${academia.nombreCorto}/sesion`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ usuario: admin.dni, clave: manifiesto.claveDeCarga }),
      });
      if (!sesion.ok) throw new Error(`No se pudo iniciar sesión (${sesion.status}).`);
      return (sesion.headers.getSetCookie()[0] ?? '').split(';')[0]!;
    };
    const [cookie, otra] = [await entrar(primera), await entrar(segunda)];

    const pedir = async (ruta: string, conCookie: string): Promise<{ estado: number; bytes: number; ms: number }> => {
      const inicio = performance.now();
      const respuesta = await fetch(`${origen}${ruta}`, { headers: { cookie: conCookie } });
      const bytes = (await respuesta.arrayBuffer()).byteLength;
      return { estado: respuesta.status, bytes, ms: performance.now() - inicio };
    };

    /** Lo que más esperó la lista de la otra academia mientras `trabajo` corría. */
    const conOtraPidiendo = async <T>(
      trabajo: Promise<T>,
    ): Promise<{ resultado: T; peor: number; pedidos: number }> => {
      let terminado = false;
      let peor = 0;
      let pedidos = 0;
      const mientras = (async () => {
        while (!terminado) {
          const { estado, ms } = await pedir('/api/auditoria', otra);
          if (estado !== 200) throw new Error(`La otra academia: ${estado}`);
          peor = Math.max(peor, ms);
          pedidos += 1;
          await new Promise((seguir) => setTimeout(seguir, 20));
        }
      })();
      const resultado = await trabajo.finally(() => (terminado = true));
      await mientras;
      return { resultado, peor, pedidos };
    };

    console.log('Excel (ms): mediana / peor; la otra academia, lo que más esperó');
    const hoy = hoyEnLima(new Date());
    const anio = `desde=${hoyEnLima(new Date(Date.now() - 363 * 24 * 3600 * 1000))}&hasta=${hoy}`;
    for (const [nombre, consulta] of [
      [`${FILAS} filas`, ENERO],
      ['más de 5 000, sin filtros (422)', anio],
      ['más de 5 000, un tipo (422)', `${anio}&tipo=PAGOS`],
    ] as const) {
      const tiempos: number[] = [];
      let peor = 0;
      let ultimo = { estado: 0, bytes: 0 };
      for (let i = 0; i < repeticiones; i += 1) {
        const medido = await conOtraPidiendo(pedir(`/api/auditoria/xlsx?${consulta}`, cookie));
        tiempos.push(medido.resultado.ms);
        peor = Math.max(peor, medido.peor);
        ultimo = medido.resultado;
      }
      console.log(
        `  ${nombre}: ${medianaDe(tiempos).toFixed(0)} / ${Math.max(...tiempos).toFixed(0)}; otra academia ${peor.toFixed(0)} (estado ${ultimo.estado}, ${(ultimo.bytes / 1024).toFixed(0)} KB)`,
      );
    }
    const dos = await conOtraPidiendo(Promise.all([0, 1].map(() => pedir(`/api/auditoria/xlsx?${ENERO}`, cookie))));
    console.log(
      `  dos descargas de ${FILAS} a la vez: ${dos.resultado.map((r) => `${r.estado} en ${r.ms.toFixed(0)}`).join(', ')}; otra academia ${dos.peor.toFixed(0)}`,
    );

    console.log(`Datos anteriores con ${ediciones} ediciones (ms): mediana / peor`);
    for (const nombre of ['primera vez (registra)', 'otra vez el mismo día']) {
      const tiempos: number[] = [];
      for (const id of edicion.slice(0, 20)) {
        const { estado, ms } = await pedir(`/api/auditoria/${id}/datos-anteriores`, cookie);
        if (estado !== 200) throw new Error(`datos-anteriores: ${estado}`);
        tiempos.push(ms);
      }
      console.log(`  ${nombre}: ${medianaDe(tiempos).toFixed(0)} / ${Math.max(...tiempos).toFixed(0)}`);
    }
    for (const [nombre, ids] of [
      ['50 a la vez de una misma edición', Array<string>(50).fill(edicion[50]!)],
      ['50 a la vez de 50 ediciones', edicion.slice(50)],
    ] as const) {
      const medido = await conOtraPidiendo(
        Promise.all(ids.map((id) => pedir(`/api/auditoria/${id}/datos-anteriores`, cookie))),
      );
      const estados = [...new Set(medido.resultado.map((r) => r.estado))].join(', ');
      console.log(
        `  ${nombre}: el peor ${Math.max(...medido.resultado.map((r) => r.ms)).toFixed(0)} (estados ${estados}); otra academia ${medido.peor.toFixed(0)}`,
      );
    }
  } finally {
    api.kill();
  }
}

if (require.main === module) {
  principal(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
