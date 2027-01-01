// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 23, 31 y 41; D-43 punto 9): las clases se siembran sin aforo, el horario se elige por día y hora y el cupo es por hora. No cambia lo que comprueba.
// Actualizada por la 038c (spec 038-cupo-por-hora, criterios 45 y 48; D-43): «¿A quién inscribes?» es el primer paso, el apoderado va antes de los datos y el mes se elige después del plan. No cambia lo que comprueba.
import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { type APIRequestContext, type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { dniInventado, esperaSegunRetryAfter, pulsarIngresar } from '../ayudas-caja';
import { SUPERADMIN_E2E } from '../datos-e2e';
import { conLaAcademia } from '../utilidades/sembrar-evaluaciones';
import { type DatosDeLasFotos, sembrarMultimedia } from '../utilidades/sembrar-multimedia';
import { AVISO_DE_DOMINGO, esDomingoEnLima } from '../utilidades/horarios';
import {
  type AlumnosDeLaAsistencia,
  exigirDatosDeLa021c,
  generarElQrDeLaAlumna,
  sembrarAlumnosDeLaAsistencia,
} from '../utilidades/sembrar-021c';
import {
  crearClaseParticularPropia,
  crearComprobantePropio,
  exigirDatosDeLaParte2,
  type Recepcion,
  sembrarRecepcion,
} from '../utilidades/sembrar-recepcion';
import {
  cabeceraDeCookie,
  conCookieDeRecepcion,
  ESTADOS_DE_SEGUIMIENTO,
  esperarElPaso,
  exigirDatosDeLa021d,
  llenarElPaso,
  type PasoDeInscripcion,
  type PersonaDeLaInscripcion,
  pasarAlPaso,
  pasosDelRecorrido,
  sembrarAcademiaSuspendida,
  TITULO_DEL_ESTADO,
} from '../utilidades/sembrar-021d';
import {
  abrirConElBoton,
  abrirEditarClase,
  abrirElCupoMenor,
  abrirElFormularioDeCierre,
  abrirElRegistroDePago,
  abrirElRestablecerPorDni,
  type DatosDe021e,
  exigirDatosDeLa021e,
  sembrarLa021e,
} from '../utilidades/sembrar-021e';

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
    // spec 043b, criterio 38: el menú de recepción suma «Asistencias sin pago» (19 → 20); 045b, criterio 33: «Clases por completar» (20 → 21).
    // spec 036a, criterio 19: el del administrador suma «Auditoría» (21 → 22).
    await expect(enlaces).toHaveCount(22);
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
      await expect(opciones).toHaveCount(22);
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
    const foco = await page.evaluate(async (zonaDeLaPagina): Promise<FocoMedido | null> => {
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
      // Con la máquina cargada, el navegador desplaza la página hasta el control unos cuadros después del `Tab`: se mide ya quieta.
      const seVe = (c: DOMRect) =>
        c.top >= -1 && c.bottom <= innerHeight + 1 && c.left >= -1 && c.right <= innerWidth + 1;
      for (let cuadro = 0; cuadro < 20 && !seVe(e.getBoundingClientRect()); cuadro += 1) {
        await new Promise((resolver) => requestAnimationFrame(resolver));
      }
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
        enVentana: seVe(caja),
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
  ruta: (datos: Recepcion['datos'], rol: RolDeRecepcion) => string;
  roles: readonly RolDeRecepcion[];
}

const PANTALLAS_DE_RECEPCION: readonly PantallaDeRecepcion[] = [
  { nombre: 'inicio', ruta: () => '/panel', roles: ROLES_DE_RECEPCION },
  { nombre: 'caja', ruta: () => '/panel/caja', roles: ROLES_DE_RECEPCION },
  { nombre: 'historial de caja', ruta: () => '/panel/cajas', roles: ROLES_DE_RECEPCION },
  { nombre: 'cajas del día', ruta: () => '/panel/cajas/dia', roles: ROLES_DE_RECEPCION },
  {
    nombre: 'detalle de caja',
    // Cada persona tiene su caja (030a): la secretaria ve el detalle de la que abrió ella, no de la del administrador.
    ruta: (d, rol) => `/panel/cajas/${rol === 'SECRETARIA' ? d.cajaIdSecretaria : d.cajaId}`,
    roles: ROLES_DE_RECEPCION,
  },
  { nombre: 'pagos por verificar', ruta: () => '/panel/pagos', roles: ROLES_DE_RECEPCION },
  { nombre: 'ticket', ruta: (d) => `/panel/pagos/${d.pagoId}/ticket`, roles: ROLES_DE_RECEPCION },
  { nombre: 'solicitudes', ruta: () => '/panel/solicitudes', roles: ROLES_DE_RECEPCION },
  // Reportes de dinero (033a): el administrador y la secretaria, con su alcance.
  { nombre: 'reportes', ruta: () => '/panel/reportes', roles: ROLES_DE_RECEPCION },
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
            await abrirPantalla(page, pantalla.ruta(recepcion.datos, rol), ancho);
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
  // Desde la 025a `/panel/alumnos` es la lista de alumnos con su búsqueda, filtros y el menú «Acciones» de cada fila (criterio 22).
  { nombre: 'alumnos: lista y buscador', ruta: () => '/panel/alumnos', roles: ROLES_DE_RECEPCION },
  {
    nombre: 'alumnos: menú «Acciones» abierto',
    ruta: () => '/panel/alumnos',
    roles: ROLES_DE_RECEPCION,
    preparar: async (page) => {
      await page
        .getByRole('button', { name: /^Acciones de / })
        .first()
        .click();
      await expect(page.getByRole('menu')).toBeVisible();
    },
  },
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
  // 045b, criterio 33: «Clases por completar», con sus dos listas.
  { nombre: 'clases por completar: este mes', ruta: () => '/panel/clases-por-completar', roles: ROLES_DE_RECEPCION },
  {
    nombre: 'clases por completar: del mes pasado',
    ruta: () => '/panel/clases-por-completar?lista=mes-pasado',
    roles: ROLES_DE_RECEPCION,
  },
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
  // 045b, criterio 33: «Habilitar» pasa a «Pasar clases de <mes>».
  { nombre: 'ficha: pasar clases', ruta: (d) => `/panel/alumnos/${d.segundoAlumnoId}`, boton: /^Pasar clases de / },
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
    for (const [ruta, lista] of [
      ['/panel/clases-por-completar', 'Alumnos con clases por programar'],
      ['/panel/clases-por-completar?lista=mes-pasado', 'Alumnos con clases del mes pasado'],
    ] as const) {
      await abrirPantalla(page, ruta, 1280);
      await expect(page.getByRole('list', { name: lista }).getByRole('listitem').first()).toBeVisible();
    }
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
    // Desde el mes siguiente: en los últimos días del mes puede no quedar ninguna clase del mes en curso en los días elegidos y no habría qué cobrar.
    await dialogo.getByLabel('¿Desde qué mes?').selectOption({ index: 1 });
    await dialogo.getByRole('radio').first().check();
    // Primero los días (hasta completar los del plan) y después una sola hora para todos, la primera libre (038b, criterio 42). Si ya van marcados por ser los
    // de su mensualidad, quedan como están.
    const elegidos = dialogo.getByText(/^Elegiste \d+ de \d+\.$/);
    const [, total = 0] = ((await elegidos.textContent()) ?? '').match(/\d+/g)!.map(Number);
    const dias = dialogo
      .getByRole('group', { name: /^(Lunes|Martes|Miércoles|Jueves|Viernes|Sábado)$/ })
      .getByRole('checkbox');
    for (let posicion = 0; posicion < (await dias.count()); posicion += 1) {
      if ((await dialogo.getByRole('checkbox', { checked: true }).and(dias).count()) >= total) break;
      const casilla = dias.nth(posicion);
      if ((await casilla.isEnabled()) && !(await casilla.isChecked())) await casilla.check();
    }
    await expect(elegidos).toHaveText(`Elegiste ${total} de ${total}.`);
    await dialogo
      .getByRole('radio', { name: /^\d\d:00 a \d\d:00/ })
      .and(page.locator(':enabled'))
      .first()
      .check();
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

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// Entrega 021c (spec-021c, criterios 108, 112 a 115 y 120): el celular del alumno, el inicio del entrenador y la asistencia de recepción con sus diálogos, sin
// confirmar nada. Siembra: la academia de recepción de las capturas (la misma de las 021b, que ya trae la alumna con su mensualidad, su evaluación, sus fotos y la
// asistencia autorizada del mes anterior, el entrenador con su clase de hoy y sus pagos) más dos alumnos propios para los resultados rojo y amarillo de la asistencia
// (`sembrarAlumnosDeLaAsistencia`: ninguno registra asistencia). Todo con `reducedMotion: 'reduce'`, salvo los controles del movimiento.
//
// El diálogo «Autorizar asistencia fuera de horario» muestra la lista de clases en curso o «No hay clases en curso en este momento.» según la hora a la que corre
// la prueba (la API de las E2E no fija el reloj, DT-9 de la 020): la prueba acepta cualquiera de las dos y mide lo que haya. El envío no va en E2E.
// ---------------------------------------------------------------------------------------------------------------------------------------------------

const RESULTADO_ROJO = /^Resultado: No puede ingresar/;
const RESULTADO_AMARILLO = /^Resultado: Atención/;

/** Entra por la API con la cuenta (usuario y clave iguales al DNI) y devuelve el contexto del navegador con la cookie de sesión. */
async function abrirSesion(
  browser: import('@playwright/test').Browser,
  baseURL: string | undefined,
  nombreCorto: string,
  dni: string,
): Promise<BrowserContext> {
  const contexto = await browser.newContext(opcionesDeContexto(baseURL));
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
  return contexto;
}

interface PantallaDe021c {
  nombre: string;
  roles: readonly Rol[];
  ruta: (datos: Recepcion['datos']) => string;
  /** Llegar al estado de la pantalla (un resultado, una pestaña, un diálogo abierto) antes de medir. */
  preparar?: (page: Page, contexto: ContextoDe021c) => Promise<void>;
  /** Lo que se mide: `main` (por omisión) o el diálogo abierto. */
  zona?: string;
  /** Necesita «una clase de hoy»: en domingo no hay clases y se omite (038a, DT-14). */
  necesitaClaseDeHoy?: boolean;
}

interface ContextoDe021c {
  datos: Recepcion['datos'];
  alumnos: AlumnosDeLaAsistencia;
}

/** Espera a que el código QR del carnet esté dibujado (mientras se dibuja hay un «Preparando el QR»). */
async function esperarElQr(page: Page) {
  await expect(page.getByRole('img', { name: 'Código QR del carnet' }).first()).toBeVisible({ timeout: 15_000 });
}

/** En «Mi asistencia» del alumno, elige el mes de la asistencia autorizada fuera de horario y espera su marca en el calendario y su insignia en la lista. */
async function verLaAutorizada021c(page: Page, { datos }: ContextoDe021c) {
  expect(datos.mesDeLaAutorizada, 'el mes de la asistencia autorizada').not.toBeNull();
  const region = page.getByRole('region', { name: 'Mi asistencia' });
  await region.getByLabel('Mes', { exact: true }).selectOption(datos.mesDeLaAutorizada);
  await expect(region.getByTestId('calendario-del-mes').locator('[data-autorizada="true"]')).toHaveCount(1, {
    timeout: 10_000,
  });
  await expect(region.getByRole('list').getByText('Autorizada fuera de horario')).toBeVisible();
}

async function abrirElVisorDeUnaFoto(page: Page) {
  await page
    .getByRole('button', { name: /^Ver la foto del / })
    .first()
    .click();
  const dialogo = page.getByRole('dialog').first();
  await dialogo.waitFor({ state: 'visible', timeout: 10_000 });
  await expect(dialogo.getByRole('img')).toBeVisible({ timeout: 15_000 });
}

async function verSemana(page: Page) {
  await page.getByRole('tab', { name: 'Semana', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Semana', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: /^Domingo/ })).toBeVisible({ timeout: 10_000 });
}

async function desplegarUnaClase021c(page: Page) {
  // En domingo no hay clases de hoy (038a, DT-14): se despliega una de «Semana».
  if (esDomingoEnLima()) await verSemana(page);
  await page
    .getByRole('button', { name: /\d{2}:\d{2} a \d{2}:\d{2}.*[1-9]\d* alumnos?/ })
    .first()
    .click();
  await expect(page.getByRole('button', { expanded: true, name: /\d{2}:\d{2} a \d{2}:\d{2}/ }).first()).toBeVisible();
  await expect(page.getByRole('list', { name: 'Alumnos de la clase' }).first()).toBeVisible();
}

async function buscarAlAlumno(page: Page, dni: string) {
  await page.getByRole('button', { name: 'Buscar alumno', exact: true }).click();
  await buscarYEsperar(page, 'Buscar por DNI o nombre', dni, 'Alumnos encontrados');
}

/** Busca al alumno por su DNI y lo registra con «Registrar asistencia de …» hasta ver la tarjeta de resultado (solo alumnos que dan un rechazo: no registra asistencia). */
async function marcarYVerElResultado(page: Page, dni: string, resultado: RegExp) {
  await buscarAlAlumno(page, dni);
  await page
    .getByRole('button', { name: /^Registrar asistencia de / })
    .first()
    .click();
  await expect(page.getByRole('article', { name: resultado })).toBeVisible({ timeout: 10_000 });
}

/** Desde la tarjeta amarilla, abre «Autorizar asistencia fuera de horario» y espera la lista de clases en curso o el aviso de que no hay (según la hora). Sin enviar. */
async function abrirElDialogoDeAutorizar(page: Page, { alumnos }: ContextoDe021c) {
  await marcarYVerElResultado(page, alumnos.dniEnOtroDia, RESULTADO_AMARILLO);
  await page.getByRole('button', { name: 'Autorizar', exact: true }).click();
  const dialogo = page.getByRole('dialog', { name: 'Autorizar asistencia fuera de horario' });
  await dialogo.waitFor({ state: 'visible', timeout: 10_000 });
  await expect(dialogo.getByText(/^Cargando/)).toHaveCount(0, { timeout: 15_000 });
  await expect(
    dialogo
      .getByRole('group', { name: 'Clases en curso' })
      .or(dialogo.getByText('No hay clases en curso en este momento.')),
  ).toBeVisible();
}

const PANTALLAS_DE_LA_021C: readonly PantallaDe021c[] = [
  // Alumno
  {
    nombre: 'alumno: inicio',
    roles: ['ALUMNO'],
    ruta: () => '/panel',
    preparar: async (page) => {
      await esperarElQr(page);
      await expect(page.getByRole('progressbar', { name: 'Nivel general' })).toBeVisible();
    },
  },
  {
    nombre: 'alumno: «Mi asistencia» en el mes de la asistencia autorizada',
    roles: ['ALUMNO'],
    ruta: () => '/panel',
    preparar: verLaAutorizada021c,
  },
  { nombre: 'alumno: mi carnet', roles: ['ALUMNO'], ruta: () => '/panel/mi-carnet', preparar: esperarElQr },
  {
    nombre: 'alumno: visor de una foto de «Mis fotos»',
    roles: ['ALUMNO'],
    ruta: () => '/panel',
    preparar: abrirElVisorDeUnaFoto,
    zona: DIALOGO,
  },
  // Entrenador
  {
    nombre: 'entrenador: inicio con «Tus clases de hoy»',
    roles: ['ENTRENADOR'],
    ruta: () => '/panel',
    necesitaClaseDeHoy: true,
    preparar: async (page) => {
      await expect(page.getByRole('list', { name: 'Clases de hoy' })).toBeVisible();
    },
  },
  { nombre: 'entrenador: mi horario (Hoy)', roles: ['ENTRENADOR'], ruta: () => '/panel/mi-horario' },
  {
    nombre: 'entrenador: mi horario (Semana)',
    roles: ['ENTRENADOR'],
    ruta: () => '/panel/mi-horario',
    preparar: verSemana,
  },
  {
    nombre: 'entrenador: mi horario con una clase desplegada',
    roles: ['ENTRENADOR'],
    ruta: () => '/panel/mi-horario',
    preparar: desplegarUnaClase021c,
  },
  { nombre: 'entrenador: ficha del alumno', roles: ['ENTRENADOR'], ruta: (d) => `/panel/mis-alumnos/${d.alumnoId}` },
  {
    nombre: 'entrenador: evaluación',
    roles: ['ENTRENADOR'],
    ruta: (d) => `/panel/mis-alumnos/${d.alumnoId}/evaluacion`,
  },
  { nombre: 'entrenador: mis pagos', roles: ['ENTRENADOR'], ruta: () => '/panel/mis-pagos' },
  // Spec 035b, criterio 29: «Mi asistencia», que se abre desde «Mi QR».
  { nombre: 'entrenador: mi asistencia', roles: ['ENTRENADOR'], ruta: () => '/panel/mi-asistencia' },
  // Spec 041a, criterio 32: el buscador y «Mis propuestas».
  { nombre: 'entrenador: alumnos', roles: ['ENTRENADOR'], ruta: () => '/panel/mis-alumnos' },
  {
    nombre: 'entrenador: «Recomendar cambio de nivel» abierto',
    roles: ['ENTRENADOR'],
    ruta: (d) => `/panel/mis-alumnos/${d.alumnoId}`,
    preparar: async (page) => {
      await page.getByRole('button', { name: /^Recomendar cambio de nivel$/ }).click();
      await page.getByRole('dialog').first().waitFor({ state: 'visible', timeout: 10_000 });
    },
    zona: DIALOGO,
  },
  // Administrador y secretaria: la asistencia
  { nombre: 'asistencia: modo «Escanear»', roles: ['ADMIN', 'SECRETARIA'], ruta: () => '/panel/asistencia' },
  {
    nombre: 'asistencia: resultados del buscador',
    roles: ['ADMIN', 'SECRETARIA'],
    ruta: () => '/panel/asistencia',
    preparar: (page, { datos }) => buscarAlAlumno(page, datos.cuentas.ALUMNO.dni),
  },
  {
    nombre: 'asistencia: resultado rojo',
    roles: ['ADMIN', 'SECRETARIA'],
    ruta: () => '/panel/asistencia',
    preparar: (page, { alumnos }) => marcarYVerElResultado(page, alumnos.dniSinMensualidad, RESULTADO_ROJO),
  },
  {
    nombre: 'asistencia: resultado amarillo con «Autorizar»',
    roles: ['ADMIN', 'SECRETARIA'],
    ruta: () => '/panel/asistencia',
    preparar: async (page, { alumnos }) => {
      await marcarYVerElResultado(page, alumnos.dniEnOtroDia, RESULTADO_AMARILLO);
      await expect(page.getByRole('button', { name: 'Autorizar', exact: true })).toBeVisible();
    },
  },
  {
    nombre: 'asistencia: «Autorizar asistencia fuera de horario» abierto (sin enviar)',
    roles: ['ADMIN', 'SECRETARIA'],
    ruta: () => '/panel/asistencia',
    preparar: abrirElDialogoDeAutorizar,
    zona: DIALOGO,
  },
];

test.describe('021c: celular del alumno, inicio del entrenador y asistencia (criterios 108, 112 a 115 y 120)', () => {
  let recepcion: Recepcion;
  let alumnos: AlumnosDeLaAsistencia;
  let publicoApi: APIRequestContext;
  const contextos = new Map<string, BrowserContext>();

  test.beforeAll(async ({ browser, baseURL, playwright }, testInfo) => {
    testInfo.setTimeout(300_000);
    publicoApi = await playwright.request.newContext({ baseURL });
    const guardada = leerSiembra<{ recepcion: Recepcion; sesiones: Record<string, EstadoDeSesion> }>('recepcion');
    if (guardada) {
      // La misma academia y las mismas sesiones que las 021b (o de un trabajador anterior): sin sembrar de nuevo.
      recepcion = guardada.recepcion;
      for (const [dni, estado] of Object.entries(guardada.sesiones)) {
        contextos.set(dni, await browser.newContext({ ...opcionesDeContexto(baseURL), storageState: estado }));
      }
    } else {
      const entrar = async (nombreCorto: string, dni: string): Promise<APIRequestContext> => {
        const existente = contextos.get(dni);
        if (existente) return existente.request;
        const contexto = await abrirSesion(browser, baseURL, nombreCorto, dni);
        contextos.set(dni, contexto);
        return contexto.request;
      };
      recepcion = await sembrarRecepcion(publicoApi, entrar);
      await entrar(recepcion.datos.nombreCorto, recepcion.datos.cuentas.ADMIN.dni);
      await entrar(recepcion.datos.nombreCorto, recepcion.datos.cuentas.SECRETARIA.dni);
      const estados: Record<string, EstadoDeSesion> = {};
      for (const rol of ROLES_DE_RECEPCION) {
        const dni = recepcion.datos.cuentas[rol].dni;
        estados[dni] = await contextos.get(dni)!.storageState();
      }
      guardarSiembra('recepcion', { recepcion, sesiones: estados });
    }
    exigirDatosDeLa021c(recepcion);

    const propia = leerSiembra<{ alumnos: AlumnosDeLaAsistencia; sesiones: Record<string, EstadoDeSesion> }>('021c');
    if (propia) {
      alumnos = propia.alumnos;
      for (const [dni, estado] of Object.entries(propia.sesiones)) {
        contextos.set(dni, await browser.newContext({ ...opcionesDeContexto(baseURL), storageState: estado }));
      }
      return;
    }
    alumnos = await sembrarAlumnosDeLaAsistencia(recepcion);
    await generarElQrDeLaAlumna(contextos.get(recepcion.datos.cuentas.ADMIN.dni)!.request, recepcion);
    const estados: Record<string, EstadoDeSesion> = {};
    for (const rol of ['ENTRENADOR', 'ALUMNO'] as const) {
      const dni = recepcion.datos.cuentas[rol].dni;
      const contexto = await abrirSesion(browser, baseURL, recepcion.datos.nombreCorto, dni);
      contextos.set(dni, contexto);
      estados[dni] = await contexto.storageState();
    }
    guardarSiembra('021c', { alumnos, sesiones: estados });
  });

  test.afterAll(async () => {
    for (const contexto of contextos.values()) await contexto.close().catch(() => undefined);
    await publicoApi?.dispose().catch(() => undefined);
  });

  async function paginaDe021c(rol: Rol, movimientoReducido = true): Promise<Page> {
    const contexto = contextos.get(recepcion.datos.cuentas[rol].dni);
    if (!contexto) throw new Error(`no hay sesión de ${rol}`);
    const page = await contexto.newPage();
    await page.emulateMedia({ reducedMotion: movimientoReducido ? 'reduce' : 'no-preference' });
    return page;
  }

  async function abrirPantalla(page: Page, ruta: string, ancho: number) {
    await abrir(page, ruta, ancho);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator(MENU)).toBeVisible();
  }

  const contexto021c = (): ContextoDe021c => ({ datos: recepcion.datos, alumnos });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterios 112 a 115 en cada pantalla de la entrega y en cada diálogo abierto: axe, 44 px, anillo de 3 px, sin desborde y sin animaciones (movimiento reducido).
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  test.describe('pantallas y diálogos: axe, 44 px, foco de 3 px, sin desborde y sin animaciones con movimiento reducido', () => {
    for (const pantalla of PANTALLAS_DE_LA_021C) {
      for (const rol of pantalla.roles) {
        for (const ancho of ANCHOS) {
          test(`${rol} a ${ancho} px: ${pantalla.nombre}`, async () => {
            test.skip(pantalla.necesitaClaseDeHoy === true && esDomingoEnLima(), AVISO_DE_DOMINGO);
            const page = await paginaDe021c(rol);
            await abrirPantalla(page, pantalla.ruta(recepcion.datos), ancho);
            await pantalla.preparar?.(page, contexto021c());
            await revisarZona(page, pantalla.zona ?? 'main', `${rol} · ${pantalla.nombre} · ${ancho} px`);
            await page.close();
          });
        }
      }
    }
  });

  test('las pantallas traen su contenido (las comprobaciones anteriores no son sobre pantallas vacías)', async () => {
    const alumno = await paginaDe021c('ALUMNO');
    await abrirPantalla(alumno, '/panel', 1280);
    await esperarElQr(alumno);
    await expect(alumno.getByRole('region', { name: 'Carnet digital' })).toBeVisible();
    await expect(alumno.getByRole('img', { name: /^Usó \d+ de \d+ clases$/ })).toBeVisible();
    await expect(alumno.getByTestId('calendario-del-mes')).toBeVisible();
    await expect(alumno.getByRole('progressbar', { name: 'Nivel general' })).toBeVisible();
    await expect(alumno.getByRole('button', { name: /^Ver la foto del / }).first()).toBeVisible();
    // Un solo enlace «Mi carnet» fuera del menú no existe: el de la tarjeta se llama «Ver el carnet en grande».
    await expect(alumno.getByRole('link', { name: 'Ver el carnet en grande' })).toHaveAttribute(
      'href',
      '/panel/mi-carnet',
    );
    await alumno.close();

    const entrenador = await paginaDe021c('ENTRENADOR');
    await abrirPantalla(entrenador, '/panel', 1280);
    // «Tus clases de hoy» solo se comprueba de lunes a sábado (038a, DT-14).
    if (esDomingoEnLima()) {
      test.info().annotations.push({ type: 'comprobación omitida', description: AVISO_DE_DOMINGO });
    } else {
      const clasesDeHoy = entrenador.getByRole('region', { name: 'Tus clases de hoy' });
      await expect(clasesDeHoy.getByRole('listitem').first()).toBeVisible();
      await expect(clasesDeHoy.getByRole('link', { name: 'Ver el horario completo' })).toHaveAttribute(
        'href',
        '/panel/mi-horario',
      );
    }
    await abrirPantalla(entrenador, '/panel/mis-pagos', 1280);
    await expect(entrenador.getByRole('list', { name: 'Mis pagos' }).getByText('Cancelado')).toBeVisible();
    await expect(entrenador.getByRole('list', { name: 'Mis pagos' }).getByText('Anulado')).toBeVisible();
    await entrenador.close();
  });

  test('«label-content-name-mismatch» está activada y se aplica en los resultados del buscador de la asistencia (la comprobación de axe no es vacía)', async () => {
    const admin = await paginaDe021c('ADMIN');
    await abrirPantalla(admin, '/panel/asistencia', 1280);
    await buscarAlAlumno(admin, recepcion.datos.cuentas.ALUMNO.dni);
    await expect(admin.getByRole('button', { name: /^Registrar asistencia de / }).first()).toBeVisible();
    const resultado = await resultadoDeAxe(admin, 'main');
    await admin.close();
    const aplicada = [...resultado.passes, ...resultado.violations, ...resultado.incomplete].some(
      (regla) => regla.id === REGLA_EXPERIMENTAL,
    );
    expect(aplicada, `${REGLA_EXPERIMENTAL} se aplicó en el buscador de la asistencia`).toBe(true);
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterio 114: los `incomplete` de `color-contrast` de «Mi horario» (deuda de la 021a). Dos motivos distintos, los dos anotados aquí:
  //  - La cabecera y la barra inferior son fijas y tapan texto al medir: `axe` no puede decidir el contraste de lo que queda debajo. Se ocultan solo para medir el contenido
  //    de la pantalla; su propio contraste lo mide el bloque de la 021a.
  //  - Los triángulos «▼» y «▲» de cada clase (`aria-hidden`, decorativos) son un carácter que no es texto: `axe` responde «Element content contains only non-text characters»
  //    y no los mide. Es un falso positivo de `axe` (el triángulo no es texto ni lo lee un lector de pantalla): lo que le corresponde es el contraste de un componente gráfico
  //    (WCAG 1.4.11, 3:1), que esta prueba calcula con el color y el fondo reales.
  // Cualquier otro resultado incompleto falla.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  /** Las razones de contraste (color del triángulo contra su fondo opaco más cercano) de los triángulos desplegables de la pantalla. */
  async function contrastesDeLosTriangulos(page: Page): Promise<number[]> {
    return page.evaluate(() => {
      const aRgb = (texto: string) => (texto.match(/[\d.]+/g) ?? []).map(Number);
      const luminancia = ([r = 0, g = 0, b = 0]: number[]) => {
        const canal = (v: number) => {
          const c = v / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
      };
      const razones: number[] = [];
      for (const triangulo of document.querySelectorAll('span[aria-hidden="true"]')) {
        if (!/^[▼▲]$/.test(triangulo.textContent?.trim() ?? '')) continue;
        const color = aRgb(getComputedStyle(triangulo).color);
        let fondo = [255, 255, 255];
        for (let e: Element | null = triangulo; e; e = e.parentElement) {
          const bg = aRgb(getComputedStyle(e).backgroundColor);
          if (bg.length >= 3 && (bg[3] ?? 1) > 0.99) {
            fondo = bg;
            break;
          }
        }
        const a = luminancia(color);
        const b = luminancia(fondo);
        razones.push((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
      }
      return razones;
    });
  }

  // El triángulo del desplegable: un nodo decorativo (`aria-hidden="true"`) cuyo único texto es «▼» o «▲», sin depender de sus clases.
  const TRIANGULO_DE_AXE = /^<[a-z]+\b(?=[^>]*\baria-hidden="true")[^>]*>\s*[▼▲]\s*<\/[a-z]+>$/;

  test.describe('«Mi horario»: ningún resultado incompleto de contraste sin explicar', () => {
    const ESTADOS = [
      { nombre: 'Hoy', preparar: () => Promise.resolve() },
      { nombre: 'Semana', preparar: verSemana },
      { nombre: 'con una clase desplegada', preparar: desplegarUnaClase021c },
    ] as const;
    for (const estado of ESTADOS) {
      for (const ancho of ANCHOS) {
        test(`ENTRENADOR a ${ancho} px: ${estado.nombre}`, async () => {
          const page = await paginaDe021c('ENTRENADOR');
          await abrirPantalla(page, '/panel/mi-horario', ancho);
          await estado.preparar(page);
          await dibujoEstable(page);
          await page.addStyleTag({ content: `header, ${MENU} { visibility: hidden !important; }` });
          const resultado = await resultadoDeAxe(page, 'main');
          const incompletos = resultado.incomplete
            .filter((regla) => regla.id === 'color-contrast')
            .flatMap((regla) =>
              regla.nodes.map((nodo) => ({
                html: nodo.html.replace(/\s+/g, ' ').trim(),
                motivo: nodo.any[0]?.message ?? nodo.failureSummary ?? regla.help,
              })),
            );
          const sinExplicar = incompletos
            .filter((nodo) => !TRIANGULO_DE_AXE.test(nodo.html))
            .map((nodo) => `${nodo.html.slice(0, 120)} → ${nodo.motivo}`);
          expect(
            sinExplicar,
            `«Mi horario» (${estado.nombre}) a ${ancho} px: incompletos de contraste sin explicar`,
          ).toEqual([]);
          // Los triángulos que `axe` no puede medir cumplen el 3:1 de un componente gráfico.
          for (const razon of await contrastesDeLosTriangulos(page)) {
            expect(
              razon,
              `«Mi horario» (${estado.nombre}) a ${ancho} px: contraste del triángulo`,
            ).toBeGreaterThanOrEqual(3);
          }
          expect(await fallasDeAxe(page, 'main'), `«Mi horario» (${estado.nombre}) a ${ancho} px: violaciones`).toEqual(
            [],
          );
          await page.close();
        });
      }
    }
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterio 115: movimiento. Con movimiento reducido y el resultado rojo a la vista no hay animaciones en curso (el ícono está y se ve); sin esa preferencia, sí.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  test('ADMIN a 360 px: con el resultado rojo a la vista y movimiento reducido, el ícono de error está en pantalla y nada se mueve', async () => {
    const page = await paginaDe021c('ADMIN');
    await abrirPantalla(page, '/panel/asistencia', 360);
    await marcarYVerElResultado(page, alumnos.dniSinMensualidad, RESULTADO_ROJO);
    const resultado = page.getByRole('article', { name: RESULTADO_ROJO });
    await expect(resultado.locator('span[aria-hidden="true"].animate-sacudir')).toBeVisible();
    await dibujoEstable(page);
    await expect
      .poll(() => animacionesEnCurso(page), { message: 'animaciones en curso con el resultado rojo' })
      .toEqual([]);
    // El resultado aparece sin esperar a la animación: el texto del rechazo ya está a la vista.
    await expect(resultado.getByRole('heading', { level: 2, name: 'No puede ingresar' })).toBeVisible();
    await page.close();
  });

  test('control: sin movimiento reducido, el resultado rojo sí sacude su ícono (la comprobación anterior no es vacía)', async () => {
    const page = await paginaDe021c('ADMIN', false);
    await abrirPantalla(page, '/panel/asistencia', 360);
    await marcarYVerElResultado(page, alumnos.dniSinMensualidad, RESULTADO_ROJO);
    const nombres = await page.evaluate(() =>
      document.getAnimations().map((a) => (a as CSSAnimation).animationName ?? a.id),
    );
    expect(nombres).toContain('sacudir');
    await page.close();
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterio 120: «Autorizar» debajo del resultado amarillo, a todo el ancho en el celular y de su ancho desde tablet; el diálogo se abre y se cierra sin enviar.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  test('SECRETARIA: «Autorizar» mide 44 px, ocupa todo el ancho en el celular y su ancho desde tablet, y el diálogo se cierra sin enviar nada', async () => {
    const page = await paginaDe021c('SECRETARIA');
    const envios: string[] = [];
    page.on('request', (peticion) => {
      if (peticion.method() === 'POST' && peticion.url().includes('/api/asistencias/fuera-de-horario')) {
        envios.push(peticion.url());
      }
    });
    for (const ancho of [360, 768, 1280] as const) {
      await abrirPantalla(page, '/panel/asistencia', ancho);
      await marcarYVerElResultado(page, alumnos.dniEnOtroDia, RESULTADO_AMARILLO);
      const tarjeta = page.getByRole('article', { name: RESULTADO_AMARILLO });
      await expect(tarjeta.locator('span[aria-hidden="true"].animate-sacudir')).toBeVisible();
      const boton = page.getByRole('button', { name: 'Autorizar', exact: true });
      await expect(boton).toBeVisible();
      const cajaDelBoton = (await boton.boundingBox())!;
      const cajaDeLaTarjeta = (await tarjeta.boundingBox())!;
      expect(cajaDelBoton.height, `«Autorizar» a ${ancho} px: alto`).toBeGreaterThanOrEqual(43.5);
      // Debajo de la tarjeta amarilla.
      expect(cajaDelBoton.y, `«Autorizar» a ${ancho} px: debajo de la tarjeta`).toBeGreaterThanOrEqual(
        cajaDeLaTarjeta.y + cajaDeLaTarjeta.height - 1,
      );
      if (ancho === 360) {
        expect(cajaDelBoton.width, '«Autorizar» a 360 px: a todo el ancho').toBeGreaterThanOrEqual(
          cajaDeLaTarjeta.width - 2,
        );
      } else {
        expect(cajaDelBoton.width, `«Autorizar» a ${ancho} px: de su ancho`).toBeLessThan(cajaDeLaTarjeta.width * 0.8);
      }
      // Dentro de la pantalla y no debajo de la barra inferior del celular.
      expect(cajaDelBoton.x).toBeGreaterThanOrEqual(-1);
      expect(cajaDelBoton.x + cajaDelBoton.width).toBeLessThanOrEqual(ancho + 1);
    }
    await abrirPantalla(page, '/panel/asistencia', 360);
    await abrirElDialogoDeAutorizar(page, contexto021c());
    const dialogo = page.getByRole('dialog', { name: 'Autorizar asistencia fuera de horario' });
    // La línea del alumno, con su nivel: siempre está. Las clases en curso dependen de la hora a la que corra la prueba (puede no haber ninguna,
    // o una de nivel Básico que también diría «Nivel Básico»), así que no se buscan aquí.
    await expect(dialogo.getByText(/En Otro Día ·[\s\S]*Nivel Básico/)).toBeVisible();
    await dialogo
      .getByRole('button', { name: /^(Cancelar|Cerrar)$/ })
      .first()
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(envios, 'envíos a /api/asistencias/fuera-de-horario').toEqual([]);
    await page.close();
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterio 94: los cuatro accesos del alumno a 360 px y el foco en la sección, a la vista y fuera de la barra.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  /** La caja de la sección y de la barra inferior en este momento. */
  async function cajaDe(page: Page, id: string) {
    return page.evaluate(
      ({ id: idDeLaSeccion, menu }) => {
        const seccion = document.getElementById(idDeLaSeccion);
        const barra = document.querySelector(menu);
        if (!seccion || !barra) return null;
        const caja = seccion.getBoundingClientRect();
        return {
          arriba: caja.top,
          abajo: caja.bottom,
          altoDeLaSeccion: caja.height,
          barraArriba: barra.getBoundingClientRect().top,
          alto: innerHeight,
          enfocada: document.activeElement === seccion,
          tabindex: seccion.getAttribute('tabindex'),
          anillo: getComputedStyle(seccion).outlineStyle,
          desplazamiento: scrollY,
        };
      },
      { id, menu: MENU },
    );
  }

  test('ALUMNO a 360 px: la barra tiene cuatro accesos y tocar «Asistencia» y «Nivel» deja el foco en su sección, a la vista y por encima de la barra', async () => {
    const page = await paginaDe021c('ALUMNO');
    await abrirPantalla(page, '/panel', 360);
    const accesos = page.locator(MENU).getByRole('link');
    await expect(accesos).toHaveCount(4);
    // Inicio, Carnet, Asistencia y Nivel, de izquierda a derecha, todos a la vista dentro de la barra.
    const cajas = [];
    for (const nombre of ['Inicio', 'Mi carnet', 'Mi asistencia', 'Mi nivel']) {
      const enlace = page.getByRole('link', { name: nombre, exact: true });
      await expect(enlace).toBeVisible();
      cajas.push((await enlace.boundingBox())!);
    }
    for (let i = 1; i < cajas.length; i += 1)
      expect(cajas[i]!.x, `acceso ${i + 1} a la derecha del anterior`).toBeGreaterThan(cajas[i - 1]!.x);
    for (const caja of cajas) {
      expect(caja.x).toBeGreaterThanOrEqual(-1);
      expect(caja.x + caja.width).toBeLessThanOrEqual(361);
      expect(caja.height).toBeGreaterThanOrEqual(43.5);
    }
    await expect(page.getByRole('link', { name: 'Inicio', exact: true })).toHaveAttribute('aria-current', 'page');
    for (const nombre of ['Mi carnet', 'Mi asistencia', 'Mi nivel']) {
      await expect(page.getByRole('link', { name: nombre, exact: true })).not.toHaveAttribute('aria-current', /.*/);
    }

    for (const [nombre, id] of [
      ['Mi asistencia', 'mi-asistencia'],
      ['Mi nivel', 'mi-nivel'],
      ['Mi asistencia', 'mi-asistencia'],
    ] as const) {
      await page.getByRole('link', { name: nombre, exact: true }).click();
      await expect(page.locator(`#${id}`)).toBeFocused();
      // El navegador termina de desplazarse (con movimiento reducido no hay desplazamiento suave, pero se espera a que la posición se quede quieta).
      let anterior: number | null = null;
      await expect
        .poll(
          async () => {
            // Estable = la misma posición en dos lecturas seguidas del sondeo (entre una y otra pasa el intervalo de `expect.poll`).
            const actual = (await cajaDe(page, id))!.desplazamiento;
            const estable = actual === anterior;
            anterior = actual;
            return estable;
          },
          { message: `${nombre}: el desplazamiento terminó` },
        )
        .toBe(true);
      const caja = (await cajaDe(page, id))!;
      expect.soft(caja.tabindex, `#${id}: tabindex`).toBe('-1');
      expect.soft(caja.anillo, `#${id}: sin anillo (se enfoca por programa)`).toBe('none');
      expect
        .soft(
          caja.arriba,
          `#${id}: su borde superior dentro de la ventana (la sección mide ${Math.round(caja.altoDeLaSeccion)} px y la ventana, ${caja.alto})`,
        )
        .toBeGreaterThanOrEqual(-1);
      expect
        .soft(caja.arriba, `#${id}: su borde superior por encima de la barra inferior`)
        .toBeLessThan(caja.barraArriba);
      expect.soft(caja.arriba, `#${id}: dentro de la ventana`).toBeLessThan(caja.alto);
    }
    await page.close();
  });

  test('ALUMNO a 360 px: desde «Mi carnet», tocar «Asistencia» lleva al inicio y deja el foco en la sección', async () => {
    const page = await paginaDe021c('ALUMNO');
    await abrirPantalla(page, '/panel/mi-carnet', 360);
    await page.getByRole('link', { name: 'Mi asistencia', exact: true }).click();
    await expect(page).toHaveURL(/\/panel#mi-asistencia$/);
    await expect(page.locator('#mi-asistencia')).toBeFocused({ timeout: 15_000 });
    // Lo de arriba (la tarjeta del carnet) puede terminar de cargar después del foco; la página vuelve a alinear la sección, así que se espera
    // a que quede por encima de la barra en vez de medir una sola vez (falló así en la CI de Linux).
    await expect
      .poll(async () => {
        const caja = (await cajaDe(page, 'mi-asistencia'))!;
        return caja.arriba < caja.barraArriba;
      })
      .toBe(true);
    await page.close();
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterio 108: en el celular, «Menú» queda a la izquierda de «Inicio» (Administrador y Secretaria), con la hoja cerrada y abierta; el orden del teclado no cambia.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  for (const rol of ROLES_DE_RECEPCION) {
    test(`${rol} a 360 px: «Menú» queda a la izquierda de «Inicio», con la hoja cerrada y abierta, y en el DOM sigue antes de «Inicio»`, async () => {
      const page = await paginaDe021c(rol);
      await abrirPantalla(page, '/panel', 360);
      const inicio = page.getByRole('link', { name: 'Inicio', exact: true });
      const cerrada = { menu: (await botonMenu(page).boundingBox())!, inicio: (await inicio.boundingBox())! };
      expect(cerrada.menu.x, '«Menú» a la izquierda de «Inicio»').toBeLessThan(cerrada.inicio.x);
      expect(Math.abs(cerrada.menu.y - cerrada.inicio.y), 'en la misma fila de la barra').toBeLessThan(2);
      // El orden del teclado: «Menú» va antes que «Inicio» en el DOM (criterio 19), así que Tab y lo que se ve coinciden.
      const orden = await page.evaluate((menu) => {
        const botones = [...document.querySelectorAll(`${menu} button, ${menu} a[data-inicio]`)];
        return botones.map((e) => e.textContent?.trim().replace(/\s+/g, ' ') ?? '');
      }, MENU);
      expect(orden.findIndex((t) => t.startsWith('Menú'))).toBeLessThan(orden.findIndex((t) => t.startsWith('Inicio')));

      await botonMenu(page).click();
      await expect(botonMenu(page)).toHaveAttribute('aria-expanded', 'true');
      // La hoja termina de abrirse cuando las opciones se quedan quietas entre dos lecturas del sondeo.
      let cajaAnterior = '';
      await expect
        .poll(
          async () => {
            const caja = JSON.stringify(await page.locator(`${MENU} nav[aria-label="Opciones"]`).boundingBox());
            const estable = caja === cajaAnterior;
            cajaAnterior = caja;
            return estable;
          },
          { message: 'la hoja del menú terminó de abrirse' },
        )
        .toBe(true);
      const abierta = { menu: (await botonMenu(page).boundingBox())!, inicio: (await inicio.boundingBox())! };
      expect(abierta.menu.x, '«Menú» no salta al abrir la hoja').toBeCloseTo(cerrada.menu.x, 0);
      expect(abierta.menu.y, '«Menú» no sube ni baja al abrir la hoja').toBeCloseTo(cerrada.menu.y, 0);
      expect(abierta.menu.x, '«Menú» a la izquierda de «Inicio» con la hoja abierta').toBeLessThan(abierta.inicio.x);
      // Las opciones de la hoja quedan arriba de la barra, en su orden.
      const opciones = page.locator(`${MENU} nav[aria-label="Opciones"] a`);
      expect(await opciones.count()).toBeGreaterThan(4);
      await page.close();
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// Entrega 021d (spec-021d, criterios 152 a 156 y 158; DT-69): páginas públicas, ingreso, cambiar contraseña, inscripción, seguimiento y plataforma.
//
// Parte de la academia de recepción (la misma de las 021b y 021c, que ya trae una solicitud en cada estado del seguimiento, los datos de pago y una cuenta
// recién creada con el cambio de contraseña obligatorio) y le suma una academia suspendida. Los límites de la API pública (por conexión: 10 envíos de inscripción por hora y
// 10 consultas de seguimiento por minuto, entre otros) no dan para medir cada pantalla en tres anchos, así que las páginas públicas mandan sus peticiones de `/api/a/**` con la
// cookie de recepción (`conCookieDeRecepcion`): la página sigue sin sesión y la API no las cuenta. El ingreso con error no usa esa cookie.
// ---------------------------------------------------------------------------------------------------------------------------------------------------

test.describe('021d: páginas públicas, ingreso, inscripción, seguimiento y plataforma (criterios 152 a 156)', () => {
  let recepcion: Recepcion;
  let suspendida: { nombre: string; nombreCorto: string };
  let publicoApi: APIRequestContext;
  const contextos = new Map<string, BrowserContext>();
  let cookieDeRecepcion = '';
  let origen = '';
  const abiertos: BrowserContext[] = [];

  test.beforeAll(async ({ browser, baseURL, playwright }, testInfo) => {
    testInfo.setTimeout(300_000);
    origen = new URL(baseURL ?? 'http://127.0.0.1').origin;
    publicoApi = await playwright.request.newContext({ baseURL });
    const guardada = leerSiembra<{ recepcion: Recepcion; sesiones: Record<string, EstadoDeSesion> }>('recepcion');
    if (guardada) {
      recepcion = guardada.recepcion;
      for (const [dni, estado] of Object.entries(guardada.sesiones)) {
        contextos.set(dni, await browser.newContext({ ...opcionesDeContexto(baseURL), storageState: estado }));
      }
    } else {
      const entrar = async (nombreCorto: string, dni: string): Promise<APIRequestContext> => {
        const existente = contextos.get(dni);
        if (existente) return existente.request;
        const contexto = await abrirSesion(browser, baseURL, nombreCorto, dni);
        contextos.set(dni, contexto);
        return contexto.request;
      };
      recepcion = await sembrarRecepcion(publicoApi, entrar);
      await entrar(recepcion.datos.nombreCorto, recepcion.datos.cuentas.ADMIN.dni);
      await entrar(recepcion.datos.nombreCorto, recepcion.datos.cuentas.SECRETARIA.dni);
      const estados: Record<string, EstadoDeSesion> = {};
      for (const rol of ROLES_DE_RECEPCION) {
        const dni = recepcion.datos.cuentas[rol].dni;
        estados[dni] = await contextos.get(dni)!.storageState();
      }
      guardarSiembra('recepcion', { recepcion, sesiones: estados });
    }
    exigirDatosDeLa021d(recepcion);
    cookieDeRecepcion = cabeceraDeCookie(await contextos.get(recepcion.datos.cuentas.ADMIN.dni)!.storageState());

    const propia = leerSiembra<{ suspendida: typeof suspendida; sesiones: Record<string, EstadoDeSesion> }>('021d');
    if (propia) {
      suspendida = propia.suspendida;
      for (const [clave, estado] of Object.entries(propia.sesiones)) {
        contextos.set(clave, await browser.newContext({ ...opcionesDeContexto(baseURL), storageState: estado }));
      }
      return;
    }
    // El Superadmin entra por la API de la plataforma (su ingreso tiene su propio contador de 10 por minuto) y crea la academia suspendida.
    const superadmin = await browser.newContext(opcionesDeContexto(baseURL));
    for (let intento = 0; intento < 2; intento += 1) {
      const respuesta = await superadmin.request.post('/api/plataforma/sesion', {
        data: { correo: SUPERADMIN_E2E.correo, clave: SUPERADMIN_E2E.clave },
      });
      if (respuesta.status() === 429) {
        await new Promise((resolver) =>
          setTimeout(resolver, esperaSegunRetryAfter(respuesta.headers()['retry-after'])),
        );
        continue;
      }
      expect(respuesta.ok(), `ingreso del Superadmin: ${respuesta.status()}`).toBe(true);
      break;
    }
    suspendida = await sembrarAcademiaSuspendida(superadmin.request);
    contextos.set('SUPERADMIN', superadmin);
    const nuevo = await abrirSesion(browser, baseURL, recepcion.datos.nombreCorto, recepcion.datos.cuentas.NUEVO.dni);
    contextos.set('NUEVO', nuevo);
    guardarSiembra('021d', {
      suspendida,
      sesiones: { SUPERADMIN: await superadmin.storageState(), NUEVO: await nuevo.storageState() },
    });
  });

  test.afterEach(async () => {
    for (const contexto of abiertos.splice(0)) await contexto.close().catch(() => undefined);
  });

  test.afterAll(async () => {
    for (const contexto of contextos.values()) await contexto.close().catch(() => undefined);
    await publicoApi?.dispose().catch(() => undefined);
  });

  const nombreCorto = () => recepcion.datos.nombreCorto;
  const rutaDeInscripcion = () => `/a/${nombreCorto()}/inscripcion`;

  interface PaginaPublica {
    page: Page;
    /** Las peticiones del navegador que no fueron a este origen (la prueba espera que no haya ninguna). */
    ajenas: string[];
  }

  /** Una página de un visitante sin sesión (contexto nuevo, movimiento reducido), con la cookie de recepción en sus peticiones de `/api/a/**` salvo que no se pida. */
  async function paginaPublica(
    browser: import('@playwright/test').Browser,
    baseURL: string | undefined,
    opciones: { cookie?: boolean } = {},
  ): Promise<PaginaPublica> {
    const contexto = await browser.newContext(opcionesDeContexto(baseURL));
    abiertos.push(contexto);
    const ajenas: string[] = [];
    contexto.on('request', (peticion) => {
      const direccion = new URL(peticion.url());
      if (['data:', 'blob:', 'about:'].includes(direccion.protocol)) return;
      if (direccion.origin !== origen) ajenas.push(peticion.url());
    });
    const page = await contexto.newPage();
    if (opciones.cookie ?? true) await conCookieDeRecepcion(page, cookieDeRecepcion);
    return { page, ajenas };
  }

  /** Una página de una de las sesiones guardadas (`SUPERADMIN`, `NUEVO` o el DNI de recepción). */
  async function paginaConSesion(clave: string): Promise<Page> {
    const contexto = contextos.get(clave);
    if (!contexto) throw new Error(`no hay sesión de ${clave}`);
    const page = await contexto.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    return page;
  }

  /**
   * `revisarZona` empieza su recorrido con Tab desde `main`, que en las páginas públicas no es enfocable: con el foco en el `h2` del paso o en el campo con error, Tab no
   * vuelve a los controles de arriba. Se le da a `main` un `tabindex="-1"` (no entra en el orden de Tab ni cambia ningún control) y se lleva el foco ahí antes de medir.
   */
  async function medir(page: Page, zona: string, etiqueta: string) {
    if (zona === 'main') {
      await page.evaluate(() => {
        const principal = document.querySelector('main');
        if (!principal) return;
        if (!principal.hasAttribute('tabindex')) principal.setAttribute('tabindex', '-1');
        principal.focus();
      });
    }
    await revisarZona(page, zona, etiqueta);
  }

  const solicitudEn = (estado: (typeof ESTADOS_DE_SEGUIMIENTO)[number]) => recepcion.datos.seguimientos[estado]!;

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Páginas públicas y de ingreso: axe, 44 px, anillo de 3 px, sin desborde, sin animaciones y todas las peticiones al mismo origen (criterios 152 a 156).
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  interface PantallaPublica {
    nombre: string;
    ruta: () => string;
    /** Llegar al estado de la pantalla (una consulta hecha, un error a la vista) y esperar a que esté completa. */
    preparar: (page: Page) => Promise<void>;
    cookie?: boolean;
  }

  const titulo1 = (nombre: string | RegExp) => async (page: Page) => {
    await expect(page.getByRole('heading', { level: 1, name: nombre })).toBeVisible({ timeout: 15_000 });
  };

  async function consultarPorCodigo(page: Page, estado: (typeof ESTADOS_DE_SEGUIMIENTO)[number], conDniAjeno: boolean) {
    const solicitud = solicitudEn(estado);
    await page.getByLabel('Código de la solicitud').fill(solicitud.codigo);
    await page.getByLabel('DNI', { exact: true }).fill(conDniAjeno ? dniInventado() : solicitud.dni);
    await page.getByRole('button', { name: 'Consultar', exact: true }).click({ timeout: 5000 });
    if (conDniAjeno) {
      await expect(
        page.getByRole('alert').filter({ hasText: 'No encontramos una solicitud con ese código y ese DNI' }),
      ).toBeVisible({ timeout: 15_000 });
    } else {
      await expect(page.getByRole('article', { name: 'Tu solicitud' })).toBeVisible({ timeout: 15_000 });
    }
  }

  const PANTALLAS_PUBLICAS: readonly PantallaPublica[] = [
    { nombre: 'inicio', ruta: () => '/', preparar: titulo1('Mybra Tech') },
    { nombre: 'página no encontrada', ruta: () => '/esta-pagina-no-existe', preparar: titulo1(/./) },
    { nombre: 'ingreso de la academia', ruta: () => `/a/${nombreCorto()}/ingresar`, preparar: titulo1(/./) },
    {
      nombre: 'ingreso de una academia suspendida',
      ruta: () => `/a/${suspendida.nombreCorto}/ingresar`,
      preparar: titulo1(/./),
    },
    {
      // Credenciales que no existen: un solo intento fallido, sin tocar ninguna cuenta real y sin la cookie de recepción.
      nombre: 'ingreso de la academia con un error',
      ruta: () => `/a/${nombreCorto()}/ingresar`,
      cookie: false,
      preparar: async (page) => {
        await page.getByLabel('DNI', { exact: true }).fill(dniInventado());
        await page.getByLabel('Contraseña', { exact: true }).fill('Clave-incorrecta-123');
        await pulsarIngresar(page);
        await expect(page.getByRole('alert').first()).toBeVisible({ timeout: 10_000 });
      },
    },
    { nombre: 'ingreso de la plataforma', ruta: () => '/plataforma/ingresar', preparar: titulo1(/./) },
    {
      nombre: 'ingreso de la plataforma con un error',
      ruta: () => '/plataforma/ingresar',
      preparar: async (page) => {
        await page.getByLabel('Correo').fill('nadie@ejemplo.pe');
        await page.getByLabel('Contraseña', { exact: true }).fill('Clave-incorrecta-123');
        await pulsarIngresar(page);
        await expect(page.getByRole('alert').first()).toBeVisible({ timeout: 10_000 });
      },
    },
    {
      nombre: 'inscripción (primer paso)',
      ruta: rutaDeInscripcion,
      preparar: async (page) => {
        await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible({ timeout: 15_000 });
        await expect(page.getByRole('navigation', { name: 'Avance de la inscripción' })).toBeVisible();
      },
    },
    {
      nombre: 'consulta de la solicitud',
      ruta: () => `/a/${nombreCorto()}/solicitud`,
      preparar: titulo1('Consulta tu solicitud'),
    },
    {
      nombre: 'consulta con la vista reducida (solicitud cancelada)',
      ruta: () => `/a/${nombreCorto()}/solicitud`,
      preparar: (page) => consultarPorCodigo(page, 'CANCELADA', false),
    },
    {
      nombre: 'consulta con un DNI que no es el de la solicitud',
      ruta: () => `/a/${nombreCorto()}/solicitud`,
      preparar: (page) => consultarPorCodigo(page, 'CANCELADA', true),
    },
    {
      nombre: 'seguimiento con un enlace que no existe',
      ruta: () => `/a/${nombreCorto()}/solicitud/token-que-no-existe`,
      preparar: async (page) => {
        await expect(
          page.getByRole('alert').filter({ hasText: 'No encontramos una solicitud con ese enlace' }),
        ).toBeVisible({ timeout: 15_000 });
      },
    },
  ];

  test.describe('pantallas públicas y de ingreso: axe, 44 px, foco de 3 px, sin desborde, sin animaciones y mismo origen', () => {
    for (const pantalla of PANTALLAS_PUBLICAS) {
      for (const ancho of ANCHOS) {
        test(`${pantalla.nombre} a ${ancho} px`, async ({ browser, baseURL }) => {
          // El ingreso con un error cuenta contra el límite de 10 por minuto: si lo alcanza, `pulsarIngresar` espera la ventana.
          test.setTimeout(120_000);
          const { page, ajenas } = await paginaPublica(browser, baseURL, { cookie: pantalla.cookie });
          await abrir(page, pantalla.ruta(), ancho);
          await pantalla.preparar(page);
          await medir(page, 'main', `${pantalla.nombre} · ${ancho} px`);
          expect(ajenas, `${pantalla.nombre} · ${ancho} px: peticiones a otro origen`).toEqual([]);
        });
      }
    }
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // El seguimiento en cada estado alcanzado: las mismas comprobaciones y, además, el token no está a la vista y la página declara `no-referrer` (criterio 156).
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  /** Las partes de la página donde el token no puede aparecer: texto, título, atributos `title` y `aria-label`, almacenamiento y cookies. */
  async function dondeApareceElToken(page: Page, token: string): Promise<string[]> {
    const enLaPagina = await page.evaluate((buscado) => {
      const donde: string[] = [];
      if (document.body.innerText.includes(buscado)) donde.push('el texto de la página');
      if (document.title.includes(buscado)) donde.push('el título');
      for (const e of document.querySelectorAll('[title], [aria-label]')) {
        const texto = `${e.getAttribute('title') ?? ''} ${e.getAttribute('aria-label') ?? ''}`;
        if (texto.includes(buscado)) donde.push(`un atributo de <${e.tagName.toLowerCase()}>`);
      }
      const almacenes: [string, Storage][] = [
        ['localStorage', localStorage],
        ['sessionStorage', sessionStorage],
      ];
      for (const [nombre, almacen] of almacenes) {
        for (let i = 0; i < almacen.length; i += 1) {
          const clave = almacen.key(i) ?? '';
          if (clave.includes(buscado) || (almacen.getItem(clave) ?? '').includes(buscado)) donde.push(nombre);
        }
      }
      if (document.cookie.includes(buscado)) donde.push('document.cookie');
      return donde;
    }, token);
    const cookies = await page.context().cookies();
    if (cookies.some((cookie) => cookie.name.includes(token) || cookie.value.includes(token)))
      enLaPagina.push('las cookies');
    return enLaPagina;
  }

  test.describe('seguimiento en cada estado: pantalla, token fuera de la vista y no-referrer', () => {
    for (const estado of ESTADOS_DE_SEGUIMIENTO) {
      for (const ancho of ANCHOS) {
        test(`${estado} a ${ancho} px`, async ({ browser, baseURL }) => {
          const solicitud = solicitudEn(estado);
          const { page, ajenas } = await paginaPublica(browser, baseURL);
          await abrir(page, `/a/${nombreCorto()}/solicitud/${solicitud.token}`, ancho);
          const vista = page.getByRole('article', { name: 'Tu solicitud' });
          await expect(vista).toBeVisible({ timeout: 15_000 });
          await expect(vista.getByText(TITULO_DEL_ESTADO[estado], { exact: true }).first()).toBeVisible();
          await medir(page, 'main', `seguimiento ${estado} · ${ancho} px`);
          expect(
            await dondeApareceElToken(page, solicitud.token),
            `seguimiento ${estado}: dónde aparece el token`,
          ).toEqual([]);
          await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
          expect(new URL(page.url()).search, 'la dirección no lleva el token como búsqueda').toBe('');
          expect(ajenas, `seguimiento ${estado} · ${ancho} px: peticiones a otro origen`).toEqual([]);
        });
      }
    }
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Cambiar contraseña: obligatorio (cuenta recién creada) y voluntario (administrador).
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  test.describe('cambiar contraseña: obligatorio y voluntario', () => {
    const CASOS = [
      { nombre: 'obligatorio (cuenta nueva)', sesion: () => 'NUEVO' },
      { nombre: 'voluntario (administrador)', sesion: () => recepcion.datos.cuentas.ADMIN.dni },
    ] as const;
    for (const caso of CASOS) {
      for (const ancho of ANCHOS) {
        test(`${caso.nombre} a ${ancho} px`, async () => {
          const page = await paginaConSesion(caso.sesion());
          await abrir(page, '/cambiar-clave', ancho);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          await medir(page, 'main', `cambiar contraseña ${caso.nombre} · ${ancho} px`);
          await page.close();
        });
      }
    }
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Plataforma: la lista de academias y sus siete diálogos, abiertos sin enviar.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  /** Espera a que el diálogo con ese nombre esté a la vista y haya terminado de cargar lo suyo. */
  async function esperarElDialogo(page: Page, nombre: string | RegExp) {
    await expect(page.getByRole('dialog', { name: nombre })).toBeVisible({ timeout: 10_000 });
    await page.waitForFunction(
      (selector) => {
        const abierto = document.querySelector(selector);
        return abierto !== null && !/Cargando|Revisando|Calculando|Consultando/.test(abierto.textContent ?? '');
      },
      DIALOGO,
      { timeout: 15_000 },
    );
  }

  interface DialogoDePlataforma {
    nombre: string;
    abrir: (page: Page) => Promise<void>;
  }

  const nombreDeLaAcademia = () => recepcion.datos.nombreAcademia;

  async function abrirAdministradores(page: Page) {
    await page
      .getByRole('button', { name: `Administradores de ${nombreDeLaAcademia()}`, exact: true })
      .click({ timeout: 8000 });
    await esperarElDialogo(page, `Administradores de ${nombreDeLaAcademia()}`);
    await expect(
      page
        .getByRole('dialog')
        .getByRole('button', { name: /^Restablecer contraseña de / })
        .first(),
    ).toBeVisible({
      timeout: 10_000,
    });
  }

  const DIALOGOS_DE_PLATAFORMA: readonly DialogoDePlataforma[] = [
    {
      nombre: 'nueva academia',
      abrir: async (page) => {
        await page.getByRole('button', { name: 'Nueva academia', exact: true }).first().click({ timeout: 8000 });
        await esperarElDialogo(page, /./);
      },
    },
    {
      nombre: 'suspender',
      abrir: async (page) => {
        await page
          .getByRole('button', { name: `Suspender ${nombreDeLaAcademia()}`, exact: true })
          .click({ timeout: 8000 });
        await esperarElDialogo(page, `Suspender ${nombreDeLaAcademia()}`);
      },
    },
    {
      nombre: 'reactivar',
      abrir: async (page) => {
        await page
          .getByRole('button', { name: `Reactivar ${suspendida.nombre}`, exact: true })
          .click({ timeout: 8000 });
        await esperarElDialogo(page, `Reactivar ${suspendida.nombre}`);
      },
    },
    {
      nombre: 'límite de alumnos',
      abrir: async (page) => {
        await page
          .getByRole('button', { name: `Límite de alumnos de ${nombreDeLaAcademia()}`, exact: true })
          .click({ timeout: 8000 });
        await esperarElDialogo(page, `Límite de alumnos de ${nombreDeLaAcademia()}`);
        // El campo aparece cuando llega el valor actual: antes no hay nada que medir.
        await expect(page.getByRole('dialog').getByLabel('Límite de alumnos activos')).toBeVisible({ timeout: 10_000 });
      },
    },
    { nombre: 'administradores', abrir: abrirAdministradores },
    {
      nombre: 'nuevo administrador',
      abrir: async (page) => {
        await abrirAdministradores(page);
        await page.getByRole('button', { name: 'Nuevo administrador', exact: true }).click({ timeout: 5000 });
        await esperarElDialogo(page, `Nuevo administrador de ${nombreDeLaAcademia()}`);
      },
    },
    {
      nombre: 'restablecer contraseña',
      abrir: async (page) => {
        await abrirAdministradores(page);
        await page
          .getByRole('dialog')
          .getByRole('button', { name: /^Restablecer contraseña de / })
          .first()
          .click({ timeout: 5000 });
        await esperarElDialogo(page, /^Restablecer contraseña de /);
      },
    },
  ];

  test.describe('plataforma: lista de academias y diálogos abiertos (sin enviar)', () => {
    for (const ancho of ANCHOS) {
      test(`lista de academias a ${ancho} px`, async () => {
        const page = await paginaConSesion('SUPERADMIN');
        await abrir(page, '/plataforma/academias', ancho);
        await expect(page.getByRole('heading', { level: 1, name: 'Academias' })).toBeVisible();
        await expect(page.getByRole('button', { name: `Reactivar ${suspendida.nombre}`, exact: true })).toBeVisible();
        await medir(page, 'main', `plataforma · lista de academias · ${ancho} px`);
        await page.close();
      });

      for (const dialogo of DIALOGOS_DE_PLATAFORMA) {
        test(`diálogo «${dialogo.nombre}» a ${ancho} px`, async () => {
          const page = await paginaConSesion('SUPERADMIN');
          await abrir(page, '/plataforma/academias', ancho);
          await expect(page.getByRole('heading', { level: 1, name: 'Academias' })).toBeVisible();
          await dialogo.abrir(page);
          await expect(page.locator(DIALOGO), 'un solo diálogo a la vista').toHaveCount(1);
          await page.evaluate(() => document.fonts.ready);
          await medir(page, DIALOGO, `plataforma · ${dialogo.nombre} · ${ancho} px`);
          await page.close();
        });
      }
    }
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // La inscripción: cada paso, el resumen y la confirmación, en los tres anchos, y el recorrido con Tab a 360 px.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  /** Recorre los pasos llenándolos y llama a `alLlegar` en cada uno antes de pasar al siguiente; termina en `hasta` (sin pasar de él). */
  async function recorrer(
    page: Page,
    persona: PersonaDeLaInscripcion,
    alLlegar: (paso: PasoDeInscripcion) => Promise<void>,
    hasta: PasoDeInscripcion = 'resumen',
  ) {
    await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible({ timeout: 15_000 });
    const pasos = pasosDelRecorrido(persona.menor);
    for (const [indice, paso] of pasos.entries()) {
      await esperarElPaso(page, paso);
      await alLlegar(paso);
      if (paso === hasta) return;
      await llenarElPaso(page, paso, persona);
      await pasarAlPaso(page, pasos[indice + 1]!);
    }
  }

  const personaAdulta = (): PersonaDeLaInscripcion => ({
    menor: false,
    dni: dniInventado(),
    dniDelApoderado: dniInventado(),
  });
  const personaMenor = (): PersonaDeLaInscripcion => ({
    menor: true,
    dni: dniInventado(),
    dniDelApoderado: dniInventado(),
  });

  test.describe('inscripción: pasos, resumen y confirmación', () => {
    for (const ancho of ANCHOS) {
      test(`adulto a ${ancho} px: «¿A quién inscribes?», datos (con errores), ficha, plan, foto, resumen y confirmación`, async ({
        browser,
        baseURL,
      }) => {
        test.setTimeout(300_000);
        // El plan pregunta siempre desde qué mes (039, criterio 49): se miden los meses y, desde el día 15, el mensaje del mes en curso.
        const { page, ajenas } = await paginaPublica(browser, baseURL);
        await abrir(page, rutaDeInscripcion(), ancho);
        const persona = personaAdulta();
        await recorrer(
          page,
          persona,
          async (paso) => {
            if (paso === 'datos') {
              // Los mensajes de error junto a cada campo, con «Siguiente» pulsado en vacío.
              await page.getByRole('button', { name: 'Siguiente', exact: true }).click({ timeout: 5000 });
              await expect(page.getByRole('alert').first()).toBeVisible({ timeout: 5000 });
              await medir(page, 'main', `inscripción · datos con errores · ${ancho} px`);
            }
            if (paso === 'plan') {
              // El plan se mide ya elegido (con sus clases marcadas), que es lo que más cambia en la pantalla.
              await medir(page, 'main', `inscripción · plan sin elegir · ${ancho} px`);
              await llenarElPaso(page, 'plan', persona);
            }
            await medir(page, 'main', `inscripción · ${TITULO_DEL_PASO_DE_LA_PRUEBA[paso]} · ${ancho} px`);
          },
          'resumen',
        );
        await page
          .getByRole('checkbox', { name: 'Acepto el tratamiento de datos personales' })
          .check({ timeout: 5000 });
        await page.getByRole('checkbox', { name: 'Acepto el deslinde de responsabilidad' }).check({ timeout: 5000 });
        await page.getByRole('button', { name: 'Enviar inscripción', exact: true }).click({ timeout: 5000 });
        await expect(page.getByRole('heading', { level: 1, name: 'Tu solicitud quedó registrada' })).toBeVisible({
          timeout: 20_000,
        });
        await medir(page, 'main', `inscripción · confirmación · ${ancho} px`);
        expect(ajenas, `inscripción · ${ancho} px: peticiones a otro origen`).toEqual([]);
      });

      test(`menor de edad a ${ancho} px: «Apoderado» y resumen`, async ({ browser, baseURL }) => {
        test.setTimeout(240_000);
        const { page } = await paginaPublica(browser, baseURL);
        await abrir(page, rutaDeInscripcion(), ancho);
        await recorrer(page, personaMenor(), async (paso) => {
          if (paso !== 'apoderado' && paso !== 'resumen') return;
          await medir(page, 'main', `inscripción de un menor · ${TITULO_DEL_PASO_DE_LA_PRUEBA[paso]} · ${ancho} px`);
        });
      });
    }
  });

  test('a 360 px, recorrida con Tab, ningún control de la inscripción queda debajo de la barra pegada de «Atrás» y «Siguiente»', async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(300_000);
    const { page } = await paginaPublica(browser, baseURL);
    await abrir(page, rutaDeInscripcion(), 360);
    const fallas: string[] = [];
    const revisarConTab = async (paso: PasoDeInscripcion) => {
      fallas.push(...(await controlesBajoLaBarra(page, TITULO_DEL_PASO_DE_LA_PRUEBA[paso])));
    };
    await recorrer(page, personaAdulta(), async (paso) => {
      if (paso === 'plan') await llenarElPaso(page, 'plan', personaAdulta());
      await revisarConTab(paso);
    });
    // El paso «Apoderado» solo existe para un menor (y su ficha, que le sigue, tiene la casilla del contacto). La primera recorrida dejó un borrador en la sesión de la pestaña (D-41): se sale de la
    // inscripción (al salir guarda lo pendiente) y se borra el almacenamiento, para que la segunda empiece en «¿A quién inscribes?» y no restaurada.
    await page.goto('/');
    await page.evaluate(() => sessionStorage.clear());
    await page.goto(rutaDeInscripcion());
    await recorrer(page, personaMenor(), revisarConTab, 'ficha');
    expect(fallas).toEqual([]);
  });

  test('control: sin la preferencia de movimiento reducido, las tarjetas de «/» sí se animan (la comprobación de «sin animaciones» no es vacía)', async ({
    browser,
    baseURL,
  }) => {
    const { page } = await paginaPublica(browser, baseURL);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.setViewportSize({ width: 1280, height: ALTO });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(
      await page.evaluate(() => document.getAnimations().length),
      'animaciones que existen sin la preferencia',
    ).toBeGreaterThan(0);
  });
});

/** Los títulos de los pasos para las etiquetas de las comprobaciones (los mismos de la web). */
const TITULO_DEL_PASO_DE_LA_PRUEBA: Readonly<Record<PasoDeInscripcion, string>> = {
  quien: '¿A quién inscribes?',
  datos: 'datos personales',
  ficha: 'ficha médica',
  apoderado: 'apoderado',
  plan: 'plan y horario',
  foto: 'foto',
  resumen: 'resumen',
};

/**
 * Recorre con `Tab` el paso de la inscripción y devuelve los controles que, ya enfocados, quedan por debajo del borde superior de la barra pegada de «Atrás» y «Siguiente»
 * (criterio 152): `bottom` del control contra el `top` de la barra. Los de la propia barra no cuentan. También exige que la barra esté pegada (`position: sticky`) en el celular.
 */
async function controlesBajoLaBarra(page: Page, etiqueta: string): Promise<string[]> {
  const pegada = await page.evaluate(() => {
    const barra = document.querySelector('form button[type="submit"]')?.parentElement;
    return barra ? getComputedStyle(barra).position : 'sin barra';
  });
  const fallas: string[] = [];
  if (pegada !== 'sticky')
    fallas.push(`${etiqueta}: la barra de acciones es «${pegada}» y debería estar pegada (sticky) en el celular`);
  await page.evaluate(() => {
    const principal = document.querySelector('main');
    if (!principal) return;
    if (!principal.hasAttribute('tabindex')) principal.setAttribute('tabindex', '-1');
    principal.focus();
  });
  const vistos = new Set<string>();
  for (let paso = 0; paso < 80; paso += 1) {
    await page.keyboard.press('Tab');
    const foco = await page.evaluate(async () => {
      const e = document.activeElement as HTMLElement | null;
      const barra = document.querySelector('form button[type="submit"]')?.parentElement;
      if (!e || !barra || !e.closest('main')) return null;
      // Como en `fallasDelAnillo`: con la máquina cargada, el desplazamiento llega unos cuadros después del `Tab`. Si sigue tapado, falla.
      const tapado = () => e.getBoundingClientRect().bottom > barra.getBoundingClientRect().top + 1;
      for (let cuadro = 0; cuadro < 20 && !barra.contains(e) && tapado(); cuadro += 1) {
        await new Promise((resolver) => requestAnimationFrame(resolver));
      }
      const caja = e.getBoundingClientRect();
      return {
        id: `${e.tagName}:${e.getAttribute('name') ?? e.getAttribute('id') ?? e.textContent?.trim().slice(0, 30) ?? ''}:${caja.top.toFixed(0)}:${caja.left.toFixed(0)}`,
        nombre: (e.getAttribute('aria-label') ?? e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40),
        enLaBarra: barra.contains(e),
        fondo: caja.bottom,
        arribaDeLaBarra: barra.getBoundingClientRect().top,
      };
    });
    if (!foco) break;
    if (vistos.has(foco.id) && foco.enLaBarra) break;
    vistos.add(foco.id);
    if (!foco.enLaBarra && foco.fondo > foco.arribaDeLaBarra + 1) {
      fallas.push(
        `${etiqueta}: «${foco.nombre}» enfocado con Tab llega a ${foco.fondo.toFixed(0)} px y la barra empieza en ${foco.arribaDeLaBarra.toFixed(0)} px`,
      );
    }
  }
  return fallas;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// Entrega 021e (spec-021e, criterios 191 y 197 a 200; DT-84): administración, configuración, selector de archivo y ticket.
//
// Parte de la academia de recepción (la misma de las 021b a 021d: la otra clase de las 11:00, el cambio de nivel pendiente, los dos cierres, los pagos a entrenadores, el usuario
// inactivo y el cobro en efectivo con su ticket) y le suma, con la sesión del administrador (`sembrar-021e.ts`), una clase inactiva, una clase con el entrenador inactivo y datos
// largos sin espacios. NO gasta ninguna inscripción pública (el límite de 10 por hora y por conexión es de toda la corrida): las páginas públicas mandan sus peticiones con la cookie de
// recepción. Nada se confirma: los diálogos se abren y se cierran sin enviar y el 409 del cupo se responde en el navegador con `page.route`, sin llegar al servidor.
//
// Nada depende de la hora del día: los días de la grilla se recorren todos y las comprobaciones comparan contra lo que la API tiene, no contra «hoy».
// ---------------------------------------------------------------------------------------------------------------------------------------------------

const NOMBRES_DE_LOS_DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'] as const;
/** El anillo de foco y el borde de error de la guía, tal como los calcula el navegador. */
const AQUA_PROFUNDO = 'rgb(11, 122, 126)';
const ERROR = 'rgb(180, 35, 24)';

test.describe('021e: administración, configuración, selector de archivo y ticket (criterios 191 y 197 a 200)', () => {
  test.describe.configure({ timeout: 90_000 });

  let recepcion: Recepcion;
  let propios: DatosDe021e;
  let publicoApi: APIRequestContext;
  let adminApi: APIRequestContext;
  let cookieDeRecepcion = '';
  const contextos = new Map<string, BrowserContext>();
  const abiertos: BrowserContext[] = [];

  test.beforeAll(async ({ browser, baseURL, playwright }, testInfo) => {
    testInfo.setTimeout(300_000);
    publicoApi = await playwright.request.newContext({ baseURL });
    const guardada = leerSiembra<{ recepcion: Recepcion; sesiones: Record<string, EstadoDeSesion> }>('recepcion');
    if (guardada) {
      // La misma academia y las mismas sesiones que las 021b a 021d (o de un trabajador anterior): sin sembrar de nuevo.
      recepcion = guardada.recepcion;
      for (const [dni, estado] of Object.entries(guardada.sesiones)) {
        contextos.set(dni, await browser.newContext({ ...opcionesDeContexto(baseURL), storageState: estado }));
      }
    } else {
      const entrar = async (nombreCorto: string, dni: string): Promise<APIRequestContext> => {
        const existente = contextos.get(dni);
        if (existente) return existente.request;
        const contexto = await abrirSesion(browser, baseURL, nombreCorto, dni);
        contextos.set(dni, contexto);
        return contexto.request;
      };
      recepcion = await sembrarRecepcion(publicoApi, entrar);
      await entrar(recepcion.datos.nombreCorto, recepcion.datos.cuentas.ADMIN.dni);
      await entrar(recepcion.datos.nombreCorto, recepcion.datos.cuentas.SECRETARIA.dni);
      const estados: Record<string, EstadoDeSesion> = {};
      for (const rol of ROLES_DE_RECEPCION) {
        const dni = recepcion.datos.cuentas[rol].dni;
        estados[dni] = await contextos.get(dni)!.storageState();
      }
      guardarSiembra('recepcion', { recepcion, sesiones: estados });
    }
    const adminDni = recepcion.datos.cuentas.ADMIN.dni;
    adminApi = contextos.get(adminDni)!.request;
    cookieDeRecepcion = cabeceraDeCookie(await contextos.get(adminDni)!.storageState());

    const propia = leerSiembra<{ propios: DatosDe021e; sesiones: Record<string, EstadoDeSesion> }>('021e');
    if (propia) {
      propios = propia.propios;
      for (const [clave, estado] of Object.entries(propia.sesiones)) {
        contextos.set(clave, await browser.newContext({ ...opcionesDeContexto(baseURL), storageState: estado }));
      }
    } else {
      propios = await sembrarLa021e(adminApi, recepcion);
      const entrenadorDni = recepcion.datos.cuentas.ENTRENADOR.dni;
      const entrenador = await abrirSesion(browser, baseURL, recepcion.datos.nombreCorto, entrenadorDni);
      contextos.set(entrenadorDni, entrenador);
      guardarSiembra('021e', { propios, sesiones: { [entrenadorDni]: await entrenador.storageState() } });
    }
    await exigirDatosDeLa021e(adminApi, recepcion, propios);
  });

  test.afterEach(async () => {
    for (const contexto of abiertos.splice(0)) await contexto.close().catch(() => undefined);
  });

  test.afterAll(async () => {
    for (const contexto of contextos.values()) await contexto.close().catch(() => undefined);
    await publicoApi?.dispose().catch(() => undefined);
  });

  type RolDe021e = RolDeRecepcion | 'ENTRENADOR';

  async function paginaDe021e(rol: RolDe021e, movimientoReducido = true): Promise<Page> {
    const contexto = contextos.get(recepcion.datos.cuentas[rol].dni);
    if (!contexto) throw new Error(`no hay sesión de ${rol}`);
    const page = await contexto.newPage();
    await page.emulateMedia({ reducedMotion: movimientoReducido ? 'reduce' : 'no-preference' });
    return page;
  }

  /** Una página de un visitante sin sesión, con la cookie de recepción en sus peticiones de `/api/a/**` (no gasta los límites de la API pública). */
  async function paginaPublica(
    browser: import('@playwright/test').Browser,
    baseURL: string | undefined,
  ): Promise<Page> {
    const contexto = await browser.newContext(opcionesDeContexto(baseURL));
    abiertos.push(contexto);
    const page = await contexto.newPage();
    await conCookieDeRecepcion(page, cookieDeRecepcion);
    return page;
  }

  async function abrirPantalla(page: Page, ruta: string, ancho: number) {
    await abrir(page, ruta, ancho);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator(MENU)).toBeVisible();
  }

  /** El foco en `main` (no enfocable en las páginas públicas): `Tab` empieza desde ahí. */
  async function enfocarMain(page: Page) {
    await page.evaluate(() => {
      const principal = document.querySelector('main');
      if (!principal) return;
      if (!principal.hasAttribute('tabindex')) principal.setAttribute('tabindex', '-1');
      principal.focus();
    });
  }

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterios 197 a 200 en cada pantalla de la entrega: axe, 44 px, anillo de 3 px, sin desborde y sin animaciones con movimiento reducido.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  interface PantallaDe021e {
    nombre: string;
    roles: readonly RolDe021e[];
    ruta: (datos: Recepcion['datos']) => string;
    /** Llegar al estado que se mide (una sección abierta, una persona encontrada) antes de medir. */
    preparar?: (page: Page, datos: Recepcion['datos']) => Promise<void>;
  }

  const RUTA_DEL_CIERRE = (d: Recepcion['datos']) => `/panel/cierres/${d.cierreId}`;

  const PANTALLAS_DE_LA_021E: readonly PantallaDe021e[] = [
    { nombre: 'usuarios', roles: ['ADMIN'], ruta: () => '/panel/usuarios' },
    // 036a, criterio 19: la lista con las operaciones que dejó la siembra por la API.
    { nombre: 'auditoría', roles: ['ADMIN'], ruta: () => '/panel/auditoria' },
    { nombre: 'restablecer contraseña', roles: ['ADMIN', 'SECRETARIA'], ruta: () => '/panel/restablecer' },
    {
      nombre: 'restablecer contraseña con la persona encontrada',
      roles: ['ADMIN'],
      ruta: () => '/panel/restablecer',
      preparar: async (page, d) => {
        await page.getByLabel('DNI de la persona').fill(d.cuentas.NUEVO.dni);
        await page.getByRole('button', { name: 'Buscar', exact: true }).click({ timeout: 5000 });
        await expect(page.getByRole('region', { name: 'Persona encontrada' })).toBeVisible({ timeout: 10_000 });
      },
    },
    { nombre: 'configuración', roles: ['ADMIN'], ruta: () => '/panel/configuracion' },
    { nombre: 'planes', roles: ['ADMIN'], ruta: () => '/panel/planes' },
    { nombre: 'clases y horarios', roles: ['ADMIN'], ruta: () => '/panel/clases' },
    { nombre: 'días de cierre', roles: ['ADMIN'], ruta: () => '/panel/cierres' },
    {
      nombre: 'días de cierre con «Registrar un cierre» abierto',
      roles: ['ADMIN'],
      ruta: () => '/panel/cierres',
      preparar: async (page) => abrirElFormularioDeCierre(page),
    },
    { nombre: 'detalle del cierre', roles: ['ADMIN'], ruta: RUTA_DEL_CIERRE },
    {
      nombre: 'aprobaciones con un cambio de nivel',
      roles: ['ADMIN', 'SECRETARIA'],
      ruta: () => '/panel/aprobaciones',
    },
    { nombre: 'pagos a entrenadores', roles: ['ADMIN'], ruta: () => '/panel/pagos-entrenadores' },
  ];

  test.describe('pantallas: axe, 44 px, foco de 3 px, sin desborde y sin animaciones con movimiento reducido', () => {
    for (const pantalla of PANTALLAS_DE_LA_021E) {
      for (const rol of pantalla.roles) {
        for (const ancho of ANCHOS) {
          test(`${rol} a ${ancho} px: ${pantalla.nombre}`, async () => {
            const page = await paginaDe021e(rol);
            await abrirPantalla(page, pantalla.ruta(recepcion.datos), ancho);
            await pantalla.preparar?.(page, recepcion.datos);
            await revisarZona(page, 'main', `${rol} · ${pantalla.nombre} · ${ancho} px`);
            await page.close();
          });
        }
      }
    }
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterio 198: cada diálogo de la entrega, abierto y sin confirmar, con los mismos criterios dentro del diálogo.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  interface DialogoDe021e {
    nombre: string;
    ruta: (datos: Recepcion['datos']) => string;
    abrir: (page: Page, datos: Recepcion['datos']) => Promise<void>;
  }

  /** Abre la primera operación de la lista con el detalle de una edición de alumno y sus datos anteriores respondidos en el navegador, sin llegar al servidor. */
  async function abrirUnaEdicionSimulada(page: Page) {
    const alumno = {
      id: '00000000-0000-4000-8000-000000000901',
      nombres: 'Camila',
      apellidos: 'Huaman',
      inactivo: false,
    };
    const largo = 'SinEspaciosNiGuiones'.repeat(6);
    await page.route(/\/api\/auditoria\/[0-9a-f-]{36}$/, (ruta) =>
      ruta.fulfill({
        json: {
          id: ruta.request().url().split('/').pop(),
          fechaHora: '2027-03-08T22:20:00.000Z',
          quien: { nombre: 'Rosa Alvarez', rol: 'Secretaria', inactivo: false },
          tipo: 'Datos del alumno',
          operacion: 'Editó los datos de un alumno',
          sobre: null,
          alumno,
          ip: '190.1.2.3',
          datos: [{ dato: 'Campos cambiados', despues: 'Celular del apoderado, Dirección, Alergias, Medicamentos' }],
          motivo: null,
          hayOtrosDatos: false,
          tieneDatosAnteriores: true,
        },
      }),
    );
    await page.route(/\/datos-anteriores$/, (ruta) =>
      ruta.fulfill({
        json: {
          alumno,
          datos: [
            { dato: 'Celular del apoderado', antes: '987 000 111', despues: '987 000 222' },
            { dato: 'Dirección', antes: null, despues: largo },
            { dato: 'Alergias', reservado: true },
            { dato: 'Medicamentos', reservado: true },
          ],
        },
      }),
    );
    await abrirConElBoton(/^\d{2}\/\d{2}\/\d{4}/)(page);
    await expect(page.getByRole('dialog').getByText('Fecha y hora')).toBeVisible();
  }

  const DIALOGOS_DE_LA_021E: readonly DialogoDe021e[] = [
    { nombre: 'nuevo usuario', ruta: () => '/panel/usuarios', abrir: (p) => abrirConElBoton('Nuevo usuario')(p) },
    {
      // Cada fila de la lista empieza por su fecha.
      nombre: 'detalle de una operación de la auditoría',
      ruta: () => '/panel/auditoria',
      abrir: async (p) => {
        await abrirConElBoton(/^\d{2}\/\d{2}\/\d{4}/)(p);
        await expect(p.getByRole('dialog').getByText('Fecha y hora')).toBeVisible();
      },
    },
    // 036b, criterio 30: una edición de alumno, con el botón y con los datos anteriores a la vista (simulados en el navegador, con textos largos sin espacios).
    {
      nombre: 'detalle de una edición de alumno en la auditoría',
      ruta: () => '/panel/auditoria',
      abrir: (p) => abrirUnaEdicionSimulada(p),
    },
    {
      nombre: 'datos anteriores de un alumno en la auditoría',
      ruta: () => '/panel/auditoria',
      abrir: async (p) => {
        await abrirUnaEdicionSimulada(p);
        const dialogo = p.getByRole('dialog');
        await dialogo.getByRole('button', { name: 'Ver datos anteriores', exact: true }).click({ timeout: 5000 });
        await expect(dialogo.getByRole('table', { name: 'Datos anteriores' })).toBeVisible();
      },
    },
    {
      nombre: 'restablecer contraseña (desde usuarios)',
      ruta: () => '/panel/usuarios',
      abrir: (p) => abrirConElBoton(/^Restablecer contraseña de /)(p),
    },
    {
      nombre: 'desactivar a un usuario',
      ruta: () => '/panel/usuarios',
      abrir: (p) => abrirConElBoton(/^Desactivar a /)(p),
    },
    {
      nombre: 'restablecer contraseña (desde restablecer)',
      ruta: () => '/panel/restablecer',
      abrir: (p, d) => abrirElRestablecerPorDni(p, d.cuentas.NUEVO.dni),
    },
    { nombre: 'nuevo plan', ruta: () => '/panel/planes', abrir: (p) => abrirConElBoton('Nuevo plan')(p) },
    { nombre: 'editar plan', ruta: () => '/panel/planes', abrir: (p) => abrirConElBoton(/^Editar el plan /)(p) },
    { nombre: 'nueva clase', ruta: () => '/panel/clases', abrir: (p) => abrirConElBoton('Nueva clase')(p) },
    { nombre: 'editar clase', ruta: () => '/panel/clases', abrir: (p) => abrirEditarClase(p) },
    { nombre: 'anular cierre', ruta: RUTA_DEL_CIERRE, abrir: (p) => abrirConElBoton('Anular cierre')(p) },
    {
      nombre: 'recuperación del cierre',
      ruta: RUTA_DEL_CIERRE,
      abrir: (p) => abrirConElBoton(/^(Asignar|Cambiar) recuperación de /)(p),
    },
    {
      nombre: 'rechazar el cambio de nivel',
      ruta: () => '/panel/aprobaciones',
      abrir: (p) => abrirConElBoton(/^Rechazar el cambio de nivel de /)(p),
    },
    {
      nombre: 'registrar pago',
      ruta: () => '/panel/pagos-entrenadores',
      abrir: (p) => abrirElRegistroDePago(p, false),
    },
    {
      nombre: 'confirmar el pago (con el formulario lleno)',
      ruta: () => '/panel/pagos-entrenadores',
      abrir: (p) => abrirElRegistroDePago(p, true),
    },
    {
      nombre: 'anular pago',
      ruta: () => '/panel/pagos-entrenadores',
      abrir: (p) => abrirConElBoton(/^Anular el pago de /)(p),
    },
  ];

  test.describe('diálogos abiertos (sin confirmar): los mismos criterios dentro del diálogo', () => {
    for (const dialogo of DIALOGOS_DE_LA_021E) {
      for (const ancho of ANCHOS) {
        test(`ADMIN a ${ancho} px: ${dialogo.nombre}`, async () => {
          const page = await paginaDe021e('ADMIN');
          await abrirPantalla(page, dialogo.ruta(recepcion.datos), ancho);
          await dialogo.abrir(page, recepcion.datos);
          await revisarZona(page, DIALOGO, `ADMIN · ${dialogo.nombre} · ${ancho} px`);
          await page.close();
        });
      }
    }
  });

  test.describe('«El cupo es menor que los inscritos» con el 409 simulado en el navegador (DT-84)', () => {
    for (const ancho of ANCHOS) {
      test(`ADMIN a ${ancho} px: el diálogo cumple los criterios, se cierra con «Volver» y nada llega al servidor`, async () => {
        const page = await paginaDe021e('ADMIN');
        await abrirPantalla(page, '/panel/configuracion', ancho);
        const antes: unknown = await (await adminApi.get('/api/configuracion/cupos-por-hora')).json();
        const { putsInterceptados } = await abrirElCupoMenor(page);
        const cupo = page.getByRole('dialog', { name: 'El cupo es menor que los inscritos', exact: true });
        await expect(cupo.getByRole('button', { name: 'Volver', exact: true })).toBeVisible();
        await expect(cupo.getByRole('button', { name: 'Confirmar', exact: true })).toBeVisible();
        // El diálogo no lleva ninguna alerta: el 409 ya se dice con las horas y los inscritos.
        await expect(cupo.getByRole('alert')).toHaveCount(0);
        await revisarZona(page, DIALOGO, `ADMIN · cupo menor · ${ancho} px`);

        await cupo.getByRole('button', { name: 'Volver', exact: true }).click();
        await expect(page.getByRole('dialog', { name: 'El cupo es menor que los inscritos', exact: true })).toHaveCount(
          0,
        );
        // Salió un solo PUT del navegador y lo respondió `page.route`: la API conserva los cupos como estaban.
        expect(putsInterceptados(), 'PUT interceptados').toBe(1);
        expect(
          await (await adminApi.get('/api/configuracion/cupos-por-hora')).json(),
          'los cupos en el servidor no cambiaron',
        ).toEqual(antes);
        await page.close();
      });
    }
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Grilla de clases (criterios 176 a 178 y 198): los seis días con clases (de lunes a sábado, 038a) a 360 px y la tabla en los demás anchos.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  /** Las clases de la API por día de la semana (1 a 6), para comparar con lo que se ve. */
  async function clasesPorDia(): Promise<number[]> {
    const { clases } = (await (await adminApi.get('/api/clases')).json()) as { clases: { diaSemana: number }[] };
    return [1, 2, 3, 4, 5, 6].map((dia) => clases.filter((c) => c.diaSemana === dia).length);
  }

  test('ADMIN a 360 px: el selector de día recorre los seis días y cada uno muestra su columna y sus clases', async () => {
    const page = await paginaDe021e('ADMIN');
    await abrirPantalla(page, '/panel/clases', 360);
    const grupo = page.getByRole('group', { name: 'Día de la semana' });
    await expect(grupo.getByRole('button')).toHaveCount(6);
    const deLaApi = await clasesPorDia();
    for (const [indice, nombre] of NOMBRES_DE_LOS_DIAS.entries()) {
      const boton = grupo.getByRole('button', { name: nombre, exact: true });
      // El nombre completo es el texto que se ve y también el nombre accesible (label-content-name-mismatch).
      await expect(boton).toHaveText(nombre);
      await expect(boton).not.toHaveAttribute('aria-label');
      await boton.click();
      await expect(boton).toHaveAttribute('aria-pressed', 'true');
      for (const otro of NOMBRES_DE_LOS_DIAS.filter((n) => n !== nombre)) {
        await expect(grupo.getByRole('button', { name: otro, exact: true })).toHaveAttribute('aria-pressed', 'false');
      }
      // Solo la columna del día elegido se ve, y con las clases que la API tiene de ese día.
      for (const otro of NOMBRES_DE_LOS_DIAS) {
        const encabezado = page.getByRole('columnheader', { name: otro, exact: true });
        if (otro === nombre) await expect(encabezado).toBeVisible();
        else await expect(encabezado).toBeHidden();
      }
      await expect(page.getByRole('button', { name: /^Editar la clase/ })).toHaveCount(deLaApi[indice] ?? 0);
      await sinDesborde(page);
    }
    await page.close();
  });

  test('ADMIN a 360 px: con otro día elegido, la grilla cumple los criterios (los días con la clase inactiva y la del entrenador inactivo)', async () => {
    const page = await paginaDe021e('ADMIN');
    await abrirPantalla(page, '/panel/clases', 360);
    const grupo = page.getByRole('group', { name: 'Día de la semana' });
    const dias = [propios.claseInactiva.diaSemana, propios.claseConEntrenadorInactivo.diaSemana];
    for (const dia of [...new Set(dias)]) {
      const nombre = NOMBRES_DE_LOS_DIAS[dia - 1]!;
      await grupo.getByRole('button', { name: nombre, exact: true }).click();
      await revisarZona(page, 'main', `ADMIN · clases, ${nombre} · 360 px`);
    }
    // Los dos avisos de la grilla se ven con su texto.
    await grupo
      .getByRole('button', { name: NOMBRES_DE_LOS_DIAS[propios.claseInactiva.diaSemana - 1]!, exact: true })
      .click();
    await expect(page.getByText('Inactiva', { exact: true }).first()).toBeVisible();
    await grupo
      .getByRole('button', {
        name: NOMBRES_DE_LOS_DIAS[propios.claseConEntrenadorInactivo.diaSemana - 1]!,
        exact: true,
      })
      .click();
    await expect(page.getByText('Entrenador inactivo', { exact: true }).first()).toBeVisible();
    await page.close();
  });

  for (const ancho of [768, 1280] as const) {
    test(`ADMIN a ${ancho} px: la grilla muestra los seis días sin el selector y, si no cabe, se desplaza dentro de su contenedor`, async () => {
      const page = await paginaDe021e('ADMIN');
      await abrirPantalla(page, '/panel/clases', ancho);
      await expect(page.getByRole('group', { name: 'Día de la semana' })).toBeHidden();
      for (const nombre of NOMBRES_DE_LOS_DIAS) {
        await expect(page.getByRole('columnheader', { name: nombre, exact: true })).toBeVisible();
      }
      const deLaApi = await clasesPorDia();
      await expect(page.getByRole('button', { name: /^Editar la clase/ })).toHaveCount(
        deLaApi.reduce((suma, n) => suma + n, 0),
      );
      const medidas = await page.evaluate(() => {
        const tabla = document.querySelector('main table') as HTMLElement;
        const contenedor = tabla.parentElement as HTMLElement;
        return {
          tablaAncha: contenedor.scrollWidth,
          contenedorAncho: contenedor.clientWidth,
          overflowX: getComputedStyle(contenedor).overflowX,
          pagina: document.documentElement.scrollWidth,
          ventana: innerWidth,
        };
      });
      expect(medidas.pagina, 'la página no se desplaza').toBeLessThanOrEqual(medidas.ventana);
      if (medidas.tablaAncha > medidas.contenedorAncho) expect(medidas.overflowX).toMatch(/auto|scroll/);
      await page.close();
    });
  }

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Configuración (criterios 170 y 171): dos columnas desde 768 px y la barra de «Guardar cambios».
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  for (const ancho of ANCHOS) {
    test(`ADMIN a ${ancho} px: configuración con ${ancho >= 768 ? 'dos columnas' : 'una columna'} y la barra de «Guardar cambios» ${ancho < 640 ? 'pegada abajo' : 'al final, a la derecha'}`, async () => {
      const page = await paginaDe021e('ADMIN');
      await abrirPantalla(page, '/panel/configuracion', ancho);
      const medidas = await page.evaluate(() => {
        let columnas = 0;
        for (const hijo of document.querySelectorAll('main form fieldset *')) {
          const estilo = getComputedStyle(hijo);
          if (estilo.display !== 'grid') continue;
          columnas = Math.max(columnas, estilo.gridTemplateColumns.split(' ').length);
        }
        const boton = [...document.querySelectorAll('main form button[type="submit"]')].find((b) =>
          /^Guardar/.test(b.textContent ?? ''),
        ) as HTMLElement | undefined;
        const barra = boton?.parentElement;
        const formulario = document.querySelector('main form');
        return {
          columnas,
          barra: barra ? getComputedStyle(barra).position : null,
          botonDerecha: boton?.getBoundingClientRect().right ?? null,
          formularioDerecha: formulario?.getBoundingClientRect().right ?? null,
        };
      });
      if (ancho >= 768) expect(medidas.columnas, 'columnas de campos').toBe(2);
      else expect(medidas.columnas, 'columnas de campos').toBeLessThanOrEqual(1);
      expect(medidas.barra, 'posición de la barra de «Guardar cambios»').toBe(ancho < 640 ? 'sticky' : 'static');
      if (ancho >= 640) {
        expect(Math.abs((medidas.botonDerecha ?? 0) - (medidas.formularioDerecha ?? 0))).toBeLessThanOrEqual(2);
      }
      await page.close();
    });
  }

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterio 198: los nombres, motivos y códigos largos cortan línea dentro de su tarjeta.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  /** Lo que se sale de la caja de su tarjeta (`li` o `article`): una línea por elemento (vacío si no hay). */
  async function desbordesDentroDeLasTarjetas(page: Page): Promise<string[]> {
    return page.evaluate(() => {
      const fallas: string[] = [];
      for (const tarjeta of document.querySelectorAll('main li, main article')) {
        const caja = tarjeta.getBoundingClientRect();
        if (caja.width === 0) continue;
        if (tarjeta.scrollWidth > tarjeta.clientWidth + 1) {
          fallas.push(`la tarjeta desborda por dentro: ${tarjeta.scrollWidth} > ${tarjeta.clientWidth}`);
        }
        for (const hijo of tarjeta.querySelectorAll('*')) {
          const c = hijo.getBoundingClientRect();
          if ((c.width <= 1 && c.height <= 1) || c.width === 0) continue;
          if (c.right > caja.right + 1 || c.left < caja.left - 1) {
            fallas.push(
              `<${hijo.tagName.toLowerCase()}> «${(hijo.textContent ?? '').trim().slice(0, 30)}» (${c.left.toFixed(0)} a ${c.right.toFixed(0)}) sale de su tarjeta (${caja.left.toFixed(0)} a ${caja.right.toFixed(0)})`,
            );
          }
        }
      }
      return fallas;
    });
  }

  interface PantallaConDatosLargos {
    nombre: string;
    ruta: string;
    /** El texto largo, tal como se ve (o una parte suya). */
    texto: () => string | RegExp;
  }

  const PANTALLAS_CON_DATOS_LARGOS: readonly PantallaConDatosLargos[] = [
    { nombre: 'usuarios', ruta: '/panel/usuarios', texto: () => new RegExp(propios.largos.usuario.apellidos) },
    { nombre: 'planes', ruta: '/panel/planes', texto: () => propios.largos.plan },
    { nombre: 'días de cierre', ruta: '/panel/cierres', texto: () => propios.largos.detalleDeCierre },
  ];

  for (const pantalla of PANTALLAS_CON_DATOS_LARGOS) {
    for (const ancho of [360, 768] as const) {
      test(`ADMIN a ${ancho} px: en ${pantalla.nombre}, el texto largo sin espacios corta línea dentro de su tarjeta`, async () => {
        const page = await paginaDe021e('ADMIN');
        await abrirPantalla(page, pantalla.ruta, ancho);
        await expect(page.getByText(pantalla.texto()).first()).toBeVisible();
        expect
          .soft(
            await desbordesDentroDeLasTarjetas(page),
            `${pantalla.nombre} · ${ancho} px: desborde dentro de la tarjeta`,
          )
          .toEqual([]);
        await sinDesborde(page);
        await revisarZona(page, 'main', `ADMIN · ${pantalla.nombre} con datos largos · ${ancho} px`);
        await page.close();
      });
    }
  }

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterio 199: `label-content-name-mismatch` está activada y se aplica (la comprobación de axe no es vacía) donde la 021a dejó fallas.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  test('«label-content-name-mismatch» se aplica en clases, cierres y cambios de nivel (axe no es vacío)', async () => {
    const page = await paginaDe021e('ADMIN');
    for (const ruta of ['/panel/clases', '/panel/cierres', '/panel/aprobaciones']) {
      await abrirPantalla(page, ruta, 360);
      const resultado = await resultadoDeAxe(page, 'main');
      const aplicada = [...resultado.passes, ...resultado.violations, ...resultado.incomplete].some(
        (regla) => regla.id === REGLA_EXPERIMENTAL,
      );
      expect(aplicada, `${REGLA_EXPERIMENTAL} se aplicó en ${ruta}`).toBe(true);
    }
    await page.close();
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterio 200: movimiento. Con movimiento reducido no hay nada en marcha (también con «Pendiente» a la vista) y, sin esa preferencia, la pantalla sí se anima.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  test('ADMIN a 1280 px: con movimiento reducido, «Pendiente» de los cambios de nivel está quieto y las tarjetas están en su estado final', async () => {
    const page = await paginaDe021e('ADMIN');
    await abrirPantalla(page, '/panel/aprobaciones', 1280);
    await expect(page.getByText('Pendiente', { exact: true }).first()).toBeVisible();
    await dibujoEstable(page);
    await expect.poll(() => animacionesEnCurso(page)).toEqual([]);
    const opacidades = await page.evaluate(() =>
      [...document.querySelectorAll('main li, main article')].map((e) => getComputedStyle(e).opacity),
    );
    expect(opacidades.length).toBeGreaterThan(0);
    expect(opacidades.every((o) => o === '1')).toBe(true);
    await page.close();
  });

  test('control: sin movimiento reducido los cambios de nivel y los usuarios sí tienen animaciones (la comprobación anterior no es vacía)', async () => {
    for (const ruta of ['/panel/aprobaciones', '/panel/usuarios']) {
      const page = await paginaDe021e('ADMIN', false);
      await page.setViewportSize({ width: 1280, height: ALTO });
      await page.goto(ruta);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const enMarcha = await page.evaluate(() => document.getAnimations().length);
      expect(enMarcha, `animaciones que existen en ${ruta} sin la preferencia`).toBeGreaterThan(0);
      await page.close();
    }
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterio 191: la impresión del ticket no cambia (302 y 794 px) y en pantalla usa los tokens.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  /** Los estilos calculados del ticket y de su recuadro punteado, junto al color de un elemento de prueba con `oklch(70.4% 0.04 256.788)`. */
  async function estilosDelTicket(page: Page) {
    return page.evaluate(() => {
      const ticket = document.querySelector('.ticket') as HTMLElement;
      const datos = ticket.querySelector('dl') as HTMLElement;
      const referencia = document.getElementById('referencia-del-borde-del-ticket') as HTMLElement;
      const t = getComputedStyle(ticket);
      const d = getComputedStyle(datos);
      const r = getComputedStyle(referencia);
      const padre = ticket.parentElement as HTMLElement;
      const p = getComputedStyle(padre);
      const caja = ticket.getBoundingClientRect();
      const cajaDelPadre = padre.getBoundingClientRect();
      const relleno = parseFloat(p.paddingLeft) + parseFloat(p.paddingRight);
      const bordes = parseFloat(p.borderLeftWidth) + parseFloat(p.borderRightWidth);
      const anchoUtil = cajaDelPadre.width - relleno - bordes;
      return {
        radios: [t.borderTopLeftRadius, t.borderTopRightRadius, t.borderBottomRightRadius, t.borderBottomLeftRadius],
        sombra: t.boxShadow,
        fondo: t.backgroundColor,
        texto: t.color,
        relleno: [t.paddingTop, t.paddingRight, t.paddingBottom, t.paddingLeft],
        bordes: [t.borderTopWidth, t.borderRightWidth, t.borderBottomWidth, t.borderLeftWidth],
        anchoMaximo: t.maxWidth,
        ancho: caja.width,
        anchoUtilDelPadre: anchoUtil,
        izquierda: caja.left - cajaDelPadre.left - parseFloat(p.paddingLeft) - parseFloat(p.borderLeftWidth),
        recuadro: {
          estiloArriba: d.borderTopStyle,
          estiloAbajo: d.borderBottomStyle,
          anchoArriba: d.borderTopWidth,
          anchoAbajo: d.borderBottomWidth,
          anchoIzquierda: d.borderLeftWidth,
          anchoDerecha: d.borderRightWidth,
          colorArriba: d.borderTopColor,
          colorAbajo: d.borderBottomColor,
        },
        colorDeReferencia: r.borderTopColor,
        // El navegador devuelve el valor tal como se escribió en la hoja, con sus saltos de línea: se compara sin ellos.
        token: getComputedStyle(document.documentElement)
          .getPropertyValue('--color-borde-ticket')
          .replace(/\s+/g, ' ')
          .replace(/\( /g, '(')
          .replace(/ \)/g, ')')
          .trim(),
      };
    });
  }

  test('ADMIN: el ticket en pantalla usa los tokens y en impresión a 302 y 794 px se ve igual que siempre (radio 0, sin sombra, blanco y negro, sin relleno)', async () => {
    const page = await paginaDe021e('ADMIN');
    await abrirPantalla(page, `/panel/pagos/${recepcion.datos.pagoId}/ticket`, 768);
    await expect(page.locator('.ticket')).toBeVisible();
    await page.evaluate(() => {
      const referencia = document.createElement('div');
      referencia.id = 'referencia-del-borde-del-ticket';
      referencia.style.cssText =
        'border: 1px dashed; border-color: oklch(70.4% 0.04 256.788); width: 10px; height: 10px;';
      document.body.append(referencia);
    });

    // En pantalla: tarjeta redonda con sombra, de 384 px (`max-w-sm`) a 768 px, y el recuadro punteado en el color de siempre.
    const enPantalla = await estilosDelTicket(page);
    expect(enPantalla.token, 'el token del borde del ticket').toBe('oklch(70.4% 0.04 256.788)');
    expect(
      enPantalla.radios.every((r) => parseFloat(r) > 0),
      `radios en pantalla: ${enPantalla.radios.join(' ')}`,
    ).toBe(true);
    expect(enPantalla.sombra, 'sombra en pantalla').not.toBe('none');
    expect(enPantalla.fondo).toBe('rgb(255, 255, 255)');
    expect(enPantalla.ancho, 'ancho en pantalla a 768 px').toBeCloseTo(384, 0);
    expect(enPantalla.recuadro.estiloArriba).toBe('dashed');
    expect(enPantalla.recuadro.colorArriba).toBe(enPantalla.colorDeReferencia);
    // Sin la utilidad `tarjeta`: el ticket no tiene borde propio que mueva su contenido 1 px.
    expect(enPantalla.bordes, 'bordes del ticket en pantalla').toEqual(['0px', '0px', '0px', '0px']);

    await page.emulateMedia({ media: 'print' });
    for (const ancho of [302, 794] as const) {
      await page.setViewportSize({ width: ancho, height: ancho === 302 ? 800 : 1123 });
      await dibujoEstable(page);
      const e = await estilosDelTicket(page);
      const donde = `impresión a ${ancho} px`;
      expect(e.radios, `${donde}: radio`).toEqual(['0px', '0px', '0px', '0px']);
      expect(e.sombra, `${donde}: sombra`).toBe('none');
      expect(e.fondo, `${donde}: fondo`).toBe('rgb(255, 255, 255)');
      expect(e.texto, `${donde}: texto`).toBe('rgb(0, 0, 0)');
      expect(e.relleno, `${donde}: relleno`).toEqual(['0px', '0px', '0px', '0px']);
      expect(e.bordes, `${donde}: bordes del ticket`).toEqual(['0px', '0px', '0px', '0px']);
      // El ancho de siempre: a 302 px (menos de 150 mm) todo el que hay; desde 150 mm, 80 mm (302,36 px) centrado.
      if (ancho === 302) {
        expect(e.anchoMaximo, `${donde}: ancho máximo`).toBe('none');
        expect(e.ancho, `${donde}: ancho`).toBeCloseTo(e.anchoUtilDelPadre, 0);
        expect(e.izquierda, `${donde}: sin margen a la izquierda`).toBeCloseTo(0, 0);
      } else {
        expect(parseFloat(e.anchoMaximo), `${donde}: ancho máximo`).toBeCloseTo(302.36, 0);
        expect(e.ancho, `${donde}: ancho`).toBeCloseTo(302.36, 0);
        expect(e.izquierda, `${donde}: centrado`).toBeCloseTo((e.anchoUtilDelPadre - e.ancho) / 2, 0);
      }
      // El recuadro punteado conserva su borde y su color.
      expect(e.recuadro.estiloArriba, `${donde}: borde de arriba`).toBe('dashed');
      expect(e.recuadro.estiloAbajo, `${donde}: borde de abajo`).toBe('dashed');
      expect(e.recuadro.anchoArriba, `${donde}: ancho del borde de arriba`).toBe('1px');
      expect(e.recuadro.anchoAbajo, `${donde}: ancho del borde de abajo`).toBe('1px');
      expect(e.recuadro.anchoIzquierda, `${donde}: sin borde a la izquierda`).toBe('0px');
      expect(e.recuadro.anchoDerecha, `${donde}: sin borde a la derecha`).toBe('0px');
      expect(e.recuadro.colorArriba, `${donde}: color del borde de arriba`).toBe(e.colorDeReferencia);
      expect(e.recuadro.colorAbajo, `${donde}: color del borde de abajo`).toBe(e.colorDeReferencia);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `${donde}: sin desborde`,
      ).toBe(true);
    }
    await page.close();
  });

  // -------------------------------------------------------------------------------------------------------------------------------------------------
  // Criterios 161, 162 y 197: el `SelectorDeArchivo` en el seguimiento, en recepción y en la ficha del entrenador.
  // -------------------------------------------------------------------------------------------------------------------------------------------------

  /**
   * Lleva el foco con `Tab` hasta el input de archivo y mide el botón falso que lo acompaña: el anillo de 3 px en aqua profundo con 2 px de separación va en el `span` (el input es
   * transparente), el input mide al menos 44 px y lo mismo que el botón falso, recibe el clic (nada lo tapa) y queda a la vista. Devuelve las fallas (vacío si no hay).
   */
  async function fallasDelSelector(page: Page, input: Locator, texto: string, etiqueta: string): Promise<string[]> {
    await expect(input).toBeAttached();
    const manejador = await input.elementHandle();
    let llego = false;
    for (let paso = 0; paso < 120 && !llego; paso += 1) {
      await page.keyboard.press('Tab');
      llego = await page.evaluate((entrada) => document.activeElement === entrada, manejador);
    }
    if (!llego) return [`${etiqueta}: Tab no llegó al selector de archivo`];
    const medida = await page.evaluate((entrada) => {
      const falso = entrada.nextElementSibling as HTMLElement | null;
      if (!falso) return null;
      const estilo = getComputedStyle(falso);
      const cajaDelInput = entrada.getBoundingClientRect();
      const cajaDelFalso = falso.getBoundingClientRect();
      const arriba = document.elementFromPoint(
        cajaDelFalso.left + cajaDelFalso.width / 2,
        cajaDelFalso.top + cajaDelFalso.height / 2,
      );
      return {
        focusVisible: (entrada as HTMLElement).matches(':focus-visible'),
        etiqueta: falso.tagName.toLowerCase(),
        ariaHidden: falso.getAttribute('aria-hidden'),
        rol: falso.getAttribute('role'),
        texto: (falso.textContent ?? '').trim(),
        estilo: estilo.outlineStyle,
        ancho: parseFloat(estilo.outlineWidth),
        separacion: parseFloat(estilo.outlineOffset),
        color: estilo.outlineColor,
        inputAlto: cajaDelInput.height,
        inputAncho: cajaDelInput.width,
        falsoAlto: cajaDelFalso.height,
        falsoAncho: cajaDelFalso.width,
        tapado: arriba !== entrada,
        enVentana:
          cajaDelFalso.top >= -1 &&
          cajaDelFalso.bottom <= innerHeight + 1 &&
          cajaDelFalso.left >= -1 &&
          cajaDelFalso.right <= innerWidth + 1,
      };
    }, manejador);
    if (!medida) return [`${etiqueta}: el input no tiene un botón falso a su lado`];
    const fallas: string[] = [];
    if (!medida.focusVisible) fallas.push(`${etiqueta}: el input no coincide con :focus-visible al llegar con Tab`);
    if (medida.etiqueta !== 'span')
      fallas.push(`${etiqueta}: el botón falso es <${medida.etiqueta}> y debería ser un span`);
    if (medida.ariaHidden !== 'true') fallas.push(`${etiqueta}: el botón falso no es aria-hidden`);
    if (medida.rol !== null) fallas.push(`${etiqueta}: el botón falso tiene el rol «${medida.rol}»`);
    if (medida.texto !== texto)
      fallas.push(`${etiqueta}: el botón falso dice «${medida.texto}» y debería decir «${texto}»`);
    if (medida.estilo === 'none') fallas.push(`${etiqueta}: el botón falso no muestra el anillo de foco`);
    if (medida.ancho < 3) fallas.push(`${etiqueta}: anillo de ${medida.ancho} px (mínimo 3)`);
    if (medida.separacion < 2) fallas.push(`${etiqueta}: anillo separado ${medida.separacion} px (mínimo 2)`);
    if (medida.color !== AQUA_PROFUNDO)
      fallas.push(`${etiqueta}: anillo ${medida.color} (aqua profundo es ${AQUA_PROFUNDO})`);
    if (medida.inputAlto < 43.5 || medida.inputAncho < 43.5)
      fallas.push(
        `${etiqueta}: el input mide ${medida.inputAncho.toFixed(1)} × ${medida.inputAlto.toFixed(1)} (mínimo 44 × 44)`,
      );
    if (Math.abs(medida.inputAlto - medida.falsoAlto) > 1 || Math.abs(medida.inputAncho - medida.falsoAncho) > 1)
      fallas.push(
        `${etiqueta}: el input (${medida.inputAncho.toFixed(1)} × ${medida.inputAlto.toFixed(1)}) no mide lo mismo que el botón falso (${medida.falsoAncho.toFixed(1)} × ${medida.falsoAlto.toFixed(1)})`,
      );
    if (medida.tapado) fallas.push(`${etiqueta}: algo tapa el botón falso: el clic no llega al input`);
    if (!medida.enVentana) fallas.push(`${etiqueta}: con el foco, el botón falso queda fuera de la ventana`);
    return fallas;
  }

  for (const ancho of ANCHOS) {
    test(`seguimiento (pendiente de pago) a ${ancho} px: «Elegir imagen» con Tab tiene el anillo en el botón falso y mide 44 px`, async ({
      browser,
      baseURL,
    }) => {
      const page = await paginaPublica(browser, baseURL);
      await abrir(
        page,
        `/a/${recepcion.datos.nombreCorto}/solicitud/${recepcion.datos.seguimientos.PENDIENTE_PAGO!.token}`,
        ancho,
      );
      await expect(page.getByRole('article', { name: 'Tu solicitud' })).toBeVisible({ timeout: 15_000 });
      const input = page
        .getByRole('region', { name: 'Pagar con Yape o transferencia' })
        .locator('input[type="file"]')
        .first();
      await enfocarMain(page);
      expect(await fallasDelSelector(page, input, 'Elegir imagen', `seguimiento · ${ancho} px`)).toEqual([]);
    });

    test(`ADMIN a ${ancho} px: «Agregar la foto» de la solicitud (recepción) tiene «Elegir imagen» con el anillo en el botón falso y 44 px`, async () => {
      const page = await paginaDe021e('ADMIN');
      await abrirPantalla(page, '/panel/solicitudes', ancho);
      await abrirConElBoton(/^Agregar la foto de la solicitud/)(page);
      const input = page.getByRole('dialog').first().locator('input[type="file"]').first();
      expect(await fallasDelSelector(page, input, 'Elegir imagen', `recepción · ${ancho} px`)).toEqual([]);
      await page.close();
    });

    test(`ENTRENADOR a ${ancho} px: «Subir fotos» en la ficha del alumno tiene «Elegir fotos» con el anillo en el botón falso y 44 px`, async () => {
      const page = await paginaDe021e('ENTRENADOR');
      await abrirPantalla(page, `/panel/mis-alumnos/${recepcion.datos.alumnoId}`, ancho);
      const input = page.getByLabel('Subir fotos', { exact: true });
      await expect(input).toBeAttached({ timeout: 10_000 });
      // El input de archivo es nativo (Chromium lo expone como «botón»): lo que no puede haber es un `button` o un enlace de «subir» que el selector agregue.
      await expect(page.locator('main button, main a[href]').filter({ hasText: /subir/i })).toHaveCount(0);
      await enfocarMain(page);
      expect(await fallasDelSelector(page, input, 'Elegir fotos', `ficha del entrenador · ${ancho} px`)).toEqual([]);
      // «Tomar una foto» es solo del celular (`pointer: coarse`): en una PC, con el cursor, sigue oculto.
      await expect(page.getByText('Abrir la cámara', { exact: true })).toBeHidden();
      await page.close();
    });
  }

  test('seguimiento a 360 px: un archivo que no sirve se avisa con role="alert", el botón falso toma el borde de error y el input se vacía (nada se envía)', async ({
    browser,
    baseURL,
  }) => {
    const page = await paginaPublica(browser, baseURL);
    await abrir(
      page,
      `/a/${recepcion.datos.nombreCorto}/solicitud/${recepcion.datos.seguimientos.PENDIENTE_PAGO!.token}`,
      360,
    );
    await expect(page.getByRole('article', { name: 'Tu solicitud' })).toBeVisible({ timeout: 15_000 });
    const region = page.getByRole('region', { name: 'Pagar con Yape o transferencia' });
    const input = region.locator('input[type="file"]').first();
    await expect(input).not.toHaveAttribute('aria-invalid', 'true');
    expect(
      await input.evaluate((e) => getComputedStyle(e.nextElementSibling as HTMLElement).borderTopColor),
      'borde del botón falso sin error',
    ).not.toBe(ERROR);
    // Desde que se elige el archivo, el navegador no manda nada (ni siquiera una lectura): el aviso sale de la propia página.
    const envios: string[] = [];
    page.on('request', (peticion) => {
      if (peticion.url().includes('/api/')) envios.push(`${peticion.method()} ${peticion.url()}`);
    });
    await input.setInputFiles({
      name: 'nota.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('esto no es una imagen'),
    });
    await expect(region.getByRole('alert').first()).toBeVisible();
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    // El input se vació para poder volver a elegir el mismo archivo.
    expect(
      await input.evaluate((e) => (e as HTMLInputElement).files?.length ?? 0),
      'archivos que quedan en el input',
    ).toBe(0);
    const falso = await input.evaluate((e) => {
      const estilo = getComputedStyle(e.nextElementSibling as HTMLElement);
      return { color: estilo.borderTopColor, ancho: parseFloat(estilo.borderTopWidth) };
    });
    expect(falso.color, 'borde del botón falso con aria-invalid').toBe(ERROR);
    // 1,5 px de la guía: el navegador lo dibuja de 1 px en una pantalla de densidad 1, por eso se pide al menos 1 px y que sea el color de error, no transparente.
    expect(falso.ancho, 'ancho del borde de error').toBeGreaterThanOrEqual(1);
    expect(envios, 'peticiones a la API después de elegir el archivo').toEqual([]);
  });

  test('control: la comprobación del selector detecta un anillo quitado y un botón falso que no mide 44 px (no es vacía)', async ({
    browser,
    baseURL,
  }) => {
    const page = await paginaPublica(browser, baseURL);
    await abrir(
      page,
      `/a/${recepcion.datos.nombreCorto}/solicitud/${recepcion.datos.seguimientos.PENDIENTE_PAGO!.token}`,
      360,
    );
    await expect(page.getByRole('article', { name: 'Tu solicitud' })).toBeVisible({ timeout: 15_000 });
    await page.addStyleTag({
      content:
        'main input[type="file"] + span { outline: none !important; } main input[type="file"] { min-height: 0 !important; height: 20px !important; }',
    });
    const input = page
      .getByRole('region', { name: 'Pagar con Yape o transferencia' })
      .locator('input[type="file"]')
      .first();
    await enfocarMain(page);
    const fallas = await fallasDelSelector(page, input, 'Elegir imagen', 'control');
    expect(
      fallas.some((falla) => falla.includes('no muestra el anillo de foco')),
      fallas.join(' | '),
    ).toBe(true);
    expect(
      fallas.some((falla) => falla.includes('mínimo 44')),
      fallas.join(' | '),
    ).toBe(true);
  });

  test('ENTRENADOR en un celular (puntero táctil): «Abrir la cámara» se ve, mide 44 px y conserva capture="environment"', async ({
    browser,
    baseURL,
  }) => {
    const estado = await contextos.get(recepcion.datos.cuentas.ENTRENADOR.dni)!.storageState();
    const contexto = await browser.newContext({
      ...opcionesDeContexto(baseURL),
      storageState: estado,
      hasTouch: true,
      isMobile: true,
      viewport: { width: 360, height: 780 },
    });
    abiertos.push(contexto);
    const page = await contexto.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/panel/mis-alumnos/${recepcion.datos.alumnoId}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForFunction(() => !document.body.innerText.includes('Cargando'), undefined, { timeout: 15_000 });
    const camara = page.getByText('Abrir la cámara', { exact: true });
    await expect(camara).toBeVisible();
    const entrada = page.getByLabel('Tomar una foto', { exact: true });
    await expect(entrada).toHaveAttribute('capture', 'environment');
    const caja = await entrada.boundingBox();
    expect(caja, 'caja del input de la cámara').not.toBeNull();
    expect(caja!.height, 'alto del input de la cámara').toBeGreaterThanOrEqual(43.5);
    expect(caja!.width, 'ancho del input de la cámara').toBeGreaterThanOrEqual(43.5);
  });
});
