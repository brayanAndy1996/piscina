import type { Page } from '@playwright/test';

// El recorrido del formulario público de inscripción desde la 038c (spec 038-cupo-por-hora, criterios 45 y 48; 039, criterios 49 y 50): lo que comparten las E2E que
// lo llenan.

export type AQuien = 'MENOR' | 'MAYOR';

/** El primer paso, «¿A quién inscribes?». Para un mayor, el texto cambia con la sesión de recepción. No pulsa «Siguiente». */
export async function elegirAQuien(page: Page, quien: AQuien): Promise<void> {
  const nombre = quien === 'MENOR' ? 'A un menor de edad' : /^(A mí|A una persona) .*mayor de edad/;
  await page.getByRole('radio', { name: nombre }).check();
}

/** Los meses futuros completos de «¿Desde qué mes?», en orden: el primero es el mes que sigue al en curso. */
export const mesesCompletos = (page: Page) => page.getByRole('radio', { name: /^[A-ZÁÉÍÓÚ][a-záéíóú]+ completo/ });

/**
 * En el paso del plan, con el plan ya elegido: si el plan pregunta desde qué mes, elige el siguiente completo (un mes), que no depende del día del mes. Con un
 * solo mes posible no se pregunta nada.
 */
export async function elegirMesCompletoSiSePregunta(page: Page): Promise<void> {
  const completo = mesesCompletos(page);
  if ((await completo.count()) > 0) await completo.first().check();
}
