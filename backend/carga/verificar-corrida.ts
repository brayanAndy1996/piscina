// El punto de entrada es el lanzador (`npm run carga:preparar` o `carga:correr`), que aplica antes las guardas de seguridad de la carga
// (base `*_carga`, confirmación, NODE_ENV, sin datos ajenos): no se ejecuta este archivo directamente.
// La verificación posterior de una corrida (spec 026, criterio 41): por academia, las asistencias creadas durante la corrida son exactamente las
// que k6 contó como creadas (201), ningún alumno tiene dos asistencias el mismo día y ningún número de operación de los pagos de la corrida se
// repite. Desde la 026b también comprueba los cobros: los pagos, lo cobrado en efectivo y lo aprobado coinciden con lo que k6 contó, cada pago
// confirmado tiene su movimiento de caja, la caja cuadra, ninguna matrícula tiene dos pagos y ninguna hora pasa su cupo. Lee con el dueño de la
// base de carga, pero siempre con el contexto de cada academia (`enAcademia`). Una diferencia es un hallazgo.
// Uso: tsx backend/carga/verificar-corrida.ts --creados archivo.json --desde ISO --estado carpeta --salida archivo.json
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { crearClienteDelDueno, enAcademia } from '../src/cli/conexion';
import { ErrorDeEntornoDeCarga, leerEntornoDeCarga } from './entorno-carga';
import { type Manifiesto, NOMBRE_DEL_MANIFIESTO } from './sembrar';

/** Una comparación entre lo que la base tiene y lo que k6 contó (criterio 41). */
export interface Comprobacion {
  readonly academia: string;
  readonly concepto: string;
  readonly enLaBase: number;
  readonly segunK6: number;
}

export interface ResultadoDeLaCorrida {
  readonly desde: string;
  readonly problemas: readonly string[];
  readonly academias: Record<string, { asistenciasCreadas: number; creadasSegunK6: number }>;
  /** Todas las comparaciones hechas (también las que cuadran), para el informe. */
  readonly comprobaciones: readonly Comprobacion[];
}

/** Lo que k6 contó: las asistencias (`creados`) y los contadores de cobros e inscripciones por academia. */
export interface ContadoresDeK6 {
  readonly creados: Readonly<Record<string, number>>;
  readonly contadores: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

/** Compara lo que k6 contó con lo que quedó en la base (pura, para las pruebas). */
export function compararCreados(academia: string, segunK6: number, enLaBase: number, toleraCorte = false): string[] {
  return (toleraCorte ? enLaBase >= segunK6 : segunK6 === enLaBase)
    ? []
    : [`${academia}: k6 contó ${segunK6} asistencias creadas y en la base hay ${enLaBase} de la corrida`];
}

/** Dos montos en soles se consideran iguales si difieren menos de medio céntimo. */
export function montosIguales(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.005;
}

/**
 * Las comparaciones de los cobros de una academia (pura, para las pruebas): cada una se compara con el contador de k6 (0 si k6 no lo emitió: el escenario no hizo ese tipo de escritura) y no se hace si no
 * hay contadores de k6 (`undefined`, el formato de la 026a). Devuelve las
 * comparaciones y los problemas que encuentra.
 */
export function compararCobros(
  academia: string,
  base: {
    readonly pagosEfectivo: number;
    readonly cobradoEfectivo: number;
    readonly movimientosEfectivo: number;
    readonly comprobantes: number;
    readonly aprobados: number;
    readonly cobradoAprobado: number;
    readonly movimientosAprobados: number;
    readonly rechazados: number;
    readonly inscripciones: number;
  },
  k6: Readonly<Record<string, number | undefined>> | undefined,
  toleraCorte = false,
): { comprobaciones: Comprobacion[]; problemas: string[] } {
  const comprobaciones: Comprobacion[] = [];
  const problemas: string[] = [];
  const comparar = (concepto: string, enLaBase: number, contador: string, esMonto = false): void => {
    // Si k6 no emitió el contador, no hubo escrituras de ese tipo: vale 0, y cualquier cosa en la base es de más (con corte sí se tolera de más).
    if (k6 === undefined) return;
    const segunK6 = k6[contador] ?? 0;
    comprobaciones.push({ academia, concepto, enLaBase, segunK6 });
    // Si k6 cortó la corrida a media iteración (el estrés para al romper una meta), lo que estaba en vuelo quedó escrito sin contarse: la base puede
    // tener de más, nunca de menos. Los duplicados no se juzgan aquí sino con las comprobaciones propias de cada uno.
    const igual = toleraCorte
      ? enLaBase >= segunK6 - (esMonto ? 0.005 : 0)
      : esMonto
        ? montosIguales(enLaBase, segunK6)
        : enLaBase === segunK6;
    if (!igual) problemas.push(`${academia}: ${concepto}: la base tiene ${enLaBase} y k6 contó ${segunK6}`);
  };
  comparar('pagos en efectivo', base.pagosEfectivo, 'pagos_efectivo');
  comparar('cobrado en efectivo (S/)', base.cobradoEfectivo, 'cobrado_efectivo', true);
  comparar('movimientos de caja en efectivo (S/)', base.movimientosEfectivo, 'cobrado_efectivo', true);
  comparar('comprobantes de Yape o transferencia', base.comprobantes, 'pagos_comprobante');
  comparar('pagos aprobados', base.aprobados, 'pagos_aprobados');
  comparar('aprobado por Yape o transferencia (S/)', base.cobradoAprobado, 'cobrado_yape', true);
  comparar('movimientos de caja por Yape o transferencia (S/)', base.movimientosAprobados, 'cobrado_yape', true);
  comparar('pagos rechazados', base.rechazados, 'pagos_rechazados');
  comparar('inscripciones creadas', base.inscripciones, 'inscripciones_creadas');
  return { comprobaciones, problemas };
}

/** Una fila por caja y método: lo que suman los movimientos de ingreso y lo que suman los pagos confirmados a los que pertenecen. */
export interface FilaDeCaja {
  readonly cajaId: string;
  readonly metodo: string;
  readonly movimientos: number;
  readonly pagos: number;
}

/** Lo que la base dice de sí misma sobre los cobros de la corrida, sin mirar a k6. */
export interface CobrosInternos {
  readonly porCaja: readonly FilaDeCaja[];
  /** Pagos con más de un movimiento de ingreso. */
  readonly pagosConVariosMovimientos: number;
  /** Movimientos de ingreso de la corrida que no pertenecen a un pago confirmado (sin pago, o de un pago no confirmado). */
  readonly ingresosSinPagoConfirmado: number;
  /** Pagos confirmados de la corrida sin ningún movimiento de ingreso. */
  readonly pagosSinMovimiento: number;
  /** Grupos de pagos duplicados (misma matrícula o clase y mismo monto, vigentes). */
  readonly pagosDuplicados: number;
}

/**
 * Las comprobaciones propias de la base (pura, para las pruebas): son siempre estrictas y no dependen de `toleraCorte`, porque no comparan con k6 sino
 * la base consigo misma. Aunque k6 corte la corrida a media iteración, cada pago confirmado tiene exactamente un movimiento de ingreso del mismo
 * método y monto, y por eso la suma de ingresos de cada caja es la de sus pagos confirmados.
 */
export function compararCobrosInternos(academia: string, base: CobrosInternos): string[] {
  const problemas: string[] = [];
  for (const f of base.porCaja) {
    if (!montosIguales(f.movimientos, f.pagos)) {
      problemas.push(
        `${academia}: caja ${f.cajaId}, ${f.metodo}: los ingresos suman S/ ${f.movimientos} y los pagos confirmados S/ ${f.pagos}`,
      );
    }
  }
  if (base.pagosConVariosMovimientos > 0) {
    problemas.push(`${academia}: ${base.pagosConVariosMovimientos} pago(s) con más de un movimiento de caja`);
  }
  if (base.ingresosSinPagoConfirmado > 0) {
    problemas.push(
      `${academia}: ${base.ingresosSinPagoConfirmado} ingreso(s) de caja sin un pago confirmado que los respalde`,
    );
  }
  if (base.pagosSinMovimiento > 0) {
    problemas.push(`${academia}: ${base.pagosSinMovimiento} pago(s) confirmado(s) sin movimiento de caja`);
  }
  if (base.pagosDuplicados > 0) {
    problemas.push(`${academia}: ${base.pagosDuplicados} grupo(s) de pagos duplicados`);
  }
  return problemas;
}

interface FilaDePagos {
  metodo: string;
  estado: string;
  n: number;
  suma: string;
}

export async function verificarCorrida(opciones: {
  readonly urlCarga: string;
  readonly manifiesto: Manifiesto;
  readonly creados: Readonly<Record<string, number>>;
  readonly contadores?: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** k6 cortó la corrida a media iteración (el estrés): lo contado puede ser menos que lo escrito, nunca más. */
  readonly toleraCorte?: boolean;
  readonly desde: string;
}): Promise<ResultadoDeLaCorrida> {
  const cliente = crearClienteDelDueno(opciones.urlCarga, { max: 2 });
  const problemas: string[] = [];
  const academias: Record<string, { asistenciasCreadas: number; creadasSegunK6: number }> = {};
  const comprobaciones: Comprobacion[] = [];
  try {
    for (const academia of opciones.manifiesto.academias) {
      const nombre = academia.nombreCorto;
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
        const pagos = await tx.$queryRaw<FilaDePagos[]>`
          SELECT metodo::text AS metodo, estado::text AS estado, count(*)::int AS n, coalesce(sum(monto), 0)::text AS suma
            FROM pagos WHERE creado_en >= ${opciones.desde}::timestamptz GROUP BY 1, 2`;
        const movimientos = await tx.$queryRaw<{ tipo: string; metodo: string; suma: string }[]>`
          SELECT tipo::text AS tipo, metodo::text AS metodo, coalesce(sum(monto), 0)::text AS suma
            FROM movimientos_caja WHERE registrado_en >= ${opciones.desde}::timestamptz GROUP BY 1, 2`;
        const sinMovimiento = await tx.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM pagos p
           WHERE p.creado_en >= ${opciones.desde}::timestamptz AND p.estado = 'CONFIRMADO'::estado_pago
             AND NOT EXISTS (SELECT 1 FROM movimientos_caja m WHERE m.academia_id = p.academia_id AND m.pago_id = p.id)`;
        // Las comprobaciones propias de la base (siempre estrictas): por caja y método, los ingresos contra los pagos confirmados a los que
        // pertenecen; los pagos con más de un movimiento; los ingresos sin pago confirmado; los pagos duplicados.
        const porCaja = await tx.$queryRaw<{ cajaId: string; metodo: string; movimientos: string; pagos: string }[]>`
          WITH ingresos AS (
            SELECT academia_id, caja_id, pago_id, metodo, monto FROM movimientos_caja
             WHERE tipo = 'INGRESO'::tipo_movimiento_caja AND registrado_en >= ${opciones.desde}::timestamptz),
          de_los_pagos AS (
            SELECT DISTINCT i.caja_id, p.id AS pago_id, p.metodo, p.monto
              FROM ingresos i
              JOIN pagos p ON p.academia_id = i.academia_id AND p.id = i.pago_id
             WHERE p.estado = 'CONFIRMADO'::estado_pago)
          SELECT coalesce(a.caja_id, b.caja_id)::text AS "cajaId", coalesce(a.metodo, b.metodo)::text AS metodo,
                 coalesce(a.suma, 0)::text AS movimientos, coalesce(b.suma, 0)::text AS pagos
            FROM (SELECT caja_id, metodo, sum(monto) AS suma FROM ingresos GROUP BY 1, 2) a
            FULL JOIN (SELECT caja_id, metodo, sum(monto) AS suma FROM de_los_pagos GROUP BY 1, 2) b
              ON a.caja_id = b.caja_id AND a.metodo = b.metodo`;
        const variosMovimientos = await tx.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM (
            SELECT pago_id FROM movimientos_caja
             WHERE tipo = 'INGRESO'::tipo_movimiento_caja AND pago_id IS NOT NULL
             GROUP BY pago_id HAVING count(*) > 1) d`;
        const ingresosSinPago = await tx.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM movimientos_caja m
           WHERE m.tipo = 'INGRESO'::tipo_movimiento_caja AND m.registrado_en >= ${opciones.desde}::timestamptz
             AND NOT EXISTS (SELECT 1 FROM pagos p WHERE p.academia_id = m.academia_id AND p.id = m.pago_id
                                AND p.estado = 'CONFIRMADO'::estado_pago AND p.metodo = m.metodo AND p.monto = m.monto)`;
        const pagosDuplicados = await tx.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM (
            SELECT 1 FROM pagos
             WHERE creado_en >= ${opciones.desde}::timestamptz AND estado <> 'RECHAZADO'::estado_pago
               AND (matricula_id IS NOT NULL OR clase_particular_id IS NOT NULL)
             GROUP BY coalesce(matricula_id, clase_particular_id), concepto HAVING count(*) > 1) d`;
        const pagosRepetidos = await tx.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM (
            SELECT matricula_id FROM pagos
             WHERE creado_en >= ${opciones.desde}::timestamptz AND estado <> 'RECHAZADO'::estado_pago AND matricula_id IS NOT NULL
             GROUP BY matricula_id HAVING count(*) > 1) d`;
        const inscripciones = await tx.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM solicitudes_inscripcion WHERE creado_en >= ${opciones.desde}::timestamptz`;
        // Desde la 030 (D-39) hay una caja abierta por persona, y varias a la vez: lo que no puede haber es más de una abierta de la misma persona.
        const cajasAbiertas = await tx.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM (
            SELECT abierta_por FROM cajas WHERE estado = 'ABIERTA'::estado_caja GROUP BY abierta_por HAVING count(*) > 1) d`;
        const excedidas = await tx.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM (
            SELECT mh.dia_semana, mh.hora_inicio, m.anio, m.mes
              FROM matricula_horarios mh
              JOIN matriculas m ON m.academia_id = mh.academia_id AND m.id = mh.matricula_id
              LEFT JOIN cupos_por_hora p ON p.academia_id = mh.academia_id AND p.hora_inicio = mh.hora_inicio
             WHERE m.estado IN ('VIGENTE'::estado_matricula, 'RESERVADA'::estado_matricula, 'FINALIZADA'::estado_matricula)
             GROUP BY mh.dia_semana, mh.hora_inicio, m.anio, m.mes, p.cupo
            HAVING count(*) > coalesce(p.cupo, 0)) d`;
        return {
          creadas: creadas[0]?.n ?? 0,
          repetidas: repetidas[0]?.n ?? 0,
          operaciones: operaciones[0]?.n ?? 0,
          pagos,
          movimientos,
          sinMovimiento: sinMovimiento[0]?.n ?? 0,
          pagosRepetidos: pagosRepetidos[0]?.n ?? 0,
          porCaja,
          variosMovimientos: variosMovimientos[0]?.n ?? 0,
          ingresosSinPago: ingresosSinPago[0]?.n ?? 0,
          pagosDuplicados: pagosDuplicados[0]?.n ?? 0,
          inscripciones: inscripciones[0]?.n ?? 0,
          cajasAbiertas: cajasAbiertas[0]?.n ?? 0,
          excedidas: excedidas[0]?.n ?? 0,
        };
      });
      const segunK6 = opciones.creados[nombre] ?? 0;
      academias[nombre] = { asistenciasCreadas: resultado.creadas, creadasSegunK6: segunK6 };
      comprobaciones.push({ academia: nombre, concepto: 'asistencias creadas', enLaBase: resultado.creadas, segunK6 });
      problemas.push(...compararCreados(nombre, segunK6, resultado.creadas, opciones.toleraCorte === true));
      if (resultado.repetidas > 0) {
        problemas.push(`${nombre}: ${resultado.repetidas} alumno(s) con dos asistencias normales el mismo día`);
      }
      if (resultado.operaciones > 0) {
        problemas.push(
          `${nombre}: ${resultado.operaciones} número(s) de operación repetidos entre los pagos de la corrida`,
        );
      }
      problemas.push(
        ...compararCobrosInternos(nombre, {
          porCaja: resultado.porCaja.map((f) => ({
            cajaId: f.cajaId,
            metodo: f.metodo,
            movimientos: Number(f.movimientos),
            pagos: Number(f.pagos),
          })),
          pagosConVariosMovimientos: resultado.variosMovimientos,
          ingresosSinPagoConfirmado: resultado.ingresosSinPago,
          pagosSinMovimiento: resultado.sinMovimiento,
          pagosDuplicados: resultado.pagosDuplicados,
        }),
      );
      if (resultado.pagosRepetidos > 0) {
        problemas.push(
          `${nombre}: ${resultado.pagosRepetidos} matrícula(s) con más de un pago vigente creado en la corrida`,
        );
      }
      if (resultado.excedidas > 0) {
        problemas.push(`${nombre}: ${resultado.excedidas} hora(s) pasan su cupo en algún mes`);
      }
      if (resultado.cajasAbiertas > 0) {
        problemas.push(`${nombre}: ${resultado.cajasAbiertas} persona(s) con más de una caja abierta a la vez`);
      }
      const de = (metodo: (m: string) => boolean, estado: (e: string) => boolean) =>
        resultado.pagos.filter((f) => metodo(f.metodo) && estado(f.estado));
      const contar = (filas: FilaDePagos[]) => filas.reduce((suma, f) => suma + f.n, 0);
      const sumar = (filas: FilaDePagos[]) => filas.reduce((suma, f) => suma + Number(f.suma), 0);
      const ingresos = (metodo: (m: string) => boolean) =>
        resultado.movimientos
          .filter((m) => m.tipo === 'INGRESO' && metodo(m.metodo))
          .reduce((suma, m) => suma + Number(m.suma), 0);
      const efectivo = (m: string) => m === 'EFECTIVO';
      const conComprobante = (m: string) => m !== 'EFECTIVO';
      const confirmado = (e: string) => e === 'CONFIRMADO';
      const cualquiera = () => true;
      // Sin contadores de k6 (el formato de la 026a) no hay con qué comparar los cobros; con ellos, lo que k6 no emitió vale 0.
      const k6 =
        opciones.contadores === undefined
          ? undefined
          : Object.fromEntries(
              Object.entries(opciones.contadores).map(([contador, porAcademia]) => [contador, porAcademia[nombre]]),
            );
      const cobros = compararCobros(
        nombre,
        {
          pagosEfectivo: contar(de(efectivo, cualquiera)),
          cobradoEfectivo: sumar(de(efectivo, confirmado)),
          movimientosEfectivo: ingresos(efectivo),
          comprobantes: contar(de(conComprobante, cualquiera)),
          aprobados: contar(de(conComprobante, confirmado)),
          cobradoAprobado: sumar(de(conComprobante, confirmado)),
          movimientosAprobados: ingresos(conComprobante),
          rechazados: contar(de(conComprobante, (e) => e === 'RECHAZADO')),
          inscripciones: resultado.inscripciones,
        },
        k6,
        opciones.toleraCorte === true,
      );
      comprobaciones.push(...cobros.comprobaciones);
      problemas.push(...cobros.problemas);
    }
    return { desde: opciones.desde, problemas, academias, comprobaciones };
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
      'tolera-corte': { type: 'boolean', default: false },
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
    const leidos = JSON.parse(fs.readFileSync(values.creados, 'utf8')) as ContadoresDeK6 | Record<string, number>;
    // Formato de la 026a (solo `{ academia: n }`) y el de la 026b (`{ creados, contadores }`).
    const k6 = 'creados' in leidos && typeof leidos.creados === 'object' ? (leidos as ContadoresDeK6) : undefined;
    const creados = k6 ? k6.creados : (leidos as Record<string, number>);
    const resultado = await verificarCorrida({
      urlCarga: entorno.urlCarga,
      manifiesto,
      creados,
      ...(k6 ? { contadores: k6.contadores } : {}),
      desde: values.desde,
      toleraCorte: values['tolera-corte'] === true,
    });
    fs.writeFileSync(values.salida, JSON.stringify(resultado, null, 1));
    if (resultado.problemas.length > 0) {
      for (const problema of resultado.problemas) console.error(`- ${problema}`);
      return 1;
    }
    const toleradas = resultado.comprobaciones.filter((c) => c.enLaBase > c.segunK6 + 0.005).length;
    console.log(
      values['tolera-corte'] === true && toleradas > 0
        ? `Escrituras verificadas con el corte de k6: ${toleradas} comparación(es) tienen en la base más de lo que k6 alcanzó a contar (lo que estaba en vuelo, tolerado; el informe las lista).`
        : 'Escrituras verificadas: lo que k6 contó es lo que quedó en la base.',
    );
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
