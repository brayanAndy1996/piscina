import { readFile } from 'node:fs/promises';
import { type BrowserContext, expect, test } from '@playwright/test';
import sharp from 'sharp';
import { verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { sembrarAsistenciaDeEntrenadores } from '../utilidades/sembrar-asistencia-entrenadores';
import { entrar, fallasDeAxe } from '../utilidades/sesiones-y-axe';

// Spec 047a, criterio 27 (E2E no protegida): el entrenador abre «Mi carnet» desde su inicio y sube su foto desde el celular; la secretaria la ve en
// «Carnets de entrenadores» y descarga el PDF. Cada corrida siembra su propia academia.

test('el entrenador sube su foto y la secretaria la ve y descarga su carnet', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const datos = await sembrarAsistenciaDeEntrenadores();
  const nombreDeMario = `${datos.mario.nombres} ${datos.mario.apellidos}`;
  const contextos = new Map<string, BrowserContext>();
  const nuevo = (width: number, height: number) => () =>
    browser.newContext({ baseURL, locale: 'es-PE', timezoneId: 'America/Lima', viewport: { width, height } });

  try {
    // 1. El entrenador, en un celular de 360 px.
    const celular = await entrar(contextos, nuevo(360, 780), datos.nombreCorto, datos.mario.dni);
    const movil = await celular.newPage();
    await movil.goto('/panel');
    await movil.getByRole('link', { name: 'Ver mi carnet' }).click();
    const tarjeta = movil.getByRole('article', { name: `Carnet de ${nombreDeMario}` });
    await expect(tarjeta).toContainText('Carnet de entrenador', { ignoreCase: true });
    await expect(tarjeta.getByRole('img', { name: 'Foto pendiente' })).toBeVisible();
    await expect(tarjeta.getByRole('img', { name: 'Código QR del carnet' })).toBeVisible();
    await verificarSinDesplazamientoHorizontal(movil);

    await tarjeta.getByRole('button', { name: 'Agregar foto' }).click();
    const dialogo = movil.getByRole('dialog', { name: 'Agregar foto' });
    await expect(dialogo).toContainText(`Entrenador: ${nombreDeMario}`);
    const imagen = await sharp({ create: { width: 400, height: 500, channels: 3, background: '#3b6ea5' } })
      .jpeg()
      .toBuffer();
    await dialogo
      .getByLabel('Elegir una foto')
      .setInputFiles({ name: 'mario.jpg', mimeType: 'image/jpeg', buffer: imagen });
    await dialogo.getByRole('button', { name: 'Guardar foto' }).click();
    await expect(tarjeta.getByRole('img', { name: `Foto de ${nombreDeMario}` })).toBeVisible();
    await expect(tarjeta.getByRole('button', { name: 'Cambiar foto' })).toBeVisible();
    expect(await fallasDeAxe(movil)).toEqual([]);

    // 2. La secretaria, en la PC: la ve en la lista, abre el carnet y descarga el PDF.
    const recepcion = await entrar(contextos, nuevo(1280, 800), datos.nombreCorto, datos.secretaria.dni);
    const page = await recepcion.newPage();
    await page.goto('/panel/alumnos');
    await page.getByRole('link', { name: 'Carnets de entrenadores' }).click();
    const lista = page.getByRole('list', { name: 'Entrenadores' });
    const deMario = lista.getByRole('listitem').filter({ hasText: nombreDeMario });
    await expect(deMario.getByRole('img', { name: `Foto de ${nombreDeMario}` })).toBeVisible();
    await expect(deMario).toContainText(datos.mario.dni);
    await expect(lista.getByRole('listitem').filter({ hasText: datos.lucia.apellidos })).toContainText(
      'QR sin generar',
    );
    expect(await fallasDeAxe(page)).toEqual([]);

    await page.getByRole('button', { name: `Ver carnet de ${nombreDeMario}` }).click();
    const carnet = page.getByRole('dialog', { name: `Carnet de ${nombreDeMario}` });
    await expect(carnet.getByRole('button', { name: 'Cambiar su QR' })).toBeVisible();
    const descarga = page.waitForEvent('download');
    await carnet.getByRole('button', { name: 'Descargar PDF' }).click();
    const archivo = await descarga;
    expect(archivo.suggestedFilename()).toBe('carnet.pdf');
    expect((await readFile(await archivo.path())).subarray(0, 4).toString()).toBe('%PDF');
    // Ni el DNI ni el token llegan a la dirección.
    expect(page.url()).not.toContain(datos.mario.dni);
  } finally {
    await Promise.all([...contextos.values()].map((contexto) => contexto.close()));
  }
});
