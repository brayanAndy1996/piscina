// spec: 040-cierre-caja (pruebas protegidas)
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Decimal } from '../../../infraestructura/prisma';

// Criterio 5 (crítico, HU-27, D-43): `calcularDiferencias(declarado, esperado)`, pura y con `Decimal`, devuelve la diferencia de cada método
// (declarado − esperado), la total (la suma, con signo, de las tres) y el resultado: `CUADRA` si las tres son cero; `SOBRANTE` si hay sobrante y ningún
// faltante; `FALTANTE` si hay faltante y ningún sobrante; `MIXTO` si hay de los dos, aunque la total sea cero. Nunca "-0.00". `calcularResumen` y
// `calcularDiferencia` no cambian (`esperado-protegido.test.ts`).
// Firma: calcularDiferencias({ efectivo, yape, transferencia }, esperado: { efectivo, yape, transferencia })
//   -> { efectivo, yape, transferencia, total, resultado }   (los cuatro montos, `Decimal`)

interface Montos {
  efectivo: Decimal;
  yape: Decimal;
  transferencia: Decimal;
}
interface Diferencias extends Montos {
  total: Decimal;
  resultado: 'CUADRA' | 'SOBRANTE' | 'FALTANTE' | 'MIXTO';
}
type CalcularDiferencias = (declarado: Montos, esperado: Montos) => Diferencias;

async function cargar(): Promise<CalcularDiferencias> {
  const ruta = path.join(__dirname, 'esperado.ts');
  const modulo = (await import(/* @vite-ignore */ pathToFileURL(ruta).href)) as Record<string, unknown>;
  if (typeof modulo['calcularDiferencias'] !== 'function') {
    throw new Error('Falta la funcionalidad de la 040: "dominio/esperado.ts" no exporta calcularDiferencias.');
  }
  return modulo['calcularDiferencias'] as CalcularDiferencias;
}

const montos = (efectivo: string, yape: string, transferencia: string): Montos => ({
  efectivo: new Decimal(efectivo),
  yape: new Decimal(yape),
  transferencia: new Decimal(transferencia),
});

/** El esperado de la caja de ejemplo (006, criterio 27). */
const ESPERADO = ['126.50', '88.00', '120.00'] as const;
/** Lo declarado que produce las diferencias pedidas sobre `ESPERADO`, sumado en `Decimal`. */
const declaradoCon = (efectivo: string, yape: string, transferencia: string): Montos => ({
  efectivo: new Decimal(ESPERADO[0]).plus(efectivo),
  yape: new Decimal(ESPERADO[1]).plus(yape),
  transferencia: new Decimal(ESPERADO[2]).plus(transferencia),
});

const comoTexto = (d: Diferencias) => ({
  efectivo: d.efectivo.toFixed(2),
  yape: d.yape.toFixed(2),
  transferencia: d.transferencia.toFixed(2),
  total: d.total.toFixed(2),
  resultado: d.resultado,
});

describe('criterio 5: la diferencia por método', () => {
  it.each([
    ['0', '0', '0', '0.00', 'CUADRA'],
    ['-4.50', '0', '0', '-4.50', 'FALTANTE'],
    ['-4.50', '0', '-10.00', '-14.50', 'FALTANTE'],
    ['0', '0.01', '0', '0.01', 'SOBRANTE'],
    ['-80.00', '80.00', '0', '0.00', 'MIXTO'],
    ['100.00', '-30.00', '0', '70.00', 'MIXTO'],
    // Los demás cruces de signos.
    ['4.50', '0', '0', '4.50', 'SOBRANTE'],
    ['0', '0', '-0.01', '-0.01', 'FALTANTE'],
    ['1.00', '2.00', '3.00', '6.00', 'SOBRANTE'],
    ['-1.00', '-2.00', '-3.00', '-6.00', 'FALTANTE'],
    ['0', '80.00', '-80.00', '0.00', 'MIXTO'],
    ['10.00', '0', '-10.00', '0.00', 'MIXTO'],
    ['-50.00', '0', '80.00', '30.00', 'MIXTO'],
    ['1.00', '1.00', '-3.00', '-1.00', 'MIXTO'],
    ['-0.05', '0', '0', '-0.05', 'FALTANTE'],
  ] as const)(
    'criterio 5: con efectivo %s, Yape %s y transferencia %s la total es %s y el resultado %s',
    async (efectivo, yape, transferencia, total, resultado) => {
      const calcular = await cargar();

      const diferencias = calcular(declaradoCon(efectivo, yape, transferencia), montos(...ESPERADO));

      expect(diferencias.efectivo).toBeInstanceOf(Decimal);
      expect(diferencias.total).toBeInstanceOf(Decimal);
      expect(diferencias.efectivo.equals(efectivo)).toBe(true);
      expect(diferencias.yape.equals(yape)).toBe(true);
      expect(diferencias.transferencia.equals(transferencia)).toBe(true);
      expect(diferencias.total.equals(total)).toBe(true);
      expect(diferencias.resultado).toBe(resultado);
      expect(Object.values(comoTexto(diferencias))).not.toContain('-0.00');
    },
  );

  it('criterio 5: es exacta en céntimos: declarar 0.30 contra un esperado de 0.10 + 0.20 cuadra en los tres', async () => {
    const calcular = await cargar();
    const suma = new Decimal('0.10').plus('0.20');

    const diferencias = calcular(montos('0.30', '0.30', '0.30'), {
      efectivo: suma,
      yape: suma,
      transferencia: suma,
    });

    expect(comoTexto(diferencias)).toEqual({
      efectivo: '0.00',
      yape: '0.00',
      transferencia: '0.00',
      total: '0.00',
      resultado: 'CUADRA',
    });
    expect(diferencias.total.isZero()).toBe(true);
  });

  it('criterio 5: un céntimo de diferencia en montos grandes no se pierde', async () => {
    const calcular = await cargar();

    const diferencias = calcular(montos('9999999.98', '9999999.99', '0'), montos('9999999.99', '9999999.99', '0.00'));

    expect(comoTexto(diferencias)).toMatchObject({ efectivo: '-0.01', total: '-0.01', resultado: 'FALTANTE' });
  });

  it('criterio 5: no cambia lo que recibe', async () => {
    const calcular = await cargar();
    const declarado = montos('1', '2', '3');
    const esperado = montos('3', '2', '1');

    calcular(declarado, esperado);

    expect([declarado.efectivo.toFixed(2), declarado.yape.toFixed(2), declarado.transferencia.toFixed(2)]).toEqual([
      '1.00',
      '2.00',
      '3.00',
    ]);
    expect([esperado.efectivo.toFixed(2), esperado.yape.toFixed(2), esperado.transferencia.toFixed(2)]).toEqual([
      '3.00',
      '2.00',
      '1.00',
    ]);
  });
});
