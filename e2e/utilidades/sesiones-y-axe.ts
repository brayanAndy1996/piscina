import AxeBuilder from '@axe-core/playwright';
import { type BrowserContext, expect, type Page } from '@playwright/test';
import { esperaSegunRetryAfter } from '../ayudas-caja';

// Ayudas de las E2E que abren varias cuentas de una academia sembrada y revisan la accesibilidad (025a y 025b).

/** Las cuentas entran una sola vez por la API (el ingreso tiene límite por minuto y por IP) y quedan en un contexto de navegador. */
export async function entrar(
  contextos: Map<string, BrowserContext>,
  nuevoContexto: () => Promise<BrowserContext>,
  nombreCorto: string,
  dni: string,
): Promise<BrowserContext> {
  const existente = contextos.get(dni);
  if (existente) return existente;
  const contexto = await nuevoContexto();
  for (let intento = 0; intento < 2; intento += 1) {
    const respuesta = await contexto.request.post(`/api/a/${nombreCorto}/sesion`, {
      data: { usuario: dni, clave: dni },
    });
    if (respuesta.status() === 429) {
      await new Promise((resolver) => setTimeout(resolver, esperaSegunRetryAfter(respuesta.headers()['retry-after'])));
      continue;
    }
    expect(respuesta.ok(), `ingreso de ${dni}: ${respuesta.status()}`).toBe(true);
    break;
  }
  contextos.set(dni, contexto);
  return contexto;
}

/** `axe` sobre la página con las reglas de WCAG 2 A y AA; devuelve un resumen legible de cada falla (vacío si no hay). */
export async function fallasDeAxe(page: Page): Promise<string[]> {
  const resultado = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return resultado.violations.flatMap((falla) =>
    falla.nodes.map((nodo) => `${falla.id}: ${nodo.target.join(' ')} → ${nodo.failureSummary ?? ''}`),
  );
}
