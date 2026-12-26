// spec: 043-pagos-pendientes (pruebas protegidas)
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Criterios 1 y 2 (críticos, D-43 punto 20): la función pura `estadoDeLaCuenta({ hoy, ultimoDiaCubierto, pagoEnRevision, permisoVigente, bloqueoGuardado, inactivo })` de `cuentas/dominio/cuenta.ts` devuelve `estado`, `diasParaBloqueo`,
// `bloqueaEl` y `bloqueadaDesde`. `hoy` y `ultimoDiaCubierto` son fechas de Lima `AAAA-MM-DD` (como en `coberturaPagada`); sin L, `ultimoDiaCubierto` es `null`. `bloqueoGuardado` es `null` si no hay bloqueo abierto, o la fila
// (`{ bloqueadaDesde: 'AAAA-MM-DD' }`). El resultado no depende de la zona del proceso. Se carga con importación dinámica: antes de implementarla, cada prueba falla con un mensaje claro.

type Estado = 'BLOQUEADA' | 'SIN_AVISO' | 'EN_REVISION' | 'RENUEVA' | 'POR_BLOQUEAR';

interface Entrada {
  hoy: string;
  ultimoDiaCubierto: string | null;
  pagoEnRevision: boolean;
  permisoVigente: boolean;
  bloqueoGuardado: { bloqueadaDesde: string } | null;
  inactivo: boolean;
}

interface Salida {
  estado: Estado;
  diasParaBloqueo?: number | null;
  bloqueaEl?: string | null;
  bloqueadaDesde?: unknown;
}

async function cargar(): Promise<(entrada: Entrada) => Salida> {
  const ruta = path.join(__dirname, 'cuenta.ts');
  let modulo: Record<string, unknown>;
  try {
    modulo = (await import(/* @vite-ignore */ pathToFileURL(ruta).href)) as Record<string, unknown>;
  } catch (error) {
    const motivo = error instanceof Error ? error.message : String(error);
    throw new Error(`Falta la funcionalidad de la 043a: no se pudo cargar "cuentas/dominio/cuenta.ts" (${motivo}).`, {
      cause: error,
    });
  }
  const funcion = modulo['estadoDeLaCuenta'];
  if (typeof funcion !== 'function') {
    throw new Error('Falta la funcionalidad de la 043a: "cuentas/dominio/cuenta.ts" no exporta estadoDeLaCuenta.');
  }
  return funcion as (entrada: Entrada) => Salida;
}

const BLOQUEO = { bloqueadaDesde: '2027-02-16' };

const entrada = (sobre: Partial<Entrada> = {}): Entrada => ({
  hoy: '2027-02-01',
  ultimoDiaCubierto: '2027-01-31',
  pagoEnRevision: false,
  permisoVigente: false,
  bloqueoGuardado: null,
  inactivo: false,
  ...sobre,
});

/** `[estado, diasParaBloqueo]`; un `diasParaBloqueo` ausente vale `null`. */
async function estadoDe(sobre: Partial<Entrada>): Promise<[Estado, number | null]> {
  const salida = (await cargar())(entrada(sobre));
  return [salida.estado, salida.diasParaBloqueo ?? null];
}

const ZONAS = ['UTC', 'Asia/Tokyo'] as const;

describe.each(ZONAS)('043, estadoDeLaCuenta con TZ=%s', (zona) => {
  const original = process.env['TZ'];
  beforeEach(() => {
    process.env['TZ'] = zona;
  });
  afterEach(() => {
    if (original === undefined) delete process.env['TZ'];
    else process.env['TZ'] = original;
  });

  describe('criterio 1, filas 5 a 7: los días de deuda (hoy − L)', () => {
    it.each([
      ['2027-01-15', 'SIN_AVISO', null, 'dentro del mes pagado'],
      ['2027-01-31', 'SIN_AVISO', null, 'día 0'],
      ['2027-02-01', 'RENUEVA', null, 'día 1'],
      ['2027-02-02', 'RENUEVA', null, 'día 2'],
      ['2027-02-12', 'RENUEVA', null, 'día 12'],
      ['2027-02-13', 'POR_BLOQUEAR', 3, 'día 13'],
      ['2027-02-14', 'POR_BLOQUEAR', 2, 'día 14'],
      ['2027-02-15', 'POR_BLOQUEAR', 1, 'día 15'],
      ['2027-02-16', 'BLOQUEADA', null, 'día 16'],
      ['2027-02-17', 'BLOQUEADA', null, 'día 17'],
      ['2027-12-31', 'BLOQUEADA', null, 'meses después'],
      ['2029-06-01', 'BLOQUEADA', null, 'años después'],
    ] as const)('L = 31/01/2027, hoy %s: %s (%s días) · %s', async (hoy, estado, dias, caso) => {
      expect(await estadoDe({ hoy }), caso).toEqual([estado, dias]);
    });
  });

  describe('criterio 2: bordes de mes, de año y de febrero', () => {
    it.each([
      // Diciembre de 2026 pagado: se bloquea el 16/01/2027.
      ['2026-12-31', '2026-12-31', 'SIN_AVISO', null],
      ['2026-12-31', '2027-01-01', 'RENUEVA', null],
      ['2026-12-31', '2027-01-13', 'POR_BLOQUEAR', 3],
      ['2026-12-31', '2027-01-15', 'POR_BLOQUEAR', 1],
      ['2026-12-31', '2027-01-16', 'BLOQUEADA', null],
      // Febrero de 2027 (28 días): se bloquea el 16/03.
      ['2027-02-28', '2027-03-12', 'RENUEVA', null],
      ['2027-02-28', '2027-03-15', 'POR_BLOQUEAR', 1],
      ['2027-02-28', '2027-03-16', 'BLOQUEADA', null],
      // Año bisiesto: febrero de 2028 termina el 29.
      ['2028-02-29', '2028-03-13', 'POR_BLOQUEAR', 3],
      ['2028-02-29', '2028-03-15', 'POR_BLOQUEAR', 1],
      ['2028-02-29', '2028-03-16', 'BLOQUEADA', null],
      // Mes de 30 días.
      ['2027-04-30', '2027-05-15', 'POR_BLOQUEAR', 1],
      ['2027-04-30', '2027-05-16', 'BLOQUEADA', null],
      // L a mitad de mes (criterio 4 b: todo liberado el 05/02; se bloquea el 21/02).
      ['2027-02-05', '2027-02-05', 'SIN_AVISO', null],
      ['2027-02-05', '2027-02-06', 'RENUEVA', null],
      ['2027-02-05', '2027-02-18', 'POR_BLOQUEAR', 3],
      ['2027-02-05', '2027-02-20', 'POR_BLOQUEAR', 1],
      ['2027-02-05', '2027-02-21', 'BLOQUEADA', null],
      // L futuro (criterio 3): no debe.
      ['2027-03-31', '2027-02-20', 'SIN_AVISO', null],
      ['2027-03-31', '2027-04-16', 'BLOQUEADA', null],
    ] as const)('L = %s, hoy %s: %s (%s días)', async (ultimoDiaCubierto, hoy, estado, dias) => {
      expect(await estadoDe({ ultimoDiaCubierto, hoy })).toEqual([estado, dias]);
    });

    it.each([
      ['2027-01-31', '2027-02-01', '2027-02-16'],
      ['2027-01-31', '2027-02-15', '2027-02-16'],
      ['2026-12-31', '2027-01-02', '2027-01-16'],
      ['2027-02-28', '2027-03-01', '2027-03-16'],
      ['2028-02-29', '2028-03-10', '2028-03-16'],
      ['2027-02-05', '2027-02-19', '2027-02-21'],
    ])('con L = %s, hoy %s, se bloquea el (bloqueaEl) %s', async (ultimoDiaCubierto, hoy, bloqueaEl) => {
      expect((await cargar())(entrada({ ultimoDiaCubierto, hoy })).bloqueaEl).toBe(bloqueaEl);
    });
  });

  describe('criterio 1, fila 2: sin L, sin deuda o INACTIVO, sin aviso', () => {
    it.each([
      ['sin L', { ultimoDiaCubierto: null, hoy: '2027-02-20' }],
      ['sin L y con un pago en revisión', { ultimoDiaCubierto: null, pagoEnRevision: true }],
      ['sin L y con permiso', { ultimoDiaCubierto: null, permisoVigente: true }],
      ['día 0 con un pago en revisión', { hoy: '2027-01-31', pagoEnRevision: true }],
      ['día 0 con permiso', { hoy: '2027-01-31', permisoVigente: true }],
      ['mes futuro pagado con un pago en revisión', { ultimoDiaCubierto: '2027-03-31', pagoEnRevision: true }],
      ['INACTIVO en el día 5', { inactivo: true, hoy: '2027-02-05' }],
      ['INACTIVO en el día 14', { inactivo: true, hoy: '2027-02-14' }],
      ['INACTIVO en el día 40', { inactivo: true, hoy: '2027-03-12' }],
      ['INACTIVO con un pago en revisión', { inactivo: true, hoy: '2027-02-20', pagoEnRevision: true }],
      ['INACTIVO con permiso', { inactivo: true, hoy: '2027-02-20', permisoVigente: true }],
    ] as const)('%s', async (_nombre, sobre) => {
      expect(await estadoDe(sobre)).toEqual(['SIN_AVISO', null]);
    });
  });

  describe('criterio 1, fila 3: con deuda y un pago en revisión, EN_REVISION en cualquier día', () => {
    it.each(['2027-02-01', '2027-02-13', '2027-02-15', '2027-02-16', '2027-02-20', '2027-06-30'])(
      'hoy %s',
      async (hoy) => {
        expect(await estadoDe({ hoy, pagoEnRevision: true })).toEqual(['EN_REVISION', null]);
      },
    );

    it('el pago en revisión va antes que el permiso', async () => {
      expect(await estadoDe({ hoy: '2027-02-20', pagoEnRevision: true, permisoVigente: true })).toEqual([
        'EN_REVISION',
        null,
      ]);
    });
  });

  describe('criterio 1, fila 4: con permiso vigente, RENUEVA aunque pasen los 15 días', () => {
    it.each(['2027-02-01', '2027-02-12', '2027-02-14', '2027-02-16', '2027-02-28'])('hoy %s', async (hoy) => {
      expect(await estadoDe({ hoy, permisoVigente: true })).toEqual(['RENUEVA', null]);
    });
  });

  describe('criterio 1, fila 1: un bloqueo guardado manda sobre todo lo demás', () => {
    it.each([
      ['sin deuda', { hoy: '2027-01-15' }],
      ['con un mes futuro pagado', { hoy: '2027-02-20', ultimoDiaCubierto: '2027-03-31' }],
      ['sin L', { ultimoDiaCubierto: null }],
      ['INACTIVO', { inactivo: true }],
      ['con un pago en revisión', { hoy: '2027-02-20', pagoEnRevision: true }],
      ['con permiso', { hoy: '2027-02-20', permisoVigente: true }],
      ['en el día 14', { hoy: '2027-02-14' }],
    ] as const)('%s', async (_nombre, sobre) => {
      expect(await estadoDe({ ...sobre, bloqueoGuardado: BLOQUEO })).toEqual(['BLOQUEADA', null]);
    });
  });
});
