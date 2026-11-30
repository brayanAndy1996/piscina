import { describe, expect, it } from 'vitest';
import { estadoDelDescuento } from './estado';
import { decidirDescuento, type DatosParaValidar } from './validacion';
import { vigenteEn } from './vigencia';

// Dominio puro de los códigos de descuento (spec 015, criterios 8, 14, 15, 16 y 17). Sin base de datos ni reloj: todo recibe hoy de Lima como texto.

const codigo: DatosParaValidar = {
  activo: true,
  fechaInicio: '2026-12-01',
  fechaFin: '2026-12-31',
  usosMaximos: 2,
  usosPorAlumno: 1,
  planIds: null,
};
const contexto = { hoy: '2026-12-15', planId: 'p1', usos: 0, usosDelAlumno: 0 as number | null };

describe('vigenteEn: las dos fechas incluidas (DR-3)', () => {
  it.each([
    ['2026-11-30', false],
    ['2026-12-01', true],
    ['2026-12-15', true],
    ['2026-12-31', true],
    ['2027-01-01', false],
  ])('hoy %s: %s', (hoy, esperado) => {
    expect(vigenteEn(codigo, hoy)).toBe(esperado);
  });

  it('un código inactivo nunca está vigente', () => {
    expect(vigenteEn({ ...codigo, activo: false }, '2026-12-15')).toBe(false);
  });
});

describe('estadoDelDescuento: el primero que se cumple', () => {
  it('inactivo gana a vencido y a agotado', () => {
    expect(estadoDelDescuento({ ...codigo, activo: false, fechaFin: '2026-01-01' }, 5, '2026-12-15')).toBe('INACTIVO');
  });
  it('vencido gana a agotado', () => {
    expect(estadoDelDescuento(codigo, 5, '2027-01-01')).toBe('VENCIDO');
  });
  it('programado antes de su inicio', () => {
    expect(estadoDelDescuento(codigo, 0, '2026-11-30')).toBe('PROGRAMADO');
  });
  it('agotado con los usos iguales al máximo', () => {
    expect(estadoDelDescuento(codigo, 2, '2026-12-15')).toBe('AGOTADO');
    expect(estadoDelDescuento(codigo, 1, '2026-12-15')).toBe('VIGENTE');
  });
});

describe('decidirDescuento: los motivos, en su orden (criterio 14)', () => {
  it('lo acepta cuando todo está bien', () => {
    expect(decidirDescuento(codigo, contexto)).toBeNull();
  });
  it('NO_EXISTE: un código inactivo, aunque también esté vencido y agotado', () => {
    expect(decidirDescuento({ ...codigo, activo: false }, { ...contexto, hoy: '2030-01-01', usos: 9 })).toBe(
      'NO_EXISTE',
    );
  });
  it('NO_VIGENTE antes que AGOTADO', () => {
    expect(decidirDescuento(codigo, { ...contexto, hoy: '2027-01-01', usos: 9 })).toBe('NO_VIGENTE');
  });
  it('NO_APLICA_AL_PLAN con otro plan, y aplica a todos con planIds nulo', () => {
    expect(decidirDescuento({ ...codigo, planIds: ['p2'] }, contexto)).toBe('NO_APLICA_AL_PLAN');
    expect(decidirDescuento({ ...codigo, planIds: ['p1', 'p2'] }, contexto)).toBeNull();
  });
  it('AGOTADO con los usos iguales al máximo, antes que LIMITE_DEL_ALUMNO', () => {
    expect(decidirDescuento(codigo, { ...contexto, usos: 2, usosDelAlumno: 1 })).toBe('AGOTADO');
  });
  it('LIMITE_DEL_ALUMNO solo si se conoce al alumno y el código tiene límite por alumno', () => {
    expect(decidirDescuento(codigo, { ...contexto, usos: 1, usosDelAlumno: 1 })).toBe('LIMITE_DEL_ALUMNO');
    expect(decidirDescuento(codigo, { ...contexto, usos: 1, usosDelAlumno: null })).toBeNull();
    expect(decidirDescuento({ ...codigo, usosPorAlumno: null }, { ...contexto, usos: 1, usosDelAlumno: 5 })).toBeNull();
  });
});
