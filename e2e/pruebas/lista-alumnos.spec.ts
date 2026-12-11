import AxeBuilder from '@axe-core/playwright';
import { type APIRequestContext, type BrowserContext, expect, type Page, test } from '@playwright/test';
import sharp from 'sharp';
import { dniInventado, esperaSegunRetryAfter, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { conLaAcademia } from '../utilidades/sembrar-evaluaciones';
import { type DatosDeLasFotos, sembrarMultimedia } from '../utilidades/sembrar-multimedia';

// Historia 025a, criterio 23 (E2E; HU-13, P9, P12, P13): la lista de alumnos de recepción, de punta a punta con un navegador real. Siembra su propia academia
// (`sembrarMultimedia`: administrador, secretaria, entrenador y los alumnos Valentina, Diego y Camilo, con su mensualidad del mes) y le suma por SQL a «Ana María
// Pérez Soto» (intermedia, con su mensualidad al día) y a «Álvaro Zúñiga Díaz» (avanzado, sin mensualidad), con nombres que prueban el orden por apellidos y la
// búsqueda sin tildes.
//   1. La secretaria abre «Alumnos y carnets»: título «Alumnos», la página 1 ordenada por apellidos, sin el DNI de nadie.
//   2. Filtra por «Mensualidad: Al día» y por «Nivel: Intermedio» (la dirección guarda los filtros y no lo buscado); «Quitar filtros» los limpia.
//   3. Busca a la alumna por parte del nombre y sin tilde («perez ana»): el texto no queda en la dirección.
//   4. Abre «Acciones» de la alumna: «Ver carnet» (ve el QR) y «Agregar foto» (sube una imagen y la fila pasa a «Con foto»).
//   5. El administrador sigue «Ficha» desde «Acciones» y llega a esa sección, con el foco en su título.
//   axe pasa en 360 y 1280 px, sin desplazamiento horizontal.

const ANCHOS = [360, 1280] as const;

/** Las cuentas entran una sola vez por la API (el ingreso tiene límite por minuto y por IP) y quedan en un contexto de navegador. */
async function entrar(
  contextos: Map<string, BrowserContext>,
  nuevoContexto: () => Promise<BrowserContext>,
  nombreCorto: string,
  dni: string,
): Promise<BrowserContext> {
  const existente = contextos.get(dni);
  if (existente) return existente;
  const contexto = await nuevoContexto();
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
  contextos.set(dni, contexto);
  return contexto;
}

/** `axe` sobre la página con las reglas de WCAG 2 A y AA; devuelve un resumen legible de cada falla (vacío si no hay). */
async function fallasDeAxe(page: Page): Promise<string[]> {
  const resultado = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return resultado.violations.flatMap((falla) =>
    falla.nodes.map((nodo) => `${falla.id}: ${nodo.target.join(' ')} → ${nodo.failureSummary ?? ''}`),
  );
}

async function abrirLaLista(page: Page, ancho: number, ruta = '/panel/alumnos') {
  await page.setViewportSize({ width: ancho, height: 800 });
  await page.goto(ruta);
  await expect(page.getByRole('heading', { level: 1, name: 'Alumnos' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Alumnos encontrados' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

function enlacesDeLaLista(page: Page) {
  return page.getByRole('list', { name: 'Alumnos encontrados' }).getByRole('link');
}

test('la secretaria recorre la lista de alumnos: orden, filtros, búsqueda sin tildes, carnet y foto; el administrador llega a la ficha', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(240_000);
  const datos: DatosDeLasFotos = await sembrarMultimedia();
  const hoy = new Date();
  const [anio = 0, mes = 1] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' })
    .format(hoy)
    .split('-')
    .map(Number);
  const dos = (n: number) => String(n).padStart(2, '0');
  const ultimoDia = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const ana = { dni: dniInventado(), nombres: 'Ana María', apellidos: 'Pérez Soto' };
  const alvaro = { dni: dniInventado(), nombres: 'Álvaro', apellidos: 'Zúñiga Díaz' };
  const idDeAna = await conLaAcademia(datos.academiaId, async (cliente) => {
    await cliente.query('UPDATE usuarios SET debe_cambiar_clave = false WHERE academia_id = $1::uuid', [
      datos.academiaId,
    ]);
    const insertada = await cliente.query<{ id: string }>(
      `INSERT INTO alumnos (academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado)
       VALUES ($1::uuid, $2, $3, $4, '1990-04-10'::date, '999000111', 'INTERMEDIO', 'ALUMNO_ACTIVO') RETURNING id::text AS id`,
      [datos.academiaId, ana.dni, ana.nombres, ana.apellidos],
    );
    await cliente.query(
      `INSERT INTO alumnos (academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado)
       VALUES ($1::uuid, $2, $3, $4, '1988-09-21'::date, '999000222', 'AVANZADO', 'ALUMNO_VENCIDO')`,
      [datos.academiaId, alvaro.dni, alvaro.nombres, alvaro.apellidos],
    );
    // La mensualidad de Ana, de este mes, con el plan y la clase de Diego (la semilla trae ambos).
    const origen = await cliente.query<{ plan_id: string; clase_id: string }>(
      `SELECT m.plan_id::text AS plan_id, mc.clase_id::text AS clase_id
         FROM matriculas m JOIN matricula_clases mc ON mc.matricula_id = m.id AND mc.academia_id = m.academia_id
        WHERE m.academia_id = $1::uuid AND m.alumno_id = $2::uuid AND m.anio = $3 AND m.mes = $4 LIMIT 1`,
      [datos.academiaId, datos.alumnoSinAviso.id, anio, mes],
    );
    const { plan_id: planId, clase_id: claseId } = origen.rows[0] ?? {};
    if (!planId || !claseId)
      throw new Error('la semilla no trae la mensualidad de Diego para copiar su plan y su clase');
    const matricula = await cliente.query<{ id: string }>(
      `INSERT INTO matriculas (academia_id, alumno_id, plan_id, anio, mes, fecha_inicio, fecha_fin, clases_totales, clases_usadas,
                               es_proporcional, precio_plan, clases_por_mes_plan, monto_calculado, estado)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::date, $7::date, 8, 0, false, 80.00, 8, 80.00, 'VIGENTE') RETURNING id::text AS id`,
      [
        datos.academiaId,
        insertada.rows[0]?.id,
        planId,
        anio,
        mes,
        `${anio}-${dos(mes)}-01`,
        `${anio}-${dos(mes)}-${dos(ultimoDia)}`,
      ],
    );
    await cliente.query(
      'INSERT INTO matricula_clases (academia_id, matricula_id, clase_id) VALUES ($1::uuid, $2::uuid, $3::uuid)',
      [datos.academiaId, matricula.rows[0]?.id, claseId],
    );
    return insertada.rows[0]?.id as string;
  });

  const contextos = new Map<string, BrowserContext>();
  const nuevoContexto = () =>
    browser.newContext({
      baseURL: baseURL as string,
      locale: 'es-PE',
      timezoneId: 'America/Lima',
      reducedMotion: 'reduce',
    });
  try {
    const contextoAdmin = await entrar(contextos, nuevoContexto, datos.nombreCorto, datos.administrador.dni);
    const contextoSecretaria = await entrar(contextos, nuevoContexto, datos.nombreCorto, datos.secretaria.dni);
    // Ana no tiene QR todavía: el administrador lo genera, como en la ficha, para que «Ver carnet» lo muestre.
    const api: APIRequestContext = contextoAdmin.request;
    const generado = await api.post(`/api/alumnos/${idDeAna}/carnet/qr`, {
      data: { claveIdempotencia: crypto.randomUUID(), motivo: 'Carnet nuevo para la E2E de la lista' },
    });
    expect(generado.ok(), await generado.text()).toBe(true);

    const secretaria = await contextoSecretaria.newPage();

    // 1. La página 1, ordenada por apellidos y sin el DNI de nadie.
    await abrirLaLista(secretaria, 1280);
    await expect(secretaria.getByRole('link', { name: 'Alumnos y carnets' })).toBeVisible();
    await expect(secretaria.getByText(/^\d+ alumnos$/)).toBeVisible();
    const nombres = await enlacesDeLaLista(secretaria).allInnerTexts();
    expect(nombres.length).toBeGreaterThanOrEqual(5);
    const ordenados = [...nombres].sort(new Intl.Collator('es').compare);
    expect(nombres, 'la página 1 va por apellidos').toEqual(ordenados);
    for (const dni of [ana.dni, alvaro.dni, datos.alumnoConAlergia.dni, datos.alumnoSinAviso.dni]) {
      await expect(secretaria.locator('main')).not.toContainText(dni);
    }
    const filaDeAna = secretaria.getByRole('listitem').filter({ hasText: 'Pérez Soto, Ana María' });
    await expect(filaDeAna).toContainText('Nivel Intermedio');
    await expect(filaDeAna).toContainText('Al día');
    await expect(filaDeAna).toContainText('Foto pendiente');
    await expect(secretaria.getByRole('listitem').filter({ hasText: 'Zúñiga Díaz, Álvaro' })).toContainText(
      'Sin mensualidad',
    );

    // axe y el desplazamiento horizontal, en celular y en PC.
    for (const ancho of ANCHOS) {
      await abrirLaLista(secretaria, ancho);
      expect(await fallasDeAxe(secretaria), `axe a ${ancho} px`).toEqual([]);
      await verificarSinDesplazamientoHorizontal(secretaria);
    }
    await abrirLaLista(secretaria, 1280);

    // 2. Los filtros: «Al día» deja a quienes tienen su mensualidad; con «Intermedio», solo a Ana. La dirección lleva los filtros y no el texto.
    await secretaria.getByLabel('Mensualidad').selectOption('AL_DIA');
    await expect(secretaria).toHaveURL(/\?mensualidad=AL_DIA$/);
    await expect(secretaria.getByText('Zúñiga Díaz, Álvaro')).toHaveCount(0);
    const conMensualidad = await enlacesDeLaLista(secretaria).count();
    expect(conMensualidad).toBeGreaterThanOrEqual(2);
    await secretaria.getByLabel('Nivel').selectOption('INTERMEDIO');
    await expect(secretaria).toHaveURL(/\?nivel=INTERMEDIO&mensualidad=AL_DIA$/);
    await expect(enlacesDeLaLista(secretaria)).toHaveCount(1);
    await expect(enlacesDeLaLista(secretaria).first()).toHaveText('Pérez Soto, Ana María');
    await expect(secretaria.getByText('1 alumno', { exact: true })).toBeVisible();
    await secretaria.getByRole('button', { name: 'Quitar filtros' }).click();
    await expect(secretaria).toHaveURL(/\/panel\/alumnos$/);
    await expect(enlacesDeLaLista(secretaria)).toHaveCount(nombres.length);

    // 3. La búsqueda por parte del nombre y sin tilde: el texto nunca va en la dirección.
    await secretaria.getByLabel('Buscar por DNI o nombre').fill('perez ana');
    await secretaria.getByRole('button', { name: 'Buscar', exact: true }).click();
    await expect(enlacesDeLaLista(secretaria)).toHaveCount(1);
    await expect(enlacesDeLaLista(secretaria).first()).toHaveText('Pérez Soto, Ana María');
    expect(secretaria.url()).not.toContain('perez');
    expect(secretaria.url()).not.toContain('ana');

    // 4. «Acciones» de la alumna: el carnet con su QR y, después, la foto.
    const acciones = filaDeAna.getByRole('button', { name: 'Acciones de Ana María Pérez Soto' });
    await acciones.click();
    await expect(acciones).toHaveAttribute('aria-expanded', 'true');
    await secretaria.getByRole('menuitem', { name: 'Ver carnet' }).click();
    const carnet = secretaria.getByRole('dialog', { name: 'Carnet del alumno' });
    await expect(carnet.getByRole('img', { name: 'Código QR del carnet' })).toBeVisible({ timeout: 15_000 });
    await expect(carnet.getByRole('button', { name: 'Descargar PDF' })).toBeVisible();
    await carnet.getByRole('button', { name: 'Cerrar' }).click();
    await expect(acciones).toBeFocused();

    await acciones.click();
    await secretaria.getByRole('menuitem', { name: 'Agregar foto' }).click();
    const dialogoFoto = secretaria.getByRole('dialog', { name: 'Agregar foto' });
    const imagen = await sharp({
      create: { width: 240, height: 320, channels: 3, background: { r: 30, g: 120, b: 200 } },
    })
      .png()
      .toBuffer();
    await dialogoFoto
      .getByLabel('Elegir una foto')
      .setInputFiles({ name: 'ana.png', mimeType: 'image/png', buffer: imagen });
    await dialogoFoto.getByRole('button', { name: 'Guardar foto' }).click();
    await expect(secretaria.getByRole('dialog')).toHaveCount(0);
    await expect(secretaria.getByText('Se guardó la foto de Ana María Pérez Soto.')).toBeVisible();
    await expect(filaDeAna).toContainText('Con foto');
    await expect(filaDeAna).not.toContainText('Foto pendiente');

    // El nombre es el único enlace de la fila; lleva a la ficha de la alumna.
    await enlacesDeLaLista(secretaria).first().click();
    await expect(secretaria.getByRole('article', { name: 'Carnet de Ana María Pérez Soto' })).toBeVisible();
    await secretaria.getByRole('link', { name: '← Volver a la lista de alumnos' }).click();
    await expect(secretaria.getByRole('heading', { level: 1, name: 'Alumnos' })).toBeVisible();

    // 5. El administrador sigue «Ficha» desde «Acciones» y llega a esa sección, con el foco en su título.
    const admin = await contextoAdmin.newPage();
    await abrirLaLista(admin, 1280);
    await admin.getByLabel('Buscar por DNI o nombre').fill('zuniga');
    await admin.getByRole('button', { name: 'Buscar', exact: true }).click();
    await expect(enlacesDeLaLista(admin)).toHaveCount(1);
    await admin.getByRole('button', { name: 'Acciones de Álvaro Zúñiga Díaz' }).click();
    await admin.getByRole('menuitem', { name: 'Ficha' }).click();
    const titulo = admin.getByRole('heading', { level: 2, name: 'Ficha', exact: true });
    await expect(titulo).toBeVisible({ timeout: 15_000 });
    await expect(admin).toHaveURL(/\/panel\/alumnos\/[0-9a-f-]+#ficha$/);
    await expect(titulo).toBeFocused();
    await expect(titulo).toHaveAttribute('tabindex', '-1');
    await expect(admin.locator('#ficha')).toBeInViewport();
  } finally {
    for (const contexto of contextos.values()) await contexto.close().catch(() => undefined);
  }
});
