// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ESTILO_BOTON } from './ui';

// Spec 021e, criterios 163, 164 y 202: el botón de peligro y la tarjeta del mes terminado ya no dependen de `!` (importante) para ganarle a otra clase:
// cada variante pone su borde y `tarjeta-atencion` le gana a `tarjeta` por un selector doble. La tarjeta del mes terminado en la página
// (`pagos/MesTerminadoSinImportante.test.tsx`) se prueba aparte.

const clasesDe = (cadena: string) => cadena.split(/\s+/).filter(Boolean);
const conImportante = (clase: string) => clase.startsWith('!') || clase.endsWith('!');

describe('ESTILO_BOTON sin `!` (criterio 163)', () => {
  it.each(Object.entries(ESTILO_BOTON))('%s no usa clases con `!`', (_nombre, clases) => {
    expect(clasesDe(clases).filter(conImportante)).toEqual([]);
  });

  it('peligro: borde de 1,5 px en color error, transparente cuando está desactivado', () => {
    const clases = clasesDe(ESTILO_BOTON.peligro);
    expect(clases).toContain('border-[1.5px]');
    expect(clases).toContain('border-error');
    expect(clases).toContain('disabled:border-transparent');
  });

  it('cada variante tiene un solo ancho de borde y un solo color de borde (no dependen del orden de la hoja)', () => {
    for (const [nombre, texto] of Object.entries(ESTILO_BOTON)) {
      const clases = clasesDe(texto).filter((c) => !c.includes(':'));
      const anchos = clases.filter((c) => c === 'border' || /^border-\[[\d.]+px\]$/.test(c) || /^border-\d+$/.test(c));
      const colores = clases.filter((c) => /^border-(transparent|error|borde-\w+|aqua-\w+)$/.test(c));
      expect(anchos, `${nombre}: ancho del borde`).toHaveLength(1);
      expect(colores, `${nombre}: color del borde`).toHaveLength(1);
    }
  });

  it('los demás estilos conservan su borde de 1 px transparente', () => {
    for (const nombre of ['primario', 'secundario', 'icono'] as const) {
      const clases = clasesDe(ESTILO_BOTON[nombre]);
      expect(clases, nombre).toContain('border');
      expect(clases, nombre).toContain('border-transparent');
    }
  });
});

describe('`tarjeta-atencion` (criterio 164)', () => {
  const css = readFileSync(fileURLToPath(new URL('../estilos.css', import.meta.url)), 'utf8');
  const bloque = /@utility tarjeta-atencion\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';

  it('existe y le gana a `tarjeta` con un selector doble, con el borde de 2 px en color de atención', () => {
    expect(bloque).not.toBe('');
    expect(bloque).toMatch(/&\.tarjeta\s*\{/);
    expect(bloque).toMatch(/border:\s*2px solid var\(--color-atencion\)/);
  });

  it('no usa `!important`', () => {
    expect(bloque).not.toContain('!important');
    expect(bloque).not.toContain('!');
  });
});
