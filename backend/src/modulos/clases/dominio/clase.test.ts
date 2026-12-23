// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): ya no hay domingos: los ejemplos con el 7 usan el sábado.
import { describe, expect, it } from 'vitest';
import { cambiosPedidosClase, diasDelLoteEnOrden, esReactivacion, ordenDeClases } from './clase';

const ENTRENADOR = '3f2b8f0e-6a6c-4c1e-9a53-0d1c2b3a4e5f';
const OTRO = '9a1c7e2d-4b5f-4c3a-8d6e-1f2a3b4c5d6e';
const GUARDADA = { entrenadorId: ENTRENADOR, aforo: 30, activo: true };

describe('cambiosPedidosClase (criterio 21)', () => {
  it('lo que ya vale no es un cambio, aunque el entrenador venga en mayúsculas', () => {
    expect(cambiosPedidosClase(GUARDADA, { aforo: 30 }).campos).toEqual([]);
    expect(cambiosPedidosClase(GUARDADA, { activo: true }).campos).toEqual([]);
    expect(cambiosPedidosClase(GUARDADA, { entrenadorId: ENTRENADOR.toUpperCase() }).campos).toEqual([]);
  });

  it('devuelve solo los campos que cambian, con antes y después, y la clase resultante', () => {
    const cambios = cambiosPedidosClase(GUARDADA, { entrenadorId: OTRO.toUpperCase(), aforo: 30, activo: false });

    expect(cambios.campos).toEqual(['entrenadorId', 'activo']);
    expect(cambios.antes).toEqual({ entrenadorId: ENTRENADOR, activo: true });
    expect(cambios.despues).toEqual({ entrenadorId: OTRO, activo: false });
    expect(cambios.resultante).toEqual({ entrenadorId: OTRO, aforo: 30, activo: false });
  });

  it('un cambio de aforo trae solo el aforo', () => {
    const cambios = cambiosPedidosClase(GUARDADA, { aforo: 25 });

    expect(cambios.antes).toEqual({ aforo: 30 });
    expect(cambios.despues).toEqual({ aforo: 25 });
  });
});

describe('esReactivacion', () => {
  it('solo una clase inactiva que queda activa', () => {
    const inactiva = { ...GUARDADA, activo: false };
    expect(esReactivacion(inactiva, { ...inactiva, activo: true })).toBe(true);
    expect(esReactivacion(GUARDADA, GUARDADA)).toBe(false);
    expect(esReactivacion(GUARDADA, { ...GUARDADA, activo: false })).toBe(false);
    expect(esReactivacion(inactiva, inactiva)).toBe(false);
  });
});

describe('ordenDeClases (criterio 24)', () => {
  it('ordena por día, hora de inicio, nivel (BASICO, INTERMEDIO, AVANZADO) y id', () => {
    const clases = [
      { id: 'd', diaSemana: 2, horaInicio: '08:00', nivel: 'BASICO' as const },
      { id: 'c', diaSemana: 1, horaInicio: '19:00', nivel: 'BASICO' as const },
      { id: 'b', diaSemana: 1, horaInicio: '09:00', nivel: 'AVANZADO' as const },
      { id: 'a', diaSemana: 1, horaInicio: '09:00', nivel: 'BASICO' as const },
      { id: 'f', diaSemana: 1, horaInicio: '09:00', nivel: 'INTERMEDIO' as const },
      { id: 'e', diaSemana: 1, horaInicio: '09:00', nivel: 'INTERMEDIO' as const },
    ];

    expect([...clases].sort(ordenDeClases).map((clase) => clase.id)).toEqual(['a', 'e', 'f', 'b', 'c', 'd']);
  });
});

describe('diasDelLoteEnOrden (spec 024, criterios 1 y 11)', () => {
  it('ordena de lunes (1) a sábado (6) sin importar el orden recibido', () => {
    expect(diasDelLoteEnOrden([5, 1, 3])).toEqual([1, 3, 5]);
    expect(diasDelLoteEnOrden([6, 1, 4])).toEqual([1, 4, 6]);
    expect(diasDelLoteEnOrden([6, 5, 4, 3, 2, 1])).toEqual([1, 2, 3, 4, 5, 6]);
    expect(diasDelLoteEnOrden([4])).toEqual([4]);
  });

  it('el orden es numérico, no de texto, y no modifica la lista recibida', () => {
    const recibida = [6, 2, 1] as const;
    expect(diasDelLoteEnOrden(recibida)).toEqual([1, 2, 6]);
    expect(recibida).toEqual([6, 2, 1]);
  });
});
