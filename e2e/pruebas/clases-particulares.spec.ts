// spec: 016-clases-particulares (pruebas protegidas)
// A5 aprobado por Bryan el 04/12/2026: las pestañas incluyen «Por registrar» (criterio 40).
import { randomBytes } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import {
  leerAsistenciasParticulares,
  leerAuditoriaDeAsistenciasParticulares,
  leerEstadoDeLasClasesParticulares,
  sembrarClasePagada,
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
// Parte 016b (T31): el segundo caso de este archivo, «la secretaria registra la asistencia de una clase pagada ya terminada, con motivo».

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

/** Los minutos desde la medianoche de ahora, en Lima (el servidor y el navegador pueden estar en otra zona). */
function minutosDeLimaAhora(): number {
  const partes = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Lima',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const de = (tipo: string) => Number(partes.find((parte) => parte.type === tipo)?.value ?? '0');
  return de('hour') * 60 + de('minute');
}

// Historia 016, criterio 42 (parte 016b, criterios 30, 31, 35 y 40): el registro posterior de la asistencia de una clase particular ya pagada y terminada.
// Siembra por SQL (`sembrarClasePagada`) lo que dejaría el cobro de la 016a: la clase ya está pagada, con su ticket y su ingreso en la caja.
//   1. La secretaria ve «Por registrar» (y «Por cobrar») y en «Por registrar» la clase de ayer, de 08:00 a 09:00, ya terminada.
//   2. «Registrar asistencia» pide la hora de llegada y el motivo (campos vacíos: se dicen); una hora fuera de la clase (las 09:00, el fin no cuenta) la rechaza la
//      API; con las 08:20 y el motivo, queda «Tarde» (la tolerancia es de 10 minutos) y como registro posterior. La clase sale de «Por registrar» y no vuelve al recargar.
//   3. El entrenador ve «Mis clases particulares» en `/panel/mi-horario` y la clase como «Realizada», sin precio. Esa lista es de hoy en adelante, así que este paso
//      usa una segunda clase de hoy, de 08:00 a 08:30, registrada con las 08:05 («Puntual»). Las clases van desde las 08:00, por eso esa clase solo ha terminado
//      pasadas las 08:30 de Lima: antes de esa hora (madrugada) se omite la segunda clase y el paso 3, y queda anotado en la prueba.
// Se usan ingresos de la secretaria y del entrenador (dos del límite por minuto) y, como la prueba de arriba, se espera al final a que pase la ventana.
test('la secretaria registra con motivo la asistencia de una clase particular pagada que ya terminó y el entrenador la ve realizada', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const datos = await sembrarClasesParticulares();
  const ayer = hoyEnLima(new Date(Date.now() - 24 * 60 * 60 * 1000));
  const hoy = hoyEnLima();
  const hayClaseDeHoyTerminada = minutosDeLimaAhora() >= 8 * 60 + 31;
  await sembrarClasePagada(datos, { fecha: ayer, horaInicio: '08:00', duracionMinutos: 60 });
  if (hayClaseDeHoyTerminada) await sembrarClasePagada(datos, { fecha: hoy, horaInicio: '08:00', duracionMinutos: 30 });
  const persona = `${datos.persona.nombres} ${datos.persona.apellidos}`;
  const fechaDeAyer = diaMesAnio(ayer);
  const fechaDeHoy = diaMesAnio(hoy);
  const secretaria = await nuevaSesion(browser);
  const nombreDeLaTarjeta = (fecha: string) => `Clase particular de ${persona} el ${fecha} a las 08:00`;
  const nombreDelBoton = (fecha: string) =>
    `Registrar la asistencia de la clase de ${persona} del ${fecha} a las 08:00`;

  // 1. La secretaria ve «Por cobrar» y «Por registrar»; las clases pagadas no están por cobrar y sí por registrar.
  const inicioDeLosIngresos = Date.now();
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
  await secretaria.goto('/panel/clases-particulares');
  await expect(secretaria.getByRole('heading', { level: 1, name: 'Clases particulares' })).toBeVisible();
  await expect(secretaria.getByRole('tab')).toHaveText(['Por cobrar', 'Por registrar']);
  await expect(secretaria.getByText('No hay clases particulares por cobrar.')).toBeVisible();
  await secretaria.getByRole('tab', { name: 'Por registrar' }).click();
  const porRegistrar = secretaria.getByRole('list', { name: 'Clases por registrar' });
  await expect(porRegistrar.getByRole('article')).toHaveCount(hayClaseDeHoyTerminada ? 2 : 1);
  const tarjetaDeAyer = porRegistrar.getByRole('article', { name: nombreDeLaTarjeta(fechaDeAyer) });
  await expect(tarjetaDeAyer).toContainText(persona);
  await expect(tarjetaDeAyer).toContainText('Pagada');
  await expect(tarjetaDeAyer).toContainText(`${fechaDeAyer}, 08:00 a 09:00`);
  await expect(tarjetaDeAyer).toContainText('Ya terminó');
  await verificarSinDesplazamientoHorizontal(secretaria);

  // 2. «Registrar asistencia» de la clase de ayer: pide la hora de llegada y el motivo.
  await tarjetaDeAyer.getByRole('button', { name: nombreDelBoton(fechaDeAyer) }).click();
  const dialogo = secretaria.getByRole('dialog', { name: 'Registrar asistencia' });
  await expect(dialogo).toContainText(persona);
  await expect(dialogo).toContainText('La clase ya terminó.');
  const horaDeLlegada = dialogo.getByLabel('Hora de llegada');
  const motivo = dialogo.getByLabel('Motivo del registro posterior');
  await expect(horaDeLlegada).toHaveAttribute('type', 'time');
  await verificarSinDesplazamientoHorizontal(secretaria);

  // Con los campos vacíos se dice qué falta y no se registra nada.
  const registrar = dialogo.getByRole('button', { name: 'Registrar asistencia', exact: true });
  await registrar.click();
  await expect(dialogo).toContainText('Escribe la hora de llegada de la persona.');
  await horaDeLlegada.fill('08:20');
  await registrar.click();
  await expect(dialogo).toContainText('Escribe el motivo del registro posterior.');

  // Las 09:00 son el fin de la clase (el fin no cuenta): la API lo rechaza y el diálogo sigue abierto.
  await horaDeLlegada.fill('09:00');
  await motivo.fill('No se registró el día de la clase');
  await registrar.click();
  await expect(dialogo).toContainText('La hora de llegada tiene que estar dentro del horario de la clase.');
  await expect(dialogo).toBeVisible();
  expect(await leerAsistenciasParticulares(datos.academiaId)).toEqual([]);

  // Con las 08:20 queda registrada: «Tarde» pasados los 10 minutos de tolerancia, y como registro posterior.
  await horaDeLlegada.fill('08:20');
  await registrar.click();
  await expect(dialogo).toBeHidden();
  const avisoDeAyer = secretaria.getByRole('status').filter({ hasText: 'Asistencia registrada' });
  await expect(avisoDeAyer).toContainText(`${persona} llegó a las 08:20 (tarde), registro posterior.`);
  await expect(avisoDeAyer).toContainText('La clase quedó realizada.');
  await expect(porRegistrar.getByRole('article', { name: nombreDeLaTarjeta(fechaDeAyer) })).toHaveCount(0);

  // La clase de hoy, de 08:00 a 08:30, con las 08:05: «Puntual».
  if (hayClaseDeHoyTerminada) {
    const tarjetaDeHoy = porRegistrar.getByRole('article', { name: nombreDeLaTarjeta(fechaDeHoy) });
    await expect(tarjetaDeHoy).toContainText(`${fechaDeHoy}, 08:00 a 08:30`);
    await tarjetaDeHoy.getByRole('button', { name: nombreDelBoton(fechaDeHoy) }).click();
    await expect(dialogo).toContainText('La clase ya terminó.');
    await horaDeLlegada.fill('08:05');
    await motivo.fill('Se olvidó de registrarla');
    await registrar.click();
    await expect(dialogo).toBeHidden();
    await expect(secretaria.getByRole('status').filter({ hasText: 'Asistencia registrada' })).toContainText(
      `${persona} llegó a las 08:05 (puntual), registro posterior.`,
    );
  }

  // Ya no hay nada por registrar, tampoco al volver a abrir la pantalla.
  await expect(secretaria.getByText('No hay clases particulares por registrar.')).toBeVisible();
  await secretaria.goto('/panel/clases-particulares');
  await secretaria.getByRole('tab', { name: 'Por registrar' }).click();
  await expect(secretaria.getByText('No hay clases particulares por registrar.')).toBeVisible();
  await expect(secretaria.getByRole('article', { name: /^Clase particular de / })).toHaveCount(0);
  await verificarSinDesplazamientoHorizontal(secretaria);

  // En la base: cada clase quedó realizada con su asistencia manual de tipo particular (sin matrícula ni clase grupal), como registro posterior y con su motivo; y
  // cada registro quedó en la auditoría.
  const asistencias = await leerAsistenciasParticulares(datos.academiaId);
  expect(asistencias).toEqual([
    {
      fecha: ayer,
      hora_llegada: '08:20',
      estado_llegada: 'TARDE',
      metodo: 'MANUAL',
      tipo: 'PARTICULAR',
      registro_posterior: true,
      motivo: 'No se registró el día de la clase',
      sin_matricula_ni_clase: true,
      estado_de_la_clase: 'REALIZADA',
    },
    ...(hayClaseDeHoyTerminada
      ? [
          {
            fecha: hoy,
            hora_llegada: '08:05',
            estado_llegada: 'PUNTUAL',
            metodo: 'MANUAL',
            tipo: 'PARTICULAR',
            registro_posterior: true,
            motivo: 'Se olvidó de registrarla',
            sin_matricula_ni_clase: true,
            estado_de_la_clase: 'REALIZADA',
          },
        ]
      : []),
  ]);
  const estado = await leerEstadoDeLasClasesParticulares(datos.academiaId);
  expect(estado.clases.map((clase) => clase.estado)).toEqual(asistencias.map(() => 'REALIZADA'));
  expect(estado.clases.some((clase) => clase.fecha === ayer)).toBe(true);
  expect(await leerAuditoriaDeAsistenciasParticulares(datos.academiaId)).toEqual(
    asistencias.map(() => 'ASISTENCIA_PARTICULAR_REGISTRADA'),
  );

  // 3. El entrenador ve la clase de hoy como «Realizada» en «Mis clases particulares», sin precio ni pago.
  if (hayClaseDeHoyTerminada) {
    const entrenador = await nuevaSesion(browser);
    await ingresarYCambiarClave(entrenador, datos.nombreCorto, datos.entrenador.dni, clave());
    await entrenador.goto('/panel/mi-horario');
    await expect(entrenador.getByRole('heading', { level: 1, name: 'Mi horario' })).toBeVisible();
    await expect(entrenador.getByRole('heading', { level: 2, name: 'Mis clases particulares' })).toBeVisible();
    const mias = entrenador.getByRole('list', { name: 'Mis clases particulares' });
    await expect(mias.getByRole('listitem')).toHaveCount(1);
    await expect(mias).toContainText(persona);
    await expect(mias).toContainText('08:00 a 08:30');
    await expect(mias).toContainText('Realizada');
    await expect(mias).not.toContainText('S/');
    await verificarSinDesplazamientoHorizontal(entrenador);
  } else {
    test.info().annotations.push({
      type: 'omitido',
      description:
        'Antes de las 08:31 de Lima no hay una clase de hoy ya terminada: se omite la segunda clase y la lista del entrenador (es de hoy en adelante).',
    });
  }

  // Los ingresos de esta prueba cuentan en el límite por minuto de toda la corrida: se espera a que pase la ventana, como en la prueba de arriba.
  const faltaParaLiberar = VENTANA_DE_INGRESOS_MS - (Date.now() - inicioDeLosIngresos);
  if (faltaParaLiberar > 0) await secretaria.waitForTimeout(faltaParaLiberar);
});
