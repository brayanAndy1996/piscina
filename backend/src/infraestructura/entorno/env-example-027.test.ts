// spec: 027-limite-peticiones-proxy (pruebas protegidas)
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validarEntorno } from './index';

// Criterio 26 de la 027: `.env.example` trae, en una sección «Historia 027», la variable comentada (`# PROXIES_DE_CONFIANZA=`) con lo que
// hace, que vacía es lo correcto en desarrollo y en Windows, que nunca se pone `true` ni un número, dos ejemplos (proxy en el mismo
// servidor: `loopback`; Cloudflare delante de ese proxy: `loopback` más los rangos publicados por Cloudflare, con el aviso de consultar la
// lista vigente en su sitio) y que cambiarla exige reiniciar la API. Los ejemplos van en líneas `#   Ejemplo: <valor>` (plan, sección 7) y
// `validarEntorno` debe aceptar cada uno.

const RAIZ = path.resolve(__dirname, '..', '..', '..', '..');
const TEXTO = fs.readFileSync(path.join(RAIZ, '.env.example'), 'utf8');

const BASE = {
  DATABASE_URL_APP: 'postgresql://aquagestion_app:clave-inventada@localhost:5432/aquagestion',
  JWT_SECRETO: 'secreto-de-prueba-largo-con-muchos-caracteres-distintos-9876',
};

/** El texto de la sección «Historia 027»: desde su encabezado hasta el siguiente `# --- ` o el final del archivo. */
function seccion027(): string | undefined {
  const lineas = TEXTO.split(/\r?\n/);
  const inicio = lineas.findIndex((linea) => /^#\s*---\s*Historia\s+027\b/i.test(linea));
  if (inicio === -1) return undefined;
  const siguiente = lineas.findIndex((linea, i) => i > inicio && /^#\s*---\s/.test(linea));
  return lineas.slice(inicio, siguiente === -1 ? undefined : siguiente).join('\n');
}

function ejemplos(texto: string): string[] {
  const valores: string[] = [];
  for (const linea of texto.split(/\r?\n/)) {
    const coincidencia = /^#\s+Ejemplo[^:]*:\s*(?:PROXIES_DE_CONFIANZA=)?(\S.*?)\s*$/.exec(linea);
    if (coincidencia?.[1]) valores.push(coincidencia[1]);
  }
  return valores;
}

describe('criterio 26: .env.example documenta PROXIES_DE_CONFIANZA', () => {
  it('criterio 26: hay una sección «Historia 027» con la variable comentada y vacía (# PROXIES_DE_CONFIANZA=)', () => {
    const seccion = seccion027();

    expect(seccion, 'falta la sección «# --- Historia 027 …» en .env.example').toBeDefined();
    expect(seccion?.split(/\r?\n/).some((linea) => linea.trim() === '# PROXIES_DE_CONFIANZA=')).toBe(true);
  });

  it('criterio 26: la variable no está activa en el archivo (ninguna línea sin # la define)', () => {
    const activas = TEXTO.split(/\r?\n/).filter((linea) => /^\s*PROXIES_DE_CONFIANZA\s*=/.test(linea));

    expect(activas).toEqual([]);
  });

  it('criterio 26: la sección explica qué hace, que vacía es lo correcto en desarrollo y en Windows, que nunca va true ni un número, y que cambiarla exige reiniciar', () => {
    const seccion = seccion027() ?? '';

    expect(seccion).toMatch(/proxy/i);
    expect(seccion).toMatch(/desarrollo/i);
    expect(seccion).toMatch(/Windows/);
    expect(seccion).toMatch(/nunca/i);
    expect(seccion).toMatch(/\btrue\b/);
    expect(seccion).toMatch(/n[uú]mero/i);
    expect(seccion).toMatch(/reinici/i);
    expect(seccion).toMatch(/vac[ií]a/i);
  });

  it('criterio 26: la sección trae el ejemplo del proxy en el mismo servidor (loopback) y el de Cloudflare delante de ese proxy, con el aviso de consultar la lista vigente', () => {
    const seccion = seccion027() ?? '';
    const valores = ejemplos(seccion);

    expect(valores.length, 'se esperaban al menos dos líneas «#   Ejemplo: …»').toBeGreaterThanOrEqual(2);
    expect(valores).toContain('loopback');
    const cloudflare = valores.find((valor) => /^loopback\s*,/.test(valor) && valor.includes('/'));
    expect(cloudflare, 'falta el ejemplo «loopback» más los rangos de Cloudflare').toBeDefined();
    expect(seccion).toMatch(/Cloudflare/);
    expect(seccion).toMatch(/vigente|actual/i);
  });

  it('criterio 26: validarEntorno acepta cada valor de ejemplo de la sección', () => {
    const valores = ejemplos(seccion027() ?? '');
    expect(valores.length).toBeGreaterThanOrEqual(2);

    for (const valor of valores) {
      const entorno = validarEntorno({ ...BASE, PROXIES_DE_CONFIANZA: valor });
      expect((entorno.PROXIES_DE_CONFIANZA as readonly string[]).length, valor).toBeGreaterThan(0);
    }
  });
});
