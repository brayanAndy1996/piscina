import { describe, expect, it } from 'vitest';
import {
  type AlumnoParaLista,
  coincidePorNombre,
  dniBuscado,
  filtrarAlumnos,
  ordenarAlumnos,
  paginar,
  palabrasDelTexto,
} from './lista';

// 025a, criterios 7, 8 y 11 a 14: funciones puras de la lista (coincidencia por nombre, filtros, orden y página).

function alumno(id: string, cambios: Partial<AlumnoParaLista> = {}): AlumnoParaLista {
  return {
    id,
    nombres: 'Ana',
    apellidos: 'Pérez',
    nivel: 'BASICO',
    estado: 'ALUMNO_ACTIVO',
    mensualidad: null,
    tieneFoto: false,
    pagoPendiente: false,
    coincideDni: false,
    ...cambios,
  };
}

describe('dniBuscado', () => {
  it('criterio 11: solo 8 dígitos exactos son un DNI (no hay coincidencia parcial)', () => {
    expect(dniBuscado('12345678')).toBe('12345678');
    expect(dniBuscado(' 12345678 ')).toBe('12345678');
    expect(dniBuscado('1234567')).toBeNull();
    expect(dniBuscado('123456789')).toBeNull();
    expect(dniBuscado('1234567a')).toBeNull();
    expect(dniBuscado('12345678\n')).toBe('12345678');
    expect(dniBuscado(undefined)).toBeNull();
  });
});

describe('palabrasDelTexto', () => {
  it('criterio 11: normaliza (tildes, ñ, mayúsculas, NFD) y deja solo las primeras 5 palabras', () => {
    expect(palabrasDelTexto('  PÉREZ   Ñandú  ')).toEqual(['perez', 'nandu']);
    expect(palabrasDelTexto('Pérez')).toEqual(['perez']);
    expect(palabrasDelTexto('a b c d e f g')).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(palabrasDelTexto(undefined)).toEqual([]);
  });
});

describe('coincidePorNombre', () => {
  it('criterio 11: cada palabra debe aparecer en «nombres apellidos», en cualquier orden', () => {
    const palabras = palabrasDelTexto('perez ana');
    expect(coincidePorNombre('Ana María', 'Pérez Soto', palabras)).toBe(true);
    expect(coincidePorNombre('Luis', 'Pérez Soto', palabras)).toBe(false);
  });

  it('criterio 11: un nombre guardado en NFD se encuentra buscando con tilde o sin ella', () => {
    expect(coincidePorNombre('José', 'Nuñez', palabrasDelTexto('josé núñez'))).toBe(true);
    expect(coincidePorNombre('José', 'Nuñez', palabrasDelTexto('jose nunez'))).toBe(true);
  });

  it('criterio 11: %, _ y \\ son texto y no comodines', () => {
    expect(coincidePorNombre('Ana', 'Pérez', palabrasDelTexto('%%'))).toBe(false);
    expect(coincidePorNombre('Ana', 'Pérez', palabrasDelTexto('a_a'))).toBe(false);
    expect(coincidePorNombre('Ana', 'Pérez', palabrasDelTexto('\\\\'))).toBe(false);
    expect(coincidePorNombre('A_a', 'Pérez', palabrasDelTexto('a_a'))).toBe(true);
  });

  it('criterio 11: con más de 5 palabras las demás se ignoran', () => {
    expect(coincidePorNombre('Ana', 'Pérez', palabrasDelTexto('ana perez a a a zzzz'))).toBe(true);
  });
});

describe('filtrarAlumnos', () => {
  const alumnos = [
    alumno('1', { nombres: 'Ana', apellidos: 'Pérez', coincideDni: true }),
    alumno('2', { nombres: 'Luis', apellidos: 'Gómez', estado: 'ALUMNO_VENCIDO', nivel: 'AVANZADO', tieneFoto: true }),
    alumno('3', { nombres: 'Rosa', apellidos: 'Díaz', estado: 'INACTIVO', mensualidad: 'AL_DIA' }),
    alumno('4', { nombres: 'Teo', apellidos: 'Ruiz', mensualidad: 'POR_VENCER', nivel: 'INTERMEDIO' }),
  ];
  const ids = (lista: readonly AlumnoParaLista[]) => lista.map((a) => a.id);

  it('criterio 14: sin filtros devuelve a todos', () => {
    expect(ids(filtrarAlumnos(alumnos, {}))).toEqual(['1', '2', '3', '4']);
  });

  it('criterio 11: el DNI buscado trae solo a quien coincide (y no por el nombre)', () => {
    expect(ids(filtrarAlumnos(alumnos, { texto: '12345678' }))).toEqual(['1']);
    expect(ids(filtrarAlumnos(alumnos, { texto: '1234567' }))).toEqual([]);
  });

  it('criterio 11: un DNI que no coincide con nadie no trae a todos', () => {
    expect(
      ids(
        filtrarAlumnos(
          alumnos.map((a) => ({ ...a, coincideDni: false })),
          { texto: '12345678' },
        ),
      ),
    ).toEqual([]);
  });

  it('criterio 12: estado, nivel y foto filtran cada uno', () => {
    expect(ids(filtrarAlumnos(alumnos, { estado: 'ALUMNO_VENCIDO' }))).toEqual(['2']);
    expect(ids(filtrarAlumnos(alumnos, { estado: 'INACTIVO' }))).toEqual(['3']);
    expect(ids(filtrarAlumnos(alumnos, { nivel: 'INTERMEDIO' }))).toEqual(['4']);
    expect(ids(filtrarAlumnos(alumnos, { conFoto: true }))).toEqual(['2']);
    expect(ids(filtrarAlumnos(alumnos, { conFoto: false }))).toEqual(['1', '3', '4']);
  });

  it('criterio 13: la mensualidad filtra y SIN_MENSUALIDAD es la de null', () => {
    expect(ids(filtrarAlumnos(alumnos, { mensualidad: 'AL_DIA' }))).toEqual(['3']);
    expect(ids(filtrarAlumnos(alumnos, { mensualidad: 'POR_VENCER' }))).toEqual(['4']);
    expect(ids(filtrarAlumnos(alumnos, { mensualidad: 'VENCIDO' }))).toEqual([]);
    expect(ids(filtrarAlumnos(alumnos, { mensualidad: 'SIN_MENSUALIDAD' }))).toEqual(['1', '2']);
  });

  it('criterio 14: los filtros se combinan con «y»', () => {
    expect(ids(filtrarAlumnos(alumnos, { conFoto: false, mensualidad: 'SIN_MENSUALIDAD' }))).toEqual(['1']);
    expect(ids(filtrarAlumnos(alumnos, { texto: 'ana', nivel: 'AVANZADO' }))).toEqual([]);
    expect(ids(filtrarAlumnos(alumnos, { texto: 'DIAZ', estado: 'INACTIVO', mensualidad: 'AL_DIA' }))).toEqual(['3']);
  });
});

describe('ordenarAlumnos', () => {
  it('criterio 7: por apellidos y nombres con Intl.Collator("es"): Álvarez junto a Alvarez, Ñ después de N, sin depender del orden de entrada', () => {
    const entrada = [
      alumno('a', { apellidos: 'Ortiz' }),
      alumno('b', { apellidos: 'Nuñez' }),
      alumno('c', { apellidos: 'Álvarez' }),
      alumno('d', { apellidos: 'Núñez' }),
      alumno('e', { apellidos: 'alvarado' }),
      alumno('f', { apellidos: 'Alvarez' }),
      alumno('g', { apellidos: 'Zúñiga' }),
    ];
    const esperado = ordenarAlumnos(entrada).map((a) => a.apellidos);
    expect(esperado.slice(0, 3)).toEqual(['alvarado', 'Alvarez', 'Álvarez']);
    expect(esperado.indexOf('Ortiz')).toBeGreaterThan(esperado.indexOf('Núñez'));
    expect(esperado.at(-1)).toBe('Zúñiga');
    expect(ordenarAlumnos([...entrada].reverse()).map((a) => a.apellidos)).toEqual(esperado);
  });

  it('criterio 7: con apellidos y nombres idénticos manda el id; no modifica la entrada', () => {
    const entrada = [alumno('b'), alumno('a'), alumno('c', { nombres: 'Ana', apellidos: 'Pérez' })];
    expect(ordenarAlumnos(entrada).map((a) => a.id)).toEqual(['a', 'b', 'c']);
    expect(entrada.map((a) => a.id)).toEqual(['b', 'a', 'c']);
  });

  it('criterio 7: los nombres desempatan los apellidos iguales', () => {
    const entrada = [alumno('1', { nombres: 'Zoe' }), alumno('2', { nombres: 'Ana' })];
    expect(ordenarAlumnos(entrada).map((a) => a.id)).toEqual(['2', '1']);
  });
});

describe('paginar', () => {
  const todos = Array.from({ length: 121 }, (_, i) => i + 1);

  it('criterio 8: con 121, la 1 y la 2 traen 50, la 3 trae 21 y la 4 queda vacía', () => {
    expect(paginar(todos, 1)).toHaveLength(50);
    expect(paginar(todos, 2)).toHaveLength(50);
    expect(paginar(todos, 3)).toHaveLength(21);
    expect(paginar(todos, 4)).toEqual([]);
    expect(paginar(todos, 10000)).toEqual([]);
  });

  it('criterio 8: la página k trae las posiciones 50·(k−1)+1 a 50·k', () => {
    expect(paginar(todos, 2)[0]).toBe(51);
    expect(paginar(todos, 2).at(-1)).toBe(100);
    expect(paginar(todos, 3).at(-1)).toBe(121);
  });

  it('criterio 8: recorrer las páginas da cada elemento una sola vez', () => {
    expect([1, 2, 3].flatMap((pagina) => paginar(todos, pagina))).toEqual(todos);
  });
});
