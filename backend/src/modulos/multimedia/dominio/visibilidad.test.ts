import { describe, expect, it } from 'vitest';
import { hayLugarEnElMes } from './limite';
import {
  audienciaParaEscribir,
  audienciaParaVer,
  type EstadoDeLaFila,
  estadoAlSubir,
  puedeBorrar,
  puedeVer,
} from './visibilidad';

// Spec 014, criterios 3, 4 y 21, y 041b, criterios 37 a 39 y 44 (dominio puro): quién sube, quién ve y quién borra, según la celda, el estado, el autor y si el alumno es visible.

const ACTOR = '11111111-1111-4111-8111-111111111111';
const OTRO = '22222222-2222-4222-8222-222222222222';
const ESTADOS: readonly EstadoDeLaFila[] = ['SUBIENDO', 'PENDIENTE', 'VISIBLE', 'RECHAZADA', 'ELIMINADA', 'DESCARTADA'];

describe('la audiencia según la celda', () => {
  it('para subir y borrar: TODO es el administrador, CON_APROBACION el entrenador y cualquier otra celda, ninguno', () => {
    expect(audienciaParaEscribir('TODO')).toBe('ADMINISTRADOR');
    expect(audienciaParaEscribir('CON_APROBACION')).toBe('ENTRENADOR');
    for (const celda of [undefined, 'PROPIO', 'APROBADAS_Y_SUYAS', 'SUS_CLASES', 'SU_CAJA', 'ALUMNOS'] as const) {
      expect(audienciaParaEscribir(celda)).toBe('NINGUNO');
    }
  });

  it('para ver: TODO es el personal, APROBADAS_Y_SUYAS el entrenador y cualquier otra celda (también PROPIO), ninguno', () => {
    expect(audienciaParaVer('TODO')).toBe('ADMINISTRADOR');
    expect(audienciaParaVer('APROBADAS_Y_SUYAS')).toBe('ENTRENADOR');
    for (const celda of [undefined, 'PROPIO', 'CON_APROBACION', 'SUS_CLASES', 'SU_CAJA', 'ALUMNOS'] as const) {
      expect(audienciaParaVer(celda)).toBe('NINGUNO');
    }
  });

  it('la subida del administrador queda visible y la del entrenador, pendiente', () => {
    expect(estadoAlSubir('ADMINISTRADOR')).toBe('VISIBLE');
    expect(estadoAlSubir('ENTRENADOR')).toBe('PENDIENTE');
  });
});

describe('puedeVer (la imagen)', () => {
  const casos = [
    // audiencia, autor, alumno visible, estados que ven
    ['ADMINISTRADOR', ACTOR, true, ['PENDIENTE', 'VISIBLE']],
    ['ADMINISTRADOR', OTRO, false, ['PENDIENTE', 'VISIBLE']],
    ['ENTRENADOR', ACTOR, true, ['PENDIENTE', 'VISIBLE']],
    ['ENTRENADOR', OTRO, true, ['VISIBLE']],
    ['ENTRENADOR', ACTOR, false, []],
    ['ENTRENADOR', OTRO, false, []],
    ['NINGUNO', ACTOR, true, []],
  ] as const;

  it.each(casos)('%s, autor %s, alumno visible %s: ve %j', (audiencia, autor, visible, ven) => {
    for (const estado of ESTADOS) {
      expect(puedeVer(audiencia, ACTOR, { subidoPor: autor, estado }, visible), estado).toBe(
        (ven as readonly string[]).includes(estado),
      );
    }
  });
});

describe('puedeBorrar', () => {
  const casos = [
    ['ADMINISTRADOR', ACTOR, true, true],
    ['ADMINISTRADOR', OTRO, false, true],
    ['ENTRENADOR', ACTOR, true, true],
    ['ENTRENADOR', ACTOR, false, false],
    ['ENTRENADOR', OTRO, true, false],
    ['NINGUNO', ACTOR, true, false],
  ] as const;

  it.each(casos)('%s, autor %s, alumno visible %s: %s', (audiencia, autor, visible, esperado) => {
    for (const estado of ESTADOS) {
      const seBorra = esperado && (estado === 'PENDIENTE' || estado === 'VISIBLE');
      expect(puedeBorrar(audiencia, ACTOR, { subidoPor: autor, estado }, visible), estado).toBe(seBorra);
    }
  });
});

describe('el límite del mes', () => {
  it('hay lugar con 19 y no con 20 ni más', () => {
    expect(hayLugarEnElMes(0)).toBe(true);
    expect(hayLugarEnElMes(19)).toBe(true);
    expect(hayLugarEnElMes(20)).toBe(false);
    expect(hayLugarEnElMes(21)).toBe(false);
  });
});
