import { afterEach, describe, expect, it } from 'vitest';
import {
  errorDeLaFechaDePago,
  errorDelPeriodo,
  mesDeTexto,
  mesesDeHoy,
  MENSAJE_FECHA_ANTIGUA,
  MENSAJE_FECHA_FUTURA,
  MENSAJE_PERIODO_ANTIGUO,
  MENSAJE_PERIODO_FUTURO,
  periodoDeFecha,
  primerDiaDelPeriodo,
  sumarMeses,
  textoDelMes,
} from './periodo';

// Spec 019, criterios 10 y 12: el periodo (M+1) y la fecha de pago frente a hoy en America/Lima, sin depender de la zona del proceso.

const TZ_ORIGINAL = process.env['TZ'];
const ZONAS = ['UTC', 'Asia/Tokyo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'America/New_York'];

afterEach(() => {
  if (TZ_ORIGINAL === undefined) delete process.env['TZ'];
  else process.env['TZ'] = TZ_ORIGINAL;
});

describe('aritmética de meses', () => {
  it('textoDelMes y mesDeTexto son inversas, con ceros a la izquierda', () => {
    expect(textoDelMes({ anio: 2026, mes: 3 })).toBe('2026-03');
    expect(textoDelMes({ anio: 99, mes: 12 })).toBe('0099-12');
    expect(mesDeTexto('2026-03')).toEqual({ anio: 2026, mes: 3 });
    expect(mesDeTexto('2026-12-01')).toEqual({ anio: 2026, mes: 12 });
  });

  it.each([
    ['2026-11', 1, '2026-12'],
    ['2026-12', 1, '2027-01'],
    ['2027-01', -1, '2026-12'],
    ['2026-11', -11, '2025-12'],
    ['2026-12', -12, '2025-12'],
    ['2026-01', -1, '2025-12'],
    ['2026-11', 0, '2026-11'],
    ['2026-11', 25, '2028-12'],
    ['2000-01', -1, '1999-12'],
  ])('sumarMeses(%s, %i) es %s', (mes, n, esperado) => {
    expect(sumarMeses(mes, n)).toBe(esperado);
  });

  it('primerDiaDelPeriodo y periodoDeFecha pasan de AAAA-MM a la fecha de la base y de vuelta', () => {
    expect(primerDiaDelPeriodo('2026-11')).toBe('2026-11-01');
    expect(periodoDeFecha('2026-11-01')).toBe('2026-11');
    expect(periodoDeFecha('2026-11-30')).toBe('2026-11');
  });
});

describe.each(ZONAS)('hoy, M y M+1 en Lima, con el proceso en TZ=%s', (zona) => {
  const poner = () => {
    process.env['TZ'] = zona;
  };

  it.each([
    ['2026-12-01T04:59:59.999Z', '2026-11-30', '2026-11', '2026-12'],
    ['2026-12-01T05:00:00.000Z', '2026-12-01', '2026-12', '2027-01'],
    ['2026-12-01T00:30:00.000Z', '2026-11-30', '2026-11', '2026-12'],
    ['2027-01-01T04:59:59.999Z', '2026-12-31', '2026-12', '2027-01'],
    ['2027-01-01T05:00:00.000Z', '2027-01-01', '2027-01', '2027-02'],
    ['2028-03-01T04:59:59.999Z', '2028-02-29', '2028-02', '2028-03'],
  ])('a las %s: hoy %s, M %s y M+1 %s', (instante, hoy, mesActual, mesSiguiente) => {
    poner();

    expect(mesesDeHoy(new Date(instante))).toEqual({ hoy, mesActual, mesSiguiente });
  });

  it('el periodo vale hasta M+1: a las 23:59:59.999 del 30/11 en Lima, 2026-12 vale y 2027-01 no; a las 00:00 del 1/12, 2027-01 vale', () => {
    poner();
    const antes = new Date('2026-12-01T04:59:59.999Z');
    const despues = new Date('2026-12-01T05:00:00.000Z');

    expect(errorDelPeriodo('2026-12', antes)).toBeNull();
    expect(errorDelPeriodo('2027-01', antes)).toBe(MENSAJE_PERIODO_FUTURO);
    expect(errorDelPeriodo('2027-01', despues)).toBeNull();
    expect(errorDelPeriodo('2027-02', despues)).toBe(MENSAJE_PERIODO_FUTURO);
  });

  it('el periodo en el cambio de año: a las 23:59:59.999 del 31/12 en Lima, 2027-02 no vale; a las 00:00 del 1/1, sí', () => {
    poner();

    expect(errorDelPeriodo('2027-01', new Date('2027-01-01T04:59:59.999Z'))).toBeNull();
    expect(errorDelPeriodo('2027-02', new Date('2027-01-01T04:59:59.999Z'))).toBe(MENSAJE_PERIODO_FUTURO);
    expect(errorDelPeriodo('2027-02', new Date('2027-01-01T05:00:00.000Z'))).toBeNull();
  });

  it('el periodo no baja de 2000-01', () => {
    poner();
    const ahora = new Date('2026-12-01T05:00:00.000Z');

    expect(errorDelPeriodo('2000-01', ahora)).toBeNull();
    expect(errorDelPeriodo('1999-12', ahora)).toBe(MENSAJE_PERIODO_ANTIGUO);
    expect(errorDelPeriodo('0000-01', ahora)).toBe(MENSAJE_PERIODO_ANTIGUO);
  });

  it('la fecha de pago no es futura: a las 23:59:59.999 del 30/11 en Lima, 2026-12-01 no vale y 2026-11-30 sí; a las 00:00 del 1/12, 2026-12-01 vale', () => {
    poner();
    const antes = new Date('2026-12-01T04:59:59.999Z');
    const despues = new Date('2026-12-01T05:00:00.000Z');

    expect(errorDeLaFechaDePago('2026-11-30', antes)).toBeNull();
    expect(errorDeLaFechaDePago('2026-12-01', antes)).toBe(MENSAJE_FECHA_FUTURA);
    expect(errorDeLaFechaDePago('2026-12-01', despues)).toBeNull();
    expect(errorDeLaFechaDePago('2026-12-02', despues)).toBe(MENSAJE_FECHA_FUTURA);
  });

  it('la fecha de pago en el cambio de año y no baja de 2000-01-01', () => {
    poner();

    expect(errorDeLaFechaDePago('2027-01-01', new Date('2027-01-01T04:59:59.999Z'))).toBe(MENSAJE_FECHA_FUTURA);
    expect(errorDeLaFechaDePago('2026-12-31', new Date('2027-01-01T04:59:59.999Z'))).toBeNull();
    expect(errorDeLaFechaDePago('2027-01-01', new Date('2027-01-01T05:00:00.000Z'))).toBeNull();
    expect(errorDeLaFechaDePago('2000-01-01', new Date('2026-12-01T05:00:00.000Z'))).toBeNull();
    expect(errorDeLaFechaDePago('1999-12-31', new Date('2026-12-01T05:00:00.000Z'))).toBe(MENSAJE_FECHA_ANTIGUA);
  });

  it('con una fecha inválida lanza RangeError y no devuelve un resultado inventado', () => {
    poner();

    expect(() => mesesDeHoy(new Date('no es una fecha'))).toThrow(RangeError);
    expect(() => errorDelPeriodo('2026-11', new Date(Number.NaN))).toThrow(RangeError);
  });
});
