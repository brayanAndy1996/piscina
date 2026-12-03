import { ESTADOS_CLASE_PARTICULAR } from '@aquagestion/contratos';
import { describe, expect, it } from 'vitest';
import {
  decidirAutorizacion,
  decidirCancelacion,
  decidirCobro,
  sePuedeEditar,
  sePuedeReprogramar,
} from './transiciones';

describe('qué admite cada estado de una clase particular', () => {
  it('solo una CREADA se edita', () => {
    expect(ESTADOS_CLASE_PARTICULAR.filter(sePuedeEditar)).toEqual(['CREADA']);
  });

  it('autorizar: la CREADA se autoriza, la CANCELADA no y las demás responden 200 sin escribir', () => {
    expect(decidirAutorizacion('CREADA')).toBe('AUTORIZAR');
    expect(decidirAutorizacion('CANCELADA')).toBe('NO_AUTORIZABLE');
    for (const estado of ['AUTORIZADA', 'PAGADA', 'REALIZADA'] as const) {
      expect(decidirAutorizacion(estado)).toBe('YA_AUTORIZADA');
    }
  });

  it('reprogramar: solo la AUTORIZADA y la PAGADA', () => {
    expect(ESTADOS_CLASE_PARTICULAR.filter(sePuedeReprogramar)).toEqual(['AUTORIZADA', 'PAGADA']);
  });

  it('cancelar: el estado decide antes que el pago', () => {
    expect(decidirCancelacion('CREADA', false)).toBe('CANCELAR');
    expect(decidirCancelacion('AUTORIZADA', false)).toBe('CANCELAR');
    expect(decidirCancelacion('AUTORIZADA', true)).toBe('PAGO_EN_VERIFICACION');
    expect(decidirCancelacion('PAGADA', false)).toBe('NO_CANCELABLE');
    expect(decidirCancelacion('PAGADA', true)).toBe('NO_CANCELABLE');
    expect(decidirCancelacion('REALIZADA', false)).toBe('NO_CANCELABLE');
    expect(decidirCancelacion('CANCELADA', false)).toBe('YA_CANCELADA');
  });

  it('cobrar: solo una AUTORIZADA sin pago pendiente (RN-13)', () => {
    expect(decidirCobro('AUTORIZADA', false)).toBe('COBRAR');
    expect(decidirCobro('AUTORIZADA', true)).toBe('PAGO_EN_VERIFICACION');
    expect(decidirCobro('PAGADA', false)).toBe('YA_PAGADA');
    expect(decidirCobro('REALIZADA', false)).toBe('YA_PAGADA');
    expect(decidirCobro('CREADA', false)).toBe('NO_COBRABLE');
    expect(decidirCobro('CANCELADA', false)).toBe('NO_COBRABLE');
  });
});
