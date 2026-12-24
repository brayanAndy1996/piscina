// spec: 015-codigos-descuento (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23; D-43 punto 9, aprobada por Bryan el 22/12/2026): la cotización lleva `horario` en vez de `claseIds`.
import { describe, expect, it } from 'vitest';
import * as contratos from './index';

// Criterios 7 y 32 (críticos, DR-8): en `packages/contratos/src/descuentos.ts`, reexportado en el índice: `normalizarCodigoDescuento` (de lo que escribe la persona se quitan los caracteres de espacio —el `\s` de JavaScript, también U+00A0 y
// U+3000— y los guiones `-`, y las letras `a`–`z` pasan a mayúsculas; si lo que queda no cumple `^[A-Z0-9]{4,20}$`, el texto no es válido; no se aplica NFKC ni `toUpperCase` a otros caracteres), `codigoDescuentoEntradaSchema` (texto de 1 a 40),
// `tipoDescuentoSchema`, `MOTIVOS_DESCUENTO_NO_APLICABLE` y `codigoDescuento?` en `cotizarInscripcionSchema` (que sigue estricto).
// Lecturas estrictas elegidas: (1) la spec no dice qué devuelve `normalizarCodigoDescuento` con un texto no válido: la prueba acepta cualquier valor que no sea un código válido (`null`, `undefined`, texto vacío…), siempre que el resultado no
// cumpla `^[A-Z0-9]{4,20}$`; (2) los esquemas se leen con una comprobación previa para que, antes de implementarlos, la prueba falle con un mensaje claro y no con un error de tipos.

interface Esquema {
  safeParse: (valor: unknown) => { success: boolean; data?: unknown };
}

function exportado<T>(nombre: string): T {
  const valor = (contratos as unknown as Record<string, unknown>)[nombre];
  if (valor === undefined) {
    throw new Error(`Falta la funcionalidad de la 015: @aquagestion/contratos no exporta ${nombre}.`);
  }
  return valor as T;
}

const FORMATO = /^[A-Z0-9]{4,20}$/;
const normalizar = (texto: string): unknown =>
  exportado<(texto: string) => unknown>('normalizarCodigoDescuento')(texto);

/** `true` si el resultado de la normalización es un código válido (un texto de 4 a 20 caracteres `A`–`Z` y `0`–`9`). */
const esValido = (resultado: unknown): boolean => typeof resultado === 'string' && FORMATO.test(resultado);

describe('normalizarCodigoDescuento (criterio 7)', () => {
  it.each([
    ['" verano-10 "', ' verano-10 ', 'VERANO10'],
    ['"VERANO 10"', 'VERANO 10', 'VERANO10'],
    ['"Verano10"', 'Verano10', 'VERANO10'],
    ['"VERANO-10"', 'VERANO-10', 'VERANO10'],
    ['con varios guiones y espacios', '  v-e-r-a-n-o 1-0  ', 'VERANO10'],
    ['con tabulaciones y saltos de línea', '\tVERANO\n10\r', 'VERANO10'],
    ['con un espacio de no separación (U+00A0)', 'VERANO\u00A010', 'VERANO10'],
    ['con un espacio de ancho completo (U+3000)', 'VERANO\u300010', 'VERANO10'],
    ['de exactamente 4 caracteres', 'ab12', 'AB12'],
    ['de exactamente 20 caracteres', 'abcdefghij0123456789', 'ABCDEFGHIJ0123456789'],
    ['con 20 caracteres y separadores', 'abcdefghij-0123456 789', 'ABCDEFGHIJ0123456789'],
  ])('%s da el código normalizado', (_nombre, entrada, esperado) => {
    expect(normalizar(entrada)).toBe(esperado);
  });

  it('"VERANO010" es otro código que "VERANO10" (los ceros cuentan)', () => {
    expect(normalizar('VERANO010')).toBe('VERANO010');
    expect(normalizar('VERANO010')).not.toBe(normalizar('VERANO10'));
  });

  it.each([
    ['con Ñ ("VERAÑO10")', 'VERAÑO10'],
    ['con letras de ancho completo ("ＶＥＲＡＮＯ10")', 'ＶＥＲＡＮＯ10'],
    ['con un carácter invisible (U+200B)', 'VERANO\u200B10'],
    ['con una ı sin punto ("ıNVIERNO"): no se la lleva a «I» con mayúsculas de otros alfabetos', 'ıNVIERNO'],
    ['con una ſ larga ("ſUMMER10")', 'ſUMMER10'],
    ['con una tilde ("VERANÓ10")', 'VERANÓ10'],
    ['con un guion largo ("VERANO—10"), que no es el guion -', 'VERANO—10'],
    ['de 21 caracteres', 'ABCDEFGHIJ01234567890'],
    ['de 3 caracteres ("VER")', 'VER'],
    ['vacío', ''],
    ['de solo espacios y guiones', ' - - '],
    ['con otros símbolos ("VERANO#10")', 'VERANO#10'],
    ['con un punto ("VERANO.10")', 'VERANO.10'],
  ])('un texto %s no es válido', (_nombre, entrada) => {
    expect(esValido(normalizar(entrada))).toBe(false);
  });
});

describe('esquemas de la 015 en contratos (criterios 7 y 32)', () => {
  it('codigoDescuentoEntradaSchema acepta de 1 a 40 caracteres y rechaza el vacío y 41', () => {
    const esquema = exportado<Esquema>('codigoDescuentoEntradaSchema');

    expect(esquema.safeParse('a').success).toBe(true);
    expect(esquema.safeParse('verano 10 con espacios y mayúsculas').success).toBe(true);
    expect(esquema.safeParse('x'.repeat(40)).success).toBe(true);
    expect(esquema.safeParse('').success).toBe(false);
    expect(esquema.safeParse('x'.repeat(41)).success).toBe(false);
    expect(esquema.safeParse(10).success).toBe(false);
  });

  it('tipoDescuentoSchema acepta PORCENTAJE y MONTO_FIJO, y nada más', () => {
    const esquema = exportado<Esquema>('tipoDescuentoSchema');

    expect(esquema.safeParse('PORCENTAJE').success).toBe(true);
    expect(esquema.safeParse('MONTO_FIJO').success).toBe(true);
    expect(esquema.safeParse('porcentaje').success).toBe(false);
    expect(esquema.safeParse('GRATIS').success).toBe(false);
  });

  it('MOTIVOS_DESCUENTO_NO_APLICABLE son los cinco motivos de la spec, en su orden', () => {
    expect([...exportado<readonly string[]>('MOTIVOS_DESCUENTO_NO_APLICABLE')]).toEqual([
      'NO_EXISTE',
      'NO_VIGENTE',
      'NO_APLICA_AL_PLAN',
      'AGOTADO',
      'LIMITE_DEL_ALUMNO',
    ]);
  });

  describe('cotizarInscripcionSchema suma codigoDescuento opcional y sigue estricto', () => {
    const base = {
      planId: '3f2b8c1e-5d4a-4b6c-8e7f-9a0b1c2d3e4f',
      nivel: 'BASICO',
      horario: [{ diaSemana: 1, horaInicio: '18:00' }],
    };
    const esquema = () => exportado<Esquema>('cotizarInscripcionSchema');

    it('acepta el cuerpo con y sin código', () => {
      expect(esquema().safeParse(base).success).toBe(true);
      expect(esquema().safeParse({ ...base, codigoDescuento: 'verano-10' }).success).toBe(true);
    });

    it('rechaza un código vacío, de más de 40 caracteres o que no es texto', () => {
      expect(esquema().safeParse({ ...base, codigoDescuento: 'VERANO10' }).success).toBe(true);
      expect(esquema().safeParse({ ...base, codigoDescuento: '' }).success).toBe(false);
      expect(esquema().safeParse({ ...base, codigoDescuento: 'x'.repeat(41) }).success).toBe(false);
      expect(esquema().safeParse({ ...base, codigoDescuento: 10 }).success).toBe(false);
    });

    it('sigue rechazando los campos de más (estricto)', () => {
      expect(esquema().safeParse({ ...base, codigoDescuento: 'VERANO10' }).success).toBe(true);
      expect(esquema().safeParse({ ...base, codigoDescuento: 'VERANO10', otroCampo: 1 }).success).toBe(false);
    });
  });
});
