// spec: 019-pagos-entrenadores (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 1 y «Pruebas protegidas existentes que cambian»; D-39): la lista de valores de `concepto_movimiento_caja` suma `AJUSTE` (solo de la caja). No se cambió nada más.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import {
  type CajaDePrueba,
  type Columnas,
  crearAlumnoDeCaja,
  crearCajaDePrueba,
  filaEgresoValida,
  filaIngresoValida,
  leerMovimientos,
} from '../../utilidades/caja';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { sembrarSolicitud } from '../../utilidades/inscripciones';
import { filaPagoValida, insertarPago, leerPagos } from '../../utilidades/pagos';
import {
  crearEntrenadorDePrueba,
  errorDe,
  ejecutarPasos,
  exigirConceptoPagoEntrenador,
  exigirTablaDePagosEntrenadores,
  filaDeEgresoDePago,
  filaDePagoDesdeCaja,
  insertarPagoCrudo,
  leerEgresosDePagos,
  pasoDeInsertarMovimiento,
  siguienteNumeroDeCaja,
} from '../../utilidades/pagos-entrenadores';
import { type UsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 1 (crítico, RN-35, HU-26; criterio 4 b de 006 y 4 b de 007): la migración `<marca>_concepto_pago_entrenador` agrega `PAGO_ENTRENADOR` al tipo
// `concepto_movimiento_caja`, sola en su migración (DT-3). La migración `<marca>_pagos_entrenadores` reemplaza, con el mismo nombre, tres restricciones:
// `movimientos_caja_egreso_coherente` (un `EGRESO` tiene concepto `EGRESO_MENOR` o `PAGO_ENTRENADOR`; lo demás no cambia: efectivo, con descripción y clave,
// sin alumno ni pago), `movimientos_caja_ingreso_coherente` (un `INGRESO` tiene concepto `INSCRIPCION`, `MENSUALIDAD` o `CLASE_PARTICULAR`) y
// `pagos_concepto_de_ingreso` (el concepto de un pago de alumno es uno de esos tres). Como app y como dueño: un `EGRESO` `PAGO_ENTRENADOR` en efectivo,
// con descripción y clave, se acepta (en una transacción que inserta también su pago, por el criterio 3 b); con `YAPE`, sin descripción, sin clave o con
// `alumno_id`, 23514; un `INGRESO` `PAGO_ENTRENADOR` y una fila de `pagos` con `PAGO_ENTRENADOR`, 23514. Los casos de hoy de `caja/checks.test.ts` y
// `pagos/checks-indices.test.ts` siguen pasando (no se tocan).
// Lecturas estrictas elegidas: (1) «con 23514» se comprueba también con el nombre de la restricción en `constraint` (el CHECK reemplazado, con su mismo
// nombre), para que una restricción vieja que rechace por otra razón no dé por buena la prueba; (2) los rechazos del egreso se prueban con el movimiento
// solo, sin su pago: lo rechaza su `CHECK` en la sentencia, antes del trigger diferido del criterio 3 b; (3) «sola en su migración» se lee del archivo
// `migration.sql` (un solo `ALTER TYPE … ADD VALUE 'PAGO_ENTRENADOR'`, sin otra sentencia) y de `_prisma_migrations`.

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];
const CARPETA_DE_MIGRACIONES = path.resolve(__dirname, '..', '..', '..', 'prisma', 'migrations');

describe('criterio 1: la migración <marca>_concepto_pago_entrenador', () => {
  const nombres = (): string[] => fs.readdirSync(CARPETA_DE_MIGRACIONES);

  it('criterio 1: existe la migración <marca>_concepto_pago_entrenador y es anterior a <marca>_pagos_entrenadores', () => {
    const concepto = nombres().find((n) => /^\d{14}_concepto_pago_entrenador$/.test(n));
    const tabla = nombres().find((n) => /^\d{14}_pagos_entrenadores$/.test(n));

    expect(concepto, 'falta la migración <marca>_concepto_pago_entrenador').toBeDefined();
    expect(tabla, 'falta la migración <marca>_pagos_entrenadores').toBeDefined();
    expect(concepto! < tabla!, 'el valor del enumerado se agrega antes de usarlo').toBe(true);
    expect(concepto! > '20261209130000', 'es posterior a la última migración de la 018').toBe(true);
  });

  it("criterio 1 (DT-3): la migración del concepto es solo `ALTER TYPE concepto_movimiento_caja ADD VALUE 'PAGO_ENTRENADOR'`, sin otra sentencia", () => {
    const nombre = nombres().find((n) => /^\d{14}_concepto_pago_entrenador$/.test(n));
    expect(nombre, 'falta la migración <marca>_concepto_pago_entrenador').toBeDefined();
    const sql = fs.readFileSync(path.join(CARPETA_DE_MIGRACIONES, nombre!, 'migration.sql'), 'utf8');

    const sentencias = sql
      .split('\n')
      .filter((linea) => !linea.trim().startsWith('--'))
      .join('\n')
      .split(';')
      .map((sentencia) => sentencia.replace(/\s+/g, ' ').trim())
      .filter((sentencia) => sentencia !== '');

    expect(sentencias).toHaveLength(1);
    expect(sentencias[0]).toMatch(
      /^ALTER TYPE (public\.)?"?concepto_movimiento_caja"? ADD VALUE (IF NOT EXISTS )?'PAGO_ENTRENADOR'$/i,
    );
  });

  it('criterio 1: las dos migraciones están aplicadas en la base de pruebas (finalizadas y sin revertir)', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT migration_name, finished_at IS NOT NULL AS terminada, rolled_back_at IS NOT NULL AS revertida
         FROM _prisma_migrations WHERE migration_name ~ '^[0-9]{14}_(concepto_pago_entrenador|pagos_entrenadores)$' ORDER BY migration_name`,
    );
    const filas = rows as { migration_name: string; terminada: boolean; revertida: boolean }[];

    expect(filas.map((fila) => fila.migration_name.replace(/^\d+_/, ''))).toEqual([
      'concepto_pago_entrenador',
      'pagos_entrenadores',
    ]);
    for (const fila of filas) expect([fila.terminada, fila.revertida], fila.migration_name).toEqual([true, false]);
  });

  it('criterio 1: concepto_movimiento_caja suma PAGO_ENTRENADOR y conserva CLASE_PARTICULAR, EGRESO_MENOR, INSCRIPCION y MENSUALIDAD', async () => {
    await exigirConceptoPagoEntrenador();
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT e.enumlabel::text AS valor FROM pg_catalog.pg_enum e
        WHERE e.enumtypid = 'public.concepto_movimiento_caja'::pg_catalog.regtype ORDER BY e.enumlabel`,
    );

    expect((rows as { valor: string }[]).map((fila) => fila.valor)).toEqual([
      'AJUSTE',
      'CLASE_PARTICULAR',
      'EGRESO_MENOR',
      'INSCRIPCION',
      'MENSUALIDAD',
      'PAGO_ENTRENADOR',
    ]);
  });

  it('criterio 1: las tres restricciones reemplazadas conservan su nombre, en su tabla y como CHECK (así las pruebas que las buscan por nombre siguen sirviendo)', async () => {
    await exigirConceptoPagoEntrenador();
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT c.relname::text AS tabla, k.conname::text AS nombre, k.contype::text AS tipo, pg_catalog.pg_get_constraintdef(k.oid) AS definicion
         FROM pg_catalog.pg_constraint k JOIN pg_catalog.pg_class c ON c.oid = k.conrelid
        WHERE c.relnamespace = 'public'::pg_catalog.regnamespace
          AND k.conname IN ('movimientos_caja_egreso_coherente', 'movimientos_caja_ingreso_coherente', 'pagos_concepto_de_ingreso')
        ORDER BY k.conname`,
    );
    const filas = rows as { tabla: string; nombre: string; tipo: string; definicion: string }[];

    expect(filas.map((fila) => [fila.nombre, fila.tabla, fila.tipo])).toEqual([
      ['movimientos_caja_egreso_coherente', 'movimientos_caja', 'c'],
      ['movimientos_caja_ingreso_coherente', 'movimientos_caja', 'c'],
      ['pagos_concepto_de_ingreso', 'pagos', 'c'],
    ]);
    const [egreso, ingreso, pagos] = filas.map((fila) => fila.definicion);
    expect(egreso, 'el egreso admite PAGO_ENTRENADOR').toMatch(/PAGO_ENTRENADOR/);
    expect(egreso).toMatch(/EGRESO_MENOR/);
    for (const concepto of ['INSCRIPCION', 'MENSUALIDAD', 'CLASE_PARTICULAR']) {
      expect(ingreso, `el ingreso admite ${concepto}`).toMatch(new RegExp(concepto));
      expect(pagos, `el pago de un alumno admite ${concepto}`).toMatch(new RegExp(concepto));
    }
    expect(ingreso, 'el ingreso no admite EGRESO_MENOR').not.toMatch(/EGRESO_MENOR/);
    expect(ingreso, 'el ingreso no admite PAGO_ENTRENADOR').not.toMatch(/PAGO_ENTRENADOR/);
    expect(pagos, 'el pago de un alumno no admite PAGO_ENTRENADOR').not.toMatch(/PAGO_ENTRENADOR/);
  });
});

describe.each(ROLES)('criterio 1: las tres restricciones del concepto, como %s', (rol) => {
  let e: EscenarioPagos;
  let caja: CajaDePrueba;
  let entrenador: UsuarioDePrueba;
  let alumnoId: string;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
    caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
    entrenador = await crearEntrenadorDePrueba(e.A.id);
    alumnoId = (await crearAlumnoDeCaja(e.A.id)).id;
  });
  beforeEach(exigirTablaDePagosEntrenadores);

  const egreso = async (sobre: Columnas = {}): Promise<Columnas> =>
    filaDeEgresoDePago(caja.id, e.secretariaA.id, await siguienteNumeroDeCaja(e.A.id, caja.id), sobre);

  /** El movimiento se rechaza con 23514 por esa restricción (con su nombre) y la caja no gana ningún movimiento. */
  async function rechazado(fila: Columnas, restriccion: string): Promise<void> {
    const antes = (await leerMovimientos(e.A.id)).length;
    const error = await errorDe(ejecutarPasos(rol, e.A.id, [pasoDeInsertarMovimiento(e.A.id, fila)]));

    expect(error, 'el movimiento inválido se aceptó').toBeDefined();
    expect([error?.code, error?.constraint]).toEqual(['23514', restriccion]);
    expect(await leerMovimientos(e.A.id)).toHaveLength(antes);
  }

  it('criterio 1: un EGRESO PAGO_ENTRENADOR en efectivo, con descripción y clave, se acepta con su pago en la misma transacción', async () => {
    const movimiento = await egreso();
    const pago = filaDePagoDesdeCaja(entrenador.id, e.secretariaA.id, movimiento['id'] as string);

    await insertarPagoCrudo(rol, e.A.id, pago, [pasoDeInsertarMovimiento(e.A.id, movimiento)]);

    const guardado = (await leerEgresosDePagos(e.A.id)).find((fila) => fila.id === movimiento['id']);
    expect(guardado).toMatchObject({ caja_id: caja.id, monto: '300.00' });
    expect(guardado?.descripcion).toBe('Pago a entrenador: Mario Castro Vega (11/2026)');
    const filas = await leerMovimientos(e.A.id);
    expect(filas.find((fila) => fila.id === movimiento['id'])).toMatchObject({
      tipo: 'EGRESO',
      concepto: 'PAGO_ENTRENADOR',
      metodo: 'EFECTIVO',
    });
  });

  it.each([
    ['con YAPE', { metodo: 'YAPE' }],
    ['con TRANSFERENCIA', { metodo: 'TRANSFERENCIA' }],
    ['sin descripción', { descripcion: null }],
    ['sin clave de idempotencia', { clave_idempotencia: null }],
    ['con un alumno_id (también si es de un alumno real)', { alumno_id: 'REAL' }],
    ['con un pago_id', { pago_id: randomUUID() }],
  ] as [string, Columnas][])(
    'criterio 1: un EGRESO PAGO_ENTRENADOR %s se rechaza con 23514 por movimientos_caja_egreso_coherente',
    async (_nombre, sobre) => {
      const cambios = { ...sobre };
      if (cambios['alumno_id'] === 'REAL') cambios['alumno_id'] = alumnoId;

      await rechazado(await egreso(cambios), 'movimientos_caja_egreso_coherente');
    },
  );

  it('criterio 1: un INGRESO con concepto PAGO_ENTRENADOR se rechaza con 23514 por movimientos_caja_ingreso_coherente', async () => {
    const numero = await siguienteNumeroDeCaja(e.A.id, caja.id);
    const ingreso = filaIngresoValida(caja.id, e.secretariaA.id, alumnoId, numero, { concepto: 'PAGO_ENTRENADOR' });

    await rechazado(ingreso, 'movimientos_caja_ingreso_coherente');
  });

  it('criterio 1: un INGRESO con concepto PAGO_ENTRENADOR, sin alumno ni pago pero con descripción y clave (la forma de un egreso), también se rechaza con 23514', async () => {
    const numero = await siguienteNumeroDeCaja(e.A.id, caja.id);
    const comoEgreso = filaIngresoValida(caja.id, e.secretariaA.id, alumnoId, numero, {
      concepto: 'PAGO_ENTRENADOR',
      alumno_id: null,
      pago_id: null,
      descripcion: 'Pago a entrenador: Mario Castro Vega (11/2026)',
      clave_idempotencia: randomUUID(),
    });

    await rechazado(comoEgreso, 'movimientos_caja_ingreso_coherente');
  });

  it('criterio 1: una fila de pagos (un cobro a un alumno) con concepto PAGO_ENTRENADOR se rechaza con 23514 por pagos_concepto_de_ingreso', async () => {
    const cliente = await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.lunes.id], monto: '42.00' });
    const fila = filaPagoValida(
      e.A.id,
      { alumnoId: cliente.alumnoId, matriculaId: cliente.matriculaId, usuarioId: e.secretariaA.id },
      {},
      { concepto: 'PAGO_ENTRENADOR' },
    );
    const antes = (await leerPagos(e.A.id)).length;

    const error = await errorDe(insertarPago(rol, e.A.id, fila));

    expect([error?.code, error?.constraint]).toEqual(['23514', 'pagos_concepto_de_ingreso']);
    expect(await leerPagos(e.A.id)).toHaveLength(antes);
  });

  it.each(['INSCRIPCION', 'MENSUALIDAD', 'CLASE_PARTICULAR'])(
    'criterio 1 (control): una fila de pagos con concepto %s se sigue aceptando',
    async (concepto) => {
      const cliente = await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.lunes.id], monto: '42.00' });
      const fila = filaPagoValida(
        e.A.id,
        { alumnoId: cliente.alumnoId, matriculaId: cliente.matriculaId, usuarioId: e.secretariaA.id },
        {},
        { concepto },
      );

      await insertarPago(rol, e.A.id, fila);

      expect((await leerPagos(e.A.id)).find((p) => p.id === fila['id'])?.concepto).toBe(concepto);
    },
  );

  it('criterio 1 (control): un EGRESO EGRESO_MENOR en efectivo sigue aceptándose, sin pago de entrenador', async () => {
    const menor = filaEgresoValida(caja.id, e.secretariaA.id, await siguienteNumeroDeCaja(e.A.id, caja.id));
    await ejecutarPasos(rol, e.A.id, [pasoDeInsertarMovimiento(e.A.id, menor)]);

    expect((await leerMovimientos(e.A.id)).find((fila) => fila.id === menor['id'])).toMatchObject({
      tipo: 'EGRESO',
      concepto: 'EGRESO_MENOR',
    });
  });
});
