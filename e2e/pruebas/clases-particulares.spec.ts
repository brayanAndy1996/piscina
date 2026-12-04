// spec: 016-clases-particulares (pruebas protegidas)
// A5 aprobado por Bryan el 04/12/2026: las pestañas incluyen «Por registrar» (criterio 40).
import { randomBytes } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import {
  leerEstadoDeLasClasesParticulares,
  sembrarClasesParticulares,
} from '../utilidades/sembrar-clases-particulares';
import { hoyEnLima } from '../utilidades/sembrar-panel';

// Historia 016, criterio 42 (parte 016a): el flujo de la clase particular de punta a punta. Siembra su propia academia por SQL
// (`utilidades/sembrar-clases-particulares.ts`: un administrador, una secretaria, un entrenador y una persona ya registrada como cliente, DR-1) y no depende
// de la semilla ni de la hora a la que corre. La academia nace sin cajas: ninguna caja vieja estorba.
//   1. El administrador busca a la persona, elige entrenador, fecha, hora y precio, y usa «Guardar y autorizar»: la lista «Todas» la muestra autorizada.
//   2. La secretaria ve solo «Por cobrar» y «Por registrar» (sin pestañas de gestión); «Por cobrar» es donde cobra. Con la caja sin abrir, el diálogo de cobro lo avisa y no deja cobrar. Abre la caja de
//      hoy, la ve en «Por cobrar» y la cobra en efectivo por el precio autorizado; el ticket dice «Clase particular · fecha, hora a hora · Entrenador …».
//   3. La clase ya no está en «Por cobrar»; para el administrador pasó a «Pagada», y la caja muestra el ingreso.
// La parte 016b (asistencia de una clase pagada ya terminada) no es de esta entrega.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

/** La ventana del límite de ingresos (10 por minuto y por IP, criterio 75 de 005), más un margen. */
const VENTANA_DE_INGRESOS_MS = 61_000;

const diaMesAnio = (fecha: string) => fecha.split('-').reverse().join('/');

/** Una sesión de navegador propia para cada persona (el ingreso tiene un límite por minuto y por IP: se entra una sola vez). */
async function nuevaSesion(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
  });
  return contexto.newPage();
}

test('el administrador crea y autoriza una clase particular, la secretaria la cobra en efectivo y el ticket y la caja la muestran', async ({
  browser,
}) => {
  // Si la corrida ya gastó los ingresos del minuto, `pulsarIngresar` espera a que se libere el límite.
  test.setTimeout(240_000);
  const datos = await sembrarClasesParticulares();
  const administrador = await nuevaSesion(browser);
  const secretaria = await nuevaSesion(browser);
  const manana = hoyEnLima(new Date(Date.now() + 24 * 60 * 60 * 1000));
  const fecha = diaMesAnio(manana);
  const persona = `${datos.persona.nombres} ${datos.persona.apellidos}`;
  const entrenador = `${datos.entrenador.nombres} ${datos.entrenador.apellidos}`;
  const horario = `${fecha}, 10:00 a 11:00`;

  // 1. El administrador entra, abre «Clases particulares» y programa la clase de la persona.
  const inicioDeLosIngresos = Date.now();
  await ingresarYCambiarClave(administrador, datos.nombreCorto, datos.administrador.dni, clave());
  await administrador.goto('/panel/clases-particulares');
  await expect(administrador.getByRole('heading', { level: 1, name: 'Clases particulares' })).toBeVisible();
  await expect(administrador.getByRole('tab')).toHaveText(['Todas', 'Nueva clase', 'Por cobrar', 'Por registrar']);
  await expect(administrador.getByText('No hay clases particulares en este rango.')).toBeVisible();

  await administrador.getByRole('tab', { name: 'Nueva clase' }).click();
  await administrador.getByLabel('Buscar a la persona por DNI o nombre').fill(datos.persona.dni);
  await administrador.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(administrador.getByRole('list', { name: 'Personas encontradas' })).toContainText(datos.persona.dni);
  await expect(administrador.getByRole('list', { name: 'Personas encontradas' })).toContainText('Cliente');
  await administrador.getByRole('button', { name: `Elegir a ${persona}` }).click();
  await expect(administrador.getByText(`DNI ${datos.persona.dni}`)).toBeVisible();
  await administrador
    .getByLabel('Entrenador', { exact: true })
    .selectOption({ label: `${datos.entrenador.apellidos}, ${datos.entrenador.nombres}` });
  await administrador.getByLabel('Fecha', { exact: true }).fill(manana);
  await administrador.getByLabel('Hora de inicio').selectOption('10:00');
  await expect(administrador.getByLabel('Duración')).toHaveValue('60');
  await expect(administrador.getByText('Termina a las 11:00.')).toBeVisible();
  await administrador.getByLabel('Precio (S/)').fill('50');
  await verificarSinDesplazamientoHorizontal(administrador);
  await administrador.getByRole('button', { name: 'Guardar y autorizar' }).click();
  await expect(
    administrador.getByRole('status').filter({ hasText: `Clase de ${persona} guardada y autorizada` }),
  ).toBeVisible();

  // La lista «Todas» la muestra autorizada, con el horario, el entrenador y el precio; una autorizada se reprograma o se cancela, no se edita.
  await administrador.getByRole('tab', { name: 'Todas' }).click();
  const tarjetaDelAdministrador = administrador.getByRole('article', {
    name: `Clase particular de ${persona} el ${fecha} a las 10:00`,
  });
  await expect(tarjetaDelAdministrador).toContainText('Autorizada');
  await expect(tarjetaDelAdministrador).toContainText(horario);
  await expect(tarjetaDelAdministrador).toContainText(`Entrenador: ${entrenador}`);
  await expect(tarjetaDelAdministrador).toContainText('S/ 50.00');
  await expect(
    tarjetaDelAdministrador.getByRole('button', {
      name: `Reprogramar la clase de ${persona} del ${fecha} a las 10:00`,
    }),
  ).toBeVisible();
  await expect(
    tarjetaDelAdministrador.getByRole('button', { name: `Cancelar la clase de ${persona} del ${fecha} a las 10:00` }),
  ).toBeVisible();
  await expect(tarjetaDelAdministrador.getByRole('button', { name: /^Editar la clase/ })).toHaveCount(0);
  await verificarSinDesplazamientoHorizontal(administrador);

  // 2. La secretaria entra: tiene «Por cobrar» y «Por registrar»; en «Por cobrar» está la clase autorizada, con su persona, horario, entrenador y precio.
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
  await secretaria.goto('/panel/clases-particulares');
  await expect(secretaria.getByRole('heading', { level: 1, name: 'Clases particulares' })).toBeVisible();
  await expect(secretaria.getByRole('tab')).toHaveText(['Por cobrar', 'Por registrar']);
  const porCobrar = secretaria.getByRole('list', { name: 'Clases por cobrar' });
  const tarjeta = porCobrar.getByRole('article', { name: `Clase particular de ${persona} el ${fecha} a las 10:00` });
  await expect(tarjeta).toContainText(persona);
  await expect(tarjeta).toContainText(horario);
  await expect(tarjeta).toContainText(`Entrenador: ${entrenador}`);
  await expect(tarjeta).toContainText('S/ 50.00');
  await verificarSinDesplazamientoHorizontal(secretaria);

  // Con la caja sin abrir, el diálogo muestra el total, avisa que hay que abrirla y no deja cobrar.
  const botonDeCobro = tarjeta.getByRole('button', { name: `Cobrar la clase de ${persona} del ${fecha} a las 10:00` });
  await botonDeCobro.click();
  const dialogoDeCobro = secretaria.getByRole('dialog', { name: 'Cobrar la clase particular' });
  await expect(dialogoDeCobro).toContainText('Total a cobrar');
  await expect(dialogoDeCobro).toContainText('S/ 50.00');
  await expect(dialogoDeCobro).toContainText(`${horario} · Entrenador ${entrenador}`);
  await expect(dialogoDeCobro).toContainText('Abre la caja antes de cobrar.');
  await expect(dialogoDeCobro.getByRole('button', { name: 'Cobrar S/ 50.00' })).toBeDisabled();

  // Abre la caja del día y vuelve a cobrar.
  await secretaria.goto('/panel/caja');
  await secretaria.getByLabel('Monto inicial (S/)').fill('100');
  await secretaria.getByRole('button', { name: 'Abrir caja' }).click();
  await expect(secretaria.getByText('Caja abierta con S/ 100.00.')).toBeVisible();

  await secretaria.goto('/panel/clases-particulares');
  await botonDeCobro.click();
  await expect(dialogoDeCobro).toContainText('S/ 50.00');
  await expect(dialogoDeCobro).not.toContainText('Abre la caja antes de cobrar.');
  await dialogoDeCobro.getByRole('button', { name: 'Cobrar S/ 50.00' }).click();
  const cobroHecho = secretaria.getByRole('dialog', { name: 'Cobro registrado' });
  await expect(cobroHecho).toContainText(`Se cobró S/ 50.00 en efectivo a ${persona}.`);
  await expect(cobroHecho).toContainText('quedó pagada');

  // El ticket dice «Clase particular · fecha, hora a hora · Entrenador …» y el total que se cobró.
  await cobroHecho.getByRole('link', { name: 'Imprimir ticket' }).click();
  await expect(secretaria).toHaveURL(/\/panel\/pagos\/[^/]+\/ticket$/);
  const ticket = secretaria.getByRole('article', { name: 'Ticket de pago' });
  await expect(ticket).toContainText('Concepto');
  await expect(ticket).toContainText(`Clase particular · ${horario} · Entrenador ${entrenador}`);
  await expect(ticket).toContainText(persona);
  await expect(ticket.locator('p').filter({ hasText: /^Total/ })).toContainText('S/ 50.00');
  await verificarSinDesplazamientoHorizontal(secretaria);

  // 3. La clase ya no está en «Por cobrar»; la caja muestra el ingreso en efectivo y el esperado sube a S/ 150.00.
  await secretaria.getByRole('link', { name: '← Volver a las clases particulares' }).click();
  await expect(secretaria).toHaveURL(/\/panel\/clases-particulares$/);
  await expect(secretaria.getByText('No hay clases particulares por cobrar.')).toBeVisible();
  await expect(secretaria.getByRole('article', { name: /^Clase particular de / })).toHaveCount(0);

  await secretaria.goto('/panel/caja');
  const movimientos = secretaria.getByRole('list', { name: 'Movimientos' });
  await expect(movimientos.getByRole('listitem')).toHaveCount(1);
  await expect(movimientos).toContainText(`Clase particular: ${persona}`);
  await expect(movimientos).toContainText('Ingreso de + S/ 50.00');
  await expect(movimientos).toContainText('Efectivo');
  await expect(secretaria.getByRole('region', { name: 'Resumen de la caja' })).toContainText('S/ 150.00');
  await verificarSinDesplazamientoHorizontal(secretaria);

  // El administrador la ve pagada, con su ticket, y ya sin «Cancelar»: una pagada solo se reprograma.
  await administrador.goto('/panel/clases-particulares');
  const pagada = administrador.getByRole('article', { name: `Clase particular de ${persona} el ${fecha} a las 10:00` });
  await expect(pagada).toContainText('Pagada');
  await expect(pagada).toContainText('Pagada con efectivo');
  await expect(
    pagada.getByRole('button', { name: `Reprogramar la clase de ${persona} del ${fecha} a las 10:00` }),
  ).toBeVisible();
  await expect(pagada.getByRole('button', { name: /^Cancelar la clase/ })).toHaveCount(0);
  await administrador.getByRole('tab', { name: 'Por cobrar' }).click();
  await expect(administrador.getByText('No hay clases particulares por cobrar.')).toBeVisible();

  // En la base: una sola clase, pagada, por S/ 50.00 a las 10:00 con 60 minutos; un solo pago en efectivo confirmado por el precio; un solo ingreso en la
  // caja; y el alta con su autorización quedó en la auditoría.
  const estado = await leerEstadoDeLasClasesParticulares(datos.academiaId);
  expect(estado.clases).toEqual([
    { estado: 'PAGADA', precio: '50.00', fecha: manana, hora_inicio: '10:00:00', duracion_minutos: 60 },
  ]);
  expect(estado.pagos).toEqual([
    { concepto: 'CLASE_PARTICULAR', metodo: 'EFECTIVO', estado: 'CONFIRMADO', monto: '50.00' },
  ]);
  expect(estado.movimientos).toEqual([
    { tipo: 'INGRESO', concepto: 'CLASE_PARTICULAR', metodo: 'EFECTIVO', monto: '50.00' },
  ]);
  expect(estado.auditoria).toContain('CLASE_PARTICULAR_CREADA');
  expect(estado.auditoria).toContain('CLASE_PARTICULAR_AUTORIZADA');

  // Los dos ingresos de esta prueba cuentan en el límite de ingresos por minuto de toda la corrida. Las pruebas que siguen en el orden alfabético y no
  // esperan a que el límite se libere (las del panel del alumno y del entrenador, con 30 s de tiempo) fallarían con un 429; por eso se espera a que
  // pase la ventana de estos ingresos antes de terminar.
  const faltaParaLiberar = VENTANA_DE_INGRESOS_MS - (Date.now() - inicioDeLosIngresos);
  if (faltaParaLiberar > 0) await secretaria.waitForTimeout(faltaParaLiberar);
});
