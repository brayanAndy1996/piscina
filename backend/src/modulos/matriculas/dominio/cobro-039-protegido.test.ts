// spec: 039-cobro (pruebas protegidas)
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { montoCotizadoSchema, montoSchema } from '@aquagestion/contratos';
import { Decimal } from '../../../infraestructura/prisma';

// Criterio 1 (crítico, D-43 punto 10, D-03): `totalDelCobro({ precioPlan, meses, montoAjustado })` da el precio por los meses, redondeado hacia arriba al sol entero UNA sola vez, o el ajuste si lo hay. Sin ajuste, `montoAjustado` puede ir como
// `null` (así llega de la base) o no ir. Desaparecen el cobro proporcional (`baseProporcional`, `montoProporcional`) y `calcularTotal` con descuento. Se carga con importación dinámica: antes de implementarlo la prueba falla con un mensaje claro.

type TotalDelCobro = (entrada: { precioPlan: Decimal; meses: number; montoAjustado?: Decimal | null }) => Decimal;

async function cargarModulo(): Promise<Record<string, unknown>> {
  const ruta = path.join(__dirname, 'cobro.ts');
  return (await import(/* @vite-ignore */ pathToFileURL(ruta).href)) as Record<string, unknown>;
}

async function cargar(): Promise<TotalDelCobro> {
  const funcion = (await cargarModulo())['totalDelCobro'];
  if (typeof funcion !== 'function') {
    throw new Error('Falta la funcionalidad de la 039a: "matriculas/dominio/cobro.ts" no exporta totalDelCobro.');
  }
  return funcion as TotalDelCobro;
}

const d = (texto: string | number): Decimal => new Decimal(texto);

async function total(precio: string, meses: number, ajuste?: string | number): Promise<string> {
  const totalDelCobro = await cargar();
  const resultado = totalDelCobro({
    precioPlan: d(precio),
    meses,
    montoAjustado: ajuste === undefined ? null : d(ajuste),
  });
  expect(Decimal.isDecimal(resultado), 'devuelve un Decimal, no un number').toBe(true);
  return new Decimal(resultado).toString();
}

describe('039, criterio 1: el total del cobro', () => {
  it.each([
    ['100.00', 1, undefined, '100'],
    ['120.50', 1, undefined, '121'],
    ['120.50', 3, undefined, '362'], // 361.50 hacia arriba; no 363 (redondear cada mes)
    ['100.00', 12, undefined, '1200'],
    ['0.10', 1, undefined, '1'],
    ['210.00', 1, '150', '150'],
    ['100.00', 1, '130', '130'],
    // El ajuste es del cobro entero, no de cada mes; sus dos extremos.
    ['120.50', 3, '300', '300'],
    ['100.00', 1, '1', '1'],
    ['100.00', 1, '99999', '99999'],
    ['99999.99', 1, undefined, '100000'],
    ['0.01', 12, undefined, '1'],
    ['33.33', 3, undefined, '100'], // 99.99 hacia arriba
  ] as const)('precio %s, %i mes(es), ajuste %s: %s', async (precio, meses, ajuste, esperado) => {
    expect(await total(precio, meses, ajuste)).toBe(esperado);
  });

  it('sin la clave montoAjustado es lo mismo que con null', async () => {
    const totalDelCobro = await cargar();

    expect(totalDelCobro({ precioPlan: d('120.50'), meses: 1 }).toString()).toBe('121');
  });

  it.each([
    ['un precio con tres decimales', '100.001', 1, undefined],
    ['0 meses', '100', 0, undefined],
    ['13 meses', '100', 13, undefined],
    ['meses negativos', '100', -1, undefined],
    ['meses con decimales', '100', 1.5, undefined],
    ['meses que no son un número', '100', Number.NaN, undefined],
    ['un ajuste de 0', '100', 1, '0'],
    ['un ajuste negativo', '100', 1, '-1'],
    ['un ajuste de 100000', '100', 1, '100000'],
    ['un ajuste con céntimos', '100', 1, '150.50'],
    ['un ajuste NaN', '100', 1, 'NaN'],
  ] as const)('lanza error con %s', async (_nombre, precio, meses, ajuste) => {
    const totalDelCobro = await cargar();

    expect(() =>
      totalDelCobro({
        precioPlan: d(precio),
        meses,
        montoAjustado: ajuste === undefined ? null : d(ajuste),
      }),
    ).toThrow();
  });

  it('para todo precio válido de un mes, el total se puede enviar como `montoMostrado` (montoCotizadoSchema)', async () => {
    const totalDelCobro = await cargar();
    const precios = ['0.01', '0.10', '1.00', '120.50', '12345.67', '99999.00', '99999.01', '99999.50', '99999.99'];

    for (const precio of precios) {
      expect(montoSchema.safeParse(precio).success, `el precio ${precio} es válido para un plan`).toBe(true);
      const monto = totalDelCobro({ precioPlan: d(precio), meses: 1 }).toFixed(2);
      expect(montoCotizadoSchema.safeParse(monto).success, `${precio} → ${monto}`).toBe(true);
    }
  });

  it('el módulo conserva `clasesRestantes` y `diasDelMes` y ya no tiene el cobro proporcional ni `calcularTotal`', async () => {
    const modulo = await cargarModulo();

    expect(typeof modulo['clasesRestantes']).toBe('function');
    expect(typeof modulo['diasDelMes']).toBe('function');
    for (const retirado of ['baseProporcional', 'montoProporcional', 'calcularTotal']) {
      expect(modulo[retirado], retirado).toBeUndefined();
    }
  });
});
