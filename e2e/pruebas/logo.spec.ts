// spec: 022-logo-academia (pruebas protegidas)
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import sharp from 'sharp';
import { esperaSegunRetryAfter } from '../ayudas-caja';
import { conLaAcademia, sembrarEvaluaciones } from '../utilidades/sembrar-evaluaciones';
import { type DatosDeLasFotos, sembrarMultimedia } from '../utilidades/sembrar-multimedia';

// Historia 022 (logo de la academia), criterio 30, parte E2E: el administrador sube un logo (un PNG inventado con transparencia, generado con `sharp`
// en la prueba) desde «Configuración», lo ve en su cabecera sin recargar la página (criterio 28), en `/a/{nombreCorto}/inscripcion` y en el ingreso de su
// academia; otra academia sigue mostrando el distintivo genérico (criterios 17 y 26); lo quita con el diálogo de confirmación (criterio 23) y la cabecera
// vuelve al distintivo. No hace ninguna inscripción pública (límite de 10 por hora y por conexión): solo visita las páginas. La academia termina sin logo.
//
// Usa dos academias propias con nombre único por corrida, de modo que ninguna otra E2E (las de `diseno.spec.ts` comparan la marca de la suya) ve el logo.

let propia: DatosDeLasFotos;
let ajena: { nombreCorto: string };
let administrador: BrowserContext;
let visitante: BrowserContext;

/** Un PNG cuadrado de 240 × 240 inventado: un disco aqua sobre fondo transparente. */
async function logoDePrueba(): Promise<Buffer> {
  const lado = 240;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}"><circle cx="120" cy="120" r="110" fill="#0e7490"/><rect x="70" y="105" width="100" height="30" fill="#ffffff"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

const direccionDelLogo = (nombreCorto: string) => `/api/a/${nombreCorto}/logo`;
/** Las imágenes que son el logo de la academia (el cuadro del logo es un `img` decorativo con esa dirección, con o sin `?v=`). */
const imagenDelLogo = (page: Page, nombreCorto: string) => page.locator(`img[src^="${direccionDelLogo(nombreCorto)}"]`);
const imagenDeCabecera = (page: Page, nombreCorto: string) =>
  page.locator('header').locator(`img[src^="${direccionDelLogo(nombreCorto)}"]`);
/** Las imágenes que son el logo de cualquier academia, según la dirección de la API del logo. El símbolo de Mybra Tech (046, criterio 5.1) no lo es. */
const LOGO_DE_ALGUNA_ACADEMIA = 'img[src*="/api/"][src*="/logo"]';

/** Espera a que la imagen del logo esté dibujada de verdad (cargó y tiene tamaño). */
async function esperarImagenCargada(imagen: ReturnType<typeof imagenDelLogo>) {
  await expect(imagen).toHaveCount(1);
  await expect
    .poll(
      () => imagen.evaluate((nodo) => (nodo as HTMLImageElement).complete && (nodo as HTMLImageElement).naturalWidth),
      {
        timeout: 15_000,
      },
    )
    .toBeGreaterThan(0);
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  testInfo.setTimeout(240_000);
  propia = await sembrarMultimedia();
  const otra = await sembrarEvaluaciones();
  ajena = { nombreCorto: otra.nombreCorto };
  // El administrador entra directo al panel, sin el cambio obligatorio de la primera vez (que ya tiene su propia E2E).
  await conLaAcademia(propia.academiaId, async (cliente) => {
    await cliente.query('UPDATE usuarios SET debe_cambiar_clave = false WHERE academia_id = $1::uuid', [
      propia.academiaId,
    ]);
  });
  const opciones = {
    baseURL,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
    viewport: { width: 1280, height: 800 },
  } as const;
  administrador = await browser.newContext(opciones);
  visitante = await browser.newContext(opciones);
  for (let intento = 0; intento < 2; intento += 1) {
    const respuesta = await administrador.request.post(`/api/a/${propia.nombreCorto}/sesion`, {
      data: { usuario: propia.administrador.dni, clave: propia.administrador.dni },
    });
    if (respuesta.status() === 429) {
      await new Promise((resolver) => setTimeout(resolver, esperaSegunRetryAfter(respuesta.headers()['retry-after'])));
      continue;
    }
    expect(respuesta.ok(), `ingreso del administrador: ${respuesta.status()}`).toBe(true);
    break;
  }
});

test.afterAll(async () => {
  // Pase lo que pase, la academia queda sin logo.
  await administrador?.request.delete('/api/configuracion/logo').catch(() => undefined);
  await administrador?.close().catch(() => undefined);
  await visitante?.close().catch(() => undefined);
});

test('el administrador sube el logo, lo ve en su cabecera, en la inscripción y en el ingreso, y al quitarlo vuelve el distintivo', async () => {
  test.setTimeout(180_000);
  const page = await administrador.newPage();

  // Sin logo: la cabecera tiene el distintivo genérico y la dirección pública no sirve nada (criterios 14 y 24).
  await page.goto('/panel');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  await expect(imagenDeCabecera(page, propia.nombreCorto)).toHaveCount(0);
  expect((await visitante.request.get(direccionDelLogo(propia.nombreCorto))).status()).toBe(404);

  // Configuración desde el menú (criterio 21): la sección «Logo» sin logo.
  await page.locator('nav[aria-label="Menú principal"]').getByRole('link', { name: 'Configuración' }).click();
  await expect(page).toHaveURL(/\/panel\/configuracion$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Configuración' })).toBeVisible();
  const seccion = page.getByRole('region', { name: 'Logo' });
  await expect(seccion.getByRole('heading', { level: 2, name: 'Logo' })).toBeVisible();
  await expect(seccion.getByText('Tu academia todavía no tiene logo.')).toBeVisible();
  await expect(seccion.getByRole('button', { name: 'Quitar logo' })).toHaveCount(0);

  // Elegir la imagen: vista previa local con «Guardar logo» y «Cancelar» (criterio 22).
  await seccion.locator('input[type="file"]').setInputFiles({
    name: 'logo-e2e.png',
    mimeType: 'image/png',
    buffer: await logoDePrueba(),
  });
  await expect(seccion.getByRole('img', { name: 'Vista previa del logo elegido' })).toBeVisible();
  await expect(seccion.getByRole('button', { name: 'Cancelar' })).toBeVisible();
  await seccion.getByRole('button', { name: 'Guardar logo' }).click();
  await expect(seccion.getByRole('status')).toHaveText('Logo guardado.');

  // Sin recargar la página (criterio 28): la cabecera y la vista previa de la sección ya muestran el logo.
  await esperarImagenCargada(imagenDeCabecera(page, propia.nombreCorto));
  await expect(seccion.getByText('Logo actual: 240 × 240 píxeles.')).toBeVisible();
  await expect(seccion.getByRole('button', { name: 'Quitar logo' })).toBeVisible();
  await expect(seccion.getByText('Tu academia todavía no tiene logo.')).toHaveCount(0);
  // El nombre de la academia sigue a la vista junto al logo (criterio 25).
  await expect(page.locator('header')).toContainText(propia.nombreAcademia);

  // La dirección pública sirve el logo recodificado (criterio 14).
  const publica = await visitante.request.get(direccionDelLogo(propia.nombreCorto));
  expect(publica.status()).toBe(200);
  expect(publica.headers()['content-type']).toMatch(/^image\//);
  expect((await publica.body()).length).toBeGreaterThan(0);

  // La inscripción pública y el ingreso de la academia, desde un visitante sin sesión (criterio 26): solo se visitan, sin inscribir a nadie.
  const inscripcion = await visitante.newPage();
  await inscripcion.goto(`/a/${propia.nombreCorto}/inscripcion`);
  await expect(inscripcion.locator('header')).toContainText(propia.nombreAcademia);
  await esperarImagenCargada(imagenDeCabecera(inscripcion, propia.nombreCorto));
  await inscripcion.close();

  const ingreso = await visitante.newPage();
  await ingreso.goto(`/a/${propia.nombreCorto}/ingresar`);
  await expect(ingreso.getByLabel('DNI')).toBeVisible();
  await esperarImagenCargada(imagenDelLogo(ingreso, propia.nombreCorto));
  await ingreso.close();

  // Otra academia no muestra el logo de la primera: sigue con el distintivo genérico (criterios 17 y 26).
  expect((await visitante.request.get(direccionDelLogo(ajena.nombreCorto))).status()).toBe(404);
  const otraInscripcion = await visitante.newPage();
  await otraInscripcion.goto(`/a/${ajena.nombreCorto}/inscripcion`);
  await expect(otraInscripcion.locator('header')).toContainText(`Academia E2E ${ajena.nombreCorto}`);
  await otraInscripcion.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  await expect(otraInscripcion.locator('header').locator(LOGO_DE_ALGUNA_ACADEMIA)).toHaveCount(0);
  await expect(imagenDelLogo(otraInscripcion, propia.nombreCorto)).toHaveCount(0);
  await otraInscripcion.close();
  const otroIngreso = await visitante.newPage();
  await otroIngreso.goto(`/a/${ajena.nombreCorto}/ingresar`);
  await expect(otroIngreso.getByLabel('DNI')).toBeVisible();
  await otroIngreso.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  await expect(otroIngreso.locator(LOGO_DE_ALGUNA_ACADEMIA)).toHaveCount(0);
  await otroIngreso.close();

  // Quitar el logo con el diálogo de confirmación (criterio 23): primero se puede cancelar sin cambios.
  await seccion.getByRole('button', { name: 'Quitar logo' }).click();
  const dialogo = page.getByRole('dialog', { name: '¿Quitar el logo?' });
  await expect(dialogo).toContainText('Tu academia volverá a mostrar el distintivo genérico.');
  await dialogo.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(imagenDeCabecera(page, propia.nombreCorto)).toHaveCount(1);

  await seccion.getByRole('button', { name: 'Quitar logo' }).click();
  await page
    .getByRole('dialog', { name: '¿Quitar el logo?' })
    .getByRole('button', { name: 'Quitar', exact: true })
    .click();
  await expect(seccion.getByRole('status')).toHaveText('Logo quitado.');

  // Sin recargar: la cabecera y la sección vuelven al distintivo genérico.
  await expect(imagenDeCabecera(page, propia.nombreCorto)).toHaveCount(0);
  await expect(seccion.getByText('Tu academia todavía no tiene logo.')).toBeVisible();
  await expect(seccion.getByRole('button', { name: 'Quitar logo' })).toHaveCount(0);
  expect((await visitante.request.get(direccionDelLogo(propia.nombreCorto))).status()).toBe(404);

  // Al recargar sigue sin logo, y la inscripción pública tampoco lo muestra.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Configuración' })).toBeVisible();
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  await expect(imagenDeCabecera(page, propia.nombreCorto)).toHaveCount(0);
  await page.close();
});
