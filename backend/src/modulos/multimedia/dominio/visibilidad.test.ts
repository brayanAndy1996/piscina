import { describe, expect, it } from 'vitest';
import { hayLugarEnElMes } from './limite';
import { audienciaParaEscribir, audienciaParaVer, puedeBorrar, puedeVer } from './visibilidad';

// Spec 014, criterios 3, 4 y 21 (dominio puro): quién sube, quién ve y quién borra, según la celda, el autor y «suyo».

const ACTOR = '11111111-1111-4111-8111-111111111111';
const OTRO = '22222222-2222-4222-8222-222222222222';

describe('la audiencia según la celda', () => {
  it('para subir y borrar: TODO es el administrador, SUS_ALUMNOS el entrenador y cualquier otra celda, ninguno', () => {
    expect(audienciaParaEscribir('TODO')).toBe('ADMINISTRADOR');
    expect(audienciaParaEscribir('SUS_ALUMNOS')).toBe('ENTRENADOR');
    for (const celda of [undefined, 'PROPIO', 'LOS_QUE_SUBE', 'SUS_CLASES', 'SU_CAJA', 'ALUMNOS'] as const) {
      expect(audienciaParaEscribir(celda)).toBe('NINGUNO');
    }
  });

  it('para ver: TODO es el administrador, LOS_QUE_SUBE el entrenador y cualquier otra celda (también PROPIO), ninguno', () => {
    expect(audienciaParaVer('TODO')).toBe('ADMINISTRADOR');
    expect(audienciaParaVer('LOS_QUE_SUBE')).toBe('ENTRENADOR');
    for (const celda of [undefined, 'PROPIO', 'SUS_ALUMNOS', 'SUS_CLASES', 'SU_CAJA', 'ALUMNOS'] as const) {
      expect(audienciaParaVer(celda)).toBe('NINGUNO');
    }
  });
});

describe('puedeVer y puedeBorrar', () => {
  const casos = [
    // audiencia, autor, alumno suyo, resultado
    ['ADMINISTRADOR', ACTOR, true, true],
    ['ADMINISTRADOR', OTRO, true, true],
    ['ADMINISTRADOR', OTRO, false, true],
    ['ENTRENADOR', ACTOR, true, true],
    ['ENTRENADOR', ACTOR, false, false],
    ['ENTRENADOR', OTRO, true, false],
    ['ENTRENADOR', OTRO, false, false],
    ['NINGUNO', ACTOR, true, false],
    ['NINGUNO', OTRO, false, false],
  ] as const;

  it.each(casos)('%s, autor %s, alumno suyo %s: %s', (audiencia, autor, suyo, esperado) => {
    expect(puedeVer(audiencia, ACTOR, { subidoPor: autor }, suyo)).toBe(esperado);
    expect(puedeBorrar(audiencia, ACTOR, { subidoPor: autor }, suyo)).toBe(esperado);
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
