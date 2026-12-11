// El punto de entrada es el lanzador (`npm run carga:preparar` o `carga:correr`), que aplica antes las guardas de seguridad de la carga
// (base `*_carga`, confirmación, NODE_ENV, sin datos ajenos): no se ejecuta este archivo directamente.
// La verificación posterior de una corrida (spec 026, criterio 41): por academia, las asistencias creadas durante la corrida son exactamente las
// que k6 contó como creadas (201), ningún alumno tiene dos asistencias el mismo día y ningún número de operación de los pagos de la corrida se
// repite. Lee con el dueño de la base de carga, pero siempre con el contexto de cada academia (`enAcademia`). Una diferencia es un hallazgo.
// Uso: tsx backend/carga/verificar-corrida.ts --creados archivo.json --desde ISO --estado carpeta --salida archivo.json
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { crearClienteDelDueno, enAcademia } from '../src/cli/conexion';
import { ErrorDeEntornoDeCarga, leerEntornoDeCarga } from './entorno-carga';
import { type Manifiesto, NOMBRE_DEL_MANIFIESTO } from './sembrar';

export interface ResultadoDeLaCorrida {
  readonly desde: string;
  readonly problemas: readonly string[];
  readonly academias: Record<string, { asistenciasCreadas: number; creadasSegunK6: number }>;
}

/** Compara lo que k6 contó con lo que quedó en la base (pura, para las pruebas). */
export function compararCreados(academia: string, segunK6: number, enLaBase: number): string[] {
  return segunK6 === enLaBase
    ? []
    : [`${academia}: k6 contó ${segunK6} asistencias creadas y en la base hay ${enLaBase} de la corrida`];
}

export async function verificarCorrida(opciones: {
  readonly urlCarga: string;
  readonly manifiesto: Manifiesto;
  readonly creados: Readonly<Record<string, number>>;
  readonly desde: string;
}): Promise<ResultadoDeLaCorrida> {
  const cliente = crearClienteDelDueno(opciones.urlCarga, { max: 2 });
  const problemas: string[] = [];
  const academias: Record<string, { asistenciasCreadas: number; creadasSegunK6: number }> = {};
  try {
    for (const academia of opciones.manifiesto.academias) {
      const resultado = await enAcademia(cliente, academia.id, async (tx) => {
        const creadas = await tx.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM asistencias WHERE registrado_en >= ${opciones.desde}::timestamptz`;
        const repetidas = await tx.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM (
            SELECT alumno_id, fecha FROM asistencias WHERE tipo = 'NORMAL'::tipo_asistencia
             GROUP BY alumno_id, fecha HAVING count(*) > 1) d`;
        const operaciones = await tx.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM (
            SELECT numero_operacion_normalizado FROM pagos
             WHERE creado_en >= ${opciones.desde}::timestamptz AND numero_operacion_normalizado IS NOT NULL
             GROUP BY numero_operacion_normalizado HAVING count(*) > 1) d`;
        return {
          creadas: creadas[0]?.n ?? 0,
          repetidas: repetidas[0]?.n ?? 0,
          operaciones: operaciones[0]?.n ?? 0,
        };
      });
      const segunK6 = opciones.creados[academia.nombreCorto] ?? 0;
      academias[academia.nombreCorto] = { asistenciasCreadas: resultado.creadas, creadasSegunK6: segunK6 };
      problemas.push(...compararCreados(academia.nombreCorto, segunK6, resultado.creadas));
      if (resultado.repetidas > 0) {
        problemas.push(
          `${academia.nombreCorto}: ${resultado.repetidas} alumno(s) con dos asistencias normales el mismo día`,
        );
      }
      if (resultado.operaciones > 0) {
        problemas.push(
          `${academia.nombreCorto}: ${resultado.operaciones} número(s) de operación repetidos entre los pagos de la corrida`,
        );
      }
    }
    return { desde: opciones.desde, problemas, academias };
  } finally {
    await cliente.$disconnect();
  }
}

export async function principal(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      creados: { type: 'string' },
      desde: { type: 'string' },
      estado: { type: 'string' },
      salida: { type: 'string' },
    },
    strict: true,
  });
  try {
    if (!values.creados || !values.desde || !values.salida) {
      console.error('Faltan --creados, --desde o --salida.');
      return 2;
    }
    const entorno = leerEntornoDeCarga();
    const carpeta = path.resolve(values.estado ?? path.join('resultados-carga', 'estado'));
    const manifiesto = JSON.parse(fs.readFileSync(path.join(carpeta, NOMBRE_DEL_MANIFIESTO), 'utf8')) as Manifiesto;
    const creados = JSON.parse(fs.readFileSync(values.creados, 'utf8')) as Record<string, number>;
    const resultado = await verificarCorrida({ urlCarga: entorno.urlCarga, manifiesto, creados, desde: values.desde });
    fs.writeFileSync(values.salida, JSON.stringify(resultado, null, 1));
    if (resultado.problemas.length > 0) {
      for (const problema of resultado.problemas) console.error(`- ${problema}`);
      return 1;
    }
    console.log('Escrituras verificadas: lo que k6 contó es lo que quedó en la base.');
    return 0;
  } catch (error) {
    if (error instanceof ErrorDeEntornoDeCarga) {
      console.error(error.message);
      return 2;
    }
    console.error('La verificación de la corrida falló:', error instanceof Error ? error.message : String(error));
    return 2;
  }
}

if (require.main === module) {
  principal(process.argv.slice(2)).then(
    (codigo) => {
      process.exitCode = codigo;
    },
    (error: unknown) => {
      console.error(error);
      process.exitCode = 2;
    },
  );
}
