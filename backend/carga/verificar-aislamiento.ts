// El punto de entrada es el lanzador (`npm run carga:preparar` o `carga:correr`), que aplica antes las guardas de seguridad de la carga
// (base `*_carga`, confirmación, NODE_ENV, sin datos ajenos): no se ejecuta este archivo directamente.
//
// La verificación de aislamiento de la siembra de carga (spec 026, criterios 14 a 17, 20 y 22). Se conecta con el rol de la API (`aquagestion_app`,
// sin BYPASSRLS) y, para cada academia sembrada, con el contexto de esa academia (`enAcademia`), comprueba que:
//  - cada tabla con `academia_id` devuelve exactamente las filas que la siembra escribió para ella (el resumen de la siembra);
//  - ninguna fila visible es de otra academia;
//  - la suma de las academias es todo lo que hay: la base no tiene más academias que las sembradas y toda tabla con `academia_id` lo
//    tiene NOT NULL y con llave foránea a `academias`, así que ninguna fila queda sin academia válida (huérfana). Con la seguridad por fila
//    forzada ni siquiera el dueño puede contar el total de una tabla sin pasar por una academia, por eso se comprueba así;
//  - ninguna clase pasa de su aforo en ningún mes, con las matrículas vigentes, reservadas y las finalizadas del historial;
//  - con una academia inexistente no se ve ninguna fila.
// Si algo falla, termina con código 2 ("la siembra no es válida") y no sigue ninguna medición.
// Uso: tsx backend/carga/verificar-aislamiento.ts [--estado carpeta]
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { Prisma } from '../src/generated/prisma/client';
import { crearClienteDelDueno, enAcademia, enPlataforma } from '../src/cli/conexion';
import { ErrorDeEntornoDeCarga, leerEntornoDeCarga } from './entorno-carga';
import { type Manifiesto, NOMBRE_DEL_MANIFIESTO, NOMBRE_DEL_RESUMEN, type Resumen } from './sembrar';

export interface ResultadoDeVerificacion {
  readonly problemas: readonly string[];
  readonly tablasRevisadas: number;
  readonly academiasRevisadas: number;
}

const CERO_UUID = '00000000-0000-4000-8000-000000000000';

/** Criterio 20 (c): las academias que tiene la base y la siembra no escribió (sus filas no cuadrarían con la suma de las sembradas). */
export function academiasNoSembradas(enLaBase: readonly string[], sembradas: readonly string[]): string[] {
  const conocidas = new Set(sembradas);
  return enLaBase.filter((nombre) => !conocidas.has(nombre)).sort();
}

/** Compara lo que ve una academia con lo que se sembró (función pura, para las pruebas unitarias). */
export function compararConteos(
  academia: string,
  esperado: Readonly<Record<string, number>>,
  visto: Readonly<Record<string, number>>,
): string[] {
  const problemas: string[] = [];
  for (const [tabla, cantidad] of Object.entries(visto)) {
    const sembrado = esperado[tabla];
    if (sembrado === undefined) continue;
    if (cantidad !== sembrado) {
      problemas.push(
        `${academia}: la tabla ${tabla} tiene ${cantidad} filas visibles y la siembra escribió ${sembrado}`,
      );
    }
  }
  for (const tabla of Object.keys(esperado)) {
    if (visto[tabla] === undefined) problemas.push(`${academia}: la tabla ${tabla} se sembró pero no se pudo contar`);
  }
  return problemas;
}

/** Verifica la base de carga. `urlDelDueno` solo se usa para leer el catálogo; las lecturas por academia usan `urlApp`. */
export async function verificarAislamiento(opciones: {
  readonly urlDelDueno: string;
  readonly urlApp: string;
  readonly manifiesto: Manifiesto;
  readonly resumen: Resumen;
  readonly registrar?: (texto: string) => void;
}): Promise<ResultadoDeVerificacion> {
  const registrar = opciones.registrar ?? ((texto: string) => console.log(texto));
  const problemas: string[] = [];
  const dueno = crearClienteDelDueno(opciones.urlDelDueno, { max: 2 });
  const app = crearClienteDelDueno(opciones.urlApp, { max: 4 });
  try {
    const tablas = await enPlataforma(
      dueno,
      (tx) =>
        tx.$queryRaw<{ tabla: string }[]>`
        SELECT c.table_name::text AS tabla
          FROM information_schema.columns c
          JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
         WHERE c.table_schema = 'public' AND c.column_name = 'academia_id' AND t.table_type = 'BASE TABLE'
         ORDER BY 1`,
    );
    const nombres = tablas.map((fila) => fila.tabla);
    if (nombres.length === 0) problemas.push('No se encontró ninguna tabla con academia_id: la base no está migrada.');
    for (const tabla of nombres) {
      if (!/^[a-z_][a-z0-9_]*$/.test(tabla)) throw new Error('Nombre de tabla inesperado en el catálogo.');
    }

    // (c) Ninguna fila sin academia válida: `academia_id` NOT NULL y con llave foránea a `academias(id)` en toda tabla del negocio.
    const sinLlave = await enPlataforma(
      dueno,
      (tx) =>
        tx.$queryRaw<{ tabla: string }[]>`
        SELECT c.relname::text AS tabla
          FROM pg_catalog.pg_class c
          JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
          JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attname = 'academia_id' AND NOT a.attisdropped
         WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
           AND (NOT a.attnotnull OR NOT EXISTS (
                 SELECT 1 FROM pg_catalog.pg_constraint k
                  WHERE k.conrelid = c.oid AND k.contype = 'f' AND k.confrelid = 'public.academias'::pg_catalog.regclass
                    AND k.conkey = ARRAY[a.attnum]))
         ORDER BY 1`,
    );
    for (const { tabla } of sinLlave) {
      problemas.push(
        `la tabla ${tabla} admite filas sin academia válida (academia_id sin NOT NULL o sin llave foránea)`,
      );
    }
    // (c) La suma de las academias sembradas es todo lo que hay: la base no tiene otras academias con filas por fuera de la suma.
    const enLaBase = await enPlataforma(
      dueno,
      (tx) => tx.$queryRaw<{ nombre: string }[]>`SELECT nombre_corto::text AS nombre FROM academias`,
    );
    const sobrantes = academiasNoSembradas(
      enLaBase.map((fila) => fila.nombre),
      opciones.manifiesto.academias.map((academia) => academia.nombreCorto),
    );
    if (sobrantes.length > 0) {
      problemas.push(
        `la base tiene ${sobrantes.length} academia(s) que la siembra no escribió: ${sobrantes.join(', ')}`,
      );
    }

    for (const academia of opciones.manifiesto.academias) {
      const esperado = opciones.resumen.tablas[academia.nombreCorto] ?? {};
      const visto: Record<string, number> = {};
      const ajenas: Record<string, number> = {};
      let academiasVisibles = 0;
      await enAcademia(app, academia.id, async (tx) => {
        for (const tabla of nombres) {
          const filas = await tx.$queryRaw<{ n: number; ajenas: number }[]>(
            Prisma.sql`SELECT count(*)::int AS n, count(*) FILTER (WHERE academia_id <> ${academia.id}::uuid)::int AS ajenas FROM ${Prisma.raw(`"${tabla}"`)}`,
          );
          visto[tabla] = filas[0]?.n ?? 0;
          ajenas[tabla] = filas[0]?.ajenas ?? 0;
        }
        const propias = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM academias`;
        academiasVisibles = propias[0]?.n ?? 0;
      });
      problemas.push(...compararConteos(academia.nombreCorto, esperado, visto));
      for (const [tabla, ajenasEnTabla] of Object.entries(ajenas)) {
        if (ajenasEnTabla > 0) {
          problemas.push(`${academia.nombreCorto}: la tabla ${tabla} deja ver ${ajenasEnTabla} filas de otra academia`);
        }
      }
      if (academiasVisibles !== 1) {
        problemas.push(`${academia.nombreCorto}: ve ${academiasVisibles} academias en lugar de 1`);
      }
      registrar(
        `  ${academia.nombreCorto}: ${Object.values(visto).reduce((a, b) => a + b, 0)} filas visibles, ninguna ajena`,
      );
    }
    // Una academia que no existe no ve nada.
    await enAcademia(app, CERO_UUID, async (tx) => {
      for (const tabla of nombres) {
        const filas = await tx.$queryRaw<{ n: number }[]>(
          Prisma.sql`SELECT count(*)::int AS n FROM ${Prisma.raw(`"${tabla}"`)}`,
        );
        if ((filas[0]?.n ?? 0) !== 0) problemas.push(`con una academia inexistente, la tabla ${tabla} deja ver filas`);
      }
    });

    // El aforo: ninguna clase pasa su cupo en ningún mes, tampoco con las matrículas finalizadas del historial (criterio 20 d).
    for (const academia of opciones.manifiesto.academias) {
      const excedidas = await enAcademia(
        app,
        academia.id,
        (tx) =>
          tx.$queryRaw<{ clase: string; anio: number; mes: number; ocupados: number; aforo: number }[]>`
          SELECT mc.clase_id::text AS clase, m.anio::int AS anio, m.mes::int AS mes, count(*)::int AS ocupados, c.aforo::int AS aforo
            FROM horarios_con_clase mc
            JOIN matriculas m ON m.academia_id = mc.academia_id AND m.id = mc.matricula_id
            JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id
           WHERE m.estado IN ('VIGENTE'::estado_matricula, 'RESERVADA'::estado_matricula, 'FINALIZADA'::estado_matricula)
           GROUP BY mc.clase_id, m.anio, m.mes, c.aforo
          HAVING count(*) > c.aforo`,
      );
      if (excedidas.length > 0) {
        problemas.push(`${academia.nombreCorto}: ${excedidas.length} clase(s) pasan su aforo en algún mes`);
      }
    }
    return {
      problemas,
      tablasRevisadas: nombres.length,
      academiasRevisadas: opciones.manifiesto.academias.length,
    };
  } finally {
    await Promise.allSettled([dueno.$disconnect(), app.$disconnect()]);
  }
}

export async function principal(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs({ args: [...argv], options: { estado: { type: 'string' } }, strict: true });
  const carpeta = path.resolve(values.estado ?? path.join('resultados-carga', 'estado'));
  try {
    const entorno = leerEntornoDeCarga();
    const manifiesto = JSON.parse(fs.readFileSync(path.join(carpeta, NOMBRE_DEL_MANIFIESTO), 'utf8')) as Manifiesto;
    const resumen = JSON.parse(fs.readFileSync(path.join(carpeta, NOMBRE_DEL_RESUMEN), 'utf8')) as Resumen;
    const inicio = performance.now();
    console.log('Verificación de aislamiento (rol de la API, sin saltarse la seguridad por fila):');
    const resultado = await verificarAislamiento({
      urlDelDueno: entorno.urlCarga,
      urlApp: entorno.urlApp,
      manifiesto,
      resumen,
    });
    const segundos = ((performance.now() - inicio) / 1000).toFixed(1);
    if (resultado.problemas.length > 0) {
      console.error('La siembra no es válida:');
      for (const problema of resultado.problemas) console.error(`- ${problema}`);
      return 2;
    }
    console.log(
      `Aislamiento verificado: ${resultado.academiasRevisadas} academias, ${resultado.tablasRevisadas} tablas, ninguna fila ajena (${segundos} s).`,
    );
    return 0;
  } catch (error) {
    if (error instanceof ErrorDeEntornoDeCarga) {
      console.error(error.message);
      return 2;
    }
    console.error('La verificación falló:', error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (require.main === module) {
  principal(process.argv.slice(2)).then(
    (codigo) => {
      process.exitCode = codigo;
    },
    (error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    },
  );
}
