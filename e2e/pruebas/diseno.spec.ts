import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { type APIRequestContext, type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { esperaSegunRetryAfter } from '../ayudas-caja';
import { conLaAcademia } from '../utilidades/sembrar-evaluaciones';
import { type DatosDeLasFotos, sembrarMultimedia } from '../utilidades/sembrar-multimedia';
import {
  crearClaseParticularPropia,
  crearComprobantePropio,
  exigirDatosDeLaParte2,
  type Recepcion,
  sembrarRecepcion,
} from '../utilidades/sembrar-recepcion';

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

/**
 * Playwright descarta el trabajador después de cada prueba que falla y vuelve a ejecutar los `beforeAll` en uno nuevo. Sembrar de nuevo gasta los límites de la API (10
 * ingresos por minuto y 10 inscripciones y comprobantes por hora y por conexión) y retrasaría todo, así que lo sembrado y las sesiones (`storageState`) se guardan en un
 * archivo dentro del almacén temporal de esta ejecución (`AQUA_ALMACEN_E2E`, que `global-teardown.ts` borra) y los trabajadores nuevos lo reutilizan.
 */
const ARCHIVO_DE_SIEMBRA = path.join(process.env['AQUA_ALMACEN_E2E'] ?? '', '_diseno-siembra.json');

function leerSiembra<T>(clave: string): T | null {
  if (!process.env['AQUA_ALMACEN_E2E']) return null;
  try {
    const todo = JSON.parse(fs.readFileSync(ARCHIVO_DE_SIEMBRA, 'utf8')) as Record<string, T>;
    return todo[clave] ?? null;
  } catch {
    return null;
  }
}

function guardarSiembra(clave: string, valor: unknown): void {
  if (!process.env['AQUA_ALMACEN_E2E']) return;
  let todo: Record<string, unknown> = {};
  try {
    todo = JSON.parse(fs.readFileSync(ARCHIVO_DE_SIEMBRA, 'utf8')) as Record<string, unknown>;
  } catch {
    fs.mkdirSync(path.dirname(ARCHIVO_DE_SIEMBRA), { recursive: true });
  }
  todo[clave] = valor;
  fs.writeFileSync(ARCHIVO_DE_SIEMBRA, JSON.stringify(todo), 'utf8');
}

type EstadoDeSesion = Awaited<ReturnType<BrowserContext['storageState']>>;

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
  const guardada = leerSiembra<{ datos: DatosDeLasFotos; sesiones: Record<Rol, EstadoDeSesion> }>('multimedia');
  if (guardada) {
    // Un trabajador nuevo después de una prueba fallida: la misma academia y las mismas sesiones.
    datos = guardada.datos;
    for (const rol of ROLES) {
      sesiones.set(
        rol,
        await browser.newContext({ ...opcionesDeContexto(baseURL), storageState: guardada.sesiones[rol] }),
      );
    }
    publico = await browser.newContext(opcionesDeContexto(baseURL));
    return;
  }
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
  const estados = {} as Record<Rol, EstadoDeSesion>;
  for (const rol of ROLES) estados[rol] = await sesiones.get(rol)!.storageState();
  guardarSiembra('multimedia', { datos, sesiones: estados });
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

  // spec 021c, criterio 116: el menú del Alumno pasa a cuatro enlaces («Inicio», «Mi carnet», «Mi asistencia» y «Mi nivel», criterio 94);
  // se amplía lo esperado sin quitar nada.
  test('ALUMNO: el menú es «Inicio», «Mi carnet», «Mi asistencia» y «Mi nivel» en los tres modos', async () => {
    const page = await paginaDe('ALUMNO');
    for (const ancho of [360, 768, 1280]) {
      await abrirInicio(page, ancho);
      const enlaces = page.locator(MENU).getByRole('link');
      await expect(enlaces).toHaveCount(4);
      await expect(page.getByRole('link', { name: 'Mi carnet', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Mi asistencia', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Mi nivel', exact: true })).toBeVisible();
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

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// Entrega 021b-1 (spec-021b, criterios 62 y 79 a 82): inicio de recepción, caja, historial y detalle, pagos, ticket y solicitudes, con el Administrador y la
// Secretaria, y los diálogos de recepción abiertos (sin confirmar nada). Siembra su propia academia (`sembrarRecepcion`: caja abierta con ingresos por los tres
// métodos y un egreso, un cobro en efectivo con su ticket, solicitudes en sus estados y comprobantes por verificar) y, para aprobar y rechazar, crea sus propios
// comprobantes: los datos que miran las demás pruebas no cambian. Todo con `reducedMotion: 'reduce'`, salvo el control del movimiento.
//
// Cada pantalla se revisa con `expect.soft`: una sola prueba informa todas sus fallas (axe, 44 px, foco, desborde y movimiento) con su etiqueta.
// ---------------------------------------------------------------------------------------------------------------------------------------------------

type RolDeRecepcion = 'ADMIN' | 'SECRETARIA';
const ROLES_DE_RECEPCION: readonly RolDeRecepcion[] = ['ADMIN', 'SECRETARIA'];

/** Las etiquetas de `axe` del criterio 81; `label-content-name-mismatch` es experimental y se activa a mano. */
const ETIQUETAS_DE_AXE = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];
const REGLA_EXPERIMENTAL = 'label-content-name-mismatch';
const DIALOGO = '[role="dialog"]';

async function resultadoDeAxe(page: Page, zona: string) {
  return new AxeBuilder({ page })
    .include(zona)
    .withTags(ETIQUETAS_DE_AXE)
    .options({ rules: { [REGLA_EXPERIMENTAL]: { enabled: true } } })
    .analyze();
}

/** Las violaciones de `axe` en la zona, una línea por nodo (vacío si no hay). */
async function fallasDeAxe(page: Page, zona: string): Promise<string[]> {
  const resultado = await resultadoDeAxe(page, zona);
  return resultado.violations.flatMap((falla) =>
    falla.nodes.map(
      (nodo) =>
        `${falla.id}: ${nodo.html.replace(/\s+/g, ' ').slice(0, 150)} → ${nodo.failureSummary?.split('\n')[1]?.trim() ?? falla.help}`,
    ),
  );
}

/** Lo que pasa de ancho: la página o el diálogo abierto. Una línea por falla (vacío si no hay). */
async function fallasDeDesborde(page: Page): Promise<string[]> {
  return page.evaluate((dialogo) => {
    const fallas: string[] = [];
    const contenido = document.documentElement.scrollWidth;
    if (contenido > innerWidth) fallas.push(`scrollWidth ${contenido} > ancho de la ventana ${innerWidth}`);
    const abierto = document.querySelector(dialogo);
    if (abierto) {
      const caja = abierto.getBoundingClientRect();
      if (caja.left < -1 || caja.right > innerWidth + 1) {
        fallas.push(`el diálogo (${caja.left.toFixed(0)} a ${caja.right.toFixed(0)}) no cabe en ${innerWidth} px`);
      }
      if (abierto.scrollWidth > abierto.clientWidth + 1) {
        fallas.push(`el diálogo desborda por dentro: ${abierto.scrollWidth} > ${abierto.clientWidth}`);
      }
    }
    return fallas;
  }, DIALOGO);
}

/** Los controles que `Tab` visita en la zona (visibles, sin los de `tabindex="-1"`); las casillas de opción y los archivos se llegan de otra forma. */
const CONTROLES_CON_TAB =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]):not([type="radio"]):not([type="file"]), select:not([disabled]), textarea:not([disabled]), summary, [role="button"]:not([aria-disabled="true"])';

interface FocoMedido {
  dentro: boolean;
  repetido: boolean;
  /** El mismo elemento que en la pulsación anterior (las partes de una fecha y su botón del calendario, que no es parte de la página). */
  seguido: boolean;
  nombre: string;
  estilo: string;
  ancho: number;
  separacion: number;
  color: string;
  tapado: boolean;
  enVentana: boolean;
}

/**
 * Recorre con `Tab` la zona (`main` o el diálogo abierto) y comprueba, en cada control, el anillo de 3 px en aqua profundo con 2 px de separación (criterio 39), que se ve
 * dentro de la pantalla y que nada lo tapa (la barra de acciones, la barra inferior). También que `Tab` llega a todos los controles de la zona.
 */
async function fallasDelAnillo(page: Page, zona: string): Promise<string[]> {
  const total = await page.evaluate(
    ({ zonaDeLaPagina, selector }) => {
      const w = window as unknown as { __controles?: Element[]; __vistos?: Set<Element>; __ultimo?: Element };
      const raiz = document.querySelector(zonaDeLaPagina);
      w.__vistos = new Set();
      w.__ultimo = undefined;
      w.__controles = raiz
        ? [...raiz.querySelectorAll(selector)].filter(
            (control) =>
              control.checkVisibility({ checkVisibilityCSS: true }) &&
              control.getAttribute('tabindex') !== '-1' &&
              !control.matches('a[href="#contenido"]'),
          )
        : [];
      return w.__controles.length;
    },
    { zonaDeLaPagina: zona, selector: CONTROLES_CON_TAB },
  );
  if (zona === 'main') await page.locator('main').focus();
  const fallas: string[] = [];
  for (let paso = 0; paso < total + 40; paso += 1) {
    await page.keyboard.press('Tab');
    const foco = await page.evaluate((zonaDeLaPagina): FocoMedido | null => {
      const w = window as unknown as { __vistos: Set<Element>; __ultimo?: Element };
      const e = document.activeElement as HTMLElement | null;
      if (!e || e === document.body || e === document.documentElement) return null;
      const dentro = Boolean(e.closest(zonaDeLaPagina));
      // Una fecha tiene un `Tab` por cada parte (día, mes y año): el mismo elemento seguido no es una vuelta.
      const seguido = e === w.__ultimo;
      const repetido = w.__vistos.has(e) && !seguido;
      w.__vistos.add(e);
      w.__ultimo = e;
      const estilo = getComputedStyle(e);
      const caja = e.getBoundingClientRect();
      const arriba = document.elementFromPoint(caja.left + caja.width / 2, caja.top + caja.height / 2);
      return {
        dentro,
        repetido,
        seguido,
        nombre: (
          e.getAttribute('aria-label') ??
          ((e as HTMLInputElement).labels?.[0]?.textContent || e.textContent) ??
          ''
        )
          .trim()
          .replace(/\s+/g, ' ')
          .slice(0, 40),
        estilo: estilo.outlineStyle,
        ancho: parseFloat(estilo.outlineWidth),
        separacion: parseFloat(estilo.outlineOffset),
        color: estilo.outlineColor,
        tapado: !arriba || !(e === arriba || e.contains(arriba) || arriba.contains(e)),
        enVentana: caja.top >= -1 && caja.bottom <= innerHeight + 1 && caja.left >= -1 && caja.right <= innerWidth + 1,
      };
    }, zona);
    if (!foco || (!foco.dentro && zona === 'main')) break;
    if (!foco.dentro) continue;
    if (foco.repetido) break;
    // De una fecha se mide su primera parte: el botón del calendario es del navegador y su anillo no es del elemento.
    if (foco.seguido) continue;
    const donde = `«${foco.nombre}»`;
    if (foco.estilo === 'none') fallas.push(`${donde}: sin anillo de foco`);
    if (foco.ancho < 3) fallas.push(`${donde}: anillo de ${foco.ancho} px (mínimo 3)`);
    if (foco.separacion < 2) fallas.push(`${donde}: anillo separado ${foco.separacion} px (mínimo 2)`);
    if (foco.color !== 'rgb(11, 122, 126)')
      fallas.push(`${donde}: anillo ${foco.color} (aqua profundo es rgb(11, 122, 126))`);
    if (foco.tapado) fallas.push(`${donde}: con el foco queda tapado por otro elemento`);
    if (!foco.enVentana) fallas.push(`${donde}: con el foco queda fuera de la ventana`);
  }
  const sinVisitar = await page.evaluate(() => {
    const w = window as unknown as { __controles: Element[]; __vistos: Set<Element> };
    return w.__controles
      .filter((control) => !w.__vistos.has(control))
      .map((control) =>
        (
          control.getAttribute('aria-label') ??
          ((control as HTMLInputElement).labels?.[0]?.textContent || control.textContent) ??
          ''
        )
          .trim()
          .replace(/\s+/g, ' ')
          .slice(0, 40),
      );
  });
  for (const nombre of sinVisitar) fallas.push(`«${nombre}»: Tab no llegó a este control`);
  return fallas;
}

/** Espera a que el navegador haya dibujado lo que ya está en el DOM: las tipografías cargadas y dos cuadros de animación, sin un tiempo fijo. */
async function dibujoEstable(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolver) => requestAnimationFrame(() => requestAnimationFrame(() => resolver())));
  });
}

/** Los cinco comprobaciones de los criterios 79 a 82 sobre la zona ya abierta (la página o el diálogo). */
async function revisarZona(page: Page, zona: string, etiqueta: string) {
  // La zona está a la vista, sin textos de carga y con su opacidad final: lo que axe mide es el estado de reposo.
  const lugar = page.locator(zona).first();
  await expect(lugar).toBeVisible();
  await expect(lugar.getByText(/^Cargando/)).toHaveCount(0);
  await expect
    .poll(() => lugar.evaluate((e) => getComputedStyle(e).opacity), { message: `${etiqueta}: opacidad final` })
    .toBe('1');
  await dibujoEstable(page);
  expect.soft(await fallasDeAxe(page, zona), `${etiqueta}: axe`).toEqual([]);
  expect.soft(await controlesPequenos(page, [zona]), `${etiqueta}: controles de 44 px`).toEqual([]);
  expect.soft(await fallasDeDesborde(page), `${etiqueta}: desborde`).toEqual([]);
  expect.soft(await animacionesEnCurso(page), `${etiqueta}: animaciones en curso con movimiento reducido`).toEqual([]);
  expect.soft(await fallasDelAnillo(page, zona), `${etiqueta}: anillo de foco`).toEqual([]);
}

interface PantallaDeRecepcion {
  nombre: string;
  ruta: (datos: Recepcion['datos']) => string;
  roles: readonly RolDeRecepcion[];
}

const PANTALLAS_DE_RECEPCION: readonly PantallaDeRecepcion[] = [
  { nombre: 'inicio', ruta: () => '/panel', roles: ROLES_DE_RECEPCION },
  { nombre: 'caja', ruta: () => '/panel/caja', roles: ROLES_DE_RECEPCION },
  { nombre: 'historial de caja', ruta: () => '/panel/cajas', roles: ROLES_DE_RECEPCION },
  { nombre: 'detalle de caja', ruta: (d) => `/panel/cajas/${d.cajaId}`, roles: ROLES_DE_RECEPCION },
  { nombre: 'pagos por verificar', ruta: () => '/panel/pagos', roles: ROLES_DE_RECEPCION },
  { nombre: 'ticket', ruta: (d) => `/panel/pagos/${d.pagoId}/ticket`, roles: ROLES_DE_RECEPCION },
  { nombre: 'solicitudes', ruta: () => '/panel/solicitudes', roles: ROLES_DE_RECEPCION },
];

interface DialogoDeRecepcion {
  nombre: string;
  ruta: string;
  /** El botón que lo abre, por su nombre accesible (una expresión: lleva el código o el nombre de la persona). */
  boton: RegExp | string;
  roles: readonly RolDeRecepcion[];
  /** Algo que el diálogo trae después de abrirse y que hay que esperar (la imagen del comprobante). */
  esperar?: (dialogo: Locator) => Promise<void>;
}

const DIALOGOS_DE_RECEPCION: readonly DialogoDeRecepcion[] = [
  { nombre: 'registrar egreso', ruta: '/panel/caja', boton: 'Registrar egreso', roles: ROLES_DE_RECEPCION },
  { nombre: 'cerrar caja', ruta: '/panel/caja', boton: 'Cerrar caja', roles: ROLES_DE_RECEPCION },
  { nombre: 'cobrar en efectivo', ruta: '/panel/solicitudes', boton: /^Cobrar en efectivo/, roles: ROLES_DE_RECEPCION },
  { nombre: 'ajustar monto', ruta: '/panel/solicitudes', boton: /^Ajustar el monto/, roles: ['ADMIN'] },
  {
    nombre: 'agregar la foto',
    ruta: '/panel/solicitudes',
    boton: /^Agregar la foto de la solicitud/,
    roles: ROLES_DE_RECEPCION,
  },
  { nombre: 'aprobar', ruta: '/panel/pagos', boton: /^Aprobar el pago de/, roles: ROLES_DE_RECEPCION },
  { nombre: 'rechazar', ruta: '/panel/pagos', boton: /^Rechazar el pago de/, roles: ROLES_DE_RECEPCION },
  {
    nombre: 'visor del comprobante',
    ruta: '/panel/pagos',
    boton: /^Ver el comprobante de/,
    roles: ROLES_DE_RECEPCION,
    esperar: async (dialogo) => {
      await expect(dialogo.getByRole('img')).toBeVisible({ timeout: 15_000 });
    },
  },
];

/** Abre el diálogo por el nombre accesible de su botón y espera a que termine de cargar lo suyo (la caja, el monto, la imagen). */
async function abrirDialogoDeRecepcion(page: Page, definicion: DialogoDeRecepcion): Promise<Locator> {
  await page
    .getByRole('button', { name: definicion.boton, exact: typeof definicion.boton === 'string' })
    .first()
    .click({ timeout: 10_000 });
  const dialogo = page.getByRole('dialog').first();
  await dialogo.waitFor({ state: 'visible', timeout: 10_000 });
  await page.waitForFunction(
    (selector) => {
      const abierto = document.querySelector(selector);
      return abierto !== null && !/Cargando|Revisando|Calculando|Consultando/.test(abierto.textContent ?? '');
    },
    DIALOGO,
    { timeout: 15_000 },
  );
  await definicion.esperar?.(dialogo);
  await page.evaluate(() => document.fonts.ready);
  return dialogo;
}

test.describe('021b-1: inicio, caja, pagos, ticket y solicitudes (criterios 62 y 79 a 82)', () => {
  let recepcion: Recepcion;
  let publicoApi: APIRequestContext;
  let adminApi: APIRequestContext;
  const contextosDeRecepcion = new Map<string, BrowserContext>();

  test.beforeAll(async ({ browser, baseURL, playwright }, testInfo) => {
    testInfo.setTimeout(300_000);
    publicoApi = await playwright.request.newContext({ baseURL });
    const guardada = leerSiembra<{ recepcion: Recepcion; sesiones: Record<string, EstadoDeSesion> }>('recepcion');
    if (guardada) {
      // Un trabajador nuevo después de una prueba fallida: la misma academia y las mismas sesiones, sin sembrar de nuevo.
      recepcion = guardada.recepcion;
      for (const [dni, estado] of Object.entries(guardada.sesiones)) {
        contextosDeRecepcion.set(
          dni,
          await browser.newContext({ ...opcionesDeContexto(baseURL), storageState: estado }),
        );
      }
      adminApi = contextosDeRecepcion.get(recepcion.datos.cuentas.ADMIN.dni)!.request;
      return;
    }
    /** Un contexto de navegador por cuenta: entra una sola vez por la API (el ingreso tiene límite por minuto) y guarda la cookie de sesión. */
    const entrar = async (nombreCorto: string, dni: string): Promise<APIRequestContext> => {
      const existente = contextosDeRecepcion.get(dni);
      if (existente) return existente.request;
      const contexto = await browser.newContext(opcionesDeContexto(baseURL));
      for (let intento = 0; intento < 2; intento += 1) {
        const respuesta = await contexto.request.post(`/api/a/${nombreCorto}/sesion`, {
          data: { usuario: dni, clave: dni },
        });
        if (respuesta.status() === 429) {
          await new Promise((resolver) =>
            setTimeout(resolver, esperaSegunRetryAfter(respuesta.headers()['retry-after'])),
          );
          continue;
        }
        expect(respuesta.ok(), `ingreso de ${dni}: ${respuesta.status()}`).toBe(true);
        break;
      }
      contextosDeRecepcion.set(dni, contexto);
      return contexto.request;
    };
    recepcion = await sembrarRecepcion(publicoApi, entrar);
    adminApi = await entrar(recepcion.datos.nombreCorto, recepcion.datos.cuentas.ADMIN.dni);
    await entrar(recepcion.datos.nombreCorto, recepcion.datos.cuentas.SECRETARIA.dni);
    const estados: Record<string, EstadoDeSesion> = {};
    for (const rol of ROLES_DE_RECEPCION) {
      const dni = recepcion.datos.cuentas[rol].dni;
      estados[dni] = await contextosDeRecepcion.get(dni)!.storageState();
    }
    guardarSiembra('recepcion', { recepcion, sesiones: estados });
  });

  test.afterAll(async () => {
    for (const contexto of contextosDeRecepcion.values()) await contexto.close().catch(() => undefined);
    await publicoApi?.dispose().catch(() => undefined);
  });

  async function paginaDeRecepcion(rol: RolDeRecepcion): Promise<Page> {
    const contexto = contextosDeRecepcion.get(recepcion.datos.cuentas[rol].dni);
    if (!contexto) throw new Error(`no hay sesión de ${rol}`);
    const page = await contexto.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    return page;
  }

  async function abrirPantalla(page: Page, ruta: string, ancho: number) {
    await abrir(page, ruta, ancho);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator(MENU)).toBeVisible();
  }

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterios 79 a 82 en cada pantalla de la entrega.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  test.describe('pantallas: axe, 44 px, foco de 3 px, sin desborde y sin animaciones con movimiento reducido', () => {
    for (const pantalla of PANTALLAS_DE_RECEPCION) {
      for (const rol of pantalla.roles) {
        for (const ancho of ANCHOS) {
          test(`${rol} a ${ancho} px: ${pantalla.nombre}`, async () => {
            const page = await paginaDeRecepcion(rol);
            await abrirPantalla(page, pantalla.ruta(recepcion.datos), ancho);
            await revisarZona(page, 'main', `${rol} · ${pantalla.nombre} · ${ancho} px`);
            await page.close();
          });
        }
      }
    }
  });

  test.describe('solicitudes con el filtro «Confirmadas» (con el enlace «Imprimir ticket» de cada solicitud cobrada)', () => {
    for (const ancho of ANCHOS) {
      test(`ADMIN a ${ancho} px: solicitudes confirmadas`, async () => {
        const page = await paginaDeRecepcion('ADMIN');
        await abrirPantalla(page, '/panel/solicitudes', ancho);
        await page.getByRole('button', { name: 'Confirmadas', exact: true }).click();
        await expect(page.getByRole('link', { name: /^Imprimir el ticket de la solicitud/ }).first()).toBeVisible();
        await revisarZona(page, 'main', `ADMIN · solicitudes confirmadas · ${ancho} px`);
        await page.close();
      });
    }
  });

  test.describe('diálogos de recepción abiertos (sin confirmar): los mismos criterios dentro del diálogo', () => {
    for (const dialogo of DIALOGOS_DE_RECEPCION) {
      for (const rol of dialogo.roles) {
        for (const ancho of ANCHOS) {
          test(`${rol} a ${ancho} px: ${dialogo.nombre}`, async () => {
            const page = await paginaDeRecepcion(rol);
            await abrirPantalla(page, dialogo.ruta, ancho);
            await abrirDialogoDeRecepcion(page, dialogo);
            await revisarZona(page, DIALOGO, `${rol} · ${dialogo.nombre} · ${ancho} px`);
            await page.close();
          });
        }
      }
    }

    test('el visor del comprobante muestra la imagen entera dentro de la ventana en los tres anchos', async () => {
      const visor = DIALOGOS_DE_RECEPCION.find((d) => d.nombre === 'visor del comprobante')!;
      const page = await paginaDeRecepcion('SECRETARIA');
      for (const ancho of ANCHOS) {
        await abrirPantalla(page, visor.ruta, ancho);
        const dialogo = await abrirDialogoDeRecepcion(page, visor);
        const imagen = dialogo.getByRole('img');
        const caja = await imagen.boundingBox();
        expect(caja, `imagen a ${ancho} px`).not.toBeNull();
        expect.soft(caja!.x, `imagen a ${ancho} px: izquierda`).toBeGreaterThanOrEqual(-1);
        expect.soft(caja!.x + caja!.width, `imagen a ${ancho} px: derecha`).toBeLessThanOrEqual(ancho + 1);
        expect.soft(caja!.y, `imagen a ${ancho} px: arriba`).toBeGreaterThanOrEqual(-1);
        expect.soft(caja!.y + caja!.height, `imagen a ${ancho} px: abajo`).toBeLessThanOrEqual(ALTO + 1);
        // La imagen no se deforma: conserva su proporción de 360 × 640.
        expect.soft(caja!.width / caja!.height, `imagen a ${ancho} px: proporción`).toBeCloseTo(360 / 640, 1);
      }
      await page.close();
    });
  });

  test('«label-content-name-mismatch» está activada y se aplica en pagos y solicitudes (la comprobación de axe no es vacía)', async () => {
    const page = await paginaDeRecepcion('ADMIN');
    for (const ruta of ['/panel/pagos', '/panel/solicitudes']) {
      await abrirPantalla(page, ruta, 1280);
      const resultado = await resultadoDeAxe(page, 'main');
      const aplicada = [...resultado.passes, ...resultado.violations, ...resultado.incomplete].some(
        (regla) => regla.id === REGLA_EXPERIMENTAL,
      );
      expect(aplicada, `${REGLA_EXPERIMENTAL} se aplicó en ${ruta}`).toBe(true);
    }
    await page.close();
  });

  test('control: axe, los 44 px y el recorrido del foco detectan una falla puesta a propósito (las comprobaciones no son vacías)', async () => {
    const page = await paginaDeRecepcion('ADMIN');
    await abrirPantalla(page, '/panel/pagos', 1280);
    await page.evaluate(() => {
      document.head.insertAdjacentHTML(
        'beforeend',
        '<style>main button.falla-a-proposito:focus-visible { outline: none !important; }</style>',
      );
      document
        .querySelector('main')!
        .insertAdjacentHTML(
          'beforeend',
          '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="10" height="10"><button type="button" class="falla-a-proposito" style="width:20px;height:20px"></button>',
        );
    });
    expect(await fallasDeAxe(page, 'main'), 'axe ve el botón y la imagen sin nombre').not.toEqual([]);
    expect(await controlesPequenos(page, ['main']), 'el botón de 20 px').not.toEqual([]);
    const anillo = await fallasDelAnillo(page, 'main');
    expect(
      anillo.some((falla) => falla.includes('sin anillo de foco')),
      `el botón sin anillo: ${anillo.join(' | ')}`,
    ).toBe(true);
    await page.close();
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterio 82: el total del inicio muestra su valor final desde el primer dibujo con movimiento reducido (y cuenta sin esa preferencia).
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  /** Anota cada texto que toma el total de «Ingresos» del inicio, desde el primer dibujo. */
  const OBSERVAR_EL_TOTAL = () => {
    const w = window as unknown as { __totales: string[] };
    w.__totales = [];
    const anotar = () => {
      for (const p of document.querySelectorAll('p')) {
        if (p.previousElementSibling?.textContent?.trim() !== 'Ingresos') continue;
        const texto = (p.textContent ?? '').trim();
        if (texto && !w.__totales.includes(texto)) w.__totales.push(texto);
      }
    };
    new MutationObserver(anotar).observe(document, { subtree: true, childList: true, characterData: true });
  };

  test('ADMIN a 1280 px: con movimiento reducido el total de ingresos del inicio tiene un solo valor, el final, desde el primer dibujo', async () => {
    const page = await paginaDeRecepcion('ADMIN');
    await page.addInitScript(OBSERVAR_EL_TOTAL);
    await abrirPantalla(page, '/panel', 1280);
    // Los tres bloques ya cargaron y el total está dibujado; se dejan pasar cuadros para que un conteo, si lo hubiera, ya hubiera dejado un segundo valor.
    await expect(
      page
        .getByRole('region', { name: 'Caja de hoy' })
        .getByText(/^S\/ [0-9,]+\.[0-9]{2}$/)
        .first(),
    ).toBeVisible();
    await expect(page.getByText(/^Cargando/)).toHaveCount(0);
    await dibujoEstable(page);
    await dibujoEstable(page);
    const totales = await page.evaluate(() => (window as unknown as { __totales: string[] }).__totales);
    expect(totales).toHaveLength(1);
    expect(totales[0]).toMatch(/^S\/ [0-9,]+\.[0-9]{2}$/);
    expect(totales[0]).not.toBe('S/ 0.00');
    await page.close();
  });

  test('control: sin movimiento reducido el total del inicio cuenta (la prueba anterior no es vacía)', async () => {
    const page = await paginaDeRecepcion('ADMIN');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.addInitScript(OBSERVAR_EL_TOTAL);
    await page.setViewportSize({ width: 1280, height: ALTO });
    await page.goto('/panel');
    await expect(page.getByRole('region', { name: 'Caja de hoy' })).toBeVisible();
    // El conteo anima el total: se espera a que se anote más de un valor y, si no llega, el mensaje dice cuáles hubo.
    const leerTotales = () => page.evaluate(() => (window as unknown as { __totales: string[] }).__totales);
    await expect
      .poll(async () => (await leerTotales()).length, {
        message: 'el total del inicio pasa por más de un valor',
        timeout: 5_000,
      })
      .toBeGreaterThan(1);
    const totales = await leerTotales();
    expect(totales.length, `valores del total: ${totales.join(' | ')}`).toBeGreaterThan(1);
    await page.close();
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterio 62: la barra de acciones de la caja.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  /** Dónde está la barra de acciones de la caja (el contenedor `sticky` o estático de «Registrar egreso») y el resumen, en coordenadas de la ventana. */
  async function medirBarraDeLaCaja(page: Page) {
    return page.evaluate((menu) => {
      const boton = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Registrar egreso');
      if (!boton) return null;
      // La barra de acciones es el contenedor directo de los botones.
      const barra = boton.parentElement;
      const resumen = document.querySelector(
        '[role="region"][aria-label="Resumen de la caja"], section[aria-label="Resumen de la caja"]',
      );
      const nav = document.querySelector(menu);
      const rect = (e: Element | null) => {
        if (!e) return null;
        const c = e.getBoundingClientRect();
        return { arriba: c.top, abajo: c.bottom, izquierda: c.left, derecha: c.right };
      };
      return {
        posicion: barra ? getComputedStyle(barra).position : null,
        barra: rect(barra),
        resumen: rect(resumen),
        nav: rect(nav),
        antesEnElDom: Boolean(
          barra && resumen && barra.compareDocumentPosition(resumen) & Node.DOCUMENT_POSITION_FOLLOWING,
        ),
        ventana: { ancho: innerWidth, alto: innerHeight },
        paginaLarga: document.documentElement.scrollHeight > innerHeight + 40,
      };
    }, MENU);
  }

  for (const rol of ROLES_DE_RECEPCION) {
    test(`${rol} a 360 px: la barra de acciones de la caja queda abajo, sobre la barra inferior, al desplazarse y sin tapar el foco`, async () => {
      const page = await paginaDeRecepcion(rol);
      await abrirPantalla(page, '/panel/caja', 360);
      const alInicio = await medirBarraDeLaCaja(page);
      expect(alInicio, 'se encontró la barra de acciones («Registrar egreso»)').not.toBeNull();
      expect(alInicio!.paginaLarga, 'la caja de la prueba es más alta que la pantalla').toBe(true);
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await expect
        .poll(
          () => page.evaluate(() => Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight - 1),
          {
            message: `${rol}: la página llegó al final`,
          },
        )
        .toBe(true);
      await dibujoEstable(page);
      const alFinal = await medirBarraDeLaCaja(page);
      for (const [cuando, medida] of [
        ['al abrir la página', alInicio!],
        ['al final de la página', alFinal!],
      ] as const) {
        const donde = `${rol}, ${cuando}`;
        expect.soft(medida.posicion, `${donde}: posición`).toBe('sticky');
        expect.soft(medida.barra!.arriba, `${donde}: dentro de la ventana, arriba`).toBeGreaterThanOrEqual(0);
        expect
          .soft(medida.barra!.derecha, `${donde}: dentro de la ventana, derecha`)
          .toBeLessThanOrEqual(medida.ventana.ancho + 1);
        // Encima de la barra inferior, con poca separación (0,5 rem).
        const separacion = medida.nav!.arriba - medida.barra!.abajo;
        expect.soft(separacion, `${donde}: separación con la barra inferior`).toBeGreaterThanOrEqual(-1);
        expect.soft(separacion, `${donde}: separación con la barra inferior`).toBeLessThanOrEqual(24);
        // Los botones están antes del resumen en el DOM y, en el celular, después en la pantalla.
        expect.soft(medida.antesEnElDom, `${donde}: los botones van antes del resumen en el DOM`).toBe(true);
      }
      expect
        .soft(alFinal!.barra!.arriba, 'al final de la página la barra queda después del resumen')
        .toBeGreaterThanOrEqual(alFinal!.resumen!.abajo - 1);
      // Con Tab ningún control queda tapado por la barra de acciones ni por la barra inferior.
      const tapados = (await fallasDelAnillo(page, 'main')).filter((falla) => /tapado|fuera de la ventana/.test(falla));
      expect(tapados, `${rol}: controles con el foco tapado`).toEqual([]);
      await page.close();
    });
  }

  for (const ancho of [768, 1280] as const) {
    test(`ADMIN a ${ancho} px: la barra de acciones de la caja vuelve a su lugar, arriba y antes del resumen`, async () => {
      const page = await paginaDeRecepcion('ADMIN');
      await abrirPantalla(page, '/panel/caja', ancho);
      const medida = await medirBarraDeLaCaja(page);
      expect(medida).not.toBeNull();
      expect(medida!.posicion).toBe('static');
      expect(medida!.antesEnElDom).toBe(true);
      expect(medida!.barra!.arriba, 'arriba del resumen').toBeLessThan(medida!.resumen!.arriba);
      await page.close();
    });
  }

  test('ADMIN a 360 px: el diálogo de egreso queda por encima de la barra de acciones', async () => {
    const page = await paginaDeRecepcion('ADMIN');
    await abrirPantalla(page, '/panel/caja', 360);
    const antes = await medirBarraDeLaCaja(page);
    await abrirDialogoDeRecepcion(
      page,
      DIALOGOS_DE_RECEPCION.find((d) => d.nombre === 'registrar egreso')!,
    );
    const tapada = await page.evaluate((caja) => {
      const centroX = (caja.izquierda + caja.derecha) / 2;
      const centroY = (caja.arriba + caja.abajo) / 2;
      const arriba = document.elementFromPoint(centroX, centroY);
      return {
        enElDialogo: Boolean(arriba?.closest('[role="dialog"]')),
        etiqueta: arriba?.tagName.toLowerCase() ?? null,
      };
    }, antes!.barra!);
    expect(tapada.enElDialogo, `lo que está sobre la barra de acciones: ${tapada.etiqueta}`).toBe(true);
    await page.close();
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterios 67, 68 y 82: aprobar y rechazar un comprobante creado por la propia prueba, con movimiento reducido.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  test('SECRETARIA a 360 px: al aprobar un comprobante propio, el resultado cumple axe, 44 px, foco y desborde y no hay animaciones en curso', async () => {
    const propio = await crearComprobantePropio(publicoApi, adminApi, recepcion.datos.nombreCorto, 20);
    const page = await paginaDeRecepcion('SECRETARIA');
    await abrirPantalla(page, '/panel/pagos', 360);
    const tarjeta = page.getByRole('article', { name: `Pago de la solicitud ${propio.codigo}` });
    await tarjeta.getByRole('button', { name: `Aprobar el pago de la solicitud ${propio.codigo}` }).click();
    const confirmacion = page.getByRole('dialog', { name: `Aprobar el pago: ${propio.codigo}` });
    const aprobar = confirmacion.getByRole('button', { name: `Aprobar S/ ${propio.monto}` });
    await expect(aprobar).toBeEnabled({ timeout: 15_000 });
    await aprobar.click();

    const resultado = page.getByRole('dialog', { name: `Pago aprobado: ${propio.codigo}` });
    await expect(resultado.getByRole('status')).toContainText('Se aprobó el pago', { timeout: 15_000 });
    // El check de éxito está en pantalla y, con movimiento reducido, no se mueve.
    await expect(resultado.locator('span[aria-hidden="true"]').first()).toBeVisible();
    await revisarZona(page, DIALOGO, `SECRETARIA · pago aprobado · 360 px`);
    // Al cerrar, la bandeja ya no lleva ese comprobante y sigue sin animaciones.
    await resultado.getByRole('button', { name: 'Cerrar' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(tarjeta).toHaveCount(0, { timeout: 15_000 });
    await dibujoEstable(page);
    expect.soft(await animacionesEnCurso(page), 'bandeja tras aprobar: animaciones en curso').toEqual([]);
    expect.soft(await fallasDeAxe(page, 'main'), 'bandeja tras aprobar: axe').toEqual([]);
    await page.close();
  });

  test('ADMIN a 1280 px: al rechazar un comprobante propio, el mensaje de lo hecho cumple axe y no hay animaciones en curso', async () => {
    const propio = await crearComprobantePropio(publicoApi, adminApi, recepcion.datos.nombreCorto, 21);
    const page = await paginaDeRecepcion('ADMIN');
    await abrirPantalla(page, '/panel/pagos', 1280);
    const tarjeta = page.getByRole('article', { name: `Pago de la solicitud ${propio.codigo}` });
    await tarjeta.getByRole('button', { name: `Rechazar el pago de la solicitud ${propio.codigo}` }).click();
    const dialogo = page.getByRole('dialog', { name: `Rechazar el pago: ${propio.codigo}` });
    await dialogo.getByLabel('Motivo del rechazo').fill('El número de operación no coincide');
    await dialogo.getByRole('button', { name: 'Rechazar el pago' }).click();

    await expect(page.getByRole('status').filter({ hasText: 'rechazado' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await dibujoEstable(page);
    expect.soft(await animacionesEnCurso(page), 'bandeja tras rechazar: animaciones en curso').toEqual([]);
    expect.soft(await fallasDeAxe(page, 'main'), 'bandeja tras rechazar: axe').toEqual([]);
    expect.soft(await controlesPequenos(page, ['main']), 'bandeja tras rechazar: controles de 44 px').toEqual([]);
    expect.soft(await fallasDeDesborde(page), 'bandeja tras rechazar: desborde').toEqual([]);
    await page.close();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// Entrega 021b-2 (spec-021b, criterios 73 a 75 y 79 a 82): buscador de alumnos con resultados, ficha del alumno, mensualidades y clases particulares, con el Administrador
// (y la Secretaria en las pantallas), y los diálogos de la ficha y de las clases particulares abiertos (sin confirmar nada). Usa la misma academia de la 021b-1 (la guarda
// `leerSiembra('recepcion')`; si esta parte corre sola, la siembra ella): el sembrado de las capturas ya trae la ficha con fotos, uso de imagen, recuperables y mensualidad,
// un alumno que se puede renovar y las clases particulares en sus estados. Lo que se cobra o se renueva en la prueba es propio de ella (una clase particular nueva y el
// alumno que se puede renovar, al final), para no cambiar lo que miran las demás.
// ---------------------------------------------------------------------------------------------------------------------------------------------------

interface PantallaDeAlumnos {
  nombre: string;
  ruta: (datos: Recepcion['datos']) => string;
  roles: readonly RolDeRecepcion[];
  /** Llegar al estado que se revisa (los resultados de una búsqueda, una pestaña) antes de medir. */
  preparar?: (page: Page, datos: Recepcion['datos']) => Promise<void>;
}

/** Escribe un texto en el buscador de personas o de alumnos y busca; espera la lista de resultados por su nombre. */
async function buscarYEsperar(page: Page, etiqueta: string, texto: string, lista: string) {
  await page.getByLabel(etiqueta, { exact: false }).first().fill(texto);
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(page.getByRole('list', { name: lista })).toBeVisible({ timeout: 10_000 });
}

async function irAPestana(page: Page, nombre: string) {
  await page.getByRole('tab', { name: nombre, exact: true }).click();
  await expect(page.getByRole('tab', { name: nombre, exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
}

const PANTALLAS_DE_ALUMNOS: readonly PantallaDeAlumnos[] = [
  { nombre: 'alumnos: buscador', ruta: () => '/panel/alumnos', roles: ROLES_DE_RECEPCION },
  {
    nombre: 'alumnos: resultados de la búsqueda',
    ruta: () => '/panel/alumnos',
    roles: ROLES_DE_RECEPCION,
    preparar: (page, datos) =>
      buscarYEsperar(page, 'Buscar por DNI o nombre', datos.cuentas.ALUMNO.dni, 'Alumnos encontrados'),
  },
  { nombre: 'ficha de la alumna', ruta: (d) => `/panel/alumnos/${d.alumnoId}`, roles: ROLES_DE_RECEPCION },
  {
    nombre: 'ficha del segundo alumno (sin recuperables)',
    ruta: (d) => `/panel/alumnos/${d.segundoAlumnoId}`,
    roles: ['ADMIN'],
  },
  {
    nombre: 'ficha del alumno que se puede renovar',
    ruta: (d) => `/panel/alumnos/${d.alumnoARenovarId}`,
    roles: ['ADMIN'],
  },
  { nombre: 'mensualidades', ruta: () => '/panel/mensualidades', roles: ROLES_DE_RECEPCION },
  { nombre: 'clases particulares: todas', ruta: () => '/panel/clases-particulares', roles: ROLES_DE_RECEPCION },
  {
    nombre: 'clases particulares: nueva clase con la persona encontrada',
    ruta: () => '/panel/clases-particulares',
    roles: ['ADMIN'],
    preparar: async (page, datos) => {
      await irAPestana(page, 'Nueva clase');
      await buscarYEsperar(page, 'Buscar a la persona', datos.cuentas.ALUMNO.dni, 'Personas encontradas');
    },
  },
  {
    nombre: 'clases particulares: por cobrar',
    ruta: () => '/panel/clases-particulares',
    roles: ROLES_DE_RECEPCION,
    preparar: (page) => irAPestana(page, 'Por cobrar'),
  },
  {
    nombre: 'clases particulares: por registrar',
    ruta: () => '/panel/clases-particulares',
    roles: ROLES_DE_RECEPCION,
    preparar: (page) => irAPestana(page, 'Por registrar'),
  },
];

interface DialogoDeAlumnos {
  nombre: string;
  ruta: (datos: Recepcion['datos']) => string;
  boton: RegExp;
  /** La pestaña de «Clases particulares» donde está el botón. */
  pestana?: string;
}

const DIALOGOS_DE_ALUMNOS: readonly DialogoDeAlumnos[] = [
  ...(
    [
      ['cambiar horario', /^Cambiar horario de/],
      ['regenerar QR', /^Regenerar QR$/],
      ['foto del alumno', /^(Cambiar|Agregar) foto$/],
      ['asistencia posterior', /^Registrar asistencia posterior$/],
      ['uso de imagen', /^Registrar (autorización|revocación)$/],
      ['borrar una foto', /^Borrar la foto/],
      ['agendar una recuperación', /^Agendar una recuperación/],
      ['anular las clases recuperables', /^Anular las clases recuperables/],
    ] as const
  ).map(([nombre, boton]): DialogoDeAlumnos => ({
    nombre: `ficha: ${nombre}`,
    ruta: (d) => `/panel/alumnos/${d.alumnoId}`,
    boton,
  })),
  { nombre: 'ficha: habilitar recuperables', ruta: (d) => `/panel/alumnos/${d.segundoAlumnoId}`, boton: /^Habilitar$/ },
  { nombre: 'ficha: renovar', ruta: (d) => `/panel/alumnos/${d.alumnoARenovarId}`, boton: /^Renovar$/ },
  {
    nombre: 'clases particulares: cobrar',
    ruta: () => '/panel/clases-particulares',
    boton: /^Cobrar la clase/,
    pestana: 'Por cobrar',
  },
  {
    nombre: 'clases particulares: registrar la asistencia',
    ruta: () => '/panel/clases-particulares',
    boton: /^Registrar la asistencia de la clase/,
    pestana: 'Por registrar',
  },
  { nombre: 'clases particulares: editar', ruta: () => '/panel/clases-particulares', boton: /^Editar la clase/ },
  {
    nombre: 'clases particulares: reprogramar',
    ruta: () => '/panel/clases-particulares',
    boton: /^Reprogramar la clase/,
  },
  { nombre: 'clases particulares: cancelar', ruta: () => '/panel/clases-particulares', boton: /^Cancelar la clase/ },
];

test.describe('021b-2: alumnos, mensualidades y clases particulares (criterios 73 a 75 y 79 a 82)', () => {
  let recepcion: Recepcion;
  let publicoApi: APIRequestContext;
  let adminApi: APIRequestContext;
  const contextos = new Map<string, BrowserContext>();

  test.beforeAll(async ({ browser, baseURL, playwright }, testInfo) => {
    testInfo.setTimeout(300_000);
    publicoApi = await playwright.request.newContext({ baseURL });
    const guardada = leerSiembra<{ recepcion: Recepcion; sesiones: Record<string, EstadoDeSesion> }>('recepcion');
    if (guardada) {
      // La misma academia y las mismas sesiones que la 021b-1 (o de un trabajador anterior): sin sembrar de nuevo.
      recepcion = guardada.recepcion;
      for (const [dni, estado] of Object.entries(guardada.sesiones)) {
        contextos.set(dni, await browser.newContext({ ...opcionesDeContexto(baseURL), storageState: estado }));
      }
      adminApi = contextos.get(recepcion.datos.cuentas.ADMIN.dni)!.request;
      exigirDatosDeLaParte2(recepcion);
      return;
    }
    const entrar = async (nombreCorto: string, dni: string): Promise<APIRequestContext> => {
      const existente = contextos.get(dni);
      if (existente) return existente.request;
      const contexto = await browser.newContext(opcionesDeContexto(baseURL));
      for (let intento = 0; intento < 2; intento += 1) {
        const respuesta = await contexto.request.post(`/api/a/${nombreCorto}/sesion`, {
          data: { usuario: dni, clave: dni },
        });
        if (respuesta.status() === 429) {
          await new Promise((resolver) =>
            setTimeout(resolver, esperaSegunRetryAfter(respuesta.headers()['retry-after'])),
          );
          continue;
        }
        expect(respuesta.ok(), `ingreso de ${dni}: ${respuesta.status()}`).toBe(true);
        break;
      }
      contextos.set(dni, contexto);
      return contexto.request;
    };
    recepcion = await sembrarRecepcion(publicoApi, entrar);
    exigirDatosDeLaParte2(recepcion);
    adminApi = await entrar(recepcion.datos.nombreCorto, recepcion.datos.cuentas.ADMIN.dni);
    await entrar(recepcion.datos.nombreCorto, recepcion.datos.cuentas.SECRETARIA.dni);
    const estados: Record<string, EstadoDeSesion> = {};
    for (const rol of ROLES_DE_RECEPCION) {
      const dni = recepcion.datos.cuentas[rol].dni;
      estados[dni] = await contextos.get(dni)!.storageState();
    }
    guardarSiembra('recepcion', { recepcion, sesiones: estados });
  });

  test.afterAll(async () => {
    for (const contexto of contextos.values()) await contexto.close().catch(() => undefined);
    await publicoApi?.dispose().catch(() => undefined);
  });

  async function paginaDeAlumnos(rol: RolDeRecepcion): Promise<Page> {
    const contexto = contextos.get(recepcion.datos.cuentas[rol].dni);
    if (!contexto) throw new Error(`no hay sesión de ${rol}`);
    const page = await contexto.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    return page;
  }

  async function abrirPantalla(page: Page, ruta: string, ancho: number) {
    await abrir(page, ruta, ancho);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator(MENU)).toBeVisible();
  }

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterios 79 a 82 en cada pantalla de la entrega.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  test.describe('pantallas: axe, 44 px, foco de 3 px, sin desborde y sin animaciones con movimiento reducido', () => {
    for (const pantalla of PANTALLAS_DE_ALUMNOS) {
      for (const rol of pantalla.roles) {
        for (const ancho of ANCHOS) {
          test(`${rol} a ${ancho} px: ${pantalla.nombre}`, async () => {
            const page = await paginaDeAlumnos(rol);
            await abrirPantalla(page, pantalla.ruta(recepcion.datos), ancho);
            await pantalla.preparar?.(page, recepcion.datos);
            await revisarZona(page, 'main', `${rol} · ${pantalla.nombre} · ${ancho} px`);
            await page.close();
          });
        }
      }
    }
  });

  test.describe('diálogos de la ficha y de las clases particulares abiertos (sin confirmar): los mismos criterios dentro del diálogo', () => {
    for (const dialogo of DIALOGOS_DE_ALUMNOS) {
      for (const ancho of ANCHOS) {
        test(`ADMIN a ${ancho} px: ${dialogo.nombre}`, async () => {
          const page = await paginaDeAlumnos('ADMIN');
          await abrirPantalla(page, dialogo.ruta(recepcion.datos), ancho);
          if (dialogo.pestana) {
            await irAPestana(page, dialogo.pestana);
            await expect(page.getByRole('button', { name: dialogo.boton }).first()).toBeVisible();
          }
          await abrirDialogoDeRecepcion(page, {
            nombre: dialogo.nombre,
            ruta: dialogo.ruta(recepcion.datos),
            boton: dialogo.boton,
            roles: ['ADMIN'],
          });
          await revisarZona(page, DIALOGO, `ADMIN · ${dialogo.nombre} · ${ancho} px`);
          await page.close();
        });
      }
    }
  });

  test('la ficha y las listas de la entrega traen su contenido (las comprobaciones anteriores no son sobre pantallas vacías)', async () => {
    const page = await paginaDeAlumnos('ADMIN');
    await abrirPantalla(page, `/panel/alumnos/${recepcion.datos.alumnoId}`, 1280);
    for (const region of ['Mensualidad', 'Asistencia']) {
      await expect(page.getByRole('region', { name: region })).toBeVisible();
    }
    await expect(page.getByRole('button', { name: /^Borrar la foto/ }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^Agendar una recuperación/ }).first()).toBeVisible();
    await abrirPantalla(page, '/panel/mensualidades', 1280);
    await expect(page.getByRole('list', { name: 'Alumnos' }).getByRole('listitem').first()).toBeVisible();
    await abrirPantalla(page, '/panel/clases-particulares', 1280);
    await expect(page.getByRole('list', { name: 'Clases particulares' }).getByRole('listitem').first()).toBeVisible();
    await page.close();
  });

  test('«label-content-name-mismatch» está activada y se aplica en la ficha y en clases particulares (la comprobación de axe no es vacía)', async () => {
    const page = await paginaDeAlumnos('ADMIN');
    for (const ruta of [`/panel/alumnos/${recepcion.datos.alumnoId}`, '/panel/clases-particulares']) {
      await abrirPantalla(page, ruta, 1280);
      const resultado = await resultadoDeAxe(page, 'main');
      const aplicada = [...resultado.passes, ...resultado.violations, ...resultado.incomplete].some(
        (regla) => regla.id === REGLA_EXPERIMENTAL,
      );
      expect(aplicada, `${REGLA_EXPERIMENTAL} se aplicó en ${ruta}`).toBe(true);
    }
    await page.close();
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterios 74, 75 y 82: el resultado de cobrar en efectivo, con movimiento reducido. Lo cobrado es propio de cada prueba.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  test('SECRETARIA a 360 px: al cobrar una clase particular propia en efectivo, el resultado cumple axe, 44 px, foco y desborde y no hay animaciones en curso', async () => {
    const propia = await crearClaseParticularPropia(adminApi, recepcion, 3, '15:00');
    const page = await paginaDeAlumnos('SECRETARIA');
    await abrirPantalla(page, '/panel/clases-particulares', 360);
    await irAPestana(page, 'Por cobrar');
    // La clase propia es la única de las 15:00.
    await page.getByRole('button', { name: /^Cobrar la clase .* a las 15:00$/ }).click();
    const dialogo = page.getByRole('dialog', { name: 'Cobrar la clase particular' });
    const confirmar = dialogo.getByRole('button', { name: `Cobrar S/ ${propia.precio}` });
    await expect(confirmar).toBeEnabled({ timeout: 15_000 });
    await confirmar.click();

    const resultado = page.getByRole('dialog', { name: 'Cobro registrado' });
    await expect(resultado.getByRole('status')).toContainText('en efectivo', { timeout: 15_000 });
    await expect(resultado.getByRole('status')).toHaveCount(1);
    // El check de éxito está en pantalla y, con movimiento reducido, no se mueve.
    await expect(resultado.locator('span[aria-hidden="true"].animate-pop')).toBeVisible();
    await revisarZona(page, DIALOGO, 'SECRETARIA · cobro de clase particular · 360 px');
    await resultado.getByRole('button', { name: 'Cerrar' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await dibujoEstable(page);
    expect.soft(await animacionesEnCurso(page), 'clases por cobrar tras cobrar: animaciones en curso').toEqual([]);
    expect.soft(await fallasDeAxe(page, 'main'), 'clases por cobrar tras cobrar: axe').toEqual([]);
    await page.close();
  });

  // Va al final: renueva al alumno sembrado para eso, y la ficha y el diálogo «Renovar» de ese alumno (arriba) miran su estado de antes.
  test('ADMIN a 360 px: al renovar en efectivo, el resultado cumple axe, 44 px, foco y desborde y no hay animaciones en curso', async () => {
    const page = await paginaDeAlumnos('ADMIN');
    await abrirPantalla(page, `/panel/alumnos/${recepcion.datos.alumnoARenovarId}`, 360);
    await page.getByRole('button', { name: /^Renovar$/ }).click();
    const dialogo = page.getByRole('dialog', { name: 'Renovar la mensualidad' });
    await expect(dialogo).toBeVisible();
    await dialogo.getByRole('radio').first().check();
    // Elige clases (una por día) hasta completar las del plan: cada elección puede bloquear las otras del mismo día.
    const elegidas = dialogo.getByText(/^Elegiste \d+ de \d+\.$/);
    for (let paso = 0; paso < 12; paso += 1) {
      const [hechas, total] = ((await elegidas.textContent()) ?? '').match(/\d+/g)!.map(Number);
      if (hechas === total) break;
      await dialogo.locator('input[type="checkbox"]:not(:checked):not(:disabled)').first().check();
    }
    await expect(elegidas).toHaveText(/^Elegiste (\d+) de \1\.$/);
    const cobrar = dialogo.getByRole('button', { name: /^Cobrar S\/ / });
    await expect(cobrar).toBeEnabled({ timeout: 15_000 });
    await cobrar.click();

    const resultado = page.getByRole('dialog', { name: 'Renovación registrada' });
    await expect(resultado.getByRole('status')).toContainText('en efectivo', { timeout: 15_000 });
    await expect(resultado.getByRole('status')).toHaveCount(1);
    await expect(resultado.locator('span[aria-hidden="true"].animate-pop')).toBeVisible();
    await revisarZona(page, DIALOGO, 'ADMIN · renovación en efectivo · 360 px');
    await resultado.getByRole('button', { name: 'Cerrar' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await dibujoEstable(page);
    expect.soft(await animacionesEnCurso(page), 'ficha tras renovar: animaciones en curso').toEqual([]);
    expect.soft(await fallasDeAxe(page, 'main'), 'ficha tras renovar: axe').toEqual([]);
    await page.close();
  });
});
