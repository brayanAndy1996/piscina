import { describe, expect, it } from 'vitest';
import {
  ALUMNOS_POR_PAGINA,
  alumnoDeLaListaSchema,
  consultaListaAlumnosSchema,
  FILTROS_DE_MENSUALIDAD,
  listaAlumnosSchema,
  PAGINA_MAXIMA_LISTA,
} from './lista-alumnos';

// 025a, criterios 8 y 11 a 14: lo que el contrato resuelve por su cuenta (valores por omisión y recortes). Las claves exactas las fija la prueba protegida.

describe('consultaListaAlumnosSchema (025a)', () => {
  it('criterio 14: {} da la página 1 sin filtros', () => {
    expect(consultaListaAlumnosSchema.parse({})).toEqual({ pagina: 1 });
  });

  it('criterio 11: el texto se recorta y un texto en blanco queda sin filtrar', () => {
    expect(consultaListaAlumnosSchema.parse({ texto: '  perez ana ' }).texto).toBe('perez ana');
    expect(consultaListaAlumnosSchema.parse({ texto: '   ' }).texto).toBeUndefined();
  });

  it('criterio 11: 2 caracteres es el mínimo, contados por puntos de código, y 60 el máximo', () => {
    expect(consultaListaAlumnosSchema.safeParse({ texto: 'ñu' }).success).toBe(true);
    expect(consultaListaAlumnosSchema.safeParse({ texto: 'ñ' }).success).toBe(false);
    expect(consultaListaAlumnosSchema.safeParse({ texto: 'ñ'.repeat(60) }).success).toBe(true);
    expect(consultaListaAlumnosSchema.safeParse({ texto: 'ñ'.repeat(61) }).success).toBe(false);
  });

  it.each([
    ['dos espacios de ancho cero', '\u200b\u200b'],
    ['una letra y un espacio de ancho cero', 'a\u200b'],
    ['dos patrones Braille en blanco', '\u2800\u2800'],
    ['una letra y un control bidireccional', 'a\u202e'],
    ['una letra y una marca de dirección', 'a\u200e'],
    ['una letra y una letra Hangul en blanco', 'a\u3164'],
    ['una letra y un guion blando', 'a\u00ad'],
    ['una sola letra con tilde en NFC', '\u00e1'],
    ['una sola letra con tilde en NFD', 'a\u0301'],
  ])('criterio 11: %s no tiene 2 caracteres visibles y se rechaza, con el error en texto', (_nombre, texto) => {
    const resultado = consultaListaAlumnosSchema.safeParse({ texto });

    expect(resultado.success).toBe(false);
    expect((resultado.error?.issues ?? []).map((problema) => problema.path.join('.'))).toContain('texto');
  });

  it('criterio 11: dos letras visibles con un carácter invisible entre ellas se aceptan', () => {
    expect(consultaListaAlumnosSchema.safeParse({ texto: 'a\u200bb' }).success).toBe(true);
  });

  it('criterio 8: los extremos de la página y las constantes', () => {
    expect(ALUMNOS_POR_PAGINA).toBe(50);
    expect(PAGINA_MAXIMA_LISTA).toBe(10000);
    expect(consultaListaAlumnosSchema.safeParse({ pagina: 1 }).success).toBe(true);
    expect(consultaListaAlumnosSchema.safeParse({ pagina: PAGINA_MAXIMA_LISTA }).success).toBe(true);
    expect(consultaListaAlumnosSchema.safeParse({ pagina: PAGINA_MAXIMA_LISTA + 1 }).success).toBe(false);
    expect(consultaListaAlumnosSchema.safeParse({ pagina: 0 }).success).toBe(false);
  });

  it('criterio 13: SIN_MENSUALIDAD es solo del filtro y se suma a los cuatro estados', () => {
    expect(FILTROS_DE_MENSUALIDAD).toEqual([
      'AL_DIA',
      'POR_VENCER',
      'VENCIDO',
      'PENDIENTE_VERIFICACION',
      'SIN_MENSUALIDAD',
    ]);
  });

  it('criterio 12: conFoto false es un filtro (no se confunde con «sin valor»)', () => {
    expect(consultaListaAlumnosSchema.parse({ conFoto: false }).conFoto).toBe(false);
  });

  it('criterio 14: el error de un filtro inválido señala su campo', () => {
    const resultado = consultaListaAlumnosSchema.safeParse({ estado: 'CLIENTE', nivel: 'CROLL', mensualidad: 'x' });
    expect(resultado.success).toBe(false);
    const campos = (resultado.error?.issues ?? []).map((problema) => problema.path.join('.'));
    expect(campos).toEqual(expect.arrayContaining(['estado', 'nivel', 'mensualidad']));
  });
});

describe('listaAlumnosSchema y alumnoDeLaListaSchema (025a)', () => {
  const fila = {
    id: '3f8a8a52-6a56-4a8c-9c6e-0d6c7a6d3a11',
    nombres: 'Ana',
    apellidos: 'Pérez',
    nivel: 'BASICO',
    estado: 'ALUMNO_ACTIVO',
    mensualidad: null,
    tieneFoto: false,
    pagoPendiente: false,
  };

  it('una fila sin mensualidad (null) es válida y la respuesta de la 025a lleva clase: null', () => {
    expect(alumnoDeLaListaSchema.safeParse(fila).success).toBe(true);
    const lista = { mes: '2026-12', pagina: 1, porPagina: 50, total: 1, clase: null, alumnos: [fila] };
    expect(listaAlumnosSchema.safeParse(lista).success).toBe(true);
  });
});
