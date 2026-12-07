// spec: 019-pagos-entrenadores (pruebas protegidas)
// A3 (019), aprobado por Bryan el 07/12/2026: las dos pruebas de RLS del bloque «como dueño y como app» se saltan su variante «propietario» cuando el dueño de la base
// es superusuario (la integración continua): PostgreSQL nunca aplica la RLS a un superusuario, aunque esté forzada. La variante «app» corre en todos los entornos y la
// de «propietario», donde el dueño no es superusuario. No cambia ninguna aserción.
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import {
  AL_BORRAR,
  columnasDe,
  indicesDe,
  llavesForaneasDe,
  politicasDe,
  privilegiosDeColumna,
  privilegiosDeTabla,
  rlsDe,
  triggersDe,
} from '../../utilidades/catalogo-evaluaciones';
import { type CajaDePrueba, crearCajaDePrueba, enLima, filaEgresoValida, HOY } from '../../utilidades/caja';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  actualizarPagoCrudo,
  ANULADO_EN,
  type ColumnasDePagoEntrenador,
  CONSTRAINT_CLAVE_UNICA,
  CONSTRAINT_MOVIMIENTO_UNICO,
  crearEntrenadorDePrueba,
  errorDe,
  exigirTablaDePagosEntrenadores,
  filaDePagoDesdeCaja,
  filaDePagoExterno,
  filaDeEgresoDePago,
  insertarPagoCrudo,
  leerPagoEntrenador,
  leerPagosEntrenadores,
  pasoDeInsertarMovimiento,
  REGISTRADO_EN,
  sembrarPagoDesdeCaja,
  sembrarPagoExterno,
  siguienteNumeroDeCaja,
  TABLA_PAGOS_ENTRENADORES as TABLA,
  TRIGGER_COHERENTE,
} from '../../utilidades/pagos-entrenadores';
import { problemasDeLaPolitica } from '../../utilidades/politicas';
import { esSuperusuario } from '../../utilidades/ronda5';
import { type UsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 2 (crítico, RN-31, RN-35, 9.1, D-23): la migración `<marca>_pagos_entrenadores` crea los tipos `origen_pago_entrenador` (`DESDE_CAJA`, `EXTERNO`) y
// `estado_pago_entrenador` (`CANCELADO`, `ANULADO`) y la tabla `pagos_entrenadores` con `id`, `academia_id`, `entrenador_id`, `periodo date`, `monto numeric(10,2)`,
// `fecha_pago date`, `concepto text`, `origen`, `movimiento_caja_id uuid` nula, `estado` (por omisión `CANCELADO`), `registrado_por`, `registrado_en timestamptz(3)`,
// `anulado_por`, `anulado_en` y `motivo_anulacion` nulas, `clave_idempotencia uuid` y `actualizado_en`, con: únicos `(academia_id, id)`,
// `pagos_entrenadores_academia_id_clave_idempotencia_key` y `pagos_entrenadores_academia_id_movimiento_caja_id_key`; índice `(academia_id, entrenador_id, periodo)`;
// llaves compuestas, sin cascada, a `academias`, a `usuarios` (`entrenador_id`, `registrado_por`, `anulado_por`) y a `movimientos_caja (academia_id, id)`; CHECK de
// `monto`, `periodo`, `fecha_pago`, `concepto`, `movimiento_caja_id` ⇔ `DESDE_CAJA` y la anulación; RLS activada y forzada con políticas de SELECT, INSERT y UPDATE de la
// forma del criterio 132 de 001, sin DELETE; `aquagestion_app`: SELECT, INSERT y UPDATE solo de `estado`, `anulado_por`, `anulado_en`, `motivo_anulacion` y `actualizado_en`.
// Como app y como dueño: cada CHECK con su borde, dos pagos con el mismo movimiento (23505), otra academia (23503), y, como app, DELETE y UPDATE de `monto`,
// `entrenador_id`, `periodo` o `academia_id` (42501); con la academia A, ninguna fila de B se lee ni se cambia.
// Lecturas estrictas elegidas: (1) lo de catálogo se lee del catálogo, las llaves por pares columna -> columna sin depender del orden, y el comportamiento, como dueño y
// como app; (2) «con su borde» se prueba con un valor justo dentro y otro justo fuera; (3) un CHECK que se prueba solo (monto, periodo, fecha, concepto, anulación) debe
// rechazar con 23514 por una restricción que no es el trigger `pagos_entrenadores_coherente` (que no juzga esos valores); las combinaciones que el trigger del criterio 3
// también ve (un pago desde caja con fecha distinta de la de su caja) solo exigen 23514 y que no quede nada; (4) un `INSERT` en otra academia con el contexto de A lo
// rechaza la RLS (42501), también al dueño porque la RLS está forzada; (5) las columnas de un `UPDATE` que la app no puede cambiar responden 42501 antes que cualquier
// trigger. Los dos triggers y el rechazo de lo que los CHECK dejan pasar están en `modelo-triggers.test.ts`.

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];

/** A3: a un dueño superusuario PostgreSQL no le aplica la RLS, ni forzada; con él, estas pruebas no pueden observarla. */
const MOTIVO_SIN_RLS =
  'el dueño de la base es superusuario y PostgreSQL no le aplica la RLS: corre como app y donde el dueño no lo es';
const duenoSinRls = async (rol: RolPruebas): Promise<boolean> => rol === 'propietario' && (await esSuperusuario());

describe('criterio 2: la tabla y sus tipos existen', () => {
  it('criterio 2: pagos_entrenadores, origen_pago_entrenador y estado_pago_entrenador están en public (la migración de la 019 está aplicada)', async () => {
    await exigirTablaDePagosEntrenadores();
  });

  it.each([
    ['origen_pago_entrenador', ['DESDE_CAJA', 'EXTERNO']],
    ['estado_pago_entrenador', ['ANULADO', 'CANCELADO']],
  ])('criterio 2: el tipo %s tiene exactamente los valores del contrato', async (tipo, esperado) => {
    await exigirTablaDePagosEntrenadores();
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT e.enumlabel::text AS valor FROM pg_catalog.pg_enum e
        WHERE e.enumtypid = ('public.' || $1)::pg_catalog.regtype ORDER BY e.enumlabel`,
      [tipo],
    );

    expect((rows as { valor: string }[]).map((fila) => fila.valor)).toEqual(esperado);
  });
});

describe('criterio 2: columnas, claves, únicos, índice, llaves y CHECK', () => {
  beforeEach(exigirTablaDePagosEntrenadores);

  it('criterio 2: tiene las columnas de la spec con su tipo y su nulabilidad, el id nace con gen_random_uuid() y el estado con CANCELADO', async () => {
    const columnas = await columnasDe(TABLA);
    const marca = /^timestamp(\(3\))? with time zone$/;
    const marca3 = /^timestamp\(3\) with time zone$/;
    const esperado: Record<string, { tipo: RegExp; obligatoria: boolean }> = {
      id: { tipo: /^uuid$/, obligatoria: true },
      academia_id: { tipo: /^uuid$/, obligatoria: true },
      entrenador_id: { tipo: /^uuid$/, obligatoria: true },
      periodo: { tipo: /^date$/, obligatoria: true },
      monto: { tipo: /^numeric\(10,2\)$/, obligatoria: true },
      fecha_pago: { tipo: /^date$/, obligatoria: true },
      concepto: { tipo: /^text$/, obligatoria: true },
      origen: { tipo: /^(public\.)?origen_pago_entrenador$/, obligatoria: true },
      movimiento_caja_id: { tipo: /^uuid$/, obligatoria: false },
      estado: { tipo: /^(public\.)?estado_pago_entrenador$/, obligatoria: true },
      registrado_por: { tipo: /^uuid$/, obligatoria: true },
      registrado_en: { tipo: marca3, obligatoria: true },
      anulado_por: { tipo: /^uuid$/, obligatoria: false },
      anulado_en: { tipo: marca3, obligatoria: false },
      motivo_anulacion: { tipo: /^text$/, obligatoria: false },
      clave_idempotencia: { tipo: /^uuid$/, obligatoria: true },
      actualizado_en: { tipo: marca, obligatoria: true },
    };

    for (const [nombre, regla] of Object.entries(esperado)) {
      const columna = columnas.get(nombre);
      expect(columna, `falta la columna ${nombre}`).toBeDefined();
      expect(columna?.tipo, `tipo de ${nombre}`).toMatch(regla.tipo);
      expect(columna?.obligatoria, `${nombre} obligatoria`).toBe(regla.obligatoria);
    }
    expect(columnas.get('id')?.por_defecto).toMatch(/gen_random_uuid\(\)/);
    expect(columnas.get('estado')?.por_defecto).toMatch(/'CANCELADO'/);
    const demas = [...columnas.values()].filter(
      (columna) => !(columna.columna in esperado) && columna.obligatoria && columna.por_defecto === null,
    );
    expect(
      demas.map((columna) => columna.columna),
      'columnas obligatorias que la spec no pide',
    ).toEqual([]);
  });

  it('criterio 2: tiene su clave primaria (id) y academia_id apunta a academias(id) con RESTRICT', async () => {
    const indices = await indicesDe(TABLA);
    const haciaAcademias = (await llavesForaneasDe(TABLA)).filter((llave) => llave.destino === 'academias');

    expect(indices.find((indice) => indice.primaria)?.columnas).toEqual(['id']);
    expect(haciaAcademias.map((llave) => llave.columnas)).toEqual([['academia_id']]);
    expect(haciaAcademias[0]?.destinos).toEqual(['id']);
    expect(haciaAcademias[0]?.al_borrar, 'ON DELETE RESTRICT').toBe('r');
  });

  it('criterio 2: tiene los únicos (academia_id, id), pagos_entrenadores_academia_id_clave_idempotencia_key y pagos_entrenadores_academia_id_movimiento_caja_id_key', async () => {
    const unicos = (await indicesDe(TABLA)).filter((i) => i.unico && !i.primaria);

    expect(
      unicos.some((i) => i.parcial === null && i.columnas.join(',') === 'academia_id,id'),
      'falta UNIQUE (academia_id, id)',
    ).toBe(true);
    const clave = unicos.find((i) => i.nombre === CONSTRAINT_CLAVE_UNICA);
    expect(clave, `falta ${CONSTRAINT_CLAVE_UNICA}`).toBeDefined();
    expect(clave?.columnas).toEqual(['academia_id', 'clave_idempotencia']);
    expect(clave?.parcial).toBeNull();
    const movimiento = unicos.find((i) => i.nombre === CONSTRAINT_MOVIMIENTO_UNICO);
    expect(movimiento, `falta ${CONSTRAINT_MOVIMIENTO_UNICO}`).toBeDefined();
    expect(movimiento?.columnas).toEqual(['academia_id', 'movimiento_caja_id']);
    expect(movimiento?.parcial).toBeNull();
    expect(
      unicos.some((i) => i.columnas.join(',') === 'id'),
      'id no puede ser único global',
    ).toBe(false);
  });

  it('criterio 2: tiene el índice (academia_id, entrenador_id, periodo)', async () => {
    const indice = (await indicesDe(TABLA)).find((i) => i.columnas.join(',') === 'academia_id,entrenador_id,periodo');

    expect(indice, 'falta el índice (academia_id, entrenador_id, periodo)').toBeDefined();
    expect(indice?.unico, 'no es único: un entrenador puede tener varios pagos del mismo periodo (DR-6)').toBe(false);
  });

  it('criterio 2: las llaves hacia otras tablas son compuestas con academia_id (usuarios: entrenador_id, registrado_por y anulado_por; movimientos_caja) y ninguna borra en cascada', async () => {
    const llaves = (await llavesForaneasDe(TABLA))
      .filter((llave) => llave.destino !== 'academias')
      .map((llave) => {
        const pares = llave.columnas.map((columna, i) => `${columna}->${llave.destinos[i] ?? '?'}`).sort();
        return `${llave.destino}: ${pares.join(',')}`;
      })
      .sort();

    expect(llaves).toEqual(
      [
        'usuarios: academia_id->academia_id,entrenador_id->id',
        'usuarios: academia_id->academia_id,registrado_por->id',
        'usuarios: academia_id->academia_id,anulado_por->id',
        'movimientos_caja: academia_id->academia_id,movimiento_caja_id->id',
      ].sort(),
    );
    for (const llave of await llavesForaneasDe(TABLA)) {
      expect(['a', 'r'], `${llave.nombre} no borra en cascada (ON DELETE ${llave.al_borrar})`).toContain(
        llave.al_borrar,
      );
    }
  });

  it('criterio 2: tiene CHECK sobre monto, periodo, fecha_pago, concepto, movimiento_caja_id y la anulación', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.pg_get_constraintdef(c.oid) AS definicion
         FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'public.pagos_entrenadores'::pg_catalog.regclass AND c.contype = 'c'`,
    );
    const definiciones = (rows as { definicion: string }[]).map((fila) => fila.definicion).join('\n');

    for (const columna of [
      'monto',
      'periodo',
      'fecha_pago',
      'registrado_en',
      'concepto',
      'origen',
      'movimiento_caja_id',
      'estado',
      'anulado_por',
      'anulado_en',
      'motivo_anulacion',
    ]) {
      expect(definiciones, `un CHECK menciona ${columna}`).toMatch(new RegExp(`\\b${columna}\\b`));
    }
    expect(definiciones, 'la fecha de pago se compara con la fecha de Lima').toMatch(/America\/Lima/);
  });
});

describe('criterio 2: RLS activada y forzada, y políticas', () => {
  beforeEach(exigirTablaDePagosEntrenadores);

  it('criterio 2: pagos_entrenadores tiene la RLS activada y forzada', async () => {
    expect(await rlsDe(TABLA)).toEqual([{ activada: true, forzada: true }]);
  });

  it('criterio 2: tiene políticas con la forma exacta de la 001 (criterio 132): SELECT, INSERT y UPDATE, y ninguna de DELETE', async () => {
    const politicas = await politicasDe(TABLA);

    expect(politicas.map((politica) => politica.comando).sort()).toEqual(['a', 'r', 'w']);
    expect(politicas.every((politica) => politica.permisiva)).toBe(true);
    expect(politicas.flatMap(problemasDeLaPolitica)).toEqual([]);
    for (const politica of politicas) {
      expect(`${politica.usando ?? ''} ${politica.comprobando ?? ''}`).toMatch(
        /academia_id\s*=\s*\(?\s*(SELECT )?\s*app_academia_actual\(\)/,
      );
    }
  });
});

describe('criterio 2: privilegios exactos de aquagestion_app sobre pagos_entrenadores', () => {
  beforeEach(exigirTablaDePagosEntrenadores);

  it('criterio 2: tiene SELECT e INSERT, y ni UPDATE de tabla entera, DELETE, TRUNCATE, REFERENCES ni TRIGGER', async () => {
    expect(await privilegiosDeTabla(TABLA)).toEqual({
      SELECT: true,
      INSERT: true,
      UPDATE: false,
      DELETE: false,
      TRUNCATE: false,
      REFERENCES: false,
      TRIGGER: false,
    });
  });

  it('criterio 2: la app puede cambiar exactamente estado, anulado_por, anulado_en, motivo_anulacion y actualizado_en', async () => {
    const { columnas, actualizables, conReferences } = await privilegiosDeColumna(TABLA);

    expect(columnas).toBeGreaterThanOrEqual(17);
    expect([...actualizables].sort()).toEqual(
      ['actualizado_en', 'anulado_en', 'anulado_por', 'estado', 'motivo_anulacion'].sort(),
    );
    for (const nunca of [
      'id',
      'academia_id',
      'entrenador_id',
      'periodo',
      'monto',
      'fecha_pago',
      'concepto',
      'origen',
      'movimiento_caja_id',
      'registrado_por',
      'registrado_en',
      'clave_idempotencia',
    ]) {
      expect(actualizables, `${nunca} no se actualiza`).not.toContain(nunca);
    }
    expect(conReferences).toEqual([]);
  });

  it('criterio 2: la tabla no tiene triggers de DELETE', async () => {
    for (const trigger of await triggersDe(TABLA)) {
      expect(trigger.tipo & AL_BORRAR, `${trigger.nombre} no es de DELETE`).toBeFalsy();
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Comportamiento, como dueño y como app
// ---------------------------------------------------------------------------------------------------------------------

describe.each(ROLES)('criterio 2: CHECK, únicos y llaves de pagos_entrenadores, como %s', (rol) => {
  let e: EscenarioPagos;
  let caja: CajaDePrueba;
  let entrenador: UsuarioDePrueba;
  let entrenadorB: UsuarioDePrueba;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
    caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
    entrenador = await crearEntrenadorDePrueba(e.A.id);
    entrenadorB = await crearEntrenadorDePrueba(e.B.id);
  });
  beforeEach(exigirTablaDePagosEntrenadores);

  /** Un pago EXTERNO válido de A al entrenador de A, registrado por el administrador de A. */
  const fila = (sobre: ColumnasDePagoEntrenador = {}): ColumnasDePagoEntrenador =>
    filaDePagoExterno(entrenador.id, e.adminA.id, sobre);

  const insertar = (columnas: ColumnasDePagoEntrenador) => insertarPagoCrudo(rol, e.A.id, columnas);

  const guardado = async (id: unknown) => leerPagoEntrenador(e.A.id, String(id));

  /** Rechazado con 23514 por un CHECK (no por el trigger de coherencia) y sin dejar ninguna fila. */
  async function rechazadoPorUnCheck(columnas: ColumnasDePagoEntrenador): Promise<void> {
    const antes = (await leerPagosEntrenadores(e.A.id)).length;
    const error = await errorDe(insertar(columnas));

    expect(error, 'el pago inválido se aceptó').toBeDefined();
    expect(error?.code, 'debía fallar con 23514').toBe('23514');
    expect(error?.constraint, 'por un CHECK y no por el trigger de coherencia').not.toBe(TRIGGER_COHERENTE);
    expect(error?.constraint, 'el CHECK tiene nombre').toBeTruthy();
    expect(await leerPagosEntrenadores(e.A.id)).toHaveLength(antes);
  }

  /** Rechazado con `code` (y, si se indica, por esa restricción) y sin dejar ninguna fila. */
  async function rechazado(columnas: ColumnasDePagoEntrenador, code: string, restriccion?: string): Promise<void> {
    const antes = (await leerPagosEntrenadores(e.A.id)).length;
    await expect(insertar(columnas)).rejects.toMatchObject(restriccion ? { code, constraint: restriccion } : { code });
    expect(await leerPagosEntrenadores(e.A.id)).toHaveLength(antes);
  }

  it('criterio 2: un pago externo válido se acepta; sin id ni estado, la base pone un id propio y CANCELADO, y sin movimiento ni anulación', async () => {
    const valida = fila();
    delete valida['id'];
    delete valida['estado'];

    await insertar(valida);

    const pago = (await leerPagosEntrenadores(e.A.id)).find(
      (p) => p.clave_idempotencia === valida['clave_idempotencia'],
    );
    expect(pago).toMatchObject({
      entrenador_id: entrenador.id,
      periodo: '2026-11-01',
      monto: '1200.00',
      fecha_pago: '2026-11-10',
      concepto: 'Sueldo de noviembre',
      origen: 'EXTERNO',
      movimiento_caja_id: null,
      estado: 'CANCELADO',
      registrado_por: e.adminA.id,
      anulado_por: null,
      anulado_en: null,
      motivo_anulacion: null,
    });
    expect(pago?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it.each([
    ['0.00', '0.00'],
    ['0', '0'],
    ['negativo', '-0.01'],
    ['100000.00', '100000.00'],
    ['100000.01', '100000.01'],
    ['un millón', '1000000.00'],
    ['NaN', 'NaN'],
  ])('criterio 2: un monto %s se rechaza con 23514 (un CHECK)', async (_nombre, monto) => {
    await rechazadoPorUnCheck(fila({ monto }));
  });

  it.each([
    ['0.01', '0.01'],
    ['1200.5 (se guarda con dos decimales)', '1200.5'],
    ['99999.99', '99999.99'],
  ])('criterio 2 (límite válido): un monto de %s se acepta', async (_nombre, monto) => {
    const valida = fila({ monto });

    await insertar(valida);

    expect((await guardado(valida['id']))?.monto).toBe(Number(monto).toFixed(2));
  });

  it.each([
    ['2026-11-02 (no es el primer día del mes)', '2026-11-02'],
    ['2026-11-30', '2026-11-30'],
    ['1999-12-01 (anterior a 2000-01-01)', '1999-12-01'],
    ['2101-01-01 (posterior a 2100-12-01)', '2101-01-01'],
  ])('criterio 2: un periodo %s se rechaza con 23514 (un CHECK)', async (_nombre, periodo) => {
    await rechazadoPorUnCheck(fila({ periodo }));
  });

  it.each(['2000-01-01', '2026-11-01', '2026-12-01', '2100-12-01'])(
    'criterio 2 (límite válido): el periodo %s se acepta',
    async (periodo) => {
      const valida = fila({ periodo });

      await insertar(valida);

      expect((await guardado(valida['id']))?.periodo).toBe(periodo);
    },
  );

  it('criterio 2: una fecha de pago anterior a 2000-01-01 se rechaza con 23514, y el 2000-01-01 se acepta', async () => {
    await rechazadoPorUnCheck(fila({ fecha_pago: '1999-12-31' }));
    const valida = fila({ fecha_pago: '2000-01-01' });

    await insertar(valida);

    expect((await guardado(valida['id']))?.fecha_pago).toBe('2000-01-01');
  });

  it('criterio 2: una fecha de pago posterior a 2100-12-31 se rechaza con 23514, y el 2100-12-31 se acepta', async () => {
    const tarde = '2101-01-01T17:00:00.000Z';
    const justo = '2100-12-31T17:00:00.000Z';

    await rechazadoPorUnCheck(fila({ fecha_pago: '2101-01-01', registrado_en: tarde, actualizado_en: tarde }));
    const valida = fila({ fecha_pago: '2100-12-31', registrado_en: justo, actualizado_en: justo });
    await insertar(valida);

    expect((await guardado(valida['id']))?.fecha_pago).toBe('2100-12-31');
  });

  // [registrado_en, fecha_pago, ¿cumple?]: la fecha de pago no puede ser posterior a la fecha de Lima de `registrado_en`. A las 23:59:59.999 del 30/11 en Lima
  // (04:59:59.999Z) ya es el 1/12 en UTC; a las 05:00:00Z es el 1/12 en Lima.
  it.each([
    ['2026-12-01T04:59:59.999Z', '2026-12-01', false],
    ['2026-12-01T04:59:59.999Z', '2026-11-30', true],
    ['2026-12-01T05:00:00.000Z', '2026-12-01', true],
    ['2026-12-01T05:00:00.000Z', '2026-12-02', false],
    ['2027-01-01T04:59:59.999Z', '2027-01-01', false],
    ['2027-01-01T04:59:59.999Z', '2026-12-31', true],
    ['2027-01-01T05:00:00.000Z', '2027-01-01', true],
  ] as const)(
    'criterio 2: registrado_en %s con fecha_pago %s (la fecha de Lima del instante es el tope): cumple = %s',
    async (registradoEn, fechaPago, cumple) => {
      const sobre = { registrado_en: registradoEn, actualizado_en: registradoEn, fecha_pago: fechaPago };
      const valida = fila(sobre);

      if (cumple) {
        await insertar(valida);
        expect((await guardado(valida['id']))?.fecha_pago).toBe(fechaPago);
      } else {
        await rechazadoPorUnCheck(valida);
      }
    },
  );

  it.each([
    ['de 2 caracteres', 'ab'],
    ['de 201 caracteres', 'a'.repeat(201)],
    ['vacío', ''],
    ['de solo espacios', '     '],
    ['de solo tabulaciones', '\t\t\t'],
    ['con un salto de línea', 'Sueldo\nde noviembre'],
    ['con un retorno de carro', 'Sueldo\rde noviembre'],
    ['con un retorno y un salto de línea', 'Sueldo\r\nde noviembre'],
  ])('criterio 2: un concepto %s se rechaza con 23514 (un CHECK)', async (_nombre, concepto) => {
    await rechazadoPorUnCheck(fila({ concepto }));
  });

  it.each([
    ['de 3 caracteres', 'abc'],
    ['de 200 caracteres', 'a'.repeat(200)],
    ['de 200 caracteres de 2 bytes cada uno (se cuentan caracteres, no bytes)', 'ñ'.repeat(200)],
    ['con espacios y tildes en medio', 'Adelanto de la quincena (clases particulares)'],
  ])('criterio 2 (límite válido): un concepto %s se acepta', async (_nombre, concepto) => {
    const valida = fila({ concepto });

    await insertar(valida);

    expect((await guardado(valida['id']))?.concepto).toBe(concepto);
  });

  it('criterio 2: DESDE_CAJA sin movimiento_caja_id se rechaza con 23514 y no queda nada', async () => {
    const antes = (await leerPagosEntrenadores(e.A.id)).length;
    const error = await errorDe(
      insertar(fila({ origen: 'DESDE_CAJA', movimiento_caja_id: null, fecha_pago: HOY, monto: '300.00' })),
    );

    expect(error?.code).toBe('23514');
    expect(await leerPagosEntrenadores(e.A.id)).toHaveLength(antes);
  });

  it('criterio 2: EXTERNO con movimiento_caja_id se rechaza con 23514 (un CHECK) y no queda nada', async () => {
    const menor = filaEgresoValida(caja.id, e.secretariaA.id, await siguienteNumeroDeCaja(e.A.id, caja.id));
    const antes = (await leerPagosEntrenadores(e.A.id)).length;

    const error = await errorDe(
      insertarPagoCrudo(rol, e.A.id, fila({ origen: 'EXTERNO', movimiento_caja_id: menor['id'] }), [
        pasoDeInsertarMovimiento(e.A.id, menor),
      ]),
    );

    expect(error?.code).toBe('23514');
    expect(error?.constraint).not.toBe(TRIGGER_COHERENTE);
    expect(await leerPagosEntrenadores(e.A.id)).toHaveLength(antes);
    expect(
      await ejecutarComo('propietario', 'SELECT 1 FROM movimientos_caja WHERE id = $1::uuid', [menor['id']], {
        academiaId: e.A.id,
      }).then((r) => r.rowCount),
      'la transacción completa se revirtió (también el movimiento)',
    ).toBe(0);
  });

  it('criterio 2: DESDE_CAJA con una fecha de pago distinta de la fecha de Lima de registrado_en se rechaza con 23514 y no queda nada (tampoco su egreso)', async () => {
    const numero = await siguienteNumeroDeCaja(e.A.id, caja.id);
    const egreso = filaDeEgresoDePago(caja.id, e.secretariaA.id, numero);
    const antes = (await leerPagosEntrenadores(e.A.id)).length;

    const error = await errorDe(
      insertarPagoCrudo(
        rol,
        e.A.id,
        filaDePagoDesdeCaja(entrenador.id, e.secretariaA.id, egreso['id'] as string, { fecha_pago: '2026-11-10' }),
        [pasoDeInsertarMovimiento(e.A.id, egreso)],
      ),
    );

    expect(error?.code).toBe('23514');
    expect(await leerPagosEntrenadores(e.A.id)).toHaveLength(antes);
    expect(
      await ejecutarComo('propietario', 'SELECT 1 FROM movimientos_caja WHERE id = $1::uuid', [egreso['id']], {
        academiaId: e.A.id,
      }).then((r) => r.rowCount),
    ).toBe(0);
  });

  it('criterio 2 (control): un pago DESDE_CAJA con su egreso, su fecha de caja y el movimiento_caja_id se acepta', async () => {
    const numero = await siguienteNumeroDeCaja(e.A.id, caja.id);
    const egreso = filaDeEgresoDePago(caja.id, e.secretariaA.id, numero);
    const pago = filaDePagoDesdeCaja(entrenador.id, e.secretariaA.id, egreso['id'] as string);

    await insertarPagoCrudo(rol, e.A.id, pago, [pasoDeInsertarMovimiento(e.A.id, egreso)]);

    expect(await guardado(pago['id'])).toMatchObject({
      origen: 'DESDE_CAJA',
      movimiento_caja_id: egreso['id'],
      fecha_pago: HOY,
      monto: '300.00',
    });
  });

  // La anulación (UPDATE): las tres columnas llenas si y solo si `ANULADO`; motivo de 3 a 200 con un carácter visible; `anulado_en` no anterior a `registrado_en`.
  describe('la anulación', () => {
    const anulacion = (sobre: ColumnasDePagoEntrenador = {}): ColumnasDePagoEntrenador => ({
      estado: 'ANULADO',
      anulado_por: e.adminA.id,
      anulado_en: ANULADO_EN,
      motivo_anulacion: 'Monto equivocado',
      actualizado_en: ANULADO_EN,
      ...sobre,
    });

    /** El `UPDATE` se rechaza con 23514 y la fila no cambia. */
    async function actualizacionRechazada(cambios: ColumnasDePagoEntrenador, que: string): Promise<void> {
      const pago = await sembrarPagoExterno(e.A.id, entrenador.id, e.adminA.id);
      const antes = await leerPagoEntrenador(e.A.id, pago.id);

      const error = await errorDe(actualizarPagoCrudo(rol, e.A.id, pago.id, cambios));

      expect(error?.code, `${que}: debía fallar con 23514`).toBe('23514');
      expect(await leerPagoEntrenador(e.A.id, pago.id), `${que}: la fila no cambió`).toEqual(antes);
    }

    it('criterio 2: una anulación completa se acepta (estado ANULADO con quién, cuándo y por qué)', async () => {
      const pago = await sembrarPagoExterno(e.A.id, entrenador.id, e.adminA.id);

      await actualizarPagoCrudo(rol, e.A.id, pago.id, anulacion());

      expect(await leerPagoEntrenador(e.A.id, pago.id)).toMatchObject({
        estado: 'ANULADO',
        anulado_por: e.adminA.id,
        anulado_en: '2026-11-11T17:00:00.000Z',
        motivo_anulacion: 'Monto equivocado',
      });
    });

    it.each([
      [
        'ANULADO sin anulado_por, anulado_en ni motivo',
        { anulado_por: null, anulado_en: null, motivo_anulacion: null },
      ],
      ['ANULADO sin anulado_por', { anulado_por: null }],
      ['ANULADO sin anulado_en', { anulado_en: null }],
      ['ANULADO sin motivo', { motivo_anulacion: null }],
    ] as [string, ColumnasDePagoEntrenador][])('criterio 2: %s se rechaza con 23514', async (nombre, sobre) => {
      await actualizacionRechazada(anulacion(sobre), nombre);
    });

    it.each([
      ['solo anulado_por', { anulado_por: 'ADMIN' }],
      ['solo anulado_en', { anulado_en: ANULADO_EN }],
      ['solo motivo_anulacion', { motivo_anulacion: 'Monto equivocado' }],
      ['las tres columnas', { anulado_por: 'ADMIN', anulado_en: ANULADO_EN, motivo_anulacion: 'Monto equivocado' }],
    ] as [string, ColumnasDePagoEntrenador][])(
      'criterio 2: CANCELADO con la anulación llena (%s) se rechaza con 23514',
      async (nombre, sobre) => {
        const cambios = { ...sobre };
        if (cambios['anulado_por'] === 'ADMIN') cambios['anulado_por'] = e.adminA.id;

        await actualizacionRechazada({ ...cambios, actualizado_en: ANULADO_EN }, nombre);
      },
    );

    it.each([
      ['de 2 caracteres', 'ab'],
      ['de 201 caracteres', 'a'.repeat(201)],
      ['vacío', ''],
      ['de solo espacios', '     '],
    ])('criterio 2: un motivo de anulación %s se rechaza con 23514', async (nombre, motivo) => {
      await actualizacionRechazada(anulacion({ motivo_anulacion: motivo }), `motivo ${nombre}`);
    });

    it.each([
      ['de 3 caracteres', 'abc'],
      ['de 200 caracteres', 'a'.repeat(200)],
    ])('criterio 2 (límite válido): un motivo de anulación %s se acepta', async (_nombre, motivo) => {
      const pago = await sembrarPagoExterno(e.A.id, entrenador.id, e.adminA.id);

      await actualizarPagoCrudo(rol, e.A.id, pago.id, anulacion({ motivo_anulacion: motivo }));

      expect((await leerPagoEntrenador(e.A.id, pago.id))?.motivo_anulacion).toBe(motivo);
    });

    it('criterio 2: anulado_en un milisegundo antes de registrado_en se rechaza con 23514; igual a registrado_en o posterior se acepta', async () => {
      const instante = REGISTRADO_EN.getTime();
      await actualizacionRechazada(
        anulacion({ anulado_en: new Date(instante - 1), actualizado_en: new Date(instante - 1) }),
        'un milisegundo antes',
      );
      const igual = await sembrarPagoExterno(e.A.id, entrenador.id, e.adminA.id);
      const despues = await sembrarPagoExterno(e.A.id, entrenador.id, e.adminA.id);

      await actualizarPagoCrudo(
        rol,
        e.A.id,
        igual.id,
        anulacion({ anulado_en: REGISTRADO_EN, actualizado_en: REGISTRADO_EN }),
      );
      await actualizarPagoCrudo(rol, e.A.id, despues.id, anulacion({ anulado_en: new Date(instante + 1) }));

      expect((await leerPagoEntrenador(e.A.id, igual.id))?.anulado_en).toBe('2026-11-11T15:00:00.000Z');
      expect((await leerPagoEntrenador(e.A.id, despues.id))?.anulado_en).toBe('2026-11-11T15:00:00.001Z');
    });
  });

  it('criterio 2: la misma clave de idempotencia en la misma academia responde 23505 por su único, y en la otra academia se acepta', async () => {
    const clave = randomUUID();
    await insertar(fila({ clave_idempotencia: clave }));

    await rechazado(fila({ clave_idempotencia: clave }), '23505', CONSTRAINT_CLAVE_UNICA);
    const enB = filaDePagoExterno(entrenadorB.id, e.adminB.id, { clave_idempotencia: clave });
    await insertarPagoCrudo(rol, e.B.id, enB);

    expect((await leerPagosEntrenadores(e.B.id)).some((p) => p.id === enB['id'])).toBe(true);
  });

  it('criterio 2: dos pagos con el mismo movimiento de caja responden 23505 por pagos_entrenadores_academia_id_movimiento_caja_id_key (un egreso es de un solo pago)', async () => {
    const primero = await sembrarPagoDesdeCaja(e.A.id, entrenador.id, e.secretariaA.id, caja);
    const antes = (await leerPagosEntrenadores(e.A.id)).length;

    await rechazado(
      filaDePagoDesdeCaja(entrenador.id, e.secretariaA.id, primero.movimientoCajaId!),
      '23505',
      CONSTRAINT_MOVIMIENTO_UNICO,
    );

    expect(await leerPagosEntrenadores(e.A.id)).toHaveLength(antes);
  });

  it('criterio 2: varios pagos externos (sin movimiento) del mismo entrenador y del mismo periodo se aceptan (DR-6)', async () => {
    const a = fila({ concepto: 'Primera quincena' });
    const b = fila({ concepto: 'Segunda quincena' });

    await insertar(a);
    await insertar(b);

    expect((await guardado(a['id']))?.periodo).toBe((await guardado(b['id']))?.periodo);
  });

  it('criterio 2: un entrenador o quien registra de otra academia, o inexistente, se rechaza con 23503 (llave compuesta con academia_id)', async () => {
    for (const sobre of [
      { entrenador_id: entrenadorB.id },
      { entrenador_id: randomUUID() },
      { registrado_por: e.adminB.id },
      { registrado_por: randomUUID() },
    ]) {
      await rechazado(fila(sobre), '23503');
    }
  });

  it('criterio 2: un movimiento_caja_id inexistente con DESDE_CAJA se rechaza con 23503 (el trigger no lo ve y no juzga)', async () => {
    await rechazado(
      filaDePagoDesdeCaja(entrenador.id, e.secretariaA.id, randomUUID(), { clave_idempotencia: randomUUID() }),
      '23503',
    );
  });

  it('criterio 2: anulado_por de otra academia o inexistente se rechaza con 23503 y la fila no cambia', async () => {
    const pago = await sembrarPagoExterno(e.A.id, entrenador.id, e.adminA.id);
    const antes = await leerPagoEntrenador(e.A.id, pago.id);

    for (const anuladoPor of [e.adminB.id, randomUUID()]) {
      const error = await errorDe(
        actualizarPagoCrudo(rol, e.A.id, pago.id, {
          estado: 'ANULADO',
          anulado_por: anuladoPor,
          anulado_en: ANULADO_EN,
          motivo_anulacion: 'Monto equivocado',
          actualizado_en: ANULADO_EN,
        }),
      );
      expect(error?.code, `anulado_por ${anuladoPor}`).toBe('23503');
    }
    expect(await leerPagoEntrenador(e.A.id, pago.id)).toEqual(antes);
  });

  it('criterio 2: con el contexto de A, un INSERT con la academia B se rechaza con 42501 (RLS) y B no gana ninguna fila', async ({
    skip,
  }) => {
    if (await duenoSinRls(rol)) skip(MOTIVO_SIN_RLS);
    const antesB = await leerPagosEntrenadores(e.B.id);

    const error = await errorDe(insertar(filaDePagoExterno(entrenadorB.id, e.adminB.id, { academia_id: e.B.id })));

    expect(error?.code).toBe('42501');
    expect(await leerPagosEntrenadores(e.B.id)).toEqual(antesB);
  });

  it('criterio 2: con la academia A en el contexto, ninguna fila de B se lee ni se cambia', async ({ skip }) => {
    if (await duenoSinRls(rol)) skip(MOTIVO_SIN_RLS);
    const deA = await sembrarPagoExterno(e.A.id, entrenador.id, e.adminA.id);
    const deB = await sembrarPagoExterno(e.B.id, entrenadorB.id, e.adminB.id);
    const antesB = await leerPagosEntrenadores(e.B.id);

    const lecturaDeA = await ejecutarComo(rol, 'SELECT id FROM pagos_entrenadores ORDER BY id', [], {
      academiaId: e.A.id,
    });
    const lecturaDeB = await ejecutarComo(rol, 'SELECT id FROM pagos_entrenadores ORDER BY id', [], {
      academiaId: e.B.id,
    });
    const cambioDeB = await ejecutarComo(
      rol,
      `UPDATE pagos_entrenadores SET actualizado_en = actualizado_en WHERE id = $1::uuid`,
      [deB.id],
      { academiaId: e.A.id },
    );
    const sinContexto = await ejecutarComo(rol, 'SELECT id FROM pagos_entrenadores');

    const idsDeA = (lecturaDeA.rows as { id: string }[]).map((r) => r.id);
    const idsDeB = (lecturaDeB.rows as { id: string }[]).map((r) => r.id);
    expect(idsDeA).toContain(deA.id);
    expect(idsDeA, 'A no ve ninguna fila de B').not.toContain(deB.id);
    expect(idsDeB).toContain(deB.id);
    expect(idsDeB, 'B no ve ninguna fila de A').not.toContain(deA.id);
    expect(cambioDeB.rowCount, 'el UPDATE de una fila de B con el contexto de A no afecta ninguna fila').toBe(0);
    expect(sinContexto.rows, 'sin contexto no se ve ninguna fila').toEqual([]);
    expect(await leerPagosEntrenadores(e.B.id)).toEqual(antesB);
  });
});

describe('criterio 2: privilegios y RLS de pagos_entrenadores como aquagestion_app', () => {
  let e: EscenarioPagos;
  let entrenador: UsuarioDePrueba;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
    entrenador = await crearEntrenadorDePrueba(e.A.id);
  });
  beforeEach(exigirTablaDePagosEntrenadores);

  it('criterio 2: DELETE, TRUNCATE y el UPDATE de monto, entrenador_id, periodo, academia_id y de las demás columnas congeladas fallan con 42501, y la fila queda como estaba', async () => {
    const pago = await sembrarPagoExterno(e.A.id, entrenador.id, e.adminA.id);
    const antes = await leerPagosEntrenadores(e.A.id);

    await expect(
      ejecutarComo('app', 'DELETE FROM pagos_entrenadores WHERE id = $1::uuid', [pago.id], { academiaId: e.A.id }),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(ejecutarComo('app', 'TRUNCATE pagos_entrenadores', [], { academiaId: e.A.id })).rejects.toMatchObject({
      code: '42501',
    });
    for (const [columna, valor, tipo] of [
      ['monto', '1.00', 'numeric'],
      ['entrenador_id', randomUUID(), 'uuid'],
      ['periodo', '2026-10-01', 'date'],
      ['academia_id', e.B.id, 'uuid'],
      ['fecha_pago', '2026-11-09', 'date'],
      ['concepto', 'Otro concepto', 'text'],
      ['origen', 'DESDE_CAJA', 'origen_pago_entrenador'],
      ['movimiento_caja_id', randomUUID(), 'uuid'],
      ['registrado_por', e.adminA2.id, 'uuid'],
      ['registrado_en', enLima(HOY, '09:00').toISOString(), 'timestamptz'],
      ['clave_idempotencia', randomUUID(), 'uuid'],
      ['id', randomUUID(), 'uuid'],
    ] as const) {
      await expect(
        ejecutarComo(
          'app',
          `UPDATE pagos_entrenadores SET ${columna} = $2::${tipo} WHERE id = $1::uuid`,
          [pago.id, valor],
          { academiaId: e.A.id },
        ),
        `UPDATE de ${columna}`,
      ).rejects.toMatchObject({ code: '42501' });
    }

    expect(await leerPagosEntrenadores(e.A.id)).toEqual(antes);
  });
});
