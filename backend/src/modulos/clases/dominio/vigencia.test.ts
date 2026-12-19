import { describe, expect, it } from 'vitest';
import {
  cambiosDeVigencia,
  claseVigenteEnMes,
  fechaDeFinDeVigencia,
  fechaDeInicioDeVigencia,
  mesDeFechaDeVigencia,
  mesesFueraDeVigencia,
  vigenciaEnFechas,
  vigenciaEnMeses,
} from './vigencia';

// Spec 031a, criterios 2 y 4: las partes puras de la vigencia que no cubren las pruebas de integración (la tabla de la regla única está en
// `test/integracion/vigencia-clases/regla-unica.test.ts`).

describe('conversión entre meses y fechas de vigencia', () => {
  it('el inicio es el día 1 y el fin, el último día del mes (también el 29 de febrero)', () => {
    expect(fechaDeInicioDeVigencia('2027-01')).toBe('2027-01-01');
    expect(fechaDeFinDeVigencia('2026-12')).toBe('2026-12-31');
    expect(fechaDeFinDeVigencia('2027-02')).toBe('2027-02-28');
    expect(fechaDeFinDeVigencia('2028-02')).toBe('2028-02-29');
    expect(fechaDeInicioDeVigencia(null)).toBeNull();
    expect(fechaDeFinDeVigencia(null)).toBeNull();
  });

  it('de la fecha de la base vuelve al mes', () => {
    expect(mesDeFechaDeVigencia('2027-03-31')).toBe('2027-03');
    expect(mesDeFechaDeVigencia(null)).toBeNull();
    const fechas = vigenciaEnFechas({ vigenciaInicio: '2027-01', vigenciaFin: '2027-03' });
    expect(fechas).toEqual({ vigenciaInicio: '2027-01-01', vigenciaFin: '2027-03-31' });
    expect(vigenciaEnMeses(fechas)).toEqual({ vigenciaInicio: '2027-01', vigenciaFin: '2027-03' });
  });
});

describe('claseVigenteEnMes', () => {
  it('una clase inactiva no es vigente, aunque su vigencia cubra el mes', () => {
    const clase = { activo: false, vigenciaInicio: '2026-12-01', vigenciaFin: '2026-12-31' };
    expect(claseVigenteEnMes(clase, { anio: 2026, mes: 12 })).toBe(false);
    expect(claseVigenteEnMes({ ...clase, activo: true }, { anio: 2026, mes: 12 })).toBe(true);
  });
});

describe('cambiosDeVigencia', () => {
  const GUARDADA = { vigenciaInicio: null, vigenciaFin: '2027-03' };

  it('solo cuenta lo enviado que cambia; `null` quita; lo igual no es un cambio', () => {
    expect(cambiosDeVigencia(GUARDADA, { vigenciaFin: '2027-03' }).campos).toEqual([]);
    expect(cambiosDeVigencia(GUARDADA, { vigenciaInicio: null }).campos).toEqual([]);

    const cambios = cambiosDeVigencia(GUARDADA, { vigenciaInicio: '2027-01', vigenciaFin: null });
    expect(cambios.campos).toEqual(['vigenciaInicio', 'vigenciaFin']);
    expect(cambios.antes).toEqual({ vigenciaInicio: null, vigenciaFin: '2027-03' });
    expect(cambios.despues).toEqual({ vigenciaInicio: '2027-01', vigenciaFin: null });
    expect(cambios.resultante).toEqual({ vigenciaInicio: '2027-01', vigenciaFin: null });
    expect(cambios.invertida).toBeNull();
  });

  it('un fin anterior al inicio es el error de `vigenciaFin` si viene el fin y de `vigenciaInicio` si solo viene el inicio', () => {
    expect(cambiosDeVigencia(GUARDADA, { vigenciaInicio: '2027-05' }).invertida).toBe('vigenciaInicio');
    expect(
      cambiosDeVigencia({ vigenciaInicio: '2027-05', vigenciaFin: null }, { vigenciaFin: '2027-01' }).invertida,
    ).toBe('vigenciaFin');
    expect(cambiosDeVigencia(GUARDADA, { vigenciaInicio: '2027-05', vigenciaFin: '2027-04' }).invertida).toBe(
      'vigenciaFin',
    );
  });

  it('el inicio y el fin del mismo mes son válidos', () => {
    expect(cambiosDeVigencia(GUARDADA, { vigenciaInicio: '2027-03' }).invertida).toBeNull();
  });
});

describe('mesesFueraDeVigencia', () => {
  const MESES = ['2026-12', '2027-01', '2027-02'];

  it('devuelve, en orden, los meses antes del inicio y después del fin', () => {
    expect(mesesFueraDeVigencia(MESES, { vigenciaInicio: '2027-01', vigenciaFin: null })).toEqual(['2026-12']);
    expect(mesesFueraDeVigencia(MESES, { vigenciaInicio: null, vigenciaFin: '2026-12' })).toEqual([
      '2027-01',
      '2027-02',
    ]);
    expect(mesesFueraDeVigencia(MESES, { vigenciaInicio: '2027-02', vigenciaFin: '2027-02' })).toEqual([
      '2026-12',
      '2027-01',
    ]);
  });

  it('sin vigencia o con una que cubre todo, no deja fuera a nadie', () => {
    expect(mesesFueraDeVigencia(MESES, { vigenciaInicio: null, vigenciaFin: null })).toEqual([]);
    expect(mesesFueraDeVigencia(MESES, { vigenciaInicio: '2026-12', vigenciaFin: '2027-02' })).toEqual([]);
    expect(mesesFueraDeVigencia([], { vigenciaInicio: '2030-01', vigenciaFin: null })).toEqual([]);
  });
});
