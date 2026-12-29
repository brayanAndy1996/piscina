// spec: 023-yape-recepcion-datos-pago (pruebas protegidas)
// Actualizada por la 038c (spec 038-cupo-por-hora, criterios 45 y 48; D-43): el formulario empieza por «¿A quién inscribes?» y el mes se elige después del plan. No cambia lo que comprueba.
import { randomBytes } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import sharp from 'sharp';
import { dniInventado, ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { type DatosDeLaAcademiaDeCobro, sembrarAcademiaDeCobro } from '../utilidades/sembrar-academia-de-cobro';
import { fueraDeDomingo } from '../utilidades/horarios';
import { elegirAQuien, elegirMesCompletoSiSePregunta } from '../utilidades/inscripcion';

// Historia 023a, criterio 23 (crítico, E2E; HU-07 a HU-09, D-04, D-34): recepción registra el Yape de una solicitud y lo aprueba, de punta a punta.
// Siembra su propia academia por SQL (`utilidades/sembrar-academia-de-cobro.ts`: un administrador, una secretaria, un plan semanal de S/ 400.00 con 4 clases y una clase cada
// día): no depende de la semilla ni de la hora a la que corre.
//   1. La secretaria entra, abre la caja del día y, desde «Nueva inscripción» (el formulario de siempre, con su sesión), inscribe a dos personas distintas.
//   2. En «Solicitudes» registra el Yape de la primera con una imagen, el número de operación, el monto (el total ya escrito) y la fecha de hoy: el diálogo dice
//      «Comprobante registrado. Queda en Pagos por verificar.» y ofrece «Verificar ahora». La solicitud pasa a EN_VERIFICACION y la caja no cambia.
//   3. En «Pagos por verificar» aprueba el pago: la solicitud queda CONFIRMADA con su ticket, el ingreso entra a la caja como Yape y el alumno tiene su carnet.
//   4. Con la segunda solicitud, repite el mismo número de operación: el diálogo muestra el aviso de número ya usado y no se crea otro pago.
// La prueba no escribe el nombre accesible «Cobrar en efectivo la solicitud» para el botón nuevo: el botón del Yape se llama «Registrar el Yape o la transferencia de la
// solicitud {código}» (criterio 20). Los nombres del diálogo (método, número de operación, monto, fecha de la operación y la imagen) siguen a los del cobro de la clase
// particular y a los del seguimiento; el input del archivo se busca por su tipo.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

const NOMBRE_DIA_DE_LA_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'] as const;

/** La fecha de hoy en Lima como `AAAA-MM-DD`. */
function hoyEnLima(instante: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(instante);
}

/** El día de la semana de una fecha `AAAA-MM-DD`, como lo escribe la web. */
function nombreDelDia(fecha: string): string {
  const [anio = 0, mes = 1, dia = 1] = fecha.split('-').map(Number);
  return NOMBRE_DIA_DE_LA_SEMANA[new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay()] as string;
}

/** Una sesión de navegador propia (el ingreso tiene un límite por minuto y por IP: se entra una sola vez). */
async function nuevaSesion(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
  });
  return contexto.newPage();
}

interface Persona {
  nombres: string;
  apellidos: string;
  dni: string;
  celular: string;
}

/** Inscribe a `persona` con el formulario de siempre (la sesión de recepción está abierta en `pagina`) y devuelve el código de su solicitud. */
async function inscribirDesdeElFormulario(
  pagina: Page,
  datos: DatosDeLaAcademiaDeCobro,
  persona: Persona,
): Promise<string> {
  const manana = fueraDeDomingo(hoyEnLima(new Date(Date.now() + 24 * 60 * 60 * 1000)), 1);
  await pagina.goto(`/a/${datos.nombreCorto}/inscripcion`);
  await expect(pagina.getByRole('heading', { level: 1, name: 'Inscripción' })).toBeVisible();
  const botonSiguiente = pagina.getByRole('button', { name: 'Siguiente', exact: true });
  await elegirAQuien(pagina, 'MAYOR');
  await botonSiguiente.click();
  await pagina.getByLabel('Nombres', { exact: true }).fill(persona.nombres);
  await pagina.getByLabel('Apellidos', { exact: true }).fill(persona.apellidos);
  await pagina.getByLabel('DNI', { exact: true }).fill(persona.dni);
  await pagina.getByLabel('Fecha de nacimiento').fill('1995-05-15');
  await pagina.getByLabel('Celular', { exact: true }).fill(persona.celular);
  await botonSiguiente.click();
  await pagina.getByLabel('Tipo de sangre').selectOption({ index: 1 });
  await pagina.getByLabel('Nombre del contacto').fill('Marta Herrera');
  await pagina.getByLabel('Celular del contacto').fill('912345678');
  await botonSiguiente.click();
  await pagina.getByLabel('Nivel', { exact: true }).selectOption('BASICO');
  await pagina.getByRole('radio', { name: new RegExp(datos.plan.nombre) }).check();
  // Con la ventana de renovación abierta el plan pregunta el mes: se elige el siguiente completo, que no depende del día del mes.
  await elegirMesCompletoSiSePregunta(pagina);
  await pagina
    .getByRole('group', { name: nombreDelDia(manana) })
    .getByRole('checkbox')
    .check();
  await botonSiguiente.click();
  await expect(pagina.getByRole('heading', { level: 2, name: 'Foto (opcional)' })).toBeVisible();
  await botonSiguiente.click();
  await expect(pagina.getByRole('heading', { level: 2, name: 'Resumen y confirmación' })).toBeVisible();
  await pagina.getByRole('checkbox', { name: 'Acepto el tratamiento de datos personales' }).check();
  await pagina.getByRole('checkbox', { name: 'Acepto el deslinde de responsabilidad' }).check();
  await pagina.getByRole('button', { name: 'Enviar inscripción' }).click();
  await expect(pagina.getByRole('heading', { level: 1, name: 'Tu solicitud quedó registrada' })).toBeVisible();
  const textoDelCodigo = await pagina.getByRole('region', { name: 'Tu código' }).innerText();
  const codigo = /AQ-[A-Z0-9-]+/.exec(textoDelCodigo)?.[0];
  expect(codigo).toBeTruthy();
  return codigo as string;
}

interface ElementoDeSolicitud {
  codigo: string;
  estado: string;
  monto: string;
  reservaVenceEn: string | null;
  pago: {
    metodo: string;
    estado: string;
    monto: string;
    numeroOperacion: string | null;
    numeroTicket: number | null;
  } | null;
}

/** El elemento de la solicitud en `GET /api/solicitudes` con la sesión de `pagina`. */
async function solicitudPorCodigo(pagina: Page, codigo: string): Promise<ElementoDeSolicitud> {
  const respuesta = await pagina.request.get('/api/solicitudes?estado=TODAS');
  expect(respuesta.ok(), await respuesta.text()).toBe(true);
  const cuerpo = (await respuesta.json()) as { solicitudes: ElementoDeSolicitud[] };
  const elemento = cuerpo.solicitudes.find((s) => s.codigo === codigo);
  expect(elemento, `la solicitud ${codigo} aparece en el panel`).toBeTruthy();
  return elemento as ElementoDeSolicitud;
}

test('la secretaria inscribe, registra el Yape de la solicitud con su imagen, lo aprueba en «Pagos por verificar» y el alumno queda con su carnet; un segundo registro con el mismo número avisa que ya se usó', async ({
  browser,
}) => {
  // Si la corrida ya gastó los ingresos del minuto, `pulsarIngresar` espera a que se libere el límite.
  test.setTimeout(240_000);
  const datos = await sembrarAcademiaDeCobro();
  const secretaria = await nuevaSesion(browser);
  const usados = new Set([datos.administrador.dni, datos.secretaria.dni]);
  const dniNuevo = (): string => {
    let dni = dniInventado();
    while (usados.has(dni)) dni = dniInventado();
    usados.add(dni);
    return dni;
  };
  const primera: Persona = { nombres: 'Lucía', apellidos: 'Herrera Campos', dni: dniNuevo(), celular: '987654321' };
  const segunda: Persona = { nombres: 'Mateo', apellidos: 'Salas Pinto', dni: dniNuevo(), celular: '987654322' };
  const numeroDeOperacion = `YP${randomBytes(4).toString('hex').toUpperCase()}`;
  const imagen = await sharp({ create: { width: 360, height: 640, channels: 3, background: '#f4f4f5' } })
    .jpeg()
    .toBuffer();
  const archivoDelComprobante = { name: 'comprobante.jpg', mimeType: 'image/jpeg', buffer: imagen };

  // 1. La secretaria entra, abre la caja del día y ve «Nueva inscripción» en su menú; inscribe a las dos personas con el formulario de siempre.
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
  await secretaria.goto('/panel/caja');
  await secretaria.getByLabel('Monto inicial (S/)').fill('100');
  await secretaria.getByRole('button', { name: 'Abrir caja' }).click();
  await expect(secretaria.getByText('Caja abierta con S/ 100.00.')).toBeVisible();
  await secretaria.goto('/panel');
  await expect(secretaria.getByRole('link', { name: /Nueva inscripción/ }).first()).toBeVisible();
  const codigoDeLaPrimera = await inscribirDesdeElFormulario(secretaria, datos, primera);
  const codigoDeLaSegunda = await inscribirDesdeElFormulario(secretaria, datos, segunda);
  expect(codigoDeLaSegunda).not.toBe(codigoDeLaPrimera);

  // 2. En «Solicitudes» registra el Yape de la primera: el botón nuevo está junto al de «Cobrar en efectivo» y lleva su propio nombre accesible.
  await secretaria.goto('/panel/solicitudes');
  const tarjeta = secretaria.getByRole('article', { name: `Solicitud ${codigoDeLaPrimera}` });
  await expect(tarjeta).toContainText(`${primera.nombres} ${primera.apellidos}`);
  await expect(
    tarjeta.getByRole('button', { name: `Cobrar en efectivo la solicitud ${codigoDeLaPrimera}` }),
  ).toBeVisible();
  const botonDelYape = tarjeta.getByRole('button', {
    name: `Registrar el Yape o la transferencia de la solicitud ${codigoDeLaPrimera}`,
  });
  await expect(botonDelYape).toBeVisible();
  await verificarSinDesplazamientoHorizontal(secretaria);
  const monto = (await solicitudPorCodigo(secretaria, codigoDeLaPrimera)).monto;
  await botonDelYape.click();
  const dialogo = secretaria.getByRole('dialog');
  await expect(dialogo).toContainText(codigoDeLaPrimera);
  await expect(dialogo).toContainText(`${primera.nombres} ${primera.apellidos}`);
  await dialogo.getByLabel('Método de pago').selectOption('YAPE');
  await dialogo.getByLabel('Número de operación').fill(numeroDeOperacion);
  expect(Number(await dialogo.getByLabel(/^Monto/).inputValue()), 'el monto ya viene escrito con el total').toBe(
    Number(monto),
  );
  await dialogo.getByLabel('Fecha de la operación').fill(hoyEnLima());
  await dialogo.locator('input[type="file"]').first().setInputFiles(archivoDelComprobante);
  await verificarSinDesplazamientoHorizontal(secretaria);
  await dialogo.getByRole('button', { name: /^Registrar/ }).click();
  await expect(dialogo).toContainText('Comprobante registrado. Queda en Pagos por verificar.', { timeout: 15_000 });
  await expect(dialogo.getByRole('link', { name: 'Verificar ahora' })).toBeVisible();

  // La solicitud pasa a EN_VERIFICACION con su pago y la caja no recibe nada todavía.
  const enRevision = await solicitudPorCodigo(secretaria, codigoDeLaPrimera);
  expect(enRevision.estado).toBe('EN_VERIFICACION');
  expect(enRevision.reservaVenceEn).toBeNull();
  expect(enRevision.pago).toMatchObject({
    metodo: 'YAPE',
    estado: 'PENDIENTE_VERIFICACION',
    monto,
    numeroOperacion: numeroDeOperacion,
    numeroTicket: null,
  });

  // 3. «Verificar ahora» lleva a «Pagos por verificar»: la secretaria aprueba el pago y queda el ticket.
  await dialogo.getByRole('link', { name: 'Verificar ahora' }).click();
  await expect(secretaria).toHaveURL(/\/panel\/pagos$/);
  const tarjetaDelPago = secretaria.getByRole('article', { name: `Pago de la solicitud ${codigoDeLaPrimera}` });
  await expect(tarjetaDelPago).toContainText(numeroDeOperacion);
  await tarjetaDelPago.getByRole('button', { name: `Aprobar el pago de la solicitud ${codigoDeLaPrimera}` }).click();
  const confirmacion = secretaria.getByRole('dialog', { name: `Aprobar el pago: ${codigoDeLaPrimera}` });
  const aprobar = confirmacion.getByRole('button', { name: /^Aprobar S\/ / });
  await expect(aprobar).toBeEnabled({ timeout: 15_000 });
  await aprobar.click();
  const resultado = secretaria.getByRole('dialog', { name: `Pago aprobado: ${codigoDeLaPrimera}` });
  await expect(resultado.getByRole('status')).toContainText('Se aprobó el pago', { timeout: 15_000 });
  await expect(resultado.getByRole('status')).toContainText('Ticket N.º 1');
  await resultado.getByRole('button', { name: 'Cerrar' }).click();
  await expect(tarjetaDelPago).toHaveCount(0, { timeout: 15_000 });

  // La solicitud queda CONFIRMADA con su ticket y el ingreso entra a la caja de hoy como Yape.
  const confirmada = await solicitudPorCodigo(secretaria, codigoDeLaPrimera);
  expect(confirmada.estado).toBe('CONFIRMADA');
  expect(confirmada.pago).toMatchObject({ metodo: 'YAPE', estado: 'CONFIRMADO', numeroTicket: 1 });
  const caja = await secretaria.request.get('/api/cajas/actual');
  expect(caja.ok(), await caja.text()).toBe(true);
  const resumen = ((await caja.json()) as { caja: { resumen: { esperado: Record<string, string> } } }).caja.resumen;
  expect(resumen.esperado['efectivo'], 'el Yape no suma al efectivo esperado').toBe('100.00');
  expect(Number(resumen.esperado['yape'])).toBe(Number(monto));

  // El carnet del alumno ya está disponible: se busca por su DNI y se abre su ficha.
  await secretaria.goto('/panel/alumnos');
  await secretaria.getByLabel('Buscar por DNI o nombre').fill(primera.dni);
  await secretaria.getByRole('button', { name: 'Buscar', exact: true }).click();
  await secretaria
    .getByRole('list', { name: 'Alumnos encontrados' })
    .getByRole('link', { name: new RegExp(primera.apellidos) })
    .click();
  await expect(
    secretaria.getByRole('article', { name: `Carnet de ${primera.nombres} ${primera.apellidos}` }),
  ).toBeVisible();
  await expect(secretaria.getByRole('img', { name: 'Código QR del carnet' }).first()).toBeVisible({ timeout: 15_000 });

  // 4. Con la segunda solicitud, el mismo número de operación: el diálogo avisa que ya se usó y no se crea otro pago.
  await secretaria.goto('/panel/solicitudes');
  const tarjetaDeLaSegunda = secretaria.getByRole('article', { name: `Solicitud ${codigoDeLaSegunda}` });
  await tarjetaDeLaSegunda
    .getByRole('button', { name: `Registrar el Yape o la transferencia de la solicitud ${codigoDeLaSegunda}` })
    .click();
  const dialogoDeLaSegunda = secretaria.getByRole('dialog');
  await dialogoDeLaSegunda.getByLabel('Método de pago').selectOption('YAPE');
  await dialogoDeLaSegunda.getByLabel('Número de operación').fill(numeroDeOperacion);
  await dialogoDeLaSegunda.getByLabel('Fecha de la operación').fill(hoyEnLima());
  await dialogoDeLaSegunda.locator('input[type="file"]').first().setInputFiles(archivoDelComprobante);
  await dialogoDeLaSegunda.getByRole('button', { name: /^Registrar/ }).click();
  await expect(dialogoDeLaSegunda).toContainText('Ese número de operación ya se registró', { timeout: 15_000 });
  await expect(dialogoDeLaSegunda).not.toContainText('Comprobante registrado');
  const sinCambios = await solicitudPorCodigo(secretaria, codigoDeLaSegunda);
  expect(sinCambios.estado).toBe('PENDIENTE_PAGO');
  expect(sinCambios.pago).toBeNull();
  await verificarSinDesplazamientoHorizontal(secretaria);
});
