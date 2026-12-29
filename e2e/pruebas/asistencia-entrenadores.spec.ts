import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import { pulsarIngresar, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { type ApiConReloj, arrancarApiConReloj, usarApiConReloj } from '../utilidades/api-con-reloj';
import {
  type DatosDeLaAsistenciaDeEntrenadores,
  sembrarAsistenciaDeEntrenadores,
} from '../utilidades/sembrar-asistencia-entrenadores';

// Spec 035b, criterio 30 (E2E no protegida): recepción escribe el QR de un entrenador en el campo de la lectora, lo ve en verde, registra un reemplazo en
// otra clase y los dos salen en R6 y en «Mi asistencia».
//
// No depende del día ni de la hora en que corre. Marcar exige una clase en curso (no hay clases en domingo ni de noche) y R6 solo cuenta las terminadas,
// así que la prueba levanta su propia API con el reloj en un lunes futuro y lo adelanta: 17:05 (marca), 17:40 (reemplazo) y 19:05 (las dos terminaron).
// El navegador usa esa API y ese mismo «hoy». Cada corrida siembra su propia academia.

const ZONA = '-05:00'; // America/Lima no tiene horario de verano.

/** El lunes (`AAAA-MM-DD`) que cae al menos una semana después de hoy en Lima: lo sembrado «ahora» queda antes. */
function lunesFuturo(): string {
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
  const fecha = new Date(`${hoy}T12:00:00Z`);
  const diasHastaElLunes = (8 - fecha.getUTCDay()) % 7;
  fecha.setUTCDate(fecha.getUTCDate() + diasHastaElLunes + 7);
  return fecha.toISOString().slice(0, 10);
}

async function abrirSesion(
  browser: Browser,
  baseURL: string | undefined,
  api: ApiConReloj,
  instante: Date,
  datos: DatosDeLaAsistenciaDeEntrenadores,
  dni: string,
  vista: { width: number; height: number },
): Promise<{ contexto: BrowserContext; page: Page }> {
  const contexto = await browser.newContext({
    baseURL,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
    viewport: vista,
  });
  await usarApiConReloj(contexto, api, instante);
  const page = await contexto.newPage();
  await page.goto(`/a/${datos.nombreCorto}/ingresar`);
  await page.getByLabel('DNI').fill(dni);
  await page.getByLabel('Contraseña').fill(dni);
  await pulsarIngresar(page);
  await expect(page).toHaveURL(/\/panel$/);
  return { contexto, page };
}

test('el QR de un entrenador y un reemplazo salen en R6 y en «Mi asistencia»', async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  const lunes = lunesFuturo();
  const alas = (hora: string) => new Date(`${lunes}T${hora}:00${ZONA}`);
  const fechaEnPantalla = lunes.split('-').reverse().join('/');
  const datos = await sembrarAsistenciaDeEntrenadores();
  const nombreDeMario = `${datos.mario.nombres} ${datos.mario.apellidos}`;
  const api = await arrancarApiConReloj(alas('17:05'));
  const contextos: BrowserContext[] = [];
  try {
    // 1. 17:05: la secretaria escribe el QR de Mario en el campo de la lectora y ve el resultado en verde.
    const recepcion = await abrirSesion(browser, baseURL, api, alas('17:05'), datos, datos.secretaria.dni, {
      width: 1280,
      height: 800,
    });
    contextos.push(recepcion.contexto);
    const { page } = recepcion;
    await page.goto('/panel/asistencia');
    const lectora = page.getByLabel('Lectora de QR');
    await lectora.fill(datos.mario.contenidoQr);
    await lectora.press('Enter');
    const resultado = page.getByRole('article', { name: 'Resultado: Asistencia registrada' });
    await expect(resultado).toHaveAttribute('data-color', 'verde');
    await expect(resultado).toContainText(nombreDeMario);
    await expect(resultado).toContainText('Puntual');
    await expect(resultado).toContainText(/Llegó a las 17:0\d/);
    await expect(resultado).toContainText('Vale hasta las 18:00');

    // 2. 17:40: Lucía no llega y Mario la cubre de 18:00 a 19:00.
    await api.fijarReloj(alas('17:40'));
    await recepcion.contexto.clock.setFixedTime(alas('17:40'));
    await page.getByRole('button', { name: 'Entrenadores', exact: true }).click();
    await page.getByRole('button', { name: 'Registrar reemplazo de Lucía Ríos Paz, 18:00 a 19:00 · Básico' }).click();
    const dialogo = page.getByRole('dialog', { name: 'Registrar reemplazo' });
    await dialogo.getByLabel('Entrenador que cubre').selectOption({ label: nombreDeMario });
    await dialogo.getByLabel('Motivo').fill('Lucía avisó que no llega');
    await dialogo.getByRole('button', { name: 'Registrar reemplazo' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Reemplazo registrado' })).toContainText(nombreDeMario);

    // 3. 19:05: las dos clases terminaron y salen en R6, con sus cifras.
    await api.fijarReloj(alas('19:05'));
    await recepcion.contexto.clock.setFixedTime(alas('19:05'));
    await page.goto('/panel/reportes');
    await page.getByLabel('Reporte', { exact: true }).selectOption('ASISTENCIA_ENTRENADORES');
    await page.getByRole('button', { name: 'Ver reporte' }).click();
    const registros = page.getByRole('table', { name: 'Registros' });
    const deMario = registros.getByRole('row').filter({ hasText: nombreDeMario });
    await expect(deMario).toHaveCount(2);
    await expect(deMario.nth(0)).toContainText(fechaEnPantalla);
    await expect(deMario.nth(0)).toContainText('17:00 a 18:00');
    await expect(deMario.nth(0)).toContainText('Dictada');
    await expect(deMario.nth(0)).toContainText('Puntual');
    await expect(deMario.nth(0)).toContainText('Código QR');
    await expect(deMario.nth(1)).toContainText('18:00 a 19:00');
    await expect(deMario.nth(1)).toContainText('Reemplazo');
    await expect(deMario.nth(1)).toContainText('Manual');
    const cifras = page
      .getByRole('table', { name: 'Por entrenador' })
      .getByRole('row')
      .filter({ hasText: nombreDeMario });
    // Dictadas 1, reemplazos 1 y nada más.
    await expect(cifras.getByRole('cell')).toHaveText([nombreDeMario, '1', '1', '0', '0', '0', '0']);
    await verificarSinDesplazamientoHorizontal(page);

    // 4. Mario, en su celular, abre «Mi asistencia» desde «Mi QR» y ve las dos, sin poder cambiar nada.
    const suyo = await abrirSesion(browser, baseURL, api, alas('19:05'), datos, datos.mario.dni, {
      width: 360,
      height: 780,
    });
    contextos.push(suyo.contexto);
    await suyo.page.getByRole('region', { name: 'Mi QR' }).getByRole('link', { name: 'Ver mi asistencia' }).click();
    await expect(suyo.page.getByRole('heading', { level: 1, name: 'Mi asistencia' })).toBeVisible();
    const clases = suyo.page.getByRole('list', { name: /^Tus clases de / }).getByRole('listitem');
    await expect(clases).toHaveCount(2);
    await expect(clases.nth(0)).toContainText('17:00 a 18:00 · Básico');
    await expect(clases.nth(0)).toContainText('Dictada');
    await expect(clases.nth(0)).toContainText('Puntual');
    await expect(clases.nth(1)).toContainText('18:00 a 19:00 · Básico');
    await expect(clases.nth(1)).toContainText('Reemplazo');
    await verificarSinDesplazamientoHorizontal(suyo.page);
    await expect(suyo.page.getByRole('main').locator('input, textarea')).toHaveCount(0);
    await expect(suyo.page.getByRole('main')).not.toContainText('S/');
  } finally {
    for (const contexto of contextos) {
      await contexto.unrouteAll({ behavior: 'ignoreErrors' });
      await contexto.close();
    }
    await api.detener();
  }
});
