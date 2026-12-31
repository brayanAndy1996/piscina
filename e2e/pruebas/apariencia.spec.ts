import AxeBuilder from '@axe-core/playwright';
import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import sharp from 'sharp';
import { SUPERADMIN_E2E } from '../datos-e2e';
import { entrar } from '../utilidades/sesiones-y-axe';
import { conLaAcademia, sembrarEvaluaciones } from '../utilidades/sembrar-evaluaciones';
import { type DatosDeLasFotos, sembrarMultimedia } from '../utilidades/sembrar-multimedia';

// Historia 048 (apariencia por academia): criterio 40 (entero), 16 (encabezados del carnet), 19 (`axe` con los colores del borde) y, de las imágenes de fondo,
// 35 a 38. El Superadmin elige dos colores y las dos imágenes para la academia A desde su diálogo; en A se ven en el ingreso y la inscripción, la imagen cambia al
// girar la pantalla, el panel lleva los colores y la franja (y ninguna imagen), y en los carnets del alumno y del entrenador; la academia B no cambia; al restablecer
// y quitar, A vuelve a verse como antes. No inscribe a nadie (límite de 10 por hora y por conexión): solo visita las páginas. La academia A termina sin apariencia.

/** Lo que se escribe en el diálogo y cómo lo calcula el navegador. */
const BOTONES = { codigo: '#7a1f5c', rgb: 'rgb(122, 31, 92)' };
const ENCABEZADOS = { codigo: '#1f3f7a', rgb: 'rgb(31, 63, 122)' };
const DE_SIEMPRE = 'rgb(11, 122, 126)';
/** Los colores más claros que la API acepta (criterios 2 y 3). */
const EN_EL_BORDE = { colorBotones: '#6e6e6e', colorEncabezados: '#767676' };
const ANCHOS = [360, 1280] as const;
const FORMAS = ['escritorio', 'celular'] as const;
/** Las ventanas del criterio 36: la primera y la segunda son verticales (imagen de celular) y la última, horizontal. */
const VENTANAS = [
  { width: 360, height: 800 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
] as const;

/** Una imagen de un solo color o de cuadros blancos y negros: lo peor para leer encima (criterio 36). */
async function imagen(tipo: 'negra' | 'blanca' | 'cuadros', ancho: number, alto: number): Promise<Buffer> {
  const lado = 40;
  const pixeles = Buffer.alloc(ancho * alto * 3);
  for (let y = 0; y < alto; y += 1) {
    for (let x = 0; x < ancho; x += 1) {
      const claro =
        tipo === 'blanca' || (tipo === 'cuadros' && (Math.floor(x / lado) + Math.floor(y / lado)) % 2 === 0);
      if (claro) pixeles.fill(255, (y * ancho + x) * 3, (y * ancho + x) * 3 + 3);
    }
  }
  return sharp(pixeles, { raw: { width: ancho, height: alto, channels: 3 } })
    .png()
    .toBuffer();
}

const rutaDeFondo = (forma: (typeof FORMAS)[number]) =>
  `/api/plataforma/academias/${a.academiaId}/apariencia/fondos/${forma}`;

async function subirFondos(tipo: 'negra' | 'blanca' | 'cuadros') {
  for (const forma of FORMAS) {
    const data = await imagen(tipo, forma === 'escritorio' ? 1600 : 900, forma === 'escritorio' ? 900 : 1600);
    const respuesta = await superadmin.request.put(rutaDeFondo(forma), {
      data,
      headers: { 'Content-Type': 'image/png' },
    });
    expect(respuesta.status(), `subir ${tipo} de ${forma}`).toBe(200);
  }
}

async function quitarFondos() {
  for (const forma of FORMAS) await superadmin.request.delete(rutaDeFondo(forma)).catch(() => undefined);
}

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
  // Pase lo que pase, la academia queda sin colores ni imágenes.
  if (superadmin && a) await quitarFondos();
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

/** La forma de la imagen que el navegador muestra ahora, o `null` si la página no tiene ninguna. */
async function comprobarFondo(page: Page, forma: (typeof FORMAS)[number] | null) {
  const capa = page.locator('[data-fondo-de-academia]');
  if (forma === null) return expect(capa).toHaveCount(0);
  await expect(capa).toHaveCount(1);
  await expect(capa).toHaveAttribute('aria-hidden', 'true');
  await expect
    .poll(() => capa.locator('img').evaluate((img: HTMLImageElement) => (img.complete ? img.currentSrc : '')))
    .toContain(`/fondo/${forma}?v=`);
  // Llena la ventana y no se mueve al desplazarse.
  const ventana = page.viewportSize()!;
  expect(await capa.boundingBox()).toEqual({ x: 0, y: 0, ...ventana });
}

/** Ingreso e inscripción de la academia `nombreCorto` con los colores dados, al ancho pedido; con `conImagen`, también la imagen de esa forma. */
async function comprobarPaginas(
  nombreCorto: string,
  botones: string,
  encabezados: string,
  ancho: number,
  conImagen = false,
) {
  const publica = await visitante.newPage();
  const forma = conImagen ? (ancho > 800 ? 'escritorio' : 'celular') : null;
  await abrir(publica, `/a/${nombreCorto}/ingresar`, ancho);
  await expect(publica.getByRole('button', { name: 'Ingresar' })).toHaveCSS('background-color', botones);
  await comprobarFranja(publica, encabezados);
  await comprobarFondo(publica, forma);
  await abrir(publica, `/a/${nombreCorto}/inscripcion`, ancho);
  await expect(publica.getByRole('button', { name: 'Siguiente' })).toHaveCSS('background-color', botones);
  await comprobarFranja(publica, encabezados);
  await comprobarFondo(publica, forma);
  await publica.close();
}

async function comprobarPanel(botones: string, encabezados: string, ancho: number) {
  const page = await sesiones.get(a.administrador.dni)!.newPage();
  await abrir(page, '/panel', ancho);
  await expect(page.locator('nav[aria-label="Menú principal"] a[aria-current="page"]')).toHaveCSS('color', botones);
  await comprobarFranja(page, encabezados);
  // El panel nunca lleva imagen (criterio 37).
  await comprobarFondo(page, null);
  await page.close();
}

/** Al girar la pantalla cambia la imagen sin recargar, y solo se descarga la que se muestra (criterio 35). */
async function comprobarGiro() {
  const page = await visitante.newPage();
  const pedidas: string[] = [];
  page.on('request', (peticion) => {
    const forma = /\/fondo\/(escritorio|celular)\?/.exec(peticion.url())?.[1];
    if (forma) pedidas.push(forma);
  });
  await abrir(page, `/a/${a.nombreCorto}/ingresar`, 360);
  await comprobarFondo(page, 'celular');
  expect(pedidas).toEqual(['celular']);
  await page.setViewportSize({ width: 800, height: 360 });
  await comprobarFondo(page, 'escritorio');
  // Una pantalla cuadrada cuenta como vertical.
  await page.setViewportSize({ width: 600, height: 600 });
  await comprobarFondo(page, 'celular');
  // No se imprime.
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('[data-fondo-de-academia]')).toBeHidden();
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

test('el Superadmin elige dos colores y dos imágenes, se ven solo en esa academia y al restablecer y quitar vuelve como antes', async () => {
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

  // Las dos imágenes, cada una con su vista previa y su propio «Guardar imagen» (criterio 39).
  for (const forma of FORMAS) {
    const seccion = dialogo.getByRole('region', { name: `Fondo para ${forma}` });
    await expect(seccion.getByText('Sin imagen', { exact: true })).toBeVisible();
    await seccion.getByLabel(`Imagen para ${forma}`).setInputFiles({
      name: `${forma}.png`,
      mimeType: 'image/png',
      buffer: await imagen('cuadros', forma === 'escritorio' ? 1600 : 900, forma === 'escritorio' ? 900 : 1600),
    });
    await expect(seccion.getByRole('img', { name: `Vista previa de la imagen elegida para ${forma}` })).toBeVisible();
    await expect(seccion.getByText('puede verse borrosa')).toHaveCount(0);
    await seccion.getByRole('button', { name: 'Guardar imagen' }).click();
    await expect(seccion.getByText('Imagen guardada.')).toBeVisible();
    await expect(seccion.getByRole('img', { name: `Imagen actual para ${forma}` })).toBeVisible();
    if (forma === 'escritorio') await expect(seccion.getByText('Se usará también en el celular.')).toBeVisible();
  }
  await dialogo.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(page.locator('[data-franja-de-academia]')).toHaveCount(0);
  await expect(page.locator('[data-fondo-de-academia]')).toHaveCount(0);

  await comprobarGiro();
  for (const ancho of ANCHOS) {
    await comprobarPaginas(a.nombreCorto, BOTONES.rgb, ENCABEZADOS.rgb, ancho, true);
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
  for (const forma of FORMAS) {
    const seccion = dialogo.getByRole('region', { name: `Fondo para ${forma}` });
    await seccion.getByRole('button', { name: `Quitar el fondo para ${forma}` }).click();
    await seccion.getByRole('button', { name: 'Sí, quitar' }).click();
    await expect(seccion.getByText('Imagen quitada.')).toBeVisible();
    await expect(seccion.getByText('Sin imagen', { exact: true })).toBeVisible();
  }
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

/** Los textos y controles que no tienen debajo ninguna superficie opaca antes de llegar al cuerpo: irían dibujados sobre la imagen. */
async function sobreLaImagen(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const opaca = (elemento: Element) => /^rgb\(/.test(getComputedStyle(elemento).backgroundColor);
    const sueltos: string[] = [];
    for (const elemento of document.querySelectorAll('body *')) {
      const conTexto = [...elemento.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
      const control = elemento.matches('input, select, textarea, button, a');
      const caja = elemento.getBoundingClientRect();
      if ((!conTexto && !control) || caja.width <= 1 || caja.height <= 1) continue;
      let actual: Element | null = elemento;
      while (actual && actual !== document.body && !opaca(actual)) actual = actual.parentElement;
      if (!actual || actual === document.body) sueltos.push(`${elemento.tagName}: ${elemento.textContent?.trim()}`);
    }
    return sueltos;
  });
}

test('con una imagen negra, una blanca o de cuadros nada se escribe sobre ella', async () => {
  test.setTimeout(180_000);
  const paginas = ['ingresar', 'inscripcion', 'solicitud'];
  for (const tipo of ['negra', 'blanca', 'cuadros'] as const) {
    await subirFondos(tipo);
    for (const ruta of paginas) {
      const page = await visitante.newPage();
      await abrir(page, `/a/${a.nombreCorto}/${ruta}`, 360);
      for (const ventana of VENTANAS) {
        const donde = `${ruta} con la imagen ${tipo} a ${ventana.width} px`;
        await page.setViewportSize(ventana);
        await comprobarFondo(page, ventana.width > ventana.height ? 'escritorio' : 'celular');
        expect(await sobreLaImagen(page), donde).toEqual([]);
        await comprobarContraste(page, donde);
        const anchos = await page.evaluate(() => ({
          ventana: document.documentElement.clientWidth,
          contenido: document.documentElement.scrollWidth,
        }));
        expect(anchos.contenido, donde).toBeLessThanOrEqual(anchos.ventana);
        // En el celular el panel deja ver la imagen a 12 px de los lados y 16 px debajo de la franja (criterio 36).
        if (ventana.width === 360 && ruta !== 'ingresar') {
          const panel = await page.locator('main').boundingBox();
          expect([panel!.x, panel!.width], donde).toEqual([12, 336]);
          expect((await page.locator('header > div').boundingBox())!.y, donde).toBe(24);
        }
      }
      await page.close();
    }
  }
});

test('la página se usa antes de que llegue la imagen, nada se mueve al llegar y si falla queda el fondo liso', async () => {
  await subirFondos('cuadros');
  const page = await visitante.newPage();
  let soltar = () => undefined as void;
  const retenida = new Promise<void>((resolver) => {
    soltar = resolver;
  });
  await page.route('**/fondo/**', async (peticion) => {
    await retenida;
    await peticion.continue();
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/a/${a.nombreCorto}/ingresar`);
  const dni = page.getByLabel('DNI');
  await dni.fill('12345678');
  const boton = page.getByRole('button', { name: 'Ingresar' });
  // La tarjeta termina de entrar antes de medir.
  await page.waitForTimeout(600);
  const antes = await boton.boundingBox();
  soltar();
  await expect
    .poll(() => page.locator('[data-fondo-de-academia] img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  expect(await boton.boundingBox()).toEqual(antes);
  await page.close();

  const sinImagen = await visitante.newPage();
  await sinImagen.route('**/fondo/**', (peticion) => peticion.abort());
  await abrir(sinImagen, `/a/${a.nombreCorto}/ingresar`, 360);
  await expect(sinImagen.locator('[data-fondo-de-academia] img')).toBeHidden();
  await expect(sinImagen.getByRole('alert')).toHaveCount(0);
  await expect(sinImagen.getByRole('button', { name: 'Ingresar' })).toBeEnabled();
  await sinImagen.close();
  await quitarFondos();
});
