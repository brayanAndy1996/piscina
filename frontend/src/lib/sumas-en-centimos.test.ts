import { describe, expect, it } from 'vitest';
import { parteDelTotal, sumarMontos } from './dinero';

// spec 021b, criterio 84 y DT-20: las sumas y las partes se hacen en céntimos enteros sobre el texto.
describe('sumarMontos', () => {
  it('suma en céntimos sin los errores de la coma flotante', () => {
    expect(sumarMontos('0.10', '0.20')).toBe('0.30');
    expect(sumarMontos('0.1', '0.2')).toBe('0.30');
    expect(sumarMontos('88.00', '12.50', '0.01')).toBe('100.51');
  });

  it('sin montos o con ceros da 0.00', () => {
    expect(sumarMontos()).toBe('0.00');
    expect(sumarMontos('0.00', '0.00', '0.00')).toBe('0.00');
  });

  it('no pierde céntimos con montos de más de 99 999 ni con diez dígitos enteros', () => {
    expect(sumarMontos('123456.78', '0.01')).toBe('123456.79');
    expect(sumarMontos('9999999999.99', '0.01')).toBe('10000000000.00');
  });

  it.each(['', ' 1.00', '1,00', '-1.00', '1e2', '007.00', '1.005', 'abc'])('rechaza %j con RangeError', (texto) => {
    expect(() => sumarMontos('1.00', texto)).toThrow(RangeError);
  });
});

describe('parteDelTotal', () => {
  it('da un entero de 0 a 100, redondeado al más cercano', () => {
    expect(parteDelTotal('50.00', '100.00')).toBe(50);
    expect(parteDelTotal('1.00', '3.00')).toBe(33);
    expect(parteDelTotal('2.00', '3.00')).toBe(67);
    expect(parteDelTotal('0.50', '3.00')).toBe(17);
    expect(parteDelTotal('100.00', '100.00')).toBe(100);
    expect(parteDelTotal('0.00', '100.00')).toBe(0);
  });

  it('con el total en cero da 0', () => {
    expect(parteDelTotal('0.00', '0.00')).toBe(0);
  });

  it('con montos grandes sigue exacta', () => {
    expect(parteDelTotal('123456.78', '246913.56')).toBe(50);
    expect(parteDelTotal('0.01', '9999999999.99')).toBe(0);
  });

  it('rechaza un texto que no es un monto', () => {
    expect(() => parteDelTotal('x', '1.00')).toThrow(RangeError);
    expect(() => parteDelTotal('1.00', '')).toThrow(RangeError);
  });
});
