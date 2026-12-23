// spec: 040-cierre-caja (pruebas protegidas)
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { urlPropietarioPruebas } from '../../utilidades/base-datos';
import { COLUMNAS_DE_DESGLOSE, CLAVES_DESGLOSE, desgloseDe } from '../../utilidades/caja';

// Criterio 1 (crítico, D-17, D-43): la migración `<marca>_cierre_por_metodo` agrega a `cierres_caja` las columnas de «Cambios al modelo de datos», sin
// valor por defecto al terminar. Se aplica sobre una base con cierres de ejemplo (cuadrados, con diferencia, con céntimos sueltos y reabiertos) y los
// deja cumpliendo todos los `CHECK`, según «Cierres que ya existen»: Yape y transferencia declarados igual a lo que entró; el desglose, con los billetes
// más grandes posibles; quien recibió, «Sin registro»; si lo contado tenía céntimos sueltos, se baja al múltiplo de 0.10 y se recalcula la diferencia,
// con observación. Los nombres y el sentido de `monto_declarado` y `diferencia` (los del efectivo) no cambian.
// La prueba crea una base temporal propia en el mismo servidor, le aplica las migraciones anteriores, siembra los cierres con la forma de hoy y aplica
// la migración de la 040 (así corre con un dueño que no es superusuario, como en la nube, y con la RLS forzada).

const RAIZ = path.resolve(__dirname, '..', '..', '..', 'prisma', 'migrations');
const SUFIJO = /^\d{14}_cierre_por_metodo$/;

const COLUMNAS_DE_DINERO_NUEVAS = [
  'declarado_yape',
  'declarado_transferencia',
  'diferencia_yape',
  'diferencia_transferencia',
];

const CHECKS_DESPUES = [
  'cierres_caja_desglose_cuadra',
  'cierres_caja_desglose_valido',
  'cierres_caja_diferencia_con_observacion',
  'cierres_caja_diferencia_cuadra',
  'cierres_caja_diferencia_transferencia_cuadra',
  'cierres_caja_diferencia_yape_cuadra',
  'cierres_caja_esperado_cuadra',
  'cierres_caja_montos_finitos',
  'cierres_caja_montos_no_negativos',
  'cierres_caja_movimientos_hasta_valido',
  'cierres_caja_numero_positivo',
  'cierres_caja_reapertura_completa',
  'cierres_caja_reapertura_posterior',
  'cierres_caja_recibido_por_valido',
];

interface Ejemplo {
  nombre: string;
  inicial: string;
  ingresosEfectivo: string;
  yape: string;
  transferencia: string;
  egresos: string;
  declarado: string;
  observacion: string | null;
  /** Lo que debe quedar después de migrar. */
  declaradoDespues: string;
  diferenciaDespues: string;
  /** `'igual'`: la observación no cambia; `'alguna'`: se le pone una (no había). */
  observacionDespues: 'igual' | 'alguna';
  reabierto?: boolean;
  /** Los cierres de la misma caja comparten `caja`; `numero` los distingue. */
  caja?: string;
  numero?: number;
}

const BASE = { inicial: '100.00', ingresosEfectivo: '42.00', yape: '88.00', transferencia: '120.00', egresos: '15.50' };
const SIN_MOVIMIENTOS = { ingresosEfectivo: '0.00', yape: '0.00', transferencia: '0.00', egresos: '0.00' };

const EJEMPLOS: readonly Ejemplo[] = [
  {
    nombre: 'cuadrado',
    ...BASE,
    declarado: '126.50',
    observacion: null,
    declaradoDespues: '126.50',
    diferenciaDespues: '0.00',
    observacionDespues: 'igual',
  },
  {
    nombre: 'con faltante',
    ...BASE,
    declarado: '122.00',
    observacion: 'Faltó el vuelto',
    declaradoDespues: '122.00',
    diferenciaDespues: '-4.50',
    observacionDespues: 'igual',
  },
  {
    nombre: 'con sobrante de 0.50',
    ...BASE,
    declarado: '127.00',
    observacion: 'Sobró una moneda',
    declaradoDespues: '127.00',
    diferenciaDespues: '0.50',
    observacionDespues: 'igual',
  },
  {
    nombre: 'con céntimos sueltos que cuadraba (99.95)',
    ...SIN_MOVIMIENTOS,
    inicial: '99.95',
    declarado: '99.95',
    observacion: null,
    declaradoDespues: '99.90',
    diferenciaDespues: '-0.05',
    observacionDespues: 'alguna',
  },
  {
    nombre: 'con céntimos sueltos y ya con observación (126.47)',
    ...BASE,
    declarado: '126.47',
    observacion: 'Faltaron tres céntimos',
    declaradoDespues: '126.40',
    diferenciaDespues: '-0.10',
    observacionDespues: 'igual',
  },
  {
    nombre: 'con céntimos sueltos que al bajar queda cuadrando (100.05)',
    ...SIN_MOVIMIENTOS,
    inicial: '100.00',
    declarado: '100.05',
    observacion: 'Sobraron cinco céntimos',
    declaradoDespues: '100.00',
    diferenciaDespues: '0.00',
    observacionDespues: 'igual',
  },
  {
    nombre: 'con un solo céntimo (0.01)',
    ...SIN_MOVIMIENTOS,
    inicial: '0.01',
    declarado: '0.01',
    observacion: null,
    declaradoDespues: '0.00',
    diferenciaDespues: '-0.01',
    observacionDespues: 'alguna',
  },
  {
    nombre: 'en cero',
    ...SIN_MOVIMIENTOS,
    inicial: '0.00',
    declarado: '0.00',
    observacion: null,
    declaradoDespues: '0.00',
    diferenciaDespues: '0.00',
    observacionDespues: 'igual',
  },
  {
    nombre: 'con una de cada denominación (388.80)',
    ...SIN_MOVIMIENTOS,
    inicial: '388.80',
    declarado: '388.80',
    observacion: null,
    declaradoDespues: '388.80',
    diferenciaDespues: '0.00',
    observacionDespues: 'igual',
  },
  {
    nombre: 'con dos billetes de 20, dos monedas de 2 y dos de 0.20 (44.40)',
    ...SIN_MOVIMIENTOS,
    inicial: '44.40',
    declarado: '44.40',
    observacion: null,
    declaradoDespues: '44.40',
    diferenciaDespues: '0.00',
    observacionDespues: 'igual',
  },
  {
    nombre: 'con el monto inicial más alto de hoy (99999.99)',
    ...SIN_MOVIMIENTOS,
    inicial: '99999.99',
    declarado: '99999.99',
    observacion: null,
    declaradoDespues: '99999.90',
    diferenciaDespues: '-0.09',
    observacionDespues: 'alguna',
  },
  {
    nombre: 'reabierto, con céntimos sueltos (el primero de la caja)',
    ...BASE,
    declarado: '126.45',
    observacion: 'Faltaron cinco céntimos',
    declaradoDespues: '126.40',
    diferenciaDespues: '-0.10',
    observacionDespues: 'igual',
    reabierto: true,
    caja: 'con-reapertura',
    numero: 1,
  },
  {
    nombre: 'vigente de una caja que se reabrió (el segundo)',
    ...BASE,
    declarado: '126.50',
    observacion: null,
    declaradoDespues: '126.50',
    diferenciaDespues: '0.00',
    observacionDespues: 'igual',
    caja: 'con-reapertura',
    numero: 2,
  },
  {
    nombre: 'reabierto que cuadraba',
    ...BASE,
    declarado: '126.50',
    observacion: null,
    declaradoDespues: '126.50',
    diferenciaDespues: '0.00',
    observacionDespues: 'igual',
    reabierto: true,
  },
];

const centimos = (monto: string): bigint => BigInt(monto.replace('.', ''));
const texto = (valor: bigint): string => {
  const absoluto = valor < 0n ? -valor : valor;
  return `${valor < 0n ? '-' : ''}${absoluto / 100n}.${(absoluto % 100n).toString().padStart(2, '0')}`;
};

type Fila = Record<string, unknown>;

function urlDeLaBase(nombre: string): string {
  const url = new URL(urlPropietarioPruebas());
  url.pathname = `/${nombre}`;
  return url.toString();
}

async function conCliente<T>(url: string, trabajo: (cliente: pg.Client) => Promise<T>): Promise<T> {
  const cliente = new pg.Client({ connectionString: url });
  await cliente.connect();
  try {
    return await trabajo(cliente);
  } finally {
    await cliente.end();
  }
}

/** `DROP DATABASE … WITH (FORCE)`, reintentando si el autovacuum está conectado (un dueño que no es superusuario no lo puede terminar). */
async function borrarBase(nombre: string): Promise<void> {
  await conCliente(urlDeLaBase('postgres'), async (cliente) => {
    for (let intento = 1; ; intento += 1) {
      try {
        await cliente.query(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`);
        return;
      } catch (error) {
        const codigo = (error as { code?: string }).code;
        if ((codigo !== '42501' && codigo !== '55006') || intento >= 40) throw error;
        await new Promise((resolver) => setTimeout(resolver, 250));
      }
    }
  });
}

/** Siembra, como dueño y con la forma de antes de la 040, una academia, un usuario, sus cajas cerradas y los cierres de ejemplo. */
async function sembrar(cliente: pg.Client): Promise<{ academiaId: string; idsPorNombre: Map<string, string> }> {
  const academiaId = randomUUID();
  const usuarioId = randomUUID();
  const ahora = new Date('2026-11-10T20:00:00.000Z');
  const idsPorNombre = new Map<string, string>();
  await cliente.query('BEGIN');
  await cliente.query("SELECT set_config('app.plataforma', 'si', true), set_config('app.academia_id', $1, true)", [
    academiaId,
  ]);
  await cliente.query(
    `INSERT INTO academias (id, nombre, nombre_corto, estado, creada_en, actualizada_en)
     VALUES ($1::uuid, 'Academia de ejemplo', 'ejemplo-040', 'ACTIVA', $2, $2)`,
    [academiaId, ahora],
  );
  await cliente.query(
    `INSERT INTO usuarios (id, academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave, estado,
                           version_token, intentos_fallidos, creado_en, actualizado_en)
     VALUES ($1::uuid, $2::uuid, '40000001', 'Lucia', 'Benites', 'SECRETARIA', 'hash-inventado', false, 'ACTIVO', 0, 0, $3, $3)`,
    [usuarioId, academiaId, ahora],
  );
  const cajas = new Map<string, string>();
  for (const ejemplo of EJEMPLOS) {
    const claveDeCaja = ejemplo.caja ?? ejemplo.nombre;
    let cajaId = cajas.get(claveDeCaja);
    if (cajaId === undefined) {
      cajaId = randomUUID();
      cajas.set(claveDeCaja, cajaId);
      await cliente.query(
        `INSERT INTO cajas (id, academia_id, fecha, estado, monto_inicial, abierta_por, abierta_en, clave_idempotencia, creado_en, actualizado_en)
         VALUES ($1::uuid, $2::uuid, '2026-11-10', 'CERRADA', $3::numeric, $4::uuid, '2026-11-10T14:00:00.000Z', $5::uuid, $6, $6)`,
        [cajaId, academiaId, ejemplo.inicial, usuarioId, randomUUID(), ahora],
      );
    }
    const esperado = centimos(ejemplo.inicial) + centimos(ejemplo.ingresosEfectivo) - centimos(ejemplo.egresos);
    const diferencia = centimos(ejemplo.declarado) - esperado;
    const id = randomUUID();
    idsPorNombre.set(ejemplo.nombre, id);
    await cliente.query(
      `INSERT INTO cierres_caja (id, academia_id, caja_id, numero, movimientos_hasta, monto_inicial, ingresos_efectivo, ingresos_yape,
                                 ingresos_transferencia, egresos_efectivo, esperado_efectivo, monto_declarado, diferencia, observacion, tardio,
                                 cerrado_por, cerrado_en, clave_idempotencia, reabierto_por, reabierto_en, motivo_reapertura, creado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::smallint, 0, $5::numeric, $6::numeric, $7::numeric, $8::numeric, $9::numeric, $10::numeric,
               $11::numeric, $12::numeric, $13, false, $14::uuid, $15, $16::uuid, $17::uuid, $18::timestamptz, $19, $15)`,
      [
        id,
        academiaId,
        cajaId,
        ejemplo.numero ?? 1,
        ejemplo.inicial,
        ejemplo.ingresosEfectivo,
        ejemplo.yape,
        ejemplo.transferencia,
        ejemplo.egresos,
        texto(esperado),
        ejemplo.declarado,
        texto(diferencia),
        ejemplo.observacion,
        usuarioId,
        ahora,
        randomUUID(),
        ejemplo.reabierto ? usuarioId : null,
        ejemplo.reabierto ? ahora : null,
        ejemplo.reabierto ? 'Se cerró por error' : null,
      ],
    );
  }
  await cliente.query('COMMIT');
  return { academiaId, idsPorNombre };
}

async function leerCierresDe(cliente: pg.Client, academiaId: string): Promise<Map<string, Fila>> {
  await cliente.query('BEGIN');
  await cliente.query("SELECT set_config('app.academia_id', $1, true)", [academiaId]);
  const { rows } = await cliente.query('SELECT * FROM cierres_caja ORDER BY id');
  await cliente.query('COMMIT');
  return new Map((rows as Fila[]).map((fila) => [fila['id'] as string, fila]));
}

describe('criterio 1: la migración <marca>_cierre_por_metodo sobre una base con cierres', () => {
  const base = `aqua_tmp_040_${randomBytes(5).toString('hex')}_pruebas`;
  let falta: string | null = null;
  let antes = new Map<string, Fila>();
  let despues = new Map<string, Fila>();
  let ids = new Map<string, string>();

  beforeAll(async () => {
    const carpetas = fs
      .readdirSync(RAIZ, { withFileTypes: true })
      .filter((entrada) => entrada.isDirectory())
      .map((entrada) => entrada.name)
      .sort();
    const objetivo = carpetas.find((nombre) => SUFIJO.test(nombre));
    const anteriores = objetivo === undefined ? carpetas : carpetas.filter((nombre) => nombre < objetivo);
    const sqlDe = (nombre: string) => fs.readFileSync(path.join(RAIZ, nombre, 'migration.sql'), 'utf8');

    await conCliente(urlDeLaBase('postgres'), async (cliente) => {
      await cliente.query(`CREATE DATABASE "${base}"`);
    });
    await conCliente(urlDeLaBase(base), async (cliente) => {
      for (const nombre of anteriores) await cliente.query(sqlDe(nombre));
      const sembrado = await sembrar(cliente);
      ids = sembrado.idsPorNombre;
      antes = await leerCierresDe(cliente, sembrado.academiaId);
      if (objetivo === undefined) {
        falta = 'Falta la funcionalidad de la 040: no existe la migración <marca>_cierre_por_metodo.';
        return;
      }
      await cliente.query(sqlDe(objetivo));
      despues = await leerCierresDe(cliente, sembrado.academiaId);
    });
  }, 120_000);

  afterAll(async () => {
    await borrarBase(base);
  }, 60_000);

  const exigirMigracion = () => {
    if (falta !== null) throw new Error(falta);
  };
  const consultar = async (sql: string): Promise<Fila[]> => {
    exigirMigracion();
    return conCliente(urlDeLaBase(base), async (cliente) => (await cliente.query(sql)).rows as Fila[]);
  };

  it('criterio 1: hay una sola migración <marca>_cierre_por_metodo', () => {
    const migraciones = fs.readdirSync(RAIZ).filter((nombre) => SUFIJO.test(nombre));

    expect(migraciones, 'falta la migración <marca>_cierre_por_metodo').toHaveLength(1);
  });

  it('criterio 1: cierres_caja gana las once columnas smallint, los cuatro montos numeric(12,2) y recibido_por text, todas NOT NULL y sin valor por defecto', async () => {
    const filas = await consultar(
      `SELECT column_name, data_type, numeric_precision, numeric_scale, is_nullable, column_default
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'cierres_caja'`,
    );
    const porNombre = new Map(filas.map((fila) => [fila['column_name'], fila]));

    for (const columna of Object.values(COLUMNAS_DE_DESGLOSE)) {
      expect(porNombre.get(columna), columna).toMatchObject({
        data_type: 'smallint',
        is_nullable: 'NO',
        column_default: null,
      });
    }
    for (const columna of [...COLUMNAS_DE_DINERO_NUEVAS, 'monto_declarado', 'diferencia']) {
      expect(porNombre.get(columna), columna).toMatchObject({
        data_type: 'numeric',
        numeric_precision: 12,
        numeric_scale: 2,
        is_nullable: 'NO',
        column_default: null,
      });
    }
    expect(porNombre.get('recibido_por')).toMatchObject({
      data_type: 'text',
      is_nullable: 'NO',
      column_default: null,
    });
  });

  it('criterio 1: quedan exactamente los CHECK de la 006 y los nuevos, todos validados (ninguno NOT VALID)', async () => {
    const filas = await consultar(
      `SELECT conname::text AS nombre, convalidated AS validado FROM pg_catalog.pg_constraint
        WHERE conrelid = 'public.cierres_caja'::pg_catalog.regclass AND contype = 'c' ORDER BY conname`,
    );

    expect(filas).toEqual(CHECKS_DESPUES.map((nombre) => ({ nombre, validado: true })));
  });

  it('criterio 1: la RLS de cierres_caja queda activada y forzada al terminar', async () => {
    const filas = await consultar(
      `SELECT relrowsecurity AS activada, relforcerowsecurity AS forzada FROM pg_catalog.pg_class
        WHERE oid = 'public.cierres_caja'::pg_catalog.regclass`,
    );

    expect(filas).toEqual([{ activada: true, forzada: true }]);
  });

  it('criterio 1: no se borra ni se agrega ningún cierre', () => {
    exigirMigracion();

    expect([...despues.keys()].sort()).toEqual([...antes.keys()].sort());
    expect(despues.size).toBe(EJEMPLOS.length);
  });

  it.each(EJEMPLOS)(
    'criterio 1: el cierre $nombre queda con lo contado y su desglose, los tres declarados, «Sin registro» y lo demás igual',
    (ejemplo) => {
      exigirMigracion();
      const id = ids.get(ejemplo.nombre) as string;
      const viejo = antes.get(id) as Fila;
      const nuevo = despues.get(id) as Fila;
      const desglose = desgloseDe(ejemplo.declaradoDespues);

      expect(nuevo['monto_declarado']).toBe(ejemplo.declaradoDespues);
      expect(nuevo['diferencia']).toBe(ejemplo.diferenciaDespues);
      expect(Object.fromEntries(CLAVES_DESGLOSE.map((clave) => [clave, nuevo[COLUMNAS_DE_DESGLOSE[clave]]]))).toEqual(
        desglose,
      );
      expect(nuevo).toMatchObject({
        declarado_yape: ejemplo.yape,
        declarado_transferencia: ejemplo.transferencia,
        diferencia_yape: '0.00',
        diferencia_transferencia: '0.00',
        recibido_por: 'Sin registro',
      });
      if (ejemplo.observacionDespues === 'igual') expect(nuevo['observacion']).toBe(ejemplo.observacion);
      else expect(nuevo['observacion']).toEqual(expect.stringMatching(/\S{3}/));
      const sinCambios = Object.keys(viejo).filter(
        (columna) => !['monto_declarado', 'diferencia', 'observacion'].includes(columna),
      );
      expect(Object.fromEntries(sinCambios.map((columna) => [columna, nuevo[columna]]))).toEqual(
        Object.fromEntries(sinCambios.map((columna) => [columna, viejo[columna]])),
      );
    },
  );
});
