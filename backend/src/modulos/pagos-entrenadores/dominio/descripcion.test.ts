import { registrarEgresoSchema } from '@aquagestion/contratos';
import { describe, expect, it } from 'vitest';
import { descripcionDelEgreso } from './descripcion';

// Spec 019, criterio 12 y DT-7: la descripción del egreso de un pago desde caja y su corte a 200 unidades UTF-16 sin partir un par sustituto.

/** Un sustituto alto sin su bajo, o un sustituto bajo sin su alto: un carácter partido. */
const CARACTER_PARTIDO = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('descripcionDelEgreso', () => {
  it('arma «Pago a entrenador: nombres apellidos (MM/AAAA)»', () => {
    expect(descripcionDelEgreso({ nombres: 'Mario', apellidos: 'Castro Vega' }, '2026-11')).toBe(
      'Pago a entrenador: Mario Castro Vega (11/2026)',
    );
    expect(descripcionDelEgreso({ nombres: 'Rosa', apellidos: 'Linares' }, '2027-01')).toBe(
      'Pago a entrenador: Rosa Linares (01/2027)',
    );
  });

  it('no corta una descripción de exactamente 200 unidades, y corta una de 201', () => {
    // «Pago a entrenador: » (19) + nombre + « (11/2026)» (10): el nombre cabe hasta 171 unidades.
    const justa = descripcionDelEgreso({ nombres: 'N'.repeat(85), apellidos: 'B'.repeat(85) }, '2026-11');
    const larga = descripcionDelEgreso({ nombres: 'N'.repeat(86), apellidos: 'B'.repeat(85) }, '2026-11');

    expect(justa).toHaveLength(200);
    expect(justa).not.toContain('…');
    expect(larga).toHaveLength(200);
    expect(larga).toContain('…');
    expect(larga.endsWith('… (11/2026)')).toBe(true);
  });

  it.each([
    ['letras', '', 'N'.repeat(95), 'B'.repeat(95)],
    ['emojis (dos unidades cada uno)', '', '😀'.repeat(50), '😀'.repeat(50)],
    ['emojis con una letra delante, para que el corte caiga en la otra paridad', 'x', '😀'.repeat(50), '😀'.repeat(49)],
    ['emojis con dos letras delante', 'xy', '😀'.repeat(60), '😀'.repeat(60)],
    ['nombres con tildes', '', 'Ñ'.repeat(120), 'á'.repeat(120)],
  ])(
    'con un nombre muy largo de %s: como mucho 200 unidades, prefijo y periodo, sin partir un carácter',
    (_n, p, nombres, apellidos) => {
      const descripcion = descripcionDelEgreso({ nombres: `${p}${nombres}`, apellidos }, '2026-11');

      expect(descripcion.length).toBeLessThanOrEqual(200);
      expect(descripcion.startsWith('Pago a entrenador: ')).toBe(true);
      expect(descripcion.endsWith('… (11/2026)')).toBe(true);
      expect(descripcion).not.toMatch(CARACTER_PARTIDO);
    },
  );

  it('el corte queda lo más largo posible: con letras llega a 200 unidades; con emojis, a 199 o 200', () => {
    expect(descripcionDelEgreso({ nombres: 'N'.repeat(95), apellidos: 'B'.repeat(95) }, '2026-11')).toHaveLength(200);
    const conEmojis = descripcionDelEgreso({ nombres: '😀'.repeat(50), apellidos: '😀'.repeat(50) }, '2026-11');
    expect(conEmojis.length).toBeGreaterThanOrEqual(199);
  });

  it('no deja un espacio antes de los puntos suspensivos', () => {
    // El corte (170 unidades) incluye el espacio que separa los nombres de los apellidos: se quita antes de los puntos suspensivos.
    const nombres = 'N'.repeat(169);
    const descripcion = descripcionDelEgreso({ nombres, apellidos: 'Apellido largo' }, '2026-11');

    expect(descripcion).toBe(`Pago a entrenador: ${nombres}… (11/2026)`);
  });

  it('el resultado pasa las reglas de la descripción del egreso de la caja (3 a 200, una línea, visible)', () => {
    for (const [nombres, apellidos] of [
      ['Mario', 'Castro Vega'],
      ['N'.repeat(95), 'B'.repeat(95)],
      ['😀'.repeat(50), '😀'.repeat(49)],
    ] as const) {
      const descripcion = descripcionDelEgreso({ nombres, apellidos }, '2026-11');

      expect(registrarEgresoSchema.shape.descripcion.safeParse(descripcion).success, descripcion).toBe(true);
    }
  });
});
