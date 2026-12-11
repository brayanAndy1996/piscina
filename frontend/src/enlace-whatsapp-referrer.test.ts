// spec: 023-yape-recepcion-datos-pago (pruebas protegidas)
// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Spec 023b, criterio 27 (crítico): además de `rel="noopener noreferrer"` en el enlace a WhatsApp, `frontend/index.html` sigue declarando
// `<meta name="referrer" content="no-referrer">` (criterio 44 de 005), porque la dirección de la página de seguimiento lleva el token.

describe('index.html conserva la política de referente (criterio 27)', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

  it('declara <meta name="referrer" content="no-referrer"> una sola vez, dentro de <head>', () => {
    const metas = [...html.matchAll(/<meta\s+name="referrer"\s+content="([^"]*)"\s*\/?>/g)];

    expect(metas).toHaveLength(1);
    expect(metas[0]?.[1]).toBe('no-referrer');
    const cabeza = /<head[^>]*>([\s\S]*?)<\/head>/.exec(html)?.[1] ?? '';
    expect(cabeza).toMatch(/<meta\s+name="referrer"\s+content="no-referrer"\s*\/?>/);
  });

  it('no declara otra política de referente que la debilite', () => {
    expect(html).not.toMatch(/name="referrer"\s+content="(?!no-referrer")/);
    expect(html).not.toMatch(/referrerpolicy\s*=\s*"(?!no-referrer")/i);
  });
});
