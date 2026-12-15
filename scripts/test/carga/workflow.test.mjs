// Pruebas del flujo manual de carga (spec 026, T23 y DR-6): solo `workflow_dispatch`, permisos de solo lectura, sin interpolar las entradas dentro
// de `run` y sin tapar los fallos del arnés. Lee el YAML como texto: el repositorio no tiene un lector de YAML como dependencia.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const texto = fs.readFileSync(path.join(raiz, '.github', 'workflows', 'carga.yml'), 'utf8');
const lineas = texto.split(/\r?\n/);

/** Las claves hijas directas (sangría de 2) de un bloque de nivel superior. */
function hijasDe(bloque) {
  const inicio = lineas.findIndex((l) => l === `${bloque}:`);
  expect(inicio, `no hay un bloque ${bloque}`).toBeGreaterThanOrEqual(0);
  const hijas = [];
  for (const linea of lineas.slice(inicio + 1)) {
    if (linea.trim() === '' || linea.trim().startsWith('#')) continue;
    if (!linea.startsWith(' ')) break;
    const m = /^ {2}([A-Za-z0-9_-]+):\s*(.*)$/.exec(linea);
    if (m) hijas.push([m[1], m[2]]);
  }
  return hijas;
}

/** El texto de cada `run` (una línea o un bloque `|`). */
function bloquesRun() {
  const bloques = [];
  for (let i = 0; i < lineas.length; i += 1) {
    const m = /^(\s*)run:\s*(.*)$/.exec(lineas[i]);
    if (!m) continue;
    if (m[2] === '|' || m[2] === '>-' || m[2] === '>') {
      const sangria = m[1].length;
      const cuerpo = [];
      for (const linea of lineas.slice(i + 1)) {
        if (linea.trim() !== '' && linea.length - linea.trimStart().length <= sangria) break;
        cuerpo.push(linea);
      }
      bloques.push(cuerpo.join('\n'));
    } else {
      bloques.push(m[2]);
    }
  }
  return bloques;
}

describe('.github/workflows/carga.yml', () => {
  it('solo se dispara a mano: workflow_dispatch y nada más', () => {
    expect(hijasDe('on').map(([k]) => k)).toEqual(['workflow_dispatch']);
    for (const prohibido of [
      'push:',
      'pull_request',
      'pull_request_target',
      'schedule:',
      'workflow_run',
      'issue_comment',
    ]) {
      expect(texto, prohibido).not.toContain(prohibido);
    }
  });

  it('los permisos son solo `contents: read`', () => {
    expect(hijasDe('permissions')).toEqual([['contents', 'read']]);
    // Ningún permiso a nivel de trabajo que lo amplíe.
    expect(texto.match(/^[ \t]+permissions:/gm)).toBeNull();
  });

  it('no interpola ninguna expresión de GitHub dentro de un `run`: las entradas pasan por `env`', () => {
    const bloques = bloquesRun();
    expect(bloques.length).toBeGreaterThan(0);
    for (const bloque of bloques) expect(bloque).not.toContain('${{');
    expect(texto).toMatch(/ALUMNOS: \$\{\{ inputs\.alumnos \}\}/);
    expect(texto).toMatch(/MINUTOS: \$\{\{ inputs\.minutos \}\}/);
  });

  it('valida las entradas con ^[0-9]+$ y limita los minutos para que quepan en el tiempo del trabajo', () => {
    expect(texto).toContain('^[0-9]+$');
    const tiempo = Number(/timeout-minutes:\s*(\d+)/.exec(texto)?.[1]);
    const tope = Number(/\$MINUTOS" -gt (\d+)/.exec(texto)?.[1]);
    expect(tiempo).toBeGreaterThan(0);
    // Las dos corridas, sus siembras y la instalación (unos 30 minutos de margen) caben en el trabajo.
    expect(tope).toBeGreaterThan(0);
    expect(tope + 30).toBeLessThanOrEqual(tiempo);
  });

  it('tolera solo el código 1 de carga:correr: el 2 (arnés o guardas rotos) hace fallar el trabajo', () => {
    expect(texto).not.toContain('continue-on-error');
    const corridas = bloquesRun().filter((b) => b.includes('carga:correr'));
    expect(corridas.length).toBe(2);
    for (const bloque of corridas) {
      expect(bloque).toContain('|| codigo=$?');
      expect(bloque).toMatch(/\[ "\$codigo" -eq 1 \]/);
      expect(bloque).toMatch(/exit "\$codigo"/);
    }
  });
});
