import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { esperaSegunRetryAfter } from '../ayudas-caja';
import { SUPERADMIN_E2E } from '../datos-e2e';
import {
  ANCHOS_DE_CAPTURA,
  ANCHOS_DE_IMPRESION,
  PANTALLAS,
  type DatosDeCapturas,
  type Pantalla,
  type RolDeCaptura,
} from './pantallas';
import { sembrarCapturas } from './sembrar';

// Capturas de pantalla de la historia 021 (criterio 46; DT-11). NO es una prueba protegida ni forma parte de la E2E de la integración continua (`playwright.config.ts` solo
// busca en `pruebas/`): se ejecuta a mano con `npm run capturas -w @aquagestion/e2e -- <etiqueta>` (`ejecutar.mjs`). Siembra una academia con datos inventados, entra con cada rol y guarda,
// por pantalla del inventario (`pantallas.ts`) y por ancho, una captura completa de la página en `salida/<etiqueta>/<pantalla>-<ancho>.png`, con las animaciones detenidas. No cambia nada
// de la aplicación ni de sus pruebas: solo la mira.

const etiqueta = process.env['CAPTURAS_ETIQUETA'] ?? '';
/** Opcional: una expresión regular con los nombres de las pantallas a capturar (por ejemplo `CAPTURAS_SOLO=^inscripcion-plan`); sin ella, todas. Para repetir solo lo que falló. */
const solo = process.env['CAPTURAS_SOLO'] ? new RegExp(process.env['CAPTURAS_SOLO']) : null;
const CARPETA_DE_SALIDA = fileURLToPath(new URL('./salida', import.meta.url));

/** Un rol sin pantallas en el inventario simplemente no entra. */
const ROLES_CON_SESION: readonly RolDeCaptura[] = [
  'ADMIN',
  'SECRETARIA',
  'ENTRENADOR',
  'ALUMNO',
  'NUEVO',
  'SUPERADMIN',
];

test('captura cada pantalla del inventario en los tres anchos', async ({ browser, baseURL, request }) => {
  if (!/^[a-z0-9-]+$/.test(etiqueta)) {
    throw new Error(
      'Falta la etiqueta de las capturas: npm run capturas -w @aquagestion/e2e -- <etiqueta> (solo a-z, 0-9 y guion, por ejemplo «antes» o «despues»).',
    );
  }
  const salida = path.join(CARPETA_DE_SALIDA, etiqueta);
  rmSync(salida, { recursive: true, force: true });
  mkdirSync(salida, { recursive: true });

  const opcionesDeContexto = {
    baseURL,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
    viewport: { width: 1280, height: 800 },
  } as const;
  const contextos = new Map<string, BrowserContext>();
  const cerrar = async () => {
    for (const contexto of contextos.values()) await contexto.close().catch(() => undefined);
  };

  /** Un contexto de navegador por cuenta, con su sesión puesta (la cookie `httpOnly` la guarda el propio contexto). Se entra una sola vez por cuenta: el ingreso tiene límite por minuto. */
  async function entrar(clave: string, ruta: string, cuerpo: Record<string, string>): Promise<APIRequestContext> {
    const existente = contextos.get(clave);
    if (existente) return existente.request;
    const contexto = await browser.newContext(opcionesDeContexto);
    for (let intento = 0; intento < 2; intento += 1) {
      const respuesta = await contexto.request.post(ruta, { data: cuerpo });
      if (respuesta.status() === 429) {
        await new Promise((resolver) =>
          setTimeout(resolver, esperaSegunRetryAfter(respuesta.headers()['retry-after'])),
        );
        continue;
      }
      if (!respuesta.ok()) {
        await contexto.close();
        throw new Error(`No se pudo entrar (${ruta}): ${respuesta.status()} ${(await respuesta.text()).slice(0, 200)}`);
      }
      break;
    }
    contextos.set(clave, contexto);
    return contexto.request;
  }

  const entrarEnLaAcademia = (nombreCorto: string, dni: string) =>
    entrar(`${nombreCorto}:${dni}`, `/api/a/${nombreCorto}/sesion`, { usuario: dni, clave: dni });

  const entrarEnLaPlataforma = () =>
    entrar('superadmin', '/api/plataforma/sesion', {
      correo: SUPERADMIN_E2E.correo,
      clave: SUPERADMIN_E2E.clave,
    });

  try {
    const { datos, avisos } = await sembrarCapturas(request, entrarEnLaAcademia, entrarEnLaPlataforma);
    for (const aviso of avisos) console.warn(`[capturas] sin sembrar: ${aviso}`);

    const omitidas: string[] = [];
    let guardadas = 0;

    async function contextoDe(rol: RolDeCaptura, d: DatosDeCapturas): Promise<BrowserContext> {
      if (rol === 'PUBLICO') {
        const existente = contextos.get('publico');
        if (existente) return existente;
        const contexto = await browser.newContext(opcionesDeContexto);
        contextos.set('publico', contexto);
        return contexto;
      }
      if (rol === 'SUPERADMIN') {
        await entrarEnLaPlataforma();
        return contextos.get('superadmin') as BrowserContext;
      }
      await entrarEnLaAcademia(d.nombreCorto, d.cuentas[rol].dni);
      return contextos.get(`${d.nombreCorto}:${d.cuentas[rol].dni}`) as BrowserContext;
    }

    async function esperarListo(page: Page): Promise<void> {
      await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
      await page
        .waitForFunction(() => !document.body.innerText.includes('Cargando'), undefined, { timeout: 8000 })
        .catch(() => undefined);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(250);
    }

    async function capturar(page: Page, pantalla: Pantalla, ancho: number, alto: number): Promise<void> {
      await page.setViewportSize({ width: ancho, height: alto });
      await page.goto(pantalla.ruta(datos));
      await esperarListo(page);
      if (pantalla.preparar) {
        await pantalla.preparar(page, datos);
        await page.waitForTimeout(250);
      }
      await page.screenshot({
        path: path.join(salida, `${pantalla.nombre}-${ancho}.png`),
        // Los diálogos (021e, criterio 204) se miran en la ventana: en la página completa quedarían lejos de lo que se ve al abrirlos.
        fullPage: !pantalla.soloVentana,
        animations: 'disabled',
        caret: 'hide',
      });
      guardadas += 1;
    }

    for (const rol of [...ROLES_CON_SESION, 'PUBLICO'] as const) {
      const delRol = PANTALLAS.filter((p) => p.rol === rol && (solo === null || solo.test(p.nombre)));
      if (delRol.length === 0) continue;
      let contexto: BrowserContext;
      try {
        contexto = await contextoDe(rol, datos);
      } catch (error) {
        for (const pantalla of delRol)
          omitidas.push(`${pantalla.nombre} (${rol}): ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      const page = await contexto.newPage();
      for (const pantalla of delRol) {
        const anchos = pantalla.impresion
          ? ANCHOS_DE_IMPRESION
          : ANCHOS_DE_CAPTURA.filter(({ ancho }) => !pantalla.soloAnchos || pantalla.soloAnchos.includes(ancho));
        await page.emulateMedia({ media: pantalla.impresion ? 'print' : 'screen', reducedMotion: 'no-preference' });
        for (const { ancho, alto } of anchos) {
          try {
            await capturar(page, pantalla, ancho, alto);
          } catch (error) {
            // La pantalla en que se quedó, para ver por qué no llegó al estado pedido.
            mkdirSync(path.join(salida, '_fallos'), { recursive: true });
            await page
              .screenshot({
                path: path.join(salida, '_fallos', `${pantalla.nombre}-${ancho}.png`),
                animations: 'disabled',
              })
              .catch(() => undefined);
            omitidas.push(
              `${pantalla.nombre}-${ancho}: ${(error instanceof Error ? error.message : String(error)).split('\n')[0]}`,
            );
          }
        }
      }
      await page.close();
    }

    const resumen = { etiqueta, academia: datos.nombreCorto, guardadas, sinSembrar: avisos, omitidas };
    writeFileSync(path.join(salida, '_resumen.json'), `${JSON.stringify(resumen, null, 2)}\n`, 'utf8');
    console.log(`[capturas] ${guardadas} capturas en ${salida}`);
    if (omitidas.length > 0) console.warn(`[capturas] no se pudieron capturar:\n- ${omitidas.join('\n- ')}`);
    expect(omitidas, 'Pantallas que no se pudieron capturar').toEqual([]);
  } finally {
    await cerrar();
  }
});
