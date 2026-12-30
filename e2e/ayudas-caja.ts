import { randomInt } from 'node:crypto';
import { expect, type Locator, type Page } from '@playwright/test';
import { SUPERADMIN_E2E } from './datos-e2e';

// Pasos que comparten las pruebas E2E de la caja (006a y 006b): cada prueba crea su propia academia y su propio administrador.

export function dniInventado(): string {
  return String(randomInt(30_000_000, 99_999_999));
}

export async function crearAcademiaConAdministrador(
  page: Page,
  nombreCorto: string,
  nombreAcademia: string,
  dni: string,
) {
  await page.goto('/plataforma/ingresar');
  await page.getByLabel('Correo').fill(SUPERADMIN_E2E.correo);
  await page.getByLabel('Contraseña').fill(SUPERADMIN_E2E.clave);
  await pulsarIngresar(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Academias' })).toBeVisible();

  await page.getByRole('button', { name: 'Nueva academia' }).click();
  await page.getByLabel('Nombre', { exact: true }).fill(nombreAcademia);
  await page.getByLabel('Nombre corto').fill(nombreCorto);
  await page.getByRole('button', { name: 'Crear academia' }).click();
  // Al crearla se abren sus enlaces (046): se cierran para seguir en la lista.
  await page
    .getByRole('dialog', { name: `Enlaces de ${nombreAcademia}` })
    .getByRole('button', { name: 'Cerrar', exact: true })
    .click();
  await expect(page.getByRole('listitem').filter({ hasText: nombreCorto })).toContainText(nombreAcademia);

  await page.getByRole('button', { name: `Administradores de ${nombreAcademia}`, exact: true }).click();
  const lista = page.getByRole('dialog', { name: `Administradores de ${nombreAcademia}` });
  await lista.getByRole('button', { name: 'Nuevo administrador' }).click();
  await page.getByLabel('DNI').fill(dni);
  await page.getByLabel('Nombres').fill('Rosa');
  await page.getByLabel('Apellidos').fill('Quispe Mamani');
  await page.getByRole('button', { name: 'Crear administrador' }).click();
  await expect(lista).toContainText(dni);
  await lista.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/\/plataforma\/ingresar$/);
}

/** La recepción trabaja en PC, pero la caja también se mira desde el celular (RNF-01): a 360 px nada debe desbordar la pantalla. */
export async function verificarSinDesplazamientoHorizontal(page: Page) {
  const tamanoOriginal = page.viewportSize();
  await page.setViewportSize({ width: 360, height: 780 });
  const ancho = await page.evaluate(() => ({ contenido: document.documentElement.scrollWidth, ventana: innerWidth }));
  expect(ancho.contenido).toBeLessThanOrEqual(ancho.ventana);
  if (tamanoOriginal) await page.setViewportSize(tamanoOriginal);
}

/** Lo más que se espera a que se libere el límite de ingresos: la ventana es de un minuto, así que más que eso es otro problema. */
const ESPERA_MAXIMA_DEL_LIMITE_MS = 90_000;
/** Lo que se espera si la respuesta 429 no dice cuánto (hoy la API no manda `Retry-After`): la ventana completa del límite, más un margen. */
const ESPERA_POR_OMISION_DEL_LIMITE_MS = 61_000;

/** Los milisegundos a esperar según `Retry-After` (segundos); sin la cabecera o con un valor que no sirve, la ventana completa. Nunca más de `ESPERA_MAXIMA_DEL_LIMITE_MS`. */
export function esperaSegunRetryAfter(retryAfter: string | undefined): number {
  const segundos = Number(retryAfter);
  const espera = Number.isFinite(segundos) && segundos > 0 ? (segundos + 1) * 1000 : ESPERA_POR_OMISION_DEL_LIMITE_MS;
  return Math.min(espera, ESPERA_MAXIMA_DEL_LIMITE_MS);
}

/**
 * Pulsa «Ingresar» con el formulario ya lleno (de una academia o de la plataforma). El ingreso tiene un límite de 10 por minuto y por IP (criterio 75 de 005)
 * y todas las pruebas de la corrida entran desde 127.0.0.1: si la corrida ya gastó los intentos del minuto, el ingreso responde 429; se espera lo que diga
 * `Retry-After` (con un tope) y se vuelve a pulsar, en lugar de fallar por una prueba que no tiene nada que ver. Con cualquier otra respuesta, la que sea
 * (entra, contraseña incorrecta), no espera nada.
 */
export async function pulsarIngresar(page: Page) {
  for (let intento = 0; intento < 2; intento += 1) {
    const respuesta = page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' && /^\/api\/(a\/[^/]+|plataforma)\/sesion$/.test(new URL(r.url()).pathname),
    );
    await page.getByRole('button', { name: 'Ingresar' }).click();
    const recibida = await respuesta;
    if (recibida.status() !== 429) return;
    await page.waitForTimeout(esperaSegunRetryAfter(recibida.headers()['retry-after']));
  }
}

export async function ingresarYCambiarClave(page: Page, nombreCorto: string, dni: string, claveNueva: string) {
  await page.goto(`/a/${nombreCorto}/ingresar`);
  await page.getByLabel('DNI').fill(dni);
  await page.getByLabel('Contraseña').fill(dni);
  await pulsarIngresar(page);
  await expect(page).toHaveURL(/\/cambiar-clave$/);
  await page.getByLabel('Contraseña actual').fill(dni);
  await page.getByLabel('Contraseña nueva', { exact: true }).fill(claveNueva);
  await page.getByLabel('Confirma la contraseña nueva').fill(claveNueva);
  await page.getByRole('button', { name: 'Guardar contraseña nueva' }).click();
  await expect(page).toHaveURL(/\/panel$/);
}

/** Las monedas y billetes de un monto en soles, de mayor a menor (040): lo que se escribe en el conteo del diálogo «Cerrar caja». */
const DENOMINACIONES_EN_CENTIMOS = [20_000, 10_000, 5_000, 2_000, 1_000, 500, 200, 100, 50, 20, 10] as const;

function nombreDeDenominacion(centimos: number): string {
  const tipo = centimos >= 1_000 ? 'billetes' : 'monedas';
  const valor = centimos >= 100 ? String(centimos / 100) : (centimos / 100).toFixed(2);
  return `Cantidad de ${tipo} de S/ ${valor}`;
}

/** Cuenta `monto` (múltiplo de S/ 0.10, con los billetes más grandes) en el diálogo «Cerrar caja». */
export async function contarEfectivo(dialogo: Locator, monto: string) {
  let resto = Math.round(Number(monto) * 100);
  for (const centimos of DENOMINACIONES_EN_CENTIMOS) {
    const cantidad = Math.floor(resto / centimos);
    resto -= cantidad * centimos;
    if (cantidad > 0) {
      await dialogo.getByLabel(nombreDeDenominacion(centimos), { exact: true }).fill(String(cantidad));
    }
  }
  expect(resto, `el monto ${monto} no se puede contar con monedas`).toBe(0);
}

/** Cuenta el efectivo, declara que no hubo Yape ni transferencia y escribe quién recibe (040). */
export async function contarYDeclarar(dialogo: Locator, monto: string, recibe = 'Marta Salas') {
  await contarEfectivo(dialogo, monto);
  await dialogo.getByLabel('Yape declarado (S/)').fill('0');
  await dialogo.getByLabel('Transferencia declarada (S/)').fill('0');
  await dialogo.getByLabel('Nombre de quien recibe el efectivo').fill(recibe);
}
