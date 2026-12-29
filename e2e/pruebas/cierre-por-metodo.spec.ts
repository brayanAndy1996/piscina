import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { type Browser, expect, type Locator, type Page, test } from '@playwright/test';
import {
  contarEfectivo,
  crearAcademiaConAdministrador,
  dniInventado,
  ingresarYCambiarClave,
  verificarSinDesplazamientoHorizontal,
} from '../ayudas-caja';

// Historia 040, criterio 27: el cierre por método de punta a punta. La secretaria abre con S/ 100, registra un egreso de S/ 15.50, cuenta S/ 80.00
// por denominación, declara 0 de Yape y de transferencia, ve el faltante de S/ 4.50, lo explica, escribe quién recibió y cierra; el
// administrador ve el cierre desde el historial con su desglose y descarga el PDF. Otra caja se cierra solo con el teclado en un ancho de 360 px.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

async function nuevaSesion(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
  });
  return contexto.newPage();
}

/** Avanza con Tab hasta que `destino` tiene el foco, como lo haría quien no usa el ratón. */
async function tabularHasta(pagina: Page, destino: Locator) {
  for (let pasos = 0; pasos < 40; pasos += 1) {
    if (await destino.evaluate((elemento) => elemento === document.activeElement)) return;
    await pagina.keyboard.press('Tab');
  }
  await expect(destino).toBeFocused();
}

test('la secretaria cierra por denominación con un faltante, el administrador lo revisa y descarga el PDF; otra caja se cierra solo con el teclado a 360 px', async ({
  browser,
}) => {
  // Dos ingresos además del de la plataforma: si la corrida ya gastó los del minuto, `pulsarIngresar` espera.
  test.setTimeout(240_000);
  const nombreCorto = `e2e-${randomBytes(4).toString('hex')}`;
  const dniDelAdministrador = dniInventado();
  let dniDeLaSecretaria = dniInventado();
  while (dniDeLaSecretaria === dniDelAdministrador) dniDeLaSecretaria = dniInventado();

  const administrador = await nuevaSesion(browser);
  const secretaria = await nuevaSesion(browser);
  await crearAcademiaConAdministrador(administrador, nombreCorto, `Academia E2E ${nombreCorto}`, dniDelAdministrador);
  await ingresarYCambiarClave(administrador, nombreCorto, dniDelAdministrador, clave());
  const creada = await administrador.request.post('/api/usuarios', {
    data: { dni: dniDeLaSecretaria, nombres: 'Lucía', apellidos: 'Benites Rojas', rol: 'SECRETARIA' },
  });
  expect(creada.ok(), await creada.text()).toBe(true);
  await ingresarYCambiarClave(secretaria, nombreCorto, dniDeLaSecretaria, clave());

  // 1. Abre con S/ 100 y registra un egreso de S/ 15.50.
  await secretaria.goto('/panel/caja');
  await secretaria.getByLabel('Monto inicial (S/)').fill('100');
  await secretaria.getByRole('button', { name: 'Abrir caja' }).click();
  await expect(secretaria.getByText('Caja abierta con S/ 100.00.')).toBeVisible();
  await secretaria.getByRole('button', { name: 'Registrar egreso' }).click();
  const egreso = secretaria.getByRole('dialog', { name: 'Registrar egreso' });
  await egreso.getByLabel('Descripción').fill('Compra de tizas');
  await egreso.getByLabel('Monto (S/)').fill('15.50');
  await egreso.getByRole('button', { name: 'Registrar egreso' }).click();
  await expect(secretaria.getByText('Egreso registrado: S/ 15.50.')).toBeVisible();

  // 2. Cuenta S/ 80, declara 0 en Yape y transferencia, ve el faltante, lo explica y dice quién recibió.
  await secretaria.getByRole('button', { name: 'Cerrar caja' }).click();
  const cierre = secretaria.getByRole('dialog', { name: 'Cerrar caja' });
  await expect(cierre).toContainText('S/ 84.50');
  await contarEfectivo(cierre, '80');
  await expect(cierre.getByLabel('Efectivo contado')).toHaveText('S/ 80.00');
  await cierre.getByLabel('Yape declarado (S/)').fill('0');
  await cierre.getByLabel('Transferencia declarada (S/)').fill('0');
  await expect(cierre.getByText('Diferencia en efectivo: Faltante de S/ 4.50')).toBeVisible();
  await expect(cierre.getByText('La caja no cuadra: falta dinero.')).toBeVisible();
  await cierre.getByLabel('Observación (obligatoria)').fill('Faltó el vuelto de la compra');
  await cierre.getByLabel('Nombre de quien recibe el efectivo').fill('Marta Salas');
  await cierre.getByRole('button', { name: 'Cerrar caja' }).click();
  await expect(secretaria.getByRole('dialog')).toHaveCount(0);
  await expect(secretaria.getByRole('region', { name: 'Resultado del cierre' })).toContainText('Faltante de S/ 4.50');

  // 3. El administrador lo ve en el historial, entra al detalle con el desglose y descarga el PDF.
  await administrador.goto('/panel/cajas');
  const fila = administrador.getByRole('list', { name: 'Cajas' }).getByRole('listitem');
  await expect(fila).toHaveCount(1);
  await expect(fila).toContainText('Efectivo: faltante de S/ 4.50');
  await fila.getByRole('link').click();
  const cierre1 = administrador.getByRole('article', { name: 'Cierre 1' });
  await expect(cierre1).toContainText('1 × billete de S/ 50');
  await expect(cierre1).toContainText('Yape declarado');
  await expect(cierre1).toContainText('Marta Salas');
  const descarga = administrador.waitForEvent('download');
  await administrador.getByRole('button', { name: 'Descargar PDF del cierre 1' }).click();
  const contenido = await readFile(await (await descarga).path());
  expect(contenido.subarray(0, 5).toString('latin1')).toBe('%PDF-');

  // 4. Otra caja, a 360 px y solo con el teclado: abrirla y cerrarla contando un billete de S/ 50.
  await secretaria.setViewportSize({ width: 360, height: 780 });
  await secretaria.goto('/panel/caja');
  await tabularHasta(secretaria, secretaria.getByRole('button', { name: 'Abrir otra caja' }));
  await secretaria.keyboard.press('Enter');
  await tabularHasta(secretaria, secretaria.getByLabel('Monto inicial (S/)'));
  await secretaria.keyboard.type('50');
  await secretaria.keyboard.press('Enter');
  await expect(secretaria.getByText('Caja abierta con S/ 50.00.')).toBeVisible();
  await tabularHasta(secretaria, secretaria.getByRole('button', { name: 'Cerrar caja' }));
  await secretaria.keyboard.press('Enter');
  const otroCierre = secretaria.getByRole('dialog', { name: 'Cerrar caja' });
  await expect(otroCierre.getByLabel('Cantidad de monedas de S/ 0.10', { exact: true })).toBeFocused();
  // Con Enter se baja hasta los billetes de S/ 50 (el noveno campo) sin enviar el cierre.
  for (let pasos = 0; pasos < 8; pasos += 1) await secretaria.keyboard.press('Enter');
  const billetesDe50 = otroCierre.getByLabel('Cantidad de billetes de S/ 50', { exact: true });
  await expect(billetesDe50).toBeFocused();
  await secretaria.keyboard.type('1');
  for (let pasos = 0; pasos < 3; pasos += 1) await secretaria.keyboard.press('Enter');
  await expect(otroCierre.getByLabel('Yape declarado (S/)')).toBeFocused();

  // Cada campo se toca cómodo (al menos 44 px) y nada se sale a lo ancho.
  for (const campo of await otroCierre.getByRole('textbox').all()) {
    expect((await campo.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  expect(await otroCierre.evaluate((elemento) => elemento.scrollWidth <= elemento.clientWidth)).toBe(true);
  await verificarSinDesplazamientoHorizontal(secretaria);
  await secretaria.setViewportSize({ width: 360, height: 780 });

  await secretaria.keyboard.type('0');
  await secretaria.keyboard.press('Tab');
  await secretaria.keyboard.type('0');
  await secretaria.keyboard.press('Tab');
  await secretaria.keyboard.type('Marta Salas');
  await expect(otroCierre.getByText('La caja cuadra.')).toBeVisible();
  await secretaria.keyboard.press('Enter');
  await expect(secretaria.getByRole('dialog')).toHaveCount(0);
  await expect(secretaria.getByText('Caja cerrada. Este es el resultado del cierre.')).toBeVisible();
  await expect(secretaria.getByRole('region', { name: 'Resultado del cierre' })).toContainText('Cuadra');
});
