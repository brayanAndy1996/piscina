import { describe, expect, it } from 'vitest';
import {
  limiteParaAnotarElBorrado,
  limiteParaDescartar,
  MULTIMEDIA_MARGEN_DE_BORRADO_MINUTOS,
  subidaVencida,
} from './limpieza';

// Spec 014, criterio 33 y DT-22 y DT-27 (dominio puro): cuándo vence una subida y cuándo se anota el borrado de una descartada.

const T0 = new Date('2026-11-15T15:00:00.000Z');
const despues = (minutos: number, segundos = 0) => new Date(T0.getTime() + minutos * 60_000 + segundos * 1000);

describe('la limpieza de multimedia', () => {
  it('el margen es de 15 minutos', () => {
    expect(MULTIMEDIA_MARGEN_DE_BORRADO_MINUTOS).toBe(15);
  });

  it('una subida vence a los 15 minutos de su creado_en, no antes', () => {
    expect(subidaVencida(T0, despues(14, 59))).toBe(false);
    expect(subidaVencida(T0, despues(15))).toBe(true);
    expect(subidaVencida(T0, despues(15, 1))).toBe(true);
  });

  it('se descarta lo creado hace más de 15 minutos y se anota el borrado de lo creado hace más de 30', () => {
    const ahora = despues(30, 1);
    expect(limiteParaDescartar(ahora).getTime()).toBe(despues(15, 1).getTime());
    expect(T0 < limiteParaAnotarElBorrado(ahora)).toBe(true);
    expect(T0 < limiteParaAnotarElBorrado(despues(29, 59))).toBe(false);
  });
});
