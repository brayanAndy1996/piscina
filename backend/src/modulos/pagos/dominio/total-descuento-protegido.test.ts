// spec: 015-codigos-descuento (pruebas protegidas)
import { describe, expect, it } from 'vitest';
import { Decimal } from '../../../infraestructura/prisma';
import { totalesDeReferencia } from '../../../../test/utilidades/total-de-referencia';
import { totalACobrar } from './total';

// Criterios 11, 12 y 13 (críticos, D-03, HU-34, RN-25, DR-2): `totalACobrar` es la única función que decide el total de una matrícula. Además de `montoCalculado` y `montoAjustado` recibe
// `descuento?: { tipo: 'PORCENTAJE' | 'MONTO_FIJO', valor: Decimal } | null` y, si hay descuento, `precioPlan` (Decimal), `clasesPorMesPlan` y `clasesTotales` (enteros). Sin descuento (ausente o `null`), su resultado es el de hoy
// y los otros tres campos pueden faltar. Con descuento: la base es `montoAjustado` si lo hay y, si no, el valor exacto `precioPlan × clasesTotales ÷ clasesPorMesPlan` sin redondear; el descuento se aplica sobre esa base sin redondear
// (un porcentaje, o un monto fijo restado) y el resultado se redondea hacia arriba al sol entero, una sola vez, al final; si da menos de S/ 1, es S/ 1. Devuelve un `Decimal`. Ningún paso usa `number`.
// Lecturas estrictas elegidas: (1) la prueba no usa los tipos de producción para armar la entrada (la firma nueva todavía no existe, así que se llama con un tipo propio); (2) los totales de referencia están escritos aparte, con enteros,
// en `backend/test/utilidades/total-de-referencia.ts`; (3) `calcularTotal` (criterio 10 de 005) no cambia: sus pruebas protegidas siguen intactas y aquí no se tocan.

interface Entrada {
  montoCalculado: Decimal;
  montoAjustado: Decimal | null;
  descuento?: { tipo: 'PORCENTAJE' | 'MONTO_FIJO'; valor: Decimal } | null;
  precioPlan?: Decimal;
  clasesPorMesPlan?: number;
  clasesTotales?: number;
}
const total: (entrada: Entrada) => Decimal = totalACobrar;

const d = (texto: string): Decimal => new Decimal(texto);

/** Una matrícula de un plan de `precio` con `totales` de `porMes` clases, su `monto_calculado` guardado (el exacto redondeado hacia arriba) y un descuento. */
function matricula(
  precio: string,
  porMes: number,
  totales: number,
  descuento: { tipo: 'PORCENTAJE' | 'MONTO_FIJO'; valor: string } | null,
  montoAjustado: string | null = null,
): Entrada {
  const sin = totalesDeReferencia({ precioPlan: precio, clasesPorMes: porMes, clasesTotales: totales }).sinDescuento;
  return {
    montoCalculado: d(sin),
    montoAjustado: montoAjustado === null ? null : d(montoAjustado),
    descuento: descuento === null ? null : { tipo: descuento.tipo, valor: d(descuento.valor) },
    precioPlan: d(precio),
    clasesPorMesPlan: porMes,
    clasesTotales: totales,
  };
}

describe('totalACobrar con descuento: los ejemplos de la spec (criterio 11)', () => {
  it.each([
    {
      nombre: '5 clases de 12 de S/ 100 con 10 %: 41.666… × 0.90 = 37.50 → S/ 38 (tabla de D-03)',
      entrada: matricula('100.00', 12, 5, { tipo: 'PORCENTAJE', valor: '10' }),
      esperado: '38',
    },
    {
      nombre:
        '1 clase de 12 con 30 %: 8.333… × 0.70 = 5.83 → S/ 6 (no S/ 7, que saldría de redondear antes: 9 × 0.70 = 6.30)',
      entrada: matricula('100.00', 12, 1, { tipo: 'PORCENTAJE', valor: '30' }),
      esperado: '6',
    },
    {
      nombre: '5 clases con un monto fijo de S/ 5.50: 41.666… − 5.50 = 36.17 → S/ 37',
      entrada: matricula('100.00', 12, 5, { tipo: 'MONTO_FIJO', valor: '5.50' }),
      esperado: '37',
    },
    {
      nombre: 'con monto_ajustado 35 y 10 %: 31.50 → S/ 32 (el código va después del ajuste, D-03)',
      entrada: matricula('100.00', 12, 5, { tipo: 'PORCENTAJE', valor: '10' }, '35.00'),
      esperado: '32',
    },
    {
      nombre: 'plan de S/ 120.50, 12 de 12, 10 %: 108.45 → S/ 109',
      entrada: matricula('120.50', 12, 12, { tipo: 'PORCENTAJE', valor: '10' }),
      esperado: '109',
    },
    {
      nombre: 'plan de S/ 100.00, 12 de 12, 99 %: S/ 1',
      entrada: matricula('100.00', 12, 12, { tipo: 'PORCENTAJE', valor: '99' }),
      esperado: '1',
    },
  ])('$nombre', ({ entrada, esperado }) => {
    const resultado = total(entrada);

    expect(resultado).toBeInstanceOf(Decimal);
    expect(resultado.toString()).toBe(esperado);
  });

  it('sin descuento, los mismos casos dan el total de hoy: S/ 42, S/ 9, S/ 121 y el ajuste redondeado hacia arriba', () => {
    expect(total(matricula('100.00', 12, 5, null)).toString()).toBe('42');
    expect(total(matricula('100.00', 12, 1, null)).toString()).toBe('9');
    expect(total(matricula('120.50', 12, 12, null)).toString()).toBe('121');
    expect(total(matricula('100.00', 12, 5, null, '35.00')).toString()).toBe('35');
  });

  it('el ajuste manda sobre el monto calculado y el código se aplica sobre el ajuste, no sobre el monto calculado', () => {
    const ajustado = total(matricula('100.00', 12, 5, { tipo: 'MONTO_FIJO', valor: '5.00' }, '80.00'));
    const sinAjuste = total(matricula('100.00', 12, 5, { tipo: 'MONTO_FIJO', valor: '5.00' }));

    expect(ajustado.toString()).toBe('75');
    expect(sinAjuste.toString()).toBe('37');
  });

  it('la base del descuento es el valor exacto de la base, no el monto_calculado ya redondeado (aunque el guardado difiera)', () => {
    // `monto_calculado` guardado en 9.00 (8.33 redondeado hacia arriba): si el descuento se aplicara sobre él, 9 × 0.70 = 6.30 → 7.
    const entrada = matricula('100.00', 12, 1, { tipo: 'PORCENTAJE', valor: '30' });

    expect(entrada.montoCalculado.toString()).toBe('9');
    expect(total(entrada).toString()).toBe('6');
  });
});

describe('los totales de referencia de las pruebas coinciden con los ejemplos escritos a mano de la spec', () => {
  it.each([
    ['100.00', 12, 5, { tipo: 'PORCENTAJE', valor: '10' }, undefined, '42.00', '38.00', '4.00'],
    ['100.00', 12, 1, { tipo: 'PORCENTAJE', valor: '30' }, undefined, '9.00', '6.00', '3.00'],
    ['100.00', 12, 5, { tipo: 'MONTO_FIJO', valor: '5.50' }, undefined, '42.00', '37.00', '5.00'],
    ['100.00', 12, 5, { tipo: 'PORCENTAJE', valor: '10' }, '35.00', '35.00', '32.00', '3.00'],
    ['120.50', 12, 12, { tipo: 'PORCENTAJE', valor: '10' }, undefined, '121.00', '109.00', '12.00'],
    ['100.00', 12, 12, { tipo: 'PORCENTAJE', valor: '99' }, undefined, '100.00', '1.00', '99.00'],
    ['100.00', 12, 5, { tipo: 'MONTO_FIJO', valor: '50.00' }, undefined, '42.00', '1.00', '41.00'],
    ['100.00', 12, 12, { tipo: 'MONTO_FIJO', valor: '100.00' }, undefined, '100.00', '1.00', '99.00'],
    ['120.00', 12, 12, { tipo: 'MONTO_FIJO', valor: '20.00' }, undefined, '120.00', '100.00', '20.00'],
    ['120.00', 12, 9, { tipo: 'PORCENTAJE', valor: '10' }, undefined, '90.00', '81.00', '9.00'],
  ] as const)(
    'S/ %s, %s de %s clases con %j (ajuste %s): sin descuento %s, total %s, descontado %s',
    (precio, porMes, totales, descuento, ajustado, sin, con, descontado) => {
      expect(
        totalesDeReferencia({
          precioPlan: precio,
          clasesPorMes: porMes,
          clasesTotales: totales,
          ...(ajustado === undefined ? {} : { montoAjustado: ajustado }),
          descuento,
        }),
      ).toEqual({ sinDescuento: sin, total: con, descontado });
    },
  );
});

describe('totalACobrar sin descuento: lo de hoy (criterio 13)', () => {
  it('con descuento ausente o null, y sin los datos de la base, el total es el de la 007: el monto calculado o el ajuste, hacia arriba', () => {
    expect(total({ montoAjustado: null, montoCalculado: d('45.50') }).toString()).toBe('46');
    expect(total({ montoAjustado: null, montoCalculado: d('45.50'), descuento: null }).toString()).toBe('46');
    expect(total({ montoAjustado: d('60'), montoCalculado: d('45.50'), descuento: null }).toString()).toBe('60');
    expect(total({ montoAjustado: d('59.01'), montoCalculado: d('45.50') }).toString()).toBe('60');
    expect(total({ montoAjustado: d('0'), montoCalculado: d('45.50') }).toString()).toBe('0');
  });
});

describe('totalACobrar nunca baja de S/ 1 con descuento (criterio 12)', () => {
  it('5 clases de S/ 100 con un monto fijo de S/ 50: S/ 1 (descontado S/ 41)', () => {
    expect(total(matricula('100.00', 12, 5, { tipo: 'MONTO_FIJO', valor: '50.00' })).toString()).toBe('1');
  });

  it('mes completo de S/ 100 con S/ 100 fijo: S/ 1', () => {
    expect(total(matricula('100.00', 12, 12, { tipo: 'MONTO_FIJO', valor: '100.00' })).toString()).toBe('1');
  });

  it('un monto fijo muy mayor que el total, y el máximo permitido de 99999.99, dan S/ 1', () => {
    expect(total(matricula('100.00', 12, 12, { tipo: 'MONTO_FIJO', valor: '99999.99' })).toString()).toBe('1');
    expect(total(matricula('100.00', 12, 5, { tipo: 'MONTO_FIJO', valor: '41.67' })).toString()).toBe('1');
  });

  it('un monto fijo que deja justo S/ 1, S/ 0.01 o S/ 0.00 sobre el total da S/ 1; uno que deja S/ 1.01 da S/ 2', () => {
    // Mes completo de S/ 100: 100 − 99.00 = 1.00 → 1; 100 − 99.99 = 0.01 → 1 (hacia arriba y no menos de 1); 100 − 100.00 = 0 → 1; 100 − 98.99 = 1.01 → 2.
    expect(total(matricula('100.00', 12, 12, { tipo: 'MONTO_FIJO', valor: '99.00' })).toString()).toBe('1');
    expect(total(matricula('100.00', 12, 12, { tipo: 'MONTO_FIJO', valor: '99.99' })).toString()).toBe('1');
    expect(total(matricula('100.00', 12, 12, { tipo: 'MONTO_FIJO', valor: '100.00' })).toString()).toBe('1');
    expect(total(matricula('100.00', 12, 12, { tipo: 'MONTO_FIJO', valor: '98.99' })).toString()).toBe('2');
  });

  it('un ajuste del administrador de S/ 10 con un monto fijo de S/ 10 da S/ 1', () => {
    expect(total(matricula('100.00', 12, 12, { tipo: 'MONTO_FIJO', valor: '10.00' }, '10.00')).toString()).toBe('1');
  });
});

describe('totalACobrar con descuento: propiedades sobre muchos casos (criterios 11 a 13)', () => {
  /** Un generador determinista (sin `Math.random`): las pruebas repiten siempre los mismos casos. */
  function generador(semilla: number): () => number {
    let estado = semilla | 0;
    return () => {
      // xorshift de 32 bits: enteros sin signo, siempre los mismos para la misma semilla.
      estado ^= estado << 13;
      estado ^= estado >>> 17;
      estado ^= estado << 5;
      return estado >>> 0;
    };
  }

  const casos = (() => {
    const siguiente = generador(20_261_130);
    const lista: {
      precio: string;
      porMes: number;
      totales: number;
      tipo: 'PORCENTAJE' | 'MONTO_FIJO';
      valor: string;
      ajustado: string | null;
    }[] = [];
    for (let i = 0; i < 600; i++) {
      const porMes = [4, 8, 12, 16][siguiente() % 4] as number;
      const totales = 1 + (siguiente() % porMes);
      const precio = `${50 + (siguiente() % 400)}.${String(siguiente() % 100).padStart(2, '0')}`;
      const tipo = siguiente() % 2 === 0 ? 'PORCENTAJE' : 'MONTO_FIJO';
      const valor =
        tipo === 'PORCENTAJE'
          ? String(1 + (siguiente() % 99))
          : `${siguiente() % 300}.${String(siguiente() % 100).padStart(2, '0')}`.replace(/^0\.00$/, '0.01');
      const ajustado =
        siguiente() % 5 === 0 ? `${1 + (siguiente() % 300)}.${String(siguiente() % 100).padStart(2, '0')}` : null;
      lista.push({ precio, porMes, totales, tipo, valor, ajustado });
    }
    return lista;
  })();

  it('el total con descuento es el de la referencia exacta, es un entero de soles, nunca mayor que el total sin descuento ni menor que S/ 1', () => {
    for (const caso of casos) {
      const entrada = matricula(
        caso.precio,
        caso.porMes,
        caso.totales,
        { tipo: caso.tipo, valor: caso.valor },
        caso.ajustado,
      );
      const referencia = totalesDeReferencia({
        precioPlan: caso.precio,
        clasesPorMes: caso.porMes,
        clasesTotales: caso.totales,
        ...(caso.ajustado === null ? {} : { montoAjustado: caso.ajustado }),
        descuento: { tipo: caso.tipo, valor: caso.valor },
      });
      const sin = total({ ...entrada, descuento: null });

      const con = total(entrada);

      const detalle = JSON.stringify(caso);
      expect(con.toString(), detalle).toBe(referencia.total.replace('.00', ''));
      expect(con.isInteger(), detalle).toBe(true);
      expect(con.greaterThanOrEqualTo(1), detalle).toBe(true);
      // Un monto de S/ 1 con un ajuste de menos de S/ 1 no se puede bajar: nunca mayor que max(sin descuento, 1).
      expect(con.lessThanOrEqualTo(Decimal.max(sin, 1)), detalle).toBe(true);
    }
  });

  it('un porcentaje mayor nunca cobra más que uno menor, y un monto fijo mayor nunca cobra más que uno menor', () => {
    for (const caso of casos.slice(0, 120)) {
      const con = (tipo: 'PORCENTAJE' | 'MONTO_FIJO', valor: string) =>
        total(matricula(caso.precio, caso.porMes, caso.totales, { tipo, valor }, caso.ajustado));

      expect(con('PORCENTAJE', '20').lessThanOrEqualTo(con('PORCENTAJE', '10')), JSON.stringify(caso)).toBe(true);
      expect(con('MONTO_FIJO', '30.00').lessThanOrEqualTo(con('MONTO_FIJO', '5.00')), JSON.stringify(caso)).toBe(true);
    }
  });

  it('con montos grandes y de muchos decimales el resultado sigue siendo exacto (sin coma flotante)', () => {
    // 99 999.99 × 7 ÷ 12 = 58 333.3275; × 0.97 = 56 583.3… → 56 584; con coma flotante el redondeo hacia arriba puede errar por un sol.
    const entrada = matricula('99999.99', 12, 7, { tipo: 'PORCENTAJE', valor: '3' });
    const referencia = totalesDeReferencia({
      precioPlan: '99999.99',
      clasesPorMes: 12,
      clasesTotales: 7,
      descuento: { tipo: 'PORCENTAJE', valor: '3' },
    });

    expect(total(entrada).toString()).toBe(referencia.total.replace('.00', ''));
    expect(total(entrada).toString()).toBe('56584');
  });
});
