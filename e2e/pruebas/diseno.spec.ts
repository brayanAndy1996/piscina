import AxeBuilder from '@axe-core/playwright';
import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { esperaSegunRetryAfter } from '../ayudas-caja';
import { conLaAcademia } from '../utilidades/sembrar-evaluaciones';
import { type DatosDeLasFotos, sembrarMultimedia } from '../utilidades/sembrar-multimedia';

// Historia 021 (diseño visual), entrega 021a, criterio 48: pruebas no protegidas del marco, el menú y la base visual con un navegador real y `axe`
// (DT-12). Cubre los criterios 2 (fuente propia), 36 (movimiento reducido), 38 (contraste), 39 (foco visible), 40 (controles de 44 px), 42 (sin
// desborde horizontal), 43 (presentación del menú en los bordes de 640 y 1024 px), 44 (teclado) y 45 (nada sale del origen).
//
// Alcance: solo lo que la 021a asigna a esta entrega, es decir el marco (cabecera y menú), el inicio (`/panel`: el encabezado con los datos de la cuenta) y
// el marco público. Las pantallas de las entregas 021b a 021e todavía no se migraron y pueden tener fallas de `axe` que no son de la 021a: por eso el
// contraste y el tamaño de los controles se miden dentro de `ZONA_021A` y no en todo el contenido. El desborde sí se mide en la página completa.
//
// Una academia propia con nombre único (`sembrarMultimedia`: administrador, secretaria, entrenador y una alumna con su cuenta) y una sesión de navegador
// por rol, que entra una sola vez por la API (el ingreso tiene límite por minuto y por IP). Todo con `reducedMotion: 'reduce'`, para que `axe` no mida a
// mitad de una animación; la prueba del movimiento cambia esa preferencia.

type Rol = 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO';

const ROLES: readonly Rol[] = ['ADMIN', 'SECRETARIA', 'ENTRENADOR', 'ALUMNO'];
const ROLES_CON_MENU_LARGO: readonly Rol[] = ['ADMIN', 'SECRETARIA'];
const ANCHOS = [360, 768, 1280] as const;
const ALTO = 800;

const MENU = 'nav[aria-label="Menú principal"]';
/** Lo que es de la 021a en una página de inicio: la cabecera, el menú y la sección con los datos de la cuenta. */
const ZONA_021A = ['header', MENU, 'main section:has(h1)'];

let datos: DatosDeLasFotos;
const sesiones = new Map<Rol, BrowserContext>();
let publico: BrowserContext;

function opcionesDeContexto(baseURL: string | undefined) {
  return {
    baseURL,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: ALTO },
  } as const;
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  testInfo.setTimeout(240_000);
  datos = await sembrarMultimedia();
  // Todas las cuentas entran directo al panel, sin el cambio obligatorio de la primera vez (que ya tiene su propia E2E).
  await conLaAcademia(datos.academiaId, async (cliente) => {
    await cliente.query('UPDATE usuarios SET debe_cambiar_clave = false WHERE academia_id = $1::uuid', [
      datos.academiaId,
    ]);
  });
  const dniDe: Record<Rol, string> = {
    ADMIN: datos.administrador.dni,
    SECRETARIA: datos.secretaria.dni,
    ENTRENADOR: datos.entrenador.dni,
    ALUMNO: datos.alumnoConAlergia.dni,
  };
  for (const rol of ROLES) {
    const contexto = await browser.newContext(opcionesDeContexto(baseURL));
    for (let intento = 0; intento < 2; intento += 1) {
      const respuesta = await contexto.request.post(`/api/a/${datos.nombreCorto}/sesion`, {
        data: { usuario: dniDe[rol], clave: dniDe[rol] },
      });
      if (respuesta.status() === 429) {
        await new Promise((resolver) =>
          setTimeout(resolver, esperaSegunRetryAfter(respuesta.headers()['retry-after'])),
        );
        continue;
      }
      expect(respuesta.ok(), `ingreso de ${rol}: ${respuesta.status()}`).toBe(true);
      break;
    }
    sesiones.set(rol, contexto);
  }
  publico = await browser.newContext(opcionesDeContexto(baseURL));
});

test.afterAll(async () => {
  for (const contexto of [...sesiones.values(), publico]) await contexto.close().catch(() => undefined);
});

/** Una página nueva de la sesión del rol, o del visitante sin sesión. */
async function paginaDe(rol: Rol | 'PUBLICO'): Promise<Page> {
  const contexto = rol === 'PUBLICO' ? publico : sesiones.get(rol);
  if (!contexto) throw new Error(`no hay sesión de ${rol}`);
  return contexto.newPage();
}

/** Abre una dirección al ancho dado y espera a que termine de cargar: red quieta, sin «Cargando», con la fuente lista. */
async function abrir(page: Page, ruta: string, ancho: number, alto = ALTO) {
  await page.setViewportSize({ width: ancho, height: alto });
  await page.goto(ruta);
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  await page.waitForFunction(() => !document.body.innerText.includes('Cargando'), undefined, { timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
}

async function abrirInicio(page: Page, ancho: number) {
  await abrir(page, '/panel', ancho);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator(MENU)).toBeVisible();
}

const rutaPublica = () => `/a/${datos.nombreCorto}/inscripcion`;

/** `axe` con solo la regla de contraste, sobre las zonas indicadas; devuelve un resumen legible de cada falla (vacío si no hay). */
async function fallasDeContraste(page: Page, zonas: readonly string[]): Promise<string[]> {
  let constructor = new AxeBuilder({ page }).withRules(['color-contrast']);
  for (const zona of zonas) constructor = constructor.include(zona);
  const resultado = await constructor.analyze();
  return resultado.violations.flatMap((falla) =>
    falla.nodes.map((nodo) => `${falla.id}: ${nodo.target.join(' ')} → ${nodo.any[0]?.message ?? nodo.failureSummary}`),
  );
}

/** Los controles visibles de las zonas que miden menos de 44 px de alto o de ancho (criterio 40). */
async function controlesPequenos(page: Page, zonas: readonly string[]): Promise<string[]> {
  return page.evaluate((zonasDeLaPagina) => {
    const SELECTOR = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"]';
    const candidatos = new Set<Element>();
    for (const zona of zonasDeLaPagina) {
      for (const raiz of document.querySelectorAll(zona)) {
        if (raiz.matches(SELECTOR)) candidatos.add(raiz);
        for (const control of raiz.querySelectorAll(SELECTOR)) candidatos.add(control);
      }
    }
    const pequenos: string[] = [];
    for (const control of candidatos) {
      // «Saltar al contenido» solo se ve con el foco: tiene su propia comprobación. Un enlace dentro de un texto corrido no es un control (WCAG 2.5.8).
      if (control.matches('a[href="#contenido"]') || (control.matches('a') && control.closest('p'))) continue;
      if (!control.checkVisibility({ checkVisibilityCSS: true })) continue;
      // Una casilla o un botón de opción se mide por su etiqueta.
      const medido =
        control instanceof HTMLInputElement && (control.type === 'checkbox' || control.type === 'radio')
          ? (control.closest('label') ?? control.labels?.[0] ?? control)
          : control;
      const caja = medido.getBoundingClientRect();
      if (caja.width === 0 && caja.height === 0) continue;
      if (caja.height < 43.5 || caja.width < 43.5) {
        const nombre = (control.getAttribute('aria-label') ?? control.textContent ?? '').trim().replace(/\s+/g, ' ');
        pequenos.push(
          `${control.tagName.toLowerCase()} «${nombre.slice(0, 40)}» ${caja.width.toFixed(1)} × ${caja.height.toFixed(1)}`,
        );
      }
    }
    return pequenos;
  }, zonas);
}

async function sinDesborde(page: Page) {
  const medidas = await page.evaluate(() => ({ contenido: document.documentElement.scrollWidth, ventana: innerWidth }));
  expect(
    medidas.contenido,
    `scrollWidth ${medidas.contenido} > ancho de la ventana ${medidas.ventana}`,
  ).toBeLessThanOrEqual(medidas.ventana);
}

function botonMenu(page: Page): Locator {
  return page.getByRole('button', { name: 'Menú', exact: true });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// Criterio 2: Plus Jakarta Sans, del mismo dominio. Criterio 45: ninguna petición sale del origen.
// ---------------------------------------------------------------------------------------------------------------------------------------------------

test.describe('criterios 2 y 45: la fuente y todas las peticiones salen del mismo origen', () => {
  for (const rol of [...ROLES, 'PUBLICO'] as const) {
    test(`${rol}: ninguna petición del navegador va a otro dominio y la fuente Plus Jakarta Sans carga desde el mismo`, async ({
      baseURL,
    }) => {
      const origen = new URL(baseURL as string).origin;
      const page = await paginaDe(rol);
      const ajenas: string[] = [];
      const fuentes: string[] = [];
      page.on('request', (peticion) => {
        const url = new URL(peticion.url());
        if (['data:', 'blob:', 'about:'].includes(url.protocol)) return;
        if (url.origin !== origen) ajenas.push(peticion.url());
      });
      page.on('response', (respuesta) => {
        if (respuesta.request().resourceType() === 'font') fuentes.push(respuesta.url());
      });
      for (const ancho of ANCHOS) {
        await abrir(page, rol === 'PUBLICO' ? rutaPublica() : '/panel', ancho);
      }
      expect(ajenas, 'peticiones a otros dominios').toEqual([]);
      expect(fuentes.length, 'se pidió algún archivo de fuente').toBeGreaterThan(0);
      for (const url of fuentes) expect(new URL(url).origin).toBe(origen);
      // La fuente quedó cargada y es la que usa el texto.
      const estado = await page.evaluate(() => ({
        cargada: [...document.fonts].some((f) => f.family.includes('Plus Jakarta Sans') && f.status === 'loaded'),
        familia: getComputedStyle(document.body).fontFamily,
      }));
      expect(estado.cargada, 'Plus Jakarta Sans cargada').toBe(true);
      expect(estado.familia).toContain('Plus Jakarta Sans');
      expect(estado.familia).toMatch(/system-ui|sans-serif/);
      await page.close();
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// Criterio 38: contraste con `axe` (regla `color-contrast`) en el marco, el menú, el inicio y el marco público.
// ---------------------------------------------------------------------------------------------------------------------------------------------------

test.describe('criterio 38: contraste de color con axe', () => {
  for (const rol of ROLES) {
    for (const ancho of ANCHOS) {
      test(`${rol} a ${ancho} px: el marco, el menú y el inicio no tienen fallas de contraste`, async () => {
        const page = await paginaDe(rol);
        await abrirInicio(page, ancho);
        expect(await fallasDeContraste(page, ZONA_021A)).toEqual([]);
        await page.close();
      });
    }
  }

  for (const rol of ROLES_CON_MENU_LARGO) {
    for (const ancho of [360, 768] as const) {
      test(`${rol} a ${ancho} px: el menú desplegado no tiene fallas de contraste`, async () => {
        const page = await paginaDe(rol);
        await abrirInicio(page, ancho);
        await botonMenu(page).click();
        await expect(botonMenu(page)).toHaveAttribute('aria-expanded', 'true');
        await page.waitForTimeout(400);
        expect(await fallasDeContraste(page, [MENU])).toEqual([]);
        await page.close();
      });
    }
  }

  for (const ancho of ANCHOS) {
    test(`marco público a ${ancho} px: la cabecera con la marca y el teléfono no tiene fallas de contraste`, async () => {
      const page = await paginaDe('PUBLICO');
      await abrir(page, rutaPublica(), ancho);
      await expect(page.getByRole('banner')).toBeVisible();
      expect(await fallasDeContraste(page, ['header'])).toEqual([]);
      await page.close();
    });

    test(`marco público de una academia que no existe, a ${ancho} px: el mensaje no tiene fallas de contraste`, async () => {
      const page = await paginaDe('PUBLICO');
      await abrir(page, '/a/no-existe-021a/inscripcion', ancho);
      await expect(page.getByRole('alert')).toContainText('No encontramos esa academia');
      expect(await fallasDeContraste(page, ['main'])).toEqual([]);
      await page.close();
    });
  }

  test('«Saltar al contenido» con el foco no tiene fallas de contraste', async () => {
    const page = await paginaDe('ADMIN');
    await abrirInicio(page, 1280);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Saltar al contenido' })).toBeFocused();
    expect(await fallasDeContraste(page, ['a[href="#contenido"]'])).toEqual([]);
    await page.close();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// Criterio 40: controles de al menos 44 px.
// ---------------------------------------------------------------------------------------------------------------------------------------------------

test.describe('criterio 40: todo control visible mide al menos 44 px', () => {
  for (const rol of ROLES) {
    for (const ancho of ANCHOS) {
      test(`${rol} a ${ancho} px: botones, enlaces del menú y enlaces sueltos de la cabecera y del inicio`, async () => {
        const page = await paginaDe(rol);
        await abrirInicio(page, ancho);
        expect(await controlesPequenos(page, ZONA_021A)).toEqual([]);
        await page.close();
      });
    }
  }

  for (const rol of ROLES_CON_MENU_LARGO) {
    for (const ancho of [360, 768] as const) {
      test(`${rol} a ${ancho} px: con el menú desplegado, todos sus accesos miden 44 px`, async () => {
        const page = await paginaDe(rol);
        await abrirInicio(page, ancho);
        await botonMenu(page).click();
        await expect(botonMenu(page)).toHaveAttribute('aria-expanded', 'true');
        await page.waitForTimeout(400);
        expect(await controlesPequenos(page, [MENU])).toEqual([]);
        await page.close();
      });
    }
  }

  for (const ancho of ANCHOS) {
    test(`marco público a ${ancho} px: sus controles miden 44 px`, async () => {
      const page = await paginaDe('PUBLICO');
      await abrir(page, '/a/no-existe-021a/inscripcion', ancho);
      expect(await controlesPequenos(page, ['header', 'main'])).toEqual([]);
      await page.close();
    });
  }

  test('«Saltar al contenido» con el foco mide 44 px y se ve en pantalla', async () => {
    const page = await paginaDe('ADMIN');
    await abrirInicio(page, 1280);
    await page.keyboard.press('Tab');
    const enlace = page.getByRole('link', { name: 'Saltar al contenido' });
    await expect(enlace).toBeFocused();
    const caja = await enlace.boundingBox();
    expect(caja).not.toBeNull();
    expect(caja!.height).toBeGreaterThanOrEqual(43.5);
    expect(caja!.y).toBeGreaterThanOrEqual(0);
    await page.close();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// Criterios 39 y 44: foco visible y recorrido con el teclado.
// ---------------------------------------------------------------------------------------------------------------------------------------------------

interface ElementoConFoco {
  nombre: string;
  zona: 'saltar' | 'cabecera' | 'menu' | 'contenido' | 'otra';
  estiloDelAnillo: string;
  anchoDelAnillo: number;
  visible: boolean;
  caja: { arriba: number; abajo: number; izquierda: number; derecha: number; ancho: number; alto: number };
  ventana: { ancho: number; alto: number };
  barra: { fija: boolean; arriba: number } | null;
}

/** Lo que importa del elemento que tiene el foco ahora, o `null` si el foco está en el documento. */
async function elementoConFoco(page: Page): Promise<ElementoConFoco | null> {
  return page.evaluate((menu) => {
    const e = document.activeElement as HTMLElement | null;
    if (!e || e === document.body || e === document.documentElement) return null;
    const estilo = getComputedStyle(e);
    const caja = e.getBoundingClientRect();
    const nav = document.querySelector(menu);
    const estiloNav = nav ? getComputedStyle(nav) : null;
    const zona = e.matches('a[href="#contenido"]')
      ? 'saltar'
      : e.closest('header')
        ? 'cabecera'
        : e.closest(menu)
          ? 'menu'
          : e.closest('main')
            ? 'contenido'
            : 'otra';
    return {
      nombre: (e.getAttribute('aria-label') ?? e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40),
      zona,
      estiloDelAnillo: estilo.outlineStyle,
      anchoDelAnillo: parseFloat(estilo.outlineWidth),
      visible: e.checkVisibility({ checkVisibilityCSS: true }) && caja.width > 0 && caja.height > 0,
      caja: {
        arriba: caja.top,
        abajo: caja.bottom,
        izquierda: caja.left,
        derecha: caja.right,
        ancho: caja.width,
        alto: caja.height,
      },
      ventana: { ancho: innerWidth, alto: innerHeight },
      barra:
        nav && estiloNav ? { fija: estiloNav.position === 'fixed', arriba: nav.getBoundingClientRect().top } : null,
    };
  }, MENU);
}

const ORDEN_DE_ZONAS = { saltar: 0, cabecera: 1, menu: 2, contenido: 3, otra: 4 } as const;

test.describe('criterios 39 y 44: con Tab se recorre el marco con un anillo de foco visible', () => {
  for (const rol of ROLES) {
    for (const ancho of ANCHOS) {
      test(`${rol} a ${ancho} px: «Saltar al contenido», la cabecera, el menú y el contenido, en ese orden, con anillo de 3 px`, async () => {
        const page = await paginaDe(rol);
        await abrirInicio(page, ancho);
        const recorrido: ElementoConFoco[] = [];
        for (let pulsaciones = 0; pulsaciones < 45; pulsaciones += 1) {
          await page.keyboard.press('Tab');
          const elemento = await elementoConFoco(page);
          if (!elemento) break;
          recorrido.push(elemento);
          if (elemento.zona === 'contenido') break;
        }
        const resumen = recorrido.map((e) => `${e.zona}:${e.nombre}`);
        // El primero es «Saltar al contenido» y se llega a la cabecera, al menú y al contenido, en ese orden.
        expect(recorrido[0]?.zona, resumen.join(' | ')).toBe('saltar');
        expect(recorrido[0]?.nombre).toBe('Saltar al contenido');
        expect(new Set(recorrido.map((e) => e.zona))).toEqual(new Set(['saltar', 'cabecera', 'menu', 'contenido']));
        const orden = recorrido.map((e) => ORDEN_DE_ZONAS[e.zona]);
        expect(orden, resumen.join(' | ')).toEqual([...orden].sort((a, b) => a - b));
        for (const e of recorrido) {
          const donde = `${e.zona}:${e.nombre}`;
          // Anillo visible: 3 px como mínimo y nunca `outline: none`.
          expect(e.estiloDelAnillo, `${donde}: estilo del anillo`).not.toBe('none');
          expect(e.anchoDelAnillo, `${donde}: ancho del anillo`).toBeGreaterThanOrEqual(3);
          // Un acceso oculto de un menú cerrado no recibe el foco: lo que lo recibe se ve, dentro de la pantalla.
          expect(e.visible, `${donde}: visible`).toBe(true);
          expect(e.caja.izquierda, `${donde}: izquierda`).toBeGreaterThanOrEqual(-1);
          expect(e.caja.derecha, `${donde}: derecha`).toBeLessThanOrEqual(e.ventana.ancho + 1);
          expect(e.caja.arriba, `${donde}: arriba`).toBeGreaterThanOrEqual(-1);
          expect(e.caja.abajo, `${donde}: abajo`).toBeLessThanOrEqual(e.ventana.alto + 1);
          // Con la barra inferior fija, nada del contenido con foco queda detrás de ella.
          if (e.zona === 'contenido' && e.barra?.fija && e.barra.arriba > e.ventana.alto / 2) {
            expect(e.caja.abajo, `${donde}: detrás de la barra inferior`).toBeLessThanOrEqual(e.barra.arriba + 1);
          }
        }
        await page.close();
      });
    }
  }

  test('a 360 px, al recorrer una página larga con Tab, el foco nunca queda detrás de la barra inferior', async () => {
    const page = await paginaDe('ADMIN');
    await abrir(page, '/panel/caja', 360);
    await expect(page.locator(MENU)).toBeVisible();
    for (let pulsaciones = 0; pulsaciones < 60; pulsaciones += 1) {
      await page.keyboard.press('Tab');
      const elemento = await elementoConFoco(page);
      if (!elemento) break;
      expect(elemento.visible, `${elemento.zona}:${elemento.nombre}: visible`).toBe(true);
      if (elemento.zona === 'contenido' && elemento.barra?.fija) {
        expect(elemento.caja.abajo, `${elemento.nombre}: detrás de la barra inferior`).toBeLessThanOrEqual(
          elemento.barra.arriba + 1,
        );
      }
    }
    await page.close();
  });

  for (const rol of ROLES_CON_MENU_LARGO) {
    for (const ancho of [360, 768] as const) {
      test(`${rol} a ${ancho} px: con el menú cerrado Tab no entra en los accesos ocultos y con Escape el foco vuelve al botón «Menú»`, async () => {
        const page = await paginaDe(rol);
        await abrirInicio(page, ancho);
        const ocultos = page.getByRole('link', { name: 'Alumnos y carnets', includeHidden: true });
        if (ancho === 360) {
          // En el celular el acceso «Alumnos y carnets» está en la hoja del botón «Menú»: cerrada, no se ve ni recibe el foco.
          await expect(ocultos).toBeHidden();
        }
        const boton = botonMenu(page);
        await boton.focus();
        await page.keyboard.press('Enter');
        await expect(boton).toHaveAttribute('aria-expanded', 'true');
        await expect(page.getByRole('link', { name: 'Alumnos y carnets' })).toBeVisible();
        // Tab recorre los accesos del menú desplegado.
        await page.keyboard.press('Tab');
        await expect(boton).not.toBeFocused();
        await page.keyboard.press('Escape');
        await expect(boton).toHaveAttribute('aria-expanded', 'false');
        await expect(boton).toBeFocused();
        await page.close();
      });
    }
  }
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// Criterio 42: sin desborde horizontal.
// ---------------------------------------------------------------------------------------------------------------------------------------------------

test.describe('criterio 42: sin desplazamiento horizontal a 360, 768 y 1280 px', () => {
  for (const rol of ROLES) {
    for (const ancho of ANCHOS) {
      test(`${rol} a ${ancho} px: /panel`, async () => {
        const page = await paginaDe(rol);
        await abrirInicio(page, ancho);
        await sinDesborde(page);
        await page.close();
      });
    }
  }

  for (const rol of ROLES_CON_MENU_LARGO) {
    for (const ancho of ANCHOS) {
      for (const ruta of ['/panel/caja', '/panel/solicitudes']) {
        test(`${rol} a ${ancho} px: ${ruta}, una página de contenido largo`, async () => {
          const page = await paginaDe(rol);
          await abrir(page, ruta, ancho);
          await expect(page.locator(MENU)).toBeVisible();
          await sinDesborde(page);
          await page.close();
        });
      }
    }

    for (const ancho of [360, 768] as const) {
      test(`${rol} a ${ancho} px: con el menú abierto`, async () => {
        const page = await paginaDe(rol);
        await abrirInicio(page, ancho);
        await botonMenu(page).click();
        await expect(botonMenu(page)).toHaveAttribute('aria-expanded', 'true');
        await page.waitForTimeout(400);
        await sinDesborde(page);
        await page.close();
      });
    }
  }

  for (const ancho of ANCHOS) {
    test(`marco público a ${ancho} px`, async () => {
      const page = await paginaDe('PUBLICO');
      await abrir(page, rutaPublica(), ancho);
      await expect(page.getByRole('banner')).toBeVisible();
      await sinDesborde(page);
      await abrir(page, '/a/no-existe-021a/inscripcion', ancho);
      await sinDesborde(page);
      await page.close();
    });
  }

  test('un nombre de academia muy largo no empuja «Cerrar sesión» fuera de la pantalla a 360 px', async () => {
    const page = await paginaDe('ADMIN');
    const largo = `Academia de Natación ${'Delfines Dorados del Pacífico Sur '.repeat(4)}`.trim();
    await page.route('**/api/mi-academia', async (ruta) => {
      const respuesta = await ruta.fetch();
      const cuerpo = (await respuesta.json()) as { academia: Record<string, unknown> };
      await ruta.fulfill({ response: respuesta, json: { ...cuerpo, academia: { ...cuerpo.academia, nombre: largo } } });
    });
    await abrirInicio(page, 360);
    await expect(page.getByRole('banner')).toContainText('Delfines Dorados del Pacífico Sur');
    await sinDesborde(page);
    const caja = await page.getByRole('button', { name: 'Cerrar sesión' }).boundingBox();
    expect(caja).not.toBeNull();
    expect(caja!.x).toBeGreaterThanOrEqual(0);
    expect(caja!.x + caja!.width).toBeLessThanOrEqual(360);
    await page.close();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// Criterio 43: la presentación del menú en los bordes de 640 y 1024 px.
// ---------------------------------------------------------------------------------------------------------------------------------------------------

/** Cómo se ve el menú ahora: barra inferior, riel de íconos o menú lateral, por su posición y su ancho reales. */
async function presentacionDelMenu(page: Page): Promise<string> {
  return page.evaluate((selector) => {
    const nav = document.querySelector(selector);
    if (!nav) return 'sin menú';
    const caja = nav.getBoundingClientRect();
    const fija = getComputedStyle(nav).position === 'fixed';
    const ventana = { ancho: innerWidth, alto: innerHeight };
    if (fija && caja.top > ventana.alto / 2 && caja.width >= ventana.ancho - 2) return 'barra inferior';
    if (caja.left <= 24 && caja.top < ventana.alto / 2 && caja.width >= 40 && caja.width <= 120) return 'riel';
    if (caja.left <= 32 && caja.top < ventana.alto / 2 && caja.width >= 200 && caja.width <= 320) return 'menú lateral';
    return `otra (${JSON.stringify({ fija, arriba: caja.top, izquierda: caja.left, ancho: caja.width })})`;
  }, MENU);
}

const BORDES: readonly (readonly [number, string])[] = [
  [639, 'barra inferior'],
  [640, 'riel'],
  [1023, 'riel'],
  [1024, 'menú lateral'],
];

test.describe('criterio 43: el menú cambia de presentación en 639/640 y 1023/1024 px', () => {
  for (const rol of ['ADMIN', 'ENTRENADOR'] as const) {
    for (const [ancho, esperada] of BORDES) {
      test(`${rol} a ${ancho} px se ve ${esperada}`, async () => {
        const page = await paginaDe(rol);
        await abrirInicio(page, ancho);
        expect(await presentacionDelMenu(page)).toBe(esperada);
        // El botón «Menú» solo existe en el menú largo y no se ve en PC.
        if (rol === 'ADMIN') {
          if (esperada === 'menú lateral') await expect(botonMenu(page)).toBeHidden();
          else await expect(botonMenu(page)).toBeVisible();
        } else {
          await expect(botonMenu(page)).toHaveCount(0);
        }
        await page.close();
      });
    }
  }

  test('ADMIN a 1024 px: el menú lateral muestra los textos completos de todos sus accesos', async () => {
    const page = await paginaDe('ADMIN');
    await abrirInicio(page, 1024);
    const enlaces = page.locator('nav[aria-label="Opciones"]').getByRole('link');
    await expect(enlaces).toHaveCount(18);
    const solicitudes = page.getByRole('link', { name: 'Solicitudes de inscripción' });
    expect((await solicitudes.boundingBox())!.width).toBeGreaterThanOrEqual(200);
    // El texto completo se ve (no solo está para el lector): ocupa más que un ícono.
    const texto = await solicitudes.evaluate((e) => {
      const rango = document.createRange();
      rango.selectNodeContents(e);
      return [...rango.getClientRects()].reduce((ancho, r) => Math.max(ancho, r.width), 0);
    });
    expect(texto).toBeGreaterThan(120);
    await page.close();
  });

  test('ADMIN a 640 y 1023 px: el riel muestra todos los accesos solo con ícono y su nombre accesible completo', async () => {
    const page = await paginaDe('ADMIN');
    for (const ancho of [640, 1023]) {
      await abrirInicio(page, ancho);
      const opciones = page.locator('nav[aria-label="Opciones"]').getByRole('link');
      await expect(opciones).toHaveCount(18);
      await expect(page.getByRole('link', { name: 'Historial de caja' })).toBeVisible();
      expect(
        (await page.getByRole('link', { name: 'Solicitudes de inscripción' }).boundingBox())!.width,
      ).toBeLessThanOrEqual(120);
    }
    await page.close();
  });

  test('ADMIN a 768 px: el botón «Menú» despliega el riel con los textos y se cierra con el mismo botón', async () => {
    const page = await paginaDe('ADMIN');
    await abrirInicio(page, 768);
    const boton = botonMenu(page);
    const solicitudes = page.getByRole('link', { name: 'Solicitudes de inscripción' });
    const cerrado = (await solicitudes.boundingBox())!.width;
    await boton.click();
    await expect(boton).toHaveAttribute('aria-expanded', 'true');
    await page.waitForTimeout(400);
    expect((await solicitudes.boundingBox())!.width).toBeGreaterThan(Math.max(cerrado, 120));
    await boton.click();
    await expect(boton).toHaveAttribute('aria-expanded', 'false');
    await page.waitForTimeout(400);
    expect((await solicitudes.boundingBox())!.width).toBeLessThanOrEqual(120);
    await page.close();
  });

  test('ADMIN a 360 px: la barra inferior tiene Inicio, Solicitudes, Pagos, Caja y «Menú»; el resto está en la hoja del botón', async () => {
    const page = await paginaDe('ADMIN');
    await abrirInicio(page, 360);
    const barra = page.locator(MENU);
    const caja = (await barra.boundingBox())!;
    expect(caja.height).toBeGreaterThanOrEqual(70);
    expect(caja.y + caja.height).toBeGreaterThanOrEqual(ALTO - 1);
    for (const nombre of ['Inicio', 'Solicitudes de inscripción', 'Pagos por verificar', 'Caja']) {
      await expect(barra.getByRole('link', { name: nombre, exact: true })).toBeVisible();
    }
    await expect(botonMenu(page)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Alumnos y carnets', includeHidden: true })).toBeHidden();
    await botonMenu(page).click();
    await expect(page.getByRole('link', { name: 'Alumnos y carnets' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Usuarios' })).toBeVisible();
    // Tocar fuera la cierra.
    await page.mouse.click(180, 120);
    await expect(botonMenu(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('link', { name: 'Alumnos y carnets', includeHidden: true })).toBeHidden();
    await page.close();
  });

  test('ENTRENADOR a 360 y a 640 px: el texto corto se ve en la barra y en el riel, y no hay botón «Menú»', async () => {
    const page = await paginaDe('ENTRENADOR');
    for (const ancho of [360, 640]) {
      await abrirInicio(page, ancho);
      const horario = page.getByRole('link', { name: 'Mi horario', exact: true });
      const corto = horario.locator('span[aria-hidden="true"]');
      await expect(corto).toHaveText('Horario');
      expect((await corto.boundingBox())!.width).toBeGreaterThan(20);
      await expect(page.getByRole('link', { name: 'Mis pagos', exact: true })).toBeVisible();
      await expect(botonMenu(page)).toHaveCount(0);
    }
    await page.close();
  });

  test('ALUMNO: el menú es «Inicio» y «Mi carnet» en los tres modos', async () => {
    const page = await paginaDe('ALUMNO');
    for (const ancho of [360, 768, 1280]) {
      await abrirInicio(page, ancho);
      const enlaces = page.locator(MENU).getByRole('link');
      await expect(enlaces).toHaveCount(2);
      await expect(page.getByRole('link', { name: 'Mi carnet', exact: true })).toBeVisible();
      await expect(botonMenu(page)).toHaveCount(0);
    }
    await page.close();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// Criterio 36: movimiento reducido.
// ---------------------------------------------------------------------------------------------------------------------------------------------------

/** Las animaciones y transiciones de CSS que están corriendo ahora en la página. */
async function animacionesEnCurso(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a.playState === 'running')
      .map((a) => {
        const efecto = a.effect as KeyframeEffect | null;
        const objetivo = efecto?.target as Element | null;
        const nombre = (a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty ?? a.id;
        return `${nombre} en ${objetivo?.tagName.toLowerCase() ?? '?'}.${objetivo?.className ?? ''}`.slice(0, 120);
      }),
  );
}

test.describe('criterio 36: con movimiento reducido no hay animaciones en curso', () => {
  for (const rol of [...ROLES, 'PUBLICO'] as const) {
    for (const ancho of ANCHOS) {
      test(`${rol} a ${ancho} px: tras cargar, nada se mueve y el contenido está en su estado final`, async () => {
        const page = await paginaDe(rol);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await abrir(page, rol === 'PUBLICO' ? rutaPublica() : '/panel', ancho);
        await page.waitForTimeout(200);
        expect(await animacionesEnCurso(page)).toEqual([]);
        // Lo que entra con animación está ya a la vista, entero y en su sitio.
        const opacidades = await page.evaluate(() =>
          [...document.querySelectorAll('header, nav, main, main section')].map((e) => getComputedStyle(e).opacity),
        );
        expect(opacidades.every((o) => o === '1')).toBe(true);
        await page.close();
      });
    }
  }

  test('con el menú abierto y al pasar de página, con movimiento reducido, tampoco hay animaciones en curso', async () => {
    const page = await paginaDe('ADMIN');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await abrirInicio(page, 360);
    await botonMenu(page).click();
    await expect(botonMenu(page)).toHaveAttribute('aria-expanded', 'true');
    await page.waitForTimeout(100);
    expect(await animacionesEnCurso(page)).toEqual([]);
    await page.close();
  });

  test('control: sin esa preferencia el inicio sí tiene animaciones (la prueba anterior no es vacía)', async () => {
    const page = await paginaDe('ADMIN');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.setViewportSize({ width: 1280, height: ALTO });
    await page.goto('/panel');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const enMarcha = await page.evaluate(() => document.getAnimations().length);
    expect(enMarcha, 'animaciones que existen sin la preferencia').toBeGreaterThan(0);
    await page.close();
  });
});
