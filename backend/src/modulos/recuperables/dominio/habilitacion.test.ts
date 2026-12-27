import { describe, expect, it } from 'vitest';
import { decidirHabilitacion, type EntradaDeHabilitar, noUsadasDe } from './habilitacion';

const entrada = (sobre: Partial<EntradaDeHabilitar> = {}): EntradaDeHabilitar => ({
  alumnoInactivo: false,
  matricula: { id: 'm1', estado: 'FINALIZADA', clasesTotales: 12, clasesUsadas: 8 },
  yaHabilitada: false,
  cantidad: 2,
  fechaLimite: '2026-12-20',
  desde: '2026-12-09',
  hasta: '2027-01-31',
  ...sobre,
});

const codigoDe = (sobre: Partial<EntradaDeHabilitar>): unknown => {
  const decision = decidirHabilitacion(entrada(sobre));
  return decision.tipo === 'RECHAZO' ? decision.rechazo : decision;
};

describe('las decisiones de habilitar clases recuperables (criterio 5)', () => {
  it('acepta con las no usadas de una matrícula FINALIZADA', () => {
    expect(decidirHabilitacion(entrada())).toEqual({ tipo: 'HABILITAR', noUsadas: 4 });
    expect(decidirHabilitacion(entrada({ cantidad: 4 })).tipo).toBe('HABILITAR');
  });

  it('el alumno inactivo gana a todo lo demás', () => {
    expect(codigoDe({ alumnoInactivo: true, matricula: null, cantidad: 99 })).toEqual({ codigo: 'ALUMNO_INACTIVO' });
  });

  it('sin matrícula, con la matrícula VIGENTE o con todas usadas: SIN_CLASES_NO_USADAS con su motivo, antes que lo demás', () => {
    expect(codigoDe({ matricula: null })).toEqual({ codigo: 'SIN_CLASES_NO_USADAS', motivo: 'SIN_MATRICULA' });
    expect(codigoDe({ matricula: { id: 'm', estado: 'VIGENTE', clasesTotales: 12, clasesUsadas: 8 } })).toEqual({
      codigo: 'SIN_CLASES_NO_USADAS',
      motivo: 'MES_NO_CERRADO',
    });
    expect(
      codigoDe({
        matricula: { id: 'm', estado: 'FINALIZADA', clasesTotales: 12, clasesUsadas: 12 },
        yaHabilitada: true,
        cantidad: 5,
      }),
    ).toEqual({ codigo: 'SIN_CLASES_NO_USADAS', motivo: 'TODAS_USADAS' });
  });

  it('ya habilitada gana a la cantidad y a la fecha', () => {
    expect(codigoDe({ yaHabilitada: true, cantidad: 9, fechaLimite: '2030-01-01' })).toEqual({
      codigo: 'YA_HABILITADAS',
    });
  });

  it('la cantidad mayor que las no usadas gana a la fecha, y trae las no usadas', () => {
    expect(codigoDe({ cantidad: 5, fechaLimite: '2030-01-01' })).toEqual({
      codigo: 'CANTIDAD_MAYOR_QUE_NO_USADAS',
      noUsadas: 4,
    });
  });

  it.each([
    ['el día anterior a hoy', '2026-12-08', false],
    ['hoy', '2026-12-09', true],
    ['el último día permitido', '2027-01-31', true],
    ['el día posterior al último permitido', '2027-02-01', false],
  ])('la fecha límite %s (%s)', (_nombre, fechaLimite, valida) => {
    const decision = decidirHabilitacion(entrada({ fechaLimite }));

    expect(decision.tipo === 'HABILITAR').toBe(valida);
    if (!valida) {
      expect(decision).toEqual({
        tipo: 'RECHAZO',
        rechazo: { codigo: 'FECHA_LIMITE_NO_PERMITIDA', desde: '2026-12-09', hasta: '2027-01-31' },
      });
    }
  });

  it('noUsadasDe nunca es negativa', () => {
    expect(noUsadasDe({ clasesTotales: 12, clasesUsadas: 8 })).toBe(4);
    expect(noUsadasDe({ clasesTotales: 12, clasesUsadas: 13 })).toBe(0);
  });
});
