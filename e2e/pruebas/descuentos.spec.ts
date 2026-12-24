// spec: 015-codigos-descuento (pruebas protegidas)
// Actualizada por la 038c (spec 038-cupo-por-hora, criterios 45 y 48; D-43): el formulario empieza por «¿A quién inscribes?» y el mes se elige después del plan. No cambia lo que comprueba.
import { randomBytes } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { dniInventado, ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { leerEstadoDelDescuento, sembrarDescuentos } from '../utilidades/sembrar-descuentos';
import { elegirAQuien, elegirMesCompletoSiSePregunta } from '../utilidades/inscripcion';
import { hoyEnLima } from '../utilidades/sembrar-panel';
import { fueraDeDomingo } from '../utilidades/horarios';

// Historia 015, criterio 37: el flujo con código de descuento de punta a punta. Siembra su propia academia por SQL (`utilidades/sembrar-descuentos.ts`: un
// administrador, una secretaria, un plan semanal de S/ 400.00 con 4 clases y una clase cada día): no depende de la semilla ni de la hora a la que corre.
//   1. El administrador crea el código «verano-10» (10 %, escrito con minúsculas y guion) y la lista lo muestra normalizado como VERANO10, vigente y sin usos.
//   2. Un cliente sin sesión se inscribe desde el formulario público: un código que no existe se explica, uno válido (escrito con espacios y minúsculas) se
//      aplica y muestra «Precio · Descuento · Total», «Quitar» lo retira y se vuelve a aplicar; la solicitud queda con el total con descuento.
//   3. La secretaria abre la caja, ve el descuento en la solicitud, cobra en efectivo el total con descuento y el ticket muestra las líneas del descuento.
//   4. El administrador ve en la lista de códigos el uso reservado primero y el uso confirmado y el monto descontado después.
// El plan de S/ 400.00 con 4 clases hace que el monto sea un múltiplo entero de 100 (S/ 100.00 por clase, también en una inscripción a mitad de mes): el 10 %
// se calcula sin redondeo y la prueba lee el precio de la pantalla en lugar de suponer el día del mes. Con la ventana de renovación abierta (los últimos días
// del mes), el plan pregunta el mes y la prueba elige el mes siguiente completo; fuera de ella, el mes en curso con la clase de mañana.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

const NOMBRE_DIA_DE_LA_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'] as const;

/** El día de la semana de una fecha `AAAA-MM-DD`, como lo escribe la web. */
function nombreDelDia(fecha: string): string {
  const [anio = 0, mes = 1, dia = 1] = fecha.split('-').map(Number);
  return NOMBRE_DIA_DE_LA_SEMANA[new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay()] as string;
}

/** Una sesión de navegador propia para cada persona (el ingreso tiene un límite por minuto y por IP: se entra una sola vez). */
async function nuevaSesion(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
  });
  return contexto.newPage();
}

/** `S/ 1,200.00` como los soles enteros `1200`. Los montos de esta prueba son enteros. */
function solesEnteros(texto: string): number {
  const partes = /S\/\s*([0-9,]+)\.00/.exec(texto);
  if (!partes?.[1]) throw new Error(`No hay un monto entero en «${texto}».`);
  return Number(partes[1].replace(/,/g, ''));
}

const soles = (monto: number) => `S/ ${monto.toLocaleString('en-US')}.00`;

/** Un 10 % sobre un total entero, redondeado hacia arriba al sol entero una sola vez (D-03), con aritmética entera. */
function conDiezPorCiento(total: number): { total: number; descontado: number } {
  const conDescuento = Math.floor((total * 9 + 9) / 10);
  return { total: conDescuento, descontado: total - conDescuento };
}

/** El primer monto del cuadro «Monto a pagar»: el total que se cobra (con descuento si hay un código aplicado). */
async function totalDelCuadro(pagina: Page): Promise<number> {
  const cuadro = pagina.getByRole('region', { name: 'Monto a pagar' });
  return solesEnteros(await cuadro.innerText());
}

test('el administrador crea un código, el cliente se inscribe con él, recepción cobra en efectivo con el descuento y la lista muestra el uso', async ({
  browser,
}) => {
  // Si la corrida ya gastó los ingresos del minuto, `pulsarIngresar` espera a que se libere el límite.
  test.setTimeout(240_000);
  const datos = await sembrarDescuentos();
  const administrador = await nuevaSesion(browser);
  const cliente = await nuevaSesion(browser);
  const secretaria = await nuevaSesion(browser);
  const hoy = hoyEnLima();
  const manana = fueraDeDomingo(hoyEnLima(new Date(Date.now() + 24 * 60 * 60 * 1000)), 1);
  const finDeLaVigencia = hoyEnLima(new Date(Date.now() + 90 * 24 * 60 * 60 * 1000));
  const usados = new Set([datos.administrador.dni, datos.secretaria.dni]);
  let dniDelCliente = dniInventado();
  while (usados.has(dniDelCliente)) dniDelCliente = dniInventado();
  const persona = { nombres: 'Lucía', apellidos: 'Herrera Campos', dni: dniDelCliente, celular: '987654321' };

  // 1. El administrador entra, abre «Códigos de descuento» y crea «verano-10»: la ayuda muestra cómo se guardará y la lista lo muestra normalizado.
  await ingresarYCambiarClave(administrador, datos.nombreCorto, datos.administrador.dni, clave());
  await administrador.goto('/panel/descuentos');
  await expect(administrador.getByRole('heading', { level: 1, name: 'Códigos de descuento' })).toBeVisible();
  await expect(administrador.getByText('Todavía no hay códigos de descuento.')).toBeVisible();
  await administrador.getByRole('button', { name: 'Nuevo código' }).click();
  const dialogoNuevo = administrador.getByRole('dialog', { name: 'Nuevo código' });
  await dialogoNuevo.getByLabel('Código', { exact: true }).fill('verano-10');
  await expect(dialogoNuevo).toContainText('Se guardará como VERANO10.');
  await dialogoNuevo.getByLabel('Descripción (opcional)').fill('Descuento de la prueba E2E');
  await dialogoNuevo.getByLabel('Porcentaje', { exact: true }).fill('10');
  await dialogoNuevo.getByLabel('Vale desde').fill(hoy);
  await dialogoNuevo.getByLabel('Vale hasta').fill(finDeLaVigencia);
  await dialogoNuevo.getByLabel('Usos máximos').fill('50');
  await dialogoNuevo.getByRole('button', { name: 'Crear código' }).click();
  await expect(dialogoNuevo).toHaveCount(0);
  await expect(administrador.getByRole('status').filter({ hasText: 'Código «VERANO10» creado.' })).toBeVisible();
  const filaDelCodigo = administrador
    .getByRole('listitem')
    .filter({ has: administrador.getByRole('heading', { name: 'VERANO10' }) });
  await expect(filaDelCodigo).toContainText('Vigente');
  await expect(filaDelCodigo).toContainText('10 %');
  await expect(filaDelCodigo).toContainText('Todos los planes');
  await expect(filaDelCodigo).toContainText('0 de 50 usados');
  await expect(filaDelCodigo).toContainText('0 usos con pago confirmado');
  await verificarSinDesplazamientoHorizontal(administrador);

  // 2. El cliente, sin sesión, abre el formulario público y llena los pasos hasta el resumen.
  await cliente.goto(`/a/${datos.nombreCorto}/inscripcion`);
  await expect(cliente.getByRole('heading', { level: 1, name: 'Inscripción' })).toBeVisible();
  const botonSiguiente = cliente.getByRole('button', { name: 'Siguiente', exact: true });
  await elegirAQuien(cliente, 'MAYOR');
  await botonSiguiente.click();
  await cliente.getByLabel('Nombres', { exact: true }).fill(persona.nombres);
  await cliente.getByLabel('Apellidos', { exact: true }).fill(persona.apellidos);
  await cliente.getByLabel('DNI', { exact: true }).fill(persona.dni);
  await cliente.getByLabel('Fecha de nacimiento').fill('1995-05-15');
  await cliente.getByLabel('Celular', { exact: true }).fill(persona.celular);
  await botonSiguiente.click();
  await cliente.getByLabel('Tipo de sangre').selectOption({ index: 1 });
  await cliente.getByLabel('Nombre del contacto').fill('Marta Herrera');
  await cliente.getByLabel('Celular del contacto').fill('912345678');
  await botonSiguiente.click();
  await cliente.getByLabel('Nivel', { exact: true }).selectOption('BASICO');
  await cliente.getByRole('radio', { name: new RegExp(datos.plan.nombre) }).check();
  // Con la ventana de renovación abierta el plan pregunta el mes: se elige el siguiente completo, que no depende del día del mes.
  await elegirMesCompletoSiSePregunta(cliente);
  await cliente
    .getByRole('group', { name: nombreDelDia(manana) })
    .getByRole('checkbox')
    .check();
  await botonSiguiente.click();
  await expect(cliente.getByRole('heading', { level: 2, name: 'Foto (opcional)' })).toBeVisible();
  await botonSiguiente.click();
  await expect(cliente.getByRole('heading', { level: 2, name: 'Resumen y confirmación' })).toBeVisible();

  // El total sin código, tal como lo calculó la API para este día; el descuento se calcula a partir de él.
  const totalSinCodigo = await totalDelCuadro(cliente);
  expect(totalSinCodigo).toBeGreaterThanOrEqual(100);
  expect(totalSinCodigo % 100).toBe(0);
  const esperado = conDiezPorCiento(totalSinCodigo);
  const seccionDelCodigo = cliente.getByRole('region', { name: '¿Tienes un código de descuento?' });
  const campoDelCodigo = cliente.getByRole('textbox', { name: 'Código de descuento' });
  await expect(cliente.getByLabel('Descuento aplicado')).toHaveCount(0);

  // Un código que no existe se explica junto al campo y el total no cambia.
  await campoDelCodigo.fill('NOEXISTE1');
  await seccionDelCodigo.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await expect(seccionDelCodigo).toContainText('Ese código no existe. Revisa que esté bien escrito.');
  expect(await totalDelCuadro(cliente)).toBe(totalSinCodigo);

  // El código escrito con espacios, guion y minúsculas se aplica normalizado, con sus tres líneas y el total con descuento.
  await campoDelCodigo.fill('  verano-10 ');
  await seccionDelCodigo.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await expect(seccionDelCodigo).toContainText('Código VERANO10 aplicado.');
  const lineasDelDescuento = cliente.getByLabel('Descuento aplicado');
  await expect(lineasDelDescuento).toContainText('Precio');
  await expect(lineasDelDescuento).toContainText(soles(totalSinCodigo));
  await expect(lineasDelDescuento).toContainText('Descuento VERANO10 (10 %)');
  await expect(lineasDelDescuento).toContainText(`−${soles(esperado.descontado)}`);
  await expect(lineasDelDescuento).toContainText('Total');
  await expect(lineasDelDescuento).toContainText(soles(esperado.total));
  expect(await totalDelCuadro(cliente)).toBe(esperado.total);

  // «Quitar» devuelve el total sin descuento y el campo vuelve a pedir un código; se aplica otra vez.
  await seccionDelCodigo.getByRole('button', { name: 'Quitar', exact: true }).click();
  await expect(campoDelCodigo).toBeVisible();
  await expect(cliente.getByLabel('Descuento aplicado')).toHaveCount(0);
  expect(await totalDelCuadro(cliente)).toBe(totalSinCodigo);
  await campoDelCodigo.fill('VERANO10');
  await seccionDelCodigo.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await expect(seccionDelCodigo).toContainText('Código VERANO10 aplicado.');
  expect(await totalDelCuadro(cliente)).toBe(esperado.total);
  await verificarSinDesplazamientoHorizontal(cliente);

  // Acepta los consentimientos obligatorios y envía: la solicitud queda con el total con descuento.
  await cliente.getByRole('checkbox', { name: 'Acepto el tratamiento de datos personales' }).check();
  await cliente.getByRole('checkbox', { name: 'Acepto el deslinde de responsabilidad' }).check();
  await cliente.getByRole('button', { name: 'Enviar inscripción' }).click();
  await expect(cliente.getByRole('heading', { level: 1, name: 'Tu solicitud quedó registrada' })).toBeVisible();
  const textoDelCodigo = await cliente.getByRole('region', { name: 'Tu código' }).innerText();
  const codigoDeLaSolicitud = /AQ-[A-Z0-9-]+/.exec(textoDelCodigo)?.[0];
  expect(codigoDeLaSolicitud).toBeTruthy();
  const solicitud = codigoDeLaSolicitud as string;
  expect(await totalDelCuadro(cliente)).toBe(esperado.total);
  await expect(cliente.getByLabel('Descuento aplicado')).toContainText('Descuento VERANO10 (10 %)');
  await expect(cliente.getByText(`Paga ${soles(esperado.total)} en recepción`)).toBeVisible();
  await verificarSinDesplazamientoHorizontal(cliente);

  // El uso queda reservado con la solicitud, pero todavía no está confirmado ni descontado.
  await administrador.reload();
  await expect(filaDelCodigo).toContainText('1 de 50 usados');
  await expect(filaDelCodigo).toContainText('0 usos con pago confirmado');
  await expect(filaDelCodigo).toContainText('descontado: S/ 0.00');

  // 3. La secretaria entra, abre la caja del día y ve la solicitud con el descuento y el total a cobrar.
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
  await secretaria.goto('/panel/caja');
  await secretaria.getByLabel('Monto inicial (S/)').fill('100');
  await secretaria.getByRole('button', { name: 'Abrir caja' }).click();
  await expect(secretaria.getByText('Caja abierta con S/ 100.00.')).toBeVisible();

  await secretaria.goto('/panel/solicitudes');
  const tarjeta = secretaria.getByRole('article', { name: `Solicitud ${solicitud}` });
  await expect(tarjeta).toContainText(`${persona.nombres} ${persona.apellidos}`);
  await expect(tarjeta).toContainText(soles(esperado.total));
  await expect(tarjeta.getByLabel('Descuento aplicado')).toContainText('Descuento VERANO10 (10 %)');
  await expect(tarjeta.getByLabel('Descuento aplicado')).toContainText(`−${soles(esperado.descontado)}`);
  await verificarSinDesplazamientoHorizontal(secretaria);

  // Cobra en efectivo: el diálogo muestra el total con descuento y sus líneas, y cobra exactamente ese total.
  await tarjeta.getByRole('button', { name: `Cobrar en efectivo la solicitud ${solicitud}` }).click();
  const dialogoDeCobro = secretaria.getByRole('dialog', { name: `Cobrar en efectivo: ${solicitud}` });
  await expect(dialogoDeCobro).toContainText('Total a cobrar');
  await expect(dialogoDeCobro).toContainText(soles(esperado.total));
  await expect(dialogoDeCobro.getByLabel('Descuento aplicado')).toContainText('Descuento VERANO10 (10 %)');
  await dialogoDeCobro.getByRole('button', { name: `Cobrar ${soles(esperado.total)}` }).click();
  const cobroHecho = secretaria.getByRole('dialog', { name: `Cobro registrado: ${solicitud}` });
  await expect(cobroHecho).toContainText(
    `Se cobró ${soles(esperado.total)} en efectivo a ${persona.nombres} ${persona.apellidos}.`,
  );

  // El ticket muestra el precio, el descuento y el total que se cobró.
  await cobroHecho.getByRole('link', { name: 'Imprimir ticket' }).click();
  await expect(secretaria).toHaveURL(/\/panel\/pagos\/[^/]+\/ticket$/);
  const ticket = secretaria.getByRole('article', { name: 'Ticket de pago' });
  await expect(ticket).toContainText('Concepto');
  const lineasDelTicket = ticket.getByLabel('Descuento aplicado');
  await expect(lineasDelTicket).toContainText(soles(totalSinCodigo));
  await expect(lineasDelTicket).toContainText('Descuento VERANO10 (10 %)');
  await expect(lineasDelTicket).toContainText(`−${soles(esperado.descontado)}`);
  await expect(ticket.locator('p').filter({ hasText: /^Total/ })).toContainText(soles(esperado.total));
  await verificarSinDesplazamientoHorizontal(secretaria);

  // 4. El administrador ve en la lista el uso confirmado y el monto descontado.
  await administrador.reload();
  await expect(filaDelCodigo).toContainText('1 de 50 usados');
  await expect(filaDelCodigo).toContainText('1 uso con pago confirmado');
  await expect(filaDelCodigo).toContainText(`descontado: ${soles(esperado.descontado)}`);

  // En la base: la matrícula guardó el tipo y el valor del código, el pago en efectivo confirmado es por el total con descuento y el alta quedó en la auditoría.
  const estado = await leerEstadoDelDescuento(datos.academiaId);
  expect(estado.matriculas).toHaveLength(1);
  expect(estado.matriculas[0]).toMatchObject({ descuento_tipo: 'PORCENTAJE', descuento_valor: '10.00' });
  expect(estado.pagos).toEqual([{ metodo: 'EFECTIVO', estado: 'CONFIRMADO', monto: `${esperado.total}.00` }]);
  expect(estado.auditoria).toContain('DESCUENTO_CREADO');
});
