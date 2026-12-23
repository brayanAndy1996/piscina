import { randomBytes } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import {
  contarYDeclarar,
  crearAcademiaConAdministrador,
  dniInventado,
  ingresarYCambiarClave,
  verificarSinDesplazamientoHorizontal,
} from '../ayudas-caja';

// Historia 030b, criterio 37: «Cajas del día» y el filtro por persona del historial de punta a punta. Cada corrida crea su propia academia (sin la semilla ni
// inscripciones públicas: el límite de 10 por hora es de toda la corrida). El administrador abre su caja, registra un egreso y la cierra con un faltante;
// crea a una secretaria, que abre la suya y la deja abierta.
//   1. El administrador entra a «Cajas del día» desde el menú: ve las dos cajas y la fila de totales, abre el detalle de una y vuelve.
//   2. Una fecha posterior a hoy se explica junto al campo; un día sin cajas lo dice.
//   3. En «Historial de caja» filtra por persona sin pedir nada nuevo.
//   4. La secretaria, en «Cajas del día», ve solo la suya y sus totales son solo los suyos.
// La pantalla se mira también a 360 px (RNF-01): nada desborda.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

/** La fecha de hoy en Lima (`AAAA-MM-DD`) y la de mañana, como las pide el campo de fecha. */
function fechasDeLima() {
  const formato = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const texto = (instante: Date) => formato.format(instante);
  const ahora = new Date();
  return { hoy: texto(ahora), manana: texto(new Date(ahora.getTime() + 24 * 60 * 60 * 1000)) };
}

async function nuevaSesion(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
  });
  return contexto.newPage();
}

async function abrirCaja(pagina: Page, monto: string) {
  await pagina.goto('/panel/caja');
  await pagina.getByLabel('Monto inicial (S/)').fill(monto);
  await pagina.getByRole('button', { name: 'Abrir caja' }).click();
  await expect(pagina.getByText(`Caja abierta con S/ ${Number(monto).toFixed(2)}.`)).toBeVisible();
}

/** Abre con S/ 100, registra un egreso de S/ 15.50 y cierra con S/ 80: el esperado es S/ 84.50 y el faltante, S/ 4.50. */
async function abrirYCerrarConFaltante(pagina: Page) {
  await abrirCaja(pagina, '100');
  await pagina.getByRole('button', { name: 'Registrar egreso' }).click();
  const egreso = pagina.getByRole('dialog', { name: 'Registrar egreso' });
  await egreso.getByLabel('Descripción').fill('Compra de tizas');
  await egreso.getByLabel('Monto (S/)').fill('15.50');
  await egreso.getByRole('button', { name: 'Registrar egreso' }).click();
  await expect(pagina.getByText('Egreso registrado: S/ 15.50.')).toBeVisible();

  await pagina.getByRole('button', { name: 'Cerrar caja' }).click();
  const cierre = pagina.getByRole('dialog', { name: 'Cerrar caja' });
  await contarYDeclarar(cierre, '80');
  await cierre.getByLabel('Observación (obligatoria)').fill('Faltó el vuelto de la compra');
  await cierre.getByRole('button', { name: 'Cerrar caja' }).click();
  await expect(pagina.getByRole('region', { name: 'Resultado del cierre' })).toContainText('Faltante de S/ 4.50');
}

test('el administrador ve las cajas del día con sus totales y filtra el historial por persona; la secretaria ve solo la suya', async ({
  browser,
}) => {
  // Tres ingresos (la plataforma, el administrador y la secretaria): si la corrida ya gastó los del minuto, `pulsarIngresar` espera.
  test.setTimeout(240_000);
  const nombreCorto = `e2e-${randomBytes(4).toString('hex')}`;
  const nombreAcademia = `Academia E2E ${nombreCorto}`;
  const dniDelAdministrador = dniInventado();
  let dniDeLaSecretaria = dniInventado();
  while (dniDeLaSecretaria === dniDelAdministrador) dniDeLaSecretaria = dniInventado();
  const { hoy, manana } = fechasDeLima();
  const [anio, mes, dia] = hoy.split('-');
  const hoyVisto = `${dia}/${mes}/${anio}`;

  const administrador = await nuevaSesion(browser);
  const secretaria = await nuevaSesion(browser);

  await crearAcademiaConAdministrador(administrador, nombreCorto, nombreAcademia, dniDelAdministrador);
  await ingresarYCambiarClave(administrador, nombreCorto, dniDelAdministrador, clave());
  await abrirYCerrarConFaltante(administrador);

  const creada = await administrador.request.post('/api/usuarios', {
    data: { dni: dniDeLaSecretaria, nombres: 'Lucía', apellidos: 'Benites Rojas', rol: 'SECRETARIA' },
  });
  expect(creada.ok(), await creada.text()).toBe(true);
  await ingresarYCambiarClave(secretaria, nombreCorto, dniDeLaSecretaria, clave());
  await abrirCaja(secretaria, '50');

  // 1. Desde el menú, el administrador ve las dos cajas de hoy y la fila de totales.
  await administrador.goto('/panel');
  await administrador.getByRole('link', { name: 'Cajas del día' }).click();
  await expect(administrador).toHaveURL(/\/panel\/cajas\/dia$/);
  await expect(administrador.getByRole('heading', { level: 1, name: 'Cajas del día' })).toBeVisible();
  await expect(administrador.getByLabel('Fecha')).toHaveValue(hoy);
  await expect(administrador.getByText(`Mostrando las cajas del ${hoyVisto}.`)).toBeVisible();
  const filas = administrador.getByRole('list', { name: 'Cajas' }).getByRole('listitem');
  await expect(filas).toHaveCount(2);
  const filaDelAdministrador = filas.filter({ hasText: 'Caja de Rosa Quispe Mamani' });
  await expect(filaDelAdministrador).toContainText('Cerrada');
  await expect(filaDelAdministrador).toContainText('S/ 84.50');
  await expect(filaDelAdministrador).toContainText('S/ 80.00');
  await expect(filaDelAdministrador).toContainText('Efectivo: faltante de S/ 4.50');
  const filaDeLaSecretaria = filas.filter({ hasText: 'Caja de Lucía Benites Rojas' });
  await expect(filaDeLaSecretaria).toContainText('Abierta');
  await expect(filaDeLaSecretaria).toContainText('Sin cerrar');
  await expect(filaDeLaSecretaria).toContainText('S/ 50.00');
  const totales = administrador.getByRole('region', { name: 'Totales del día' });
  await expect(totales).toContainText('1 abierta y 1 cerrada');
  // Efectivo esperado: 84.50 de la caja cerrada más 50.00 de la abierta; lo contado y la diferencia son solo de la cerrada.
  await expect(totales).toContainText('S/ 134.50');
  await expect(totales).toContainText('S/ 80.00');
  await expect(totales).toContainText('Faltante de S/ 4.50');
  await expect(totales).toContainText('Cajas que no cuadran1');
  await verificarSinDesplazamientoHorizontal(administrador);

  // El enlace de la fila lleva al detalle de esa caja.
  await filaDelAdministrador.getByRole('link', { name: 'Caja de Rosa Quispe Mamani' }).click();
  await expect(administrador.getByRole('heading', { level: 1, name: 'Detalle de la caja' })).toBeVisible();
  await expect(administrador).toHaveURL(/\/panel\/cajas\/[0-9a-f-]{36}$/);
  await administrador.goBack();
  await expect(filas).toHaveCount(2);

  // 2. Una fecha posterior a hoy se explica y no muestra nada; un día sin cajas lo dice.
  await administrador.getByLabel('Fecha').fill(manana);
  await expect(administrador.getByText('La fecha no puede ser posterior a hoy.')).toBeVisible();
  await expect(administrador.getByLabel('Fecha')).toHaveAttribute('aria-invalid', 'true');
  await expect(administrador.getByRole('list', { name: 'Cajas' })).toHaveCount(0);
  await administrador.getByLabel('Fecha').fill('2020-01-01');
  await expect(administrador.getByText('Mostrando las cajas del 01/01/2020.')).toBeVisible();
  await expect(administrador.getByText('No hay cajas en esta fecha')).toBeVisible();
  await expect(administrador.getByRole('region', { name: 'Totales del día' })).toHaveCount(0);
  await administrador.getByLabel('Fecha').fill(hoy);
  await expect(filas).toHaveCount(2);

  // 3. El historial filtra por persona sobre la lista que ya cargó.
  await administrador.goto('/panel/cajas');
  const lista = administrador.getByRole('list', { name: 'Cajas' }).getByRole('listitem');
  await expect(lista).toHaveCount(2);
  const filtro = administrador.getByLabel('Abierta por');
  await expect(filtro.getByRole('option')).toHaveText([
    'Todas las personas',
    'Lucía Benites Rojas',
    'Rosa Quispe Mamani',
  ]);
  let pedidos = 0;
  administrador.on('request', (peticion) => {
    if (peticion.url().includes('/api/cajas')) pedidos += 1;
  });
  await filtro.selectOption({ label: 'Lucía Benites Rojas' });
  await expect(lista).toHaveCount(1);
  await expect(lista).toContainText('Abierta por Lucía Benites Rojas');
  await filtro.selectOption({ label: 'Rosa Quispe Mamani' });
  await expect(lista).toHaveCount(1);
  await expect(lista).toContainText('Abierta por Rosa Quispe Mamani');
  await filtro.selectOption({ label: 'Todas las personas' });
  await expect(lista).toHaveCount(2);
  expect(pedidos, 'el filtro por persona no pide nada a la API').toBe(0);
  await verificarSinDesplazamientoHorizontal(administrador);

  // 4. La secretaria solo ve la suya, y sus totales son solo los suyos.
  await secretaria.goto('/panel');
  await secretaria.getByRole('link', { name: 'Cajas del día' }).click();
  await expect(secretaria.getByRole('heading', { level: 1, name: 'Cajas del día' })).toBeVisible();
  await expect(secretaria.getByText('Ves las cajas que abriste o cerraste tú.')).toBeVisible();
  const suyas = secretaria.getByRole('list', { name: 'Cajas' }).getByRole('listitem');
  await expect(suyas).toHaveCount(1);
  await expect(suyas).toContainText('Caja de Lucía Benites Rojas');
  await expect(secretaria.getByText('Rosa Quispe Mamani')).toHaveCount(0);
  const totalesDeLaSecretaria = secretaria.getByRole('region', { name: 'Totales del día' });
  await expect(totalesDeLaSecretaria).toContainText('1 abierta y 0 cerradas');
  await expect(totalesDeLaSecretaria).toContainText('S/ 50.00');
  await expect(totalesDeLaSecretaria).not.toContainText('S/ 134.50');
  await verificarSinDesplazamientoHorizontal(secretaria);
});
