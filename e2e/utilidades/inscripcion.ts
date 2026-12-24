import type { Page } from '@playwright/test';

// El recorrido del formulario público de inscripción desde la 038c (spec 038-cupo-por-hora, criterios 45 y 48): lo que comparten las E2E que lo llenan.

export type AQuien = 'MENOR' | 'MAYOR';

/** El primer paso, «¿A quién inscribes?». Para un mayor, el texto cambia con la sesión de recepción. No pulsa «Siguiente». */
export async function elegirAQuien(page: Page, quien: AQuien): Promise<void> {
  const nombre = quien === 'MENOR' ? 'A un menor de edad' : /^(A mí|A una persona) .*mayor de edad/;
  await page.getByRole('radio', { name: nombre }).check();
}

/**
 * En el paso del plan, con el plan ya elegido: si el plan tiene dos meses, elige el siguiente completo, que no depende del día del mes. Con un solo
 * mes no se pregunta nada.
 */
export async function elegirMesCompletoSiSePregunta(page: Page): Promise<void> {
  const completo = page.getByRole('radio', { name: /^[A-ZÁÉÍÓÚ][a-záéíóú]+ completo/ });
  if ((await completo.count()) > 0) await completo.check();
}
