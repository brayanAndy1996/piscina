// spec: 040-cierre-caja (pruebas protegidas)
import { describe, expect, it } from 'vitest';
import * as contratos from './index';

// Criterio 4 (crítico, D-43): `sumarDesglose(desglose)`, en `packages/contratos`, devuelve un texto con dos decimales, exacto, en céntimos enteros y sin
// `number` con coma flotante. Una cantidad que no es un entero de 0 a 9 999, o una clave de menos o de más, lanza `RangeError`. «Contrato»:
// `DENOMINACIONES` (las once con `clave`, `centimos` y `tipo`), `desgloseSchema` (objeto estricto con las once, enteros de 0 a 9 999) y `sumarDesglose`.
// También el `MIXTO` de `RESULTADOS_CIERRE` (criterio 5) y `montoDeclaradoSchema`, de "0" a "9999999.99" (criterio 7 b).
// Lo que todavía no existe se busca por su nombre, así cada caso falla con un mensaje claro.

const CLAVES = [
  'moneda010',
  'moneda020',
  'moneda050',
  'moneda1',
  'moneda2',
  'moneda5',
  'billete10',
  'billete20',
  'billete50',
  'billete100',
  'billete200',
] as const;
const CENTIMOS = [10, 20, 50, 100, 200, 500, 1_000, 2_000, 5_000, 10_000, 20_000];
const VALOR_DE_UNO = ['0.10', '0.20', '0.50', '1.00', '2.00', '5.00', '10.00', '20.00', '50.00', '100.00', '200.00'];

const CERO: Readonly<Record<string, number>> = Object.fromEntries(CLAVES.map((clave) => [clave, 0]));
const desglose = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({ ...CERO, ...sobre });
const todas = (cantidad: number) => Object.fromEntries(CLAVES.map((clave) => [clave, cantidad]));
const sinClave = (clave: string) => Object.fromEntries(Object.entries(CERO).filter(([c]) => c !== clave));

interface Esquema {
  safeParse(valor: unknown): { success: boolean; data?: unknown };
}
interface Denominacion {
  clave: string;
  centimos: number | bigint;
  tipo: string;
}

function pieza<T>(nombre: string): T {
  const valor = (contratos as unknown as Record<string, unknown>)[nombre];
  if (valor === undefined) {
    throw new Error(`Falta la funcionalidad de la 040: @aquagestion/contratos no exporta ${nombre}.`);
  }
  return valor as T;
}
const sumar = (valor: unknown): string => pieza<(d: unknown) => string>('sumarDesglose')(valor);

describe('criterio 4: las denominaciones', () => {
  it('criterio 4: DENOMINACIONES son las once, en orden, con sus céntimos', () => {
    const lista = pieza<readonly Denominacion[]>('DENOMINACIONES');

    expect(lista.map((d) => d.clave)).toEqual([...CLAVES]);
    expect(lista.map((d) => Number(d.centimos))).toEqual(CENTIMOS);
  });

  it('criterio 4: las seis monedas comparten un tipo y los cinco billetes otro', () => {
    const tipos = pieza<readonly Denominacion[]>('DENOMINACIONES').map((d) => d.tipo);

    expect(new Set(tipos.slice(0, 6)).size).toBe(1);
    expect(new Set(tipos.slice(6)).size).toBe(1);
    expect(tipos[0]).not.toBe(tipos[6]);
  });
});

describe('criterio 4: sumarDesglose', () => {
  it.each([
    ['todo en cero', desglose(), '0.00'],
    ['una de cada una', todas(1), '388.80'],
    ['tres monedas de 0.10', desglose({ moneda010: 3 }), '0.30'],
    [
      '1 de 100, 1 de 20, 1 de 5, 1 de 1 y 1 de 0.50',
      desglose({ billete100: 1, billete20: 1, moneda5: 1, moneda1: 1, moneda050: 1 }),
      '126.50',
    ],
    ['9 999 de cada una', todas(9_999), '3887611.20'],
    ['menos cero, que cuenta como cero', desglose({ moneda1: -0 }), '0.00'],
  ])('criterio 4: %s suma "%s"', (_nombre, valor, esperado) => {
    expect(sumar(valor)).toBe(esperado);
  });

  it.each(CLAVES.map((clave, i) => [clave, VALOR_DE_UNO[i] as string]))(
    'criterio 4: una sola %s suma "%s"',
    (clave, esperado) => {
      expect(sumar(desglose({ [clave]: 1 }))).toBe(esperado);
    },
  );

  it.each([
    ['una cantidad negativa', desglose({ moneda1: -1 })],
    ['10 000', desglose({ billete200: 10_000 })],
    ['un decimal', desglose({ billete10: 1.5 })],
    ['un texto', desglose({ billete10: '1' })],
    ['un nulo', desglose({ billete10: null })],
    ['un indefinido', desglose({ billete10: undefined })],
    ['NaN', desglose({ billete10: Number.NaN })],
    ['infinito', desglose({ billete10: Number.POSITIVE_INFINITY })],
    ['una clave de más (moneda005)', desglose({ moneda005: 1 })],
    ['una clave de más (billete500)', desglose({ billete500: 0 })],
    ['ninguna clave', {}],
  ])('criterio 4: con %s lanza RangeError', (_nombre, valor) => {
    const funcion = pieza<(d: unknown) => string>('sumarDesglose');

    expect(() => funcion(valor)).toThrow(RangeError);
  });

  it.each(CLAVES)('criterio 4: sin la clave %s lanza RangeError', (clave) => {
    const funcion = pieza<(d: unknown) => string>('sumarDesglose');

    expect(() => funcion(sinClave(clave))).toThrow(RangeError);
  });
});

describe('criterio 4: desgloseSchema', () => {
  const esquema = () => pieza<Esquema>('desgloseSchema');

  it.each([
    ['todo en cero', desglose()],
    ['9 999 de cada una', todas(9_999)],
  ])('criterio 4: acepta %s', (_nombre, valor) => {
    expect(esquema().safeParse(valor).success).toBe(true);
  });

  it.each([
    ['una cantidad negativa', desglose({ moneda1: -1 })],
    ['10 000', desglose({ moneda1: 10_000 })],
    ['un decimal', desglose({ moneda1: 0.5 })],
    ['un texto', desglose({ moneda1: '1' })],
    ['un nulo', desglose({ moneda1: null })],
    ['una clave de más', desglose({ moneda005: 0 })],
    ['ninguna clave', {}],
    ['nulo', null],
    ['una lista', CLAVES.map(() => 0)],
    ...CLAVES.map((clave): [string, unknown] => [`sin la clave ${clave}`, sinClave(clave)]),
  ])('criterio 4: rechaza %s', (_nombre, valor) => {
    expect(esquema().safeParse(valor).success).toBe(false);
  });
});

describe('criterios 5 y 7 b: el resultado MIXTO y lo declarado por Yape o transferencia', () => {
  it('criterio 5: RESULTADOS_CIERRE suma MIXTO y conserva los tres de antes', () => {
    expect([...pieza<readonly string[]>('RESULTADOS_CIERRE')].sort()).toEqual(
      ['CUADRA', 'FALTANTE', 'MIXTO', 'SOBRANTE'].sort(),
    );
  });

  it.each(['0', '0.00', '88.5', '88.55', '0.01', '9999999.99'])(
    'criterio 7 b: montoDeclaradoSchema acepta "%s"',
    (monto) => {
      expect(pieza<Esquema>('montoDeclaradoSchema').safeParse(monto).success).toBe(true);
    },
  );

  it.each([
    ['vacío', ''],
    ['un número', 88],
    ['negativo', '-1'],
    ['menos cero', '-0'],
    ['con coma', '88,50'],
    ['con tres decimales', '1.005'],
    ['con un espacio al inicio', ' 88'],
    ['con un espacio al final', '88 '],
    ['10 millones', '10000000'],
    ['10 millones con decimales', '10000000.00'],
    ['nulo', null],
  ])('criterio 7 b: montoDeclaradoSchema rechaza un monto %s', (_nombre, monto) => {
    expect(pieza<Esquema>('montoDeclaradoSchema').safeParse(monto).success).toBe(false);
  });
});
