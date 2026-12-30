import AxeBuilder from '@axe-core/playwright';
import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { SUPERADMIN_E2E } from '../datos-e2e';
import { entrar } from '../utilidades/sesiones-y-axe';
import { conLaAcademia, sembrarEvaluaciones } from '../utilidades/sembrar-evaluaciones';
import { type DatosDeLasFotos, sembrarMultimedia } from '../utilidades/sembrar-multimedia';

// Historia 048 (apariencia por academia), entrega 048a: criterio 40 (parte de colores), criterio 16 (encabezados del carnet) y criterio 19 (`axe` con los colores
// del borde). El Superadmin elige dos colores para la academia A desde su diálogo; en A se ven en el ingreso, la inscripción, el panel, con la franja, y en los
// carnets del alumno y del entrenador; la academia B no cambia; al restablecer, A vuelve a verse como antes. No inscribe a nadie (límite de 10 por hora y por
// conexión): solo visita las páginas. La academia A termina sin colores.

/** Lo que se escribe en el diálogo y cómo lo calcula el navegador. */
const BOTONES = { codigo: '#7a1f5c', rgb: 'rgb(122, 31, 92)' };
const ENCABEZADOS = { codigo: '#1f3f7a', rgb: 'rgb(31, 63, 122)' };
const DE_SIEMPRE = 'rgb(11, 122, 126)';
/** Los colores más claros que la API acepta (criterios 2 y 3). */
const EN_EL_BORDE = { colorBotones: '#6e6e6e', colorEncabezados: '#767676' };
const ANCHOS = [360, 1280] as const;

let a: DatosDeLasFotos;
let b: { nombreCorto: string };
let superadmin: BrowserContext;
let visitante: BrowserContext;
const sesiones = new Map<string, BrowserContext>();

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  testInfo.setTimeout(240_000);
  a = await sembrarMultimedia();
  b = await sembrarEvaluaciones();
  // El administrador y la alumna entran directo al panel, sin el cambio obligatorio de la primera vez (que ya tiene su propia E2E).
  await conLaAcademia(a.academiaId, async (cliente) => {
    await cliente.query('UPDATE usuarios SET debe_cambiar_clave = false WHERE academia_id = $1::uuid', [a.academiaId]);
  });
  const opciones = {
    baseURL,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 800 },
  } as const;
  superadmin = await browser.newContext(opciones);
  visitante = await browser.newContext(opciones);
  const respuesta = await superadmin.request.post('/api/plataforma/sesion', {
    data: { correo: SUPERADMIN_E2E.correo, clave: SUPERADMIN_E2E.clave },
  });
  expect(respuesta.ok(), `ingreso del superadmin: ${respuesta.status()}`).toBe(true);
  for (const dni of [a.administrador.dni, a.alumnoConAlergia.dni, a.entrenador.dni]) {
    await entrar(sesiones, () => browser.newContext(opciones), a.nombreCorto, dni);
  }
});

test.afterAll(async () => {
  // Pase lo que pase, la academia queda sin colores.
  await superadmin?.request
    .put(`/api/plataforma/academias/${a?.academiaId}/apariencia/colores`, {
      data: { colorBotones: null, colorEncabezados: null },
    })
    .catch(() => undefined);
  for (const contexto of [superadmin, visitante, ...sesiones.values()]) await contexto?.close().catch(() => undefined);
});

async function abrir(page: Page, ruta: string, ancho: number) {
  await page.setViewportSize({ width: ancho, height: 800 });
  await page.goto(ruta);
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  await page.waitForFunction(() => !document.body.innerText.includes('Cargando'), undefined, { timeout: 15_000 });
}

/** La franja ocupa todo el ancho, mide 8 px, está arriba del todo y la página no se desplaza en horizontal (criterio 14). */
async function comprobarFranja(page: Page, color: string) {
  const franja = page.locator('[data-franja-de-academia]');
  await expect(franja).toHaveCount(1);
  await expect(franja).toHaveAttribute('aria-hidden', 'true');
  await expect(franja).toHaveCSS('background-color', color);
  const ventana = await page.evaluate(() => ({
    ancho: document.documentElement.clientWidth,
    contenido: document.documentElement.scrollWidth,
  }));
  expect(await franja.boundingBox()).toEqual({ x: 0, y: 0, width: ventana.ancho, height: 8 });
  expect(ventana.contenido).toBeLessThanOrEqual(ventana.ancho);
}

/** Ingreso, inscripción y panel de la academia `nombreCorto` con los colores dados, al ancho pedido. */
async function comprobarPaginas(nombreCorto: string, botones: string, encabezados: string, ancho: number) {
  const publica = await visitante.newPage();
  await abrir(publica, `/a/${nombreCorto}/ingresar`, ancho);
  await expect(publica.getByRole('button', { name: 'Ingresar' })).toHaveCSS('background-color', botones);
  await comprobarFranja(publica, encabezados);
  await abrir(publica, `/a/${nombreCorto}/inscripcion`, ancho);
  await expect(publica.getByRole('button', { name: 'Siguiente' })).toHaveCSS('background-color', botones);
  await comprobarFranja(publica, encabezados);
  await publica.close();
}

async function comprobarPanel(botones: string, encabezados: string, ancho: number) {
  const page = await sesiones.get(a.administrador.dni)!.newPage();
  await abrir(page, '/panel', ancho);
  await expect(page.locator('nav[aria-label="Menú principal"] a[aria-current="page"]')).toHaveCSS('color', botones);
  await comprobarFranja(page, encabezados);
  await page.close();
}

/** El encabezado tiene el color de los encabezados y su texto es blanco (criterio 16). */
async function comprobarEncabezado(encabezado: Locator, titulo: Locator, color: string) {
  await expect(encabezado).toHaveCSS('background-color', color);
  await expect(titulo).toHaveCSS('color', 'rgb(255, 255, 255)');
}

/**
 * Las pantallas con carnet: el «Carnet digital» del inicio del alumno, su carnet, el del entrenador y el que abre el personal en un diálogo desde
 * «Carnets de entrenadores». En cada una comprueba la franja y el encabezado, y deja que `ademas` mire la página ya dibujada.
 */
async function recorrerCarnets(color: string, ancho: number, ademas?: (page: Page, donde: string) => Promise<void>) {
  const alumno = sesiones.get(a.alumnoConAlergia.dni)!;
  const nombreDelEntrenador = `${a.entrenador.nombres} ${a.entrenador.apellidos}`;

  const inicio = await alumno.newPage();
  await abrir(inicio, '/panel', ancho);
  const tarjeta = inicio.getByRole('region', { name: 'Carnet digital' });
  await comprobarEncabezado(
    tarjeta.locator(':scope > div').first(),
    tarjeta.getByRole('heading', { name: 'Carnet digital' }),
    color,
  );
  await comprobarFranja(inicio, color);
  await ademas?.(inicio, `el inicio del alumno a ${ancho} px`);
  await inicio.close();

  const deAlumno = await alumno.newPage();
  await abrir(deAlumno, '/panel/mi-carnet', ancho);
  await comprobarEncabezado(deAlumno.locator('article header'), deAlumno.getByText('Carnet de alumno'), color);
  await comprobarFranja(deAlumno, color);
  await ademas?.(deAlumno, `el carnet del alumno a ${ancho} px`);
  await deAlumno.close();

  const deEntrenador = await sesiones.get(a.entrenador.dni)!.newPage();
  await abrir(deEntrenador, '/panel/mi-carnet-de-entrenador', ancho);
  await comprobarEncabezado(
    deEntrenador.locator('article header'),
    deEntrenador.getByText('Carnet de entrenador'),
    color,
  );
  await comprobarFranja(deEntrenador, color);
  await ademas?.(deEntrenador, `el carnet del entrenador a ${ancho} px`);
  await deEntrenador.close();

  const personal = await sesiones.get(a.administrador.dni)!.newPage();
  await abrir(personal, '/panel/carnets-de-entrenadores', ancho);
  await personal.getByRole('button', { name: `Ver carnet de ${nombreDelEntrenador}` }).click();
  const dialogo = personal.getByRole('dialog', { name: `Carnet de ${nombreDelEntrenador}` });
  await comprobarEncabezado(dialogo.locator('article header'), dialogo.getByText('Carnet de entrenador'), color);
  await ademas?.(personal, `el carnet en «Carnets de entrenadores» a ${ancho} px`);
  await personal.close();
}

/** `axe` sin fallas de contraste en lo que está dibujado. */
async function comprobarContraste(page: Page, donde: string) {
  const resultado = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
  const fallas = resultado.violations.flatMap((falla) =>
    falla.nodes.map((nodo) => `${falla.id}: ${nodo.target.join(' ')} → ${nodo.failureSummary ?? ''}`),
  );
  expect(fallas, donde).toEqual([]);
}

/** El diálogo «Apariencia» de la academia A en la lista de la plataforma. */
async function abrirDialogo(page: Page, ancho: number) {
  await abrir(page, '/plataforma/academias', ancho);
  await page.getByRole('button', { name: `Apariencia de ${a.nombreAcademia}` }).click();
  const dialogo = page.getByRole('dialog', { name: `Apariencia de ${a.nombreAcademia}` });
  await expect(dialogo.getByRole('group', { name: 'Color de los botones' })).toBeVisible();
  return dialogo;
}

test('el Superadmin elige dos colores, se ven solo en esa academia y al restablecer vuelven los de siempre', async () => {
  test.setTimeout(180_000);
  const page = await superadmin.newPage();
  let dialogo = await abrirDialogo(page, 1280);

  // Un color que no se lee no se puede guardar; el tono más oscuro sí (criterio 18 c).
  await dialogo.getByLabel('Código de los botones').fill('#f2a3d0');
  await expect(dialogo.getByRole('alert')).toContainText('Con este color el texto no se lee.');
  await expect(dialogo.getByRole('button', { name: 'Guardar colores' })).toBeDisabled();
  await dialogo.getByRole('button', { name: 'Usar un tono más oscuro de los botones' }).click();
  await expect(dialogo.getByRole('button', { name: 'Guardar colores' })).toBeEnabled();

  await dialogo.getByLabel('Código de los botones').fill(BOTONES.codigo);
  await dialogo.getByLabel('Código de los encabezados').fill(ENCABEZADOS.codigo);
  // La vista previa cambia y el resto de la pantalla del Superadmin no (criterio 18 b).
  const vista = dialogo.getByRole('region', { name: 'Vista previa' });
  await expect(vista.getByText('Botón', { exact: true })).toHaveCSS('background-color', BOTONES.rgb);
  await expect(dialogo.getByRole('button', { name: 'Guardar colores' })).toHaveCSS('background-color', DE_SIEMPRE);
  await dialogo.getByRole('button', { name: 'Guardar colores' }).click();
  await expect(dialogo.getByRole('status')).toHaveText('Colores guardados.');
  // La vista previa también se lee con los colores elegidos.
  const enElDialogo = await new AxeBuilder({ page }).withRules(['color-contrast']).include('[role="dialog"]').analyze();
  expect(enElDialogo.violations.flatMap((falla) => falla.nodes.map((nodo) => nodo.target.join(' ')))).toEqual([]);
  await dialogo.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(page.locator('[data-franja-de-academia]')).toHaveCount(0);

  for (const ancho of ANCHOS) {
    await comprobarPaginas(a.nombreCorto, BOTONES.rgb, ENCABEZADOS.rgb, ancho);
    await comprobarPanel(BOTONES.rgb, ENCABEZADOS.rgb, ancho);
    await recorrerCarnets(ENCABEZADOS.rgb, ancho);
    // La otra academia no cambia.
    await comprobarPaginas(b.nombreCorto, DE_SIEMPRE, DE_SIEMPRE, ancho);
  }

  dialogo = await abrirDialogo(page, 360);
  await expect(dialogo.getByLabel('Código de los botones')).toHaveValue(BOTONES.codigo);
  await dialogo.getByRole('button', { name: 'Restablecer' }).click();
  await dialogo.getByRole('button', { name: 'Guardar colores' }).click();
  await expect(dialogo.getByRole('status')).toHaveText('Colores guardados.');
  await comprobarPaginas(a.nombreCorto, DE_SIEMPRE, DE_SIEMPRE, 1280);
  await comprobarPanel(DE_SIEMPRE, DE_SIEMPRE, 1280);
  await recorrerCarnets(DE_SIEMPRE, 1280);
  await page.close();
});

test('con los colores más claros que se aceptan, axe no da fallas de contraste', async () => {
  test.setTimeout(180_000);
  const guardado = await superadmin.request.put(`/api/plataforma/academias/${a.academiaId}/apariencia/colores`, {
    data: EN_EL_BORDE,
  });
  expect(guardado.status()).toBe(200);

  const administrador = sesiones.get(a.administrador.dni)!;
  const paginas: [BrowserContext, string][] = [
    [visitante, `/a/${a.nombreCorto}/ingresar`],
    [visitante, `/a/${a.nombreCorto}/inscripcion`],
    [administrador, '/panel'],
    [administrador, '/panel/alumnos'],
  ];
  for (const ancho of ANCHOS) {
    for (const [contexto, ruta] of paginas) {
      const page = await contexto.newPage();
      await abrir(page, ruta, ancho);
      await comprobarFranja(page, 'rgb(118, 118, 118)');
      await comprobarContraste(page, `${ruta} a ${ancho} px`);
      await page.close();
    }
    await recorrerCarnets('rgb(118, 118, 118)', ancho, comprobarContraste);
  }
});
