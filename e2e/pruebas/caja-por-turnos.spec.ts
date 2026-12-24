// spec: 030-caja-por-turnos (pruebas protegidas)
// Actualizada por la 040 (spec 040-cierre-caja, criterios 22 y 23): «Efectivo contado» ya no es un campo: se cuenta por denominación, se declaran el Yape y la transferencia y se escribe quién recibió el efectivo. No se cambió nada más.
import { randomBytes } from 'node:crypto';
import { type Browser, expect, type Locator, type Page, test } from '@playwright/test';
import { dniInventado, ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { inscribir } from '../capturas/sembrar';
import { sembrarAcademiaDeCobro } from '../utilidades/sembrar-academia-de-cobro';

// Historia 030a, criterio 33 (D-39): la caja de cada persona de punta a punta, con dos personas cobrando a la vez y el ajuste del administrador.
//   1. S1 (la secretaria de la academia) abre su caja y cobra una inscripción en efectivo.
//   2. S2 (otra secretaria, creada por el administrador), sin caja, ve «Abre tu caja antes de cobrar» al cobrar; abre la suya y registra un egreso.
//   3. S1 cierra la suya: el cierre incluye su cobro y no el egreso de S2. Después de cerrar ofrece «Abrir otra caja», nunca «Reabrir caja».
//   4. El administrador abre su caja y registra un ajuste de ingreso que corrige la caja cerrada de S1: el ajuste queda en su caja, con su motivo y la caja que corrige.
//   5. Desde el historial, el administrador cierra la caja que S2 dejó abierta (el mismo diálogo de cierre); ninguna pantalla ofrece «Reabrir».
// Cada corrida siembra su propia academia (`sembrarAcademiaDeCobro`): no depende de la semilla ni de lo que dejaron otras corridas.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

/** La fecha de hoy en Lima, como la ve la web (`dd/MM/aaaa`). */
function hoyEnLima(): string {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date())
      .map((parte) => [parte.type, parte.value]),
  );
  return `${partes['day']}/${partes['month']}/${partes['year']}`;
}

/** Una sesión de navegador propia por persona (el ingreso tiene un límite por minuto y por IP). */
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
  await expect(pagina.getByRole('heading', { level: 1, name: 'Tu caja' })).toBeVisible();
  await expect(pagina.getByRole('heading', { name: 'Abrir tu caja' })).toBeVisible();
  await pagina.getByLabel('Monto inicial (S/)').fill(monto);
  await pagina.getByRole('button', { name: 'Abrir caja' }).click();
  await expect(pagina.getByText(`Caja abierta con S/ ${Number(monto).toFixed(2)}.`)).toBeVisible();
}

/** El total de la solicitud, como lo da el panel (`GET /api/solicitudes`), con la sesión de `pagina`. */
async function montoDeLaSolicitud(pagina: Page, codigo: string): Promise<string> {
  const respuesta = await pagina.request.get('/api/solicitudes');
  expect(respuesta.ok(), await respuesta.text()).toBe(true);
  const cuerpo = (await respuesta.json()) as { solicitudes: { codigo: string; monto: string }[] };
  const solicitud = cuerpo.solicitudes.find((s) => s.codigo === codigo);
  expect(solicitud, `la solicitud ${codigo} aparece en el panel`).toBeTruthy();
  return (solicitud as { monto: string }).monto;
}

/**
 * Cuenta `monto` (soles enteros) con billetes y monedas en el diálogo «Cerrar caja», declara S/ 0 de Yape y de transferencia y escribe quién recibe.
 */
async function contarYRecibir(dialogo: Locator, monto: string) {
  let resto = Number(monto);
  expect(Number.isInteger(resto), `el monto ${monto} son soles enteros`).toBe(true);
  for (const [tipo, valor] of [
    ['billetes', 100],
    ['billetes', 50],
    ['billetes', 20],
    ['billetes', 10],
    ['monedas', 5],
    ['monedas', 2],
    ['monedas', 1],
  ] as const) {
    const cantidad = Math.floor(resto / valor);
    resto -= cantidad * valor;
    if (cantidad > 0) {
      await dialogo.getByLabel(new RegExp(`^Cantidad de ${tipo} de S/ ${valor}(\\.00)?$`)).fill(String(cantidad));
    }
  }
  await expect(dialogo.getByRole('textbox', { name: /^Efectivo contado/ })).toHaveCount(0);
  await dialogo.getByLabel(/^Yape declarado/).fill('0');
  await dialogo.getByLabel(/^Transferencia declarada/).fill('0');
  await dialogo.getByLabel(/^Nombre de quien recibe el efectivo/).fill('Rosa Alvarez');
}

test('dos personas cobran a la vez, cada cobro entra a su caja; el administrador ajusta una caja cerrada y cierra la que quedó abierta; nadie reabre', async ({
  browser,
}) => {
  // Tres ingresos (el administrador y las dos secretarias): si la corrida ya gastó los del minuto, `pulsarIngresar` espera.
  test.setTimeout(300_000);
  const datos = await sembrarAcademiaDeCobro();
  const hoy = hoyEnLima();
  const segunda = { dni: dniInventado(), nombres: 'Lucía', apellidos: 'Benites Rojas' };
  while (segunda.dni === datos.administrador.dni || segunda.dni === datos.secretaria.dni) segunda.dni = dniInventado();
  const nombreDeS1 = `${datos.secretaria.nombres} ${datos.secretaria.apellidos}`;
  const nombreDeS2 = `${segunda.nombres} ${segunda.apellidos}`;

  const administrador = await nuevaSesion(browser);
  const s1 = await nuevaSesion(browser);
  const s2 = await nuevaSesion(browser);

  // El administrador entra y crea a la segunda secretaria (su contraseña inicial es su DNI).
  await ingresarYCambiarClave(administrador, datos.nombreCorto, datos.administrador.dni, clave());
  const creada = await administrador.request.post('/api/usuarios', {
    data: { dni: segunda.dni, nombres: segunda.nombres, apellidos: segunda.apellidos, rol: 'SECRETARIA' },
  });
  expect(creada.ok(), await creada.text()).toBe(true);

  // Dos inscripciones por cobrar, una para cada secretaria. Se envían por el mismo formulario, pero con la sesión del administrador (recepción, spec 007, criterio 33): esas peticiones
  // no suman en el límite de 10 envíos públicos por hora y por conexión, que toda la corrida de la E2E comparte (`diseno.spec.ts` y otras lo necesitan).
  const solicitudDeS1 = await inscribir(administrador.request, datos.nombreCorto, 1);
  const solicitudDeS2 = await inscribir(administrador.request, datos.nombreCorto, 2);

  // 1. S1 abre su caja con S/ 100 y cobra su inscripción en efectivo.
  await ingresarYCambiarClave(s1, datos.nombreCorto, datos.secretaria.dni, clave());
  await abrirCaja(s1, '100');
  const montoDeS1 = await montoDeLaSolicitud(s1, solicitudDeS1.codigo);
  await s1.goto('/panel/solicitudes');
  const tarjetaDeS1 = s1.getByRole('article', { name: `Solicitud ${solicitudDeS1.codigo}` });
  await tarjetaDeS1.getByRole('button', { name: `Cobrar en efectivo la solicitud ${solicitudDeS1.codigo}` }).click();
  const cobroDeS1 = s1.getByRole('dialog', { name: `Cobrar en efectivo: ${solicitudDeS1.codigo}` });
  await cobroDeS1.getByRole('button', { name: `Cobrar S/ ${montoDeS1}` }).click();
  await expect(s1.getByRole('dialog', { name: `Cobro registrado: ${solicitudDeS1.codigo}` })).toContainText(
    'en efectivo',
  );
  const esperadoDeS1 = (100 + Number(montoDeS1)).toFixed(2);

  // 2. S2, sin caja, no puede cobrar: el diálogo le pide abrir su caja (la de S1 no cuenta). Abre la suya y registra un egreso.
  await ingresarYCambiarClave(s2, datos.nombreCorto, segunda.dni, clave());
  await s2.goto('/panel/solicitudes');
  const tarjetaDeS2 = s2.getByRole('article', { name: `Solicitud ${solicitudDeS2.codigo}` });
  await tarjetaDeS2.getByRole('button', { name: `Cobrar en efectivo la solicitud ${solicitudDeS2.codigo}` }).click();
  const cobroDeS2 = s2.getByRole('dialog', { name: `Cobrar en efectivo: ${solicitudDeS2.codigo}` });
  await expect(cobroDeS2).toContainText('Abre tu caja antes de cobrar.');
  await expect(cobroDeS2.getByRole('button', { name: /^Cobrar S\// })).toBeDisabled();
  await verificarSinDesplazamientoHorizontal(s2);

  await s2.goto('/panel/caja');
  await expect(s2.getByRole('heading', { name: 'Abrir tu caja' })).toBeVisible();
  await expect(s2.getByRole('region', { name: 'Resumen de la caja' })).toHaveCount(0);
  await abrirCaja(s2, '50');
  await s2.getByRole('button', { name: 'Registrar egreso' }).click();
  const egreso = s2.getByRole('dialog', { name: 'Registrar egreso' });
  await egreso.getByLabel('Descripción').fill('Compra de tizas');
  await egreso.getByLabel('Monto (S/)').fill('10');
  await egreso.getByRole('button', { name: 'Registrar egreso' }).click();
  await expect(s2.getByText('Egreso registrado: S/ 10.00.')).toBeVisible();
  const resumenDeS2 = s2.getByRole('region', { name: 'Resumen de la caja' });
  await expect(resumenDeS2).toContainText(`Abierta por ${nombreDeS2}`);
  await expect(resumenDeS2.getByRole('listitem').filter({ hasText: 'Efectivo esperado' })).toContainText('S/ 40.00');
  // Su caja solo tiene su egreso: el cobro de S1 no entró aquí.
  await expect(s2.getByRole('list', { name: 'Movimientos' }).getByRole('listitem')).toHaveCount(1);
  await verificarSinDesplazamientoHorizontal(s2);

  // 3. S1 cierra la suya: el esperado es su cobro más su monto inicial, sin el egreso de S2.
  await s1.goto('/panel/caja');
  await expect(s1.getByRole('list', { name: 'Movimientos' })).not.toContainText('Compra de tizas');
  await s1.getByRole('button', { name: 'Cerrar caja' }).click();
  const cierreDeS1 = s1.getByRole('dialog', { name: 'Cerrar caja' });
  await expect(cierreDeS1).toContainText(`S/ ${esperadoDeS1}`);
  await contarYRecibir(cierreDeS1, esperadoDeS1);
  await cierreDeS1.getByRole('button', { name: 'Cerrar caja' }).click();
  await expect(s1.getByRole('dialog')).toHaveCount(0);
  const resultadoDeS1 = s1.getByRole('region', { name: 'Resultado del cierre' });
  await expect(resultadoDeS1).toContainText(`S/ ${esperadoDeS1}`);
  await expect(resultadoDeS1).toContainText('Cuadra');
  await expect(s1.getByRole('button', { name: 'Abrir otra caja' })).toBeVisible();
  await expect(s1.getByRole('button', { name: /Reabrir/ })).toHaveCount(0);
  await verificarSinDesplazamientoHorizontal(s1);

  // 4. El administrador abre su caja y registra un ajuste de ingreso que corrige la caja cerrada de S1 (la de S2 sigue abierta y no se ofrece).
  await abrirCaja(administrador, '100');
  await administrador.getByRole('button', { name: 'Registrar ajuste' }).click();
  const ajuste = administrador.getByRole('dialog', { name: 'Registrar ajuste' });
  const cajaCorregida = ajuste.getByLabel('Caja que corriges');
  await expect(cajaCorregida.getByRole('option')).toHaveCount(2);
  await ajuste.getByRole('button', { name: 'Registrar ajuste' }).click();
  await expect(ajuste.getByLabel('Monto (S/)')).toHaveAttribute('aria-invalid', 'true');
  await ajuste.getByRole('radio', { name: /Entra dinero/ }).check();
  await ajuste.getByLabel('Monto (S/)').fill('20');
  await ajuste.getByLabel('Motivo').fill('Faltó contar un sobre');
  await cajaCorregida.selectOption({ label: `${hoy} · ${nombreDeS1}` });
  await verificarSinDesplazamientoHorizontal(administrador);
  await ajuste.getByRole('button', { name: 'Registrar ajuste' }).click();
  await expect(administrador.getByRole('dialog')).toHaveCount(0);
  await expect(administrador.getByText('Ajuste registrado: entran S/ 20.00.')).toBeVisible();
  const movimientosDelAdministrador = administrador.getByRole('list', { name: 'Movimientos' });
  await expect(movimientosDelAdministrador).toContainText('Ajuste: Faltó contar un sobre');
  await expect(movimientosDelAdministrador).toContainText(`Corrige la caja del ${hoy} de ${nombreDeS1}`);
  await expect(
    administrador
      .getByRole('region', { name: 'Resumen de la caja' })
      .getByRole('listitem')
      .filter({ hasText: 'Efectivo esperado' }),
  ).toContainText('S/ 120.00');

  // 5. Desde el historial, el administrador ve las tres cajas y cierra la que S2 dejó abierta, con el mismo diálogo de cierre.
  await administrador.goto('/panel/cajas');
  const filas = administrador.getByRole('list', { name: 'Cajas' }).getByRole('listitem');
  await expect(filas).toHaveCount(3);
  await filas
    .filter({ hasText: `Abierta por ${nombreDeS2}` })
    .getByRole('link', { name: `Caja del ${hoy}` })
    .click();
  await expect(administrador.getByRole('heading', { level: 1, name: 'Detalle de la caja' })).toBeVisible();
  await expect(administrador.getByRole('link', { name: 'Ir a tu caja' })).toHaveCount(0);
  await administrador.getByRole('button', { name: 'Cerrar caja' }).click();
  const cierreDeLaOtra = administrador.getByRole('dialog', { name: 'Cerrar caja' });
  await expect(cierreDeLaOtra).toContainText('S/ 40.00');
  await contarYRecibir(cierreDeLaOtra, '40');
  await cierreDeLaOtra.getByRole('button', { name: 'Cerrar caja' }).click();
  await expect(administrador.getByRole('dialog')).toHaveCount(0);
  await expect(administrador.getByText('Caja cerrada. Este es el resultado del cierre.')).toBeVisible();
  await expect(administrador.getByRole('article', { name: 'Cierre 1' })).toContainText(
    `${datos.administrador.nombres} ${datos.administrador.apellidos},`,
  );
  await expect(administrador.getByRole('button', { name: 'Cerrar caja' })).toHaveCount(0);
  await verificarSinDesplazamientoHorizontal(administrador);

  // Ninguna pantalla ofrece «Reabrir»: ni el detalle de la caja cerrada de S1, ni el historial, ni la caja propia de nadie.
  await administrador.goto('/panel/cajas');
  await filas
    .filter({ hasText: `Abierta por ${nombreDeS1}` })
    .getByRole('link', { name: `Caja del ${hoy}` })
    .click();
  await expect(administrador.getByRole('article', { name: 'Cierre 1' })).toContainText('Cuadra');
  await expect(administrador.getByRole('button', { name: /Reabrir/ })).toHaveCount(0);
  await s2.goto('/panel/caja');
  await expect(s2.getByRole('region', { name: 'Resultado del cierre' })).toBeVisible();
  await expect(s2.getByRole('button', { name: /Reabrir/ })).toHaveCount(0);
  await expect(s2.getByRole('button', { name: 'Abrir otra caja' })).toBeVisible();

  // Ninguna sesión se guardó en el navegador (solo vive en la cookie httpOnly).
  for (const pagina of [administrador, s1, s2]) {
    expect(await pagina.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
  }
});
