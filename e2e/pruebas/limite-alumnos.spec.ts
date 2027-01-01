// spec: 049-limite-alumnos (pruebas protegidas)
import { randomBytes } from 'node:crypto';
import { type Browser, expect, type Page, type Response, test } from '@playwright/test';
import { dniInventado, ingresarYCambiarClave, pulsarIngresar } from '../ayudas-caja';
import { SUPERADMIN_E2E } from '../datos-e2e';
import { elegirAQuien, elegirMesCompletoSiSePregunta } from '../utilidades/inscripcion';
import { type DatosDeLaAcademiaDeCobro, sembrarAcademiaDeCobro } from '../utilidades/sembrar-academia-de-cobro';
import { conLaAcademia } from '../utilidades/sembrar-evaluaciones';

// Historia 049, T17 (E2E; criterios 1, 10, 11, 14, 22 y 24): el límite de alumnos de punta a punta, con el reloj real.
//   1. El Superadmin ve la academia «sin límite» y le pone límite 1.
//   2. Dos personas abren el formulario público mientras hay lugar. La primera envía y entra; la segunda envía y ve el aviso sin cifras (también quien abre
//      el formulario después, y recepción con su propio texto).
//   3. Con la academia llena, recepción cobra la solicitud de la primera, que queda como alumna con su usuario y su carnet. La segunda sigue sin poder entrar.
//   4. El Superadmin ve «1 de 1», sube el límite a 2 y la segunda entra con lo que ya había escrito, desde el mismo botón.
// Siembra su propia academia (la de cobro) con un teléfono inventado; los textos de los avisos son los de la especificación, escritos aquí.

const AVISO_PUBLICO = 'Por ahora no recibimos inscripciones nuevas.';
const AVISO_DE_RECEPCION = 'La academia llegó a su límite de alumnos. Pide la ampliación a Mybra Tech.';
const TELEFONO = '987 111 222';

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

const NOMBRE_DIA_DE_LA_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'] as const;

/** El día de la semana de mañana en Lima (lunes si mañana es domingo): la academia tiene clase de lunes a sábado. */
function diaDeClase(): string {
  const fecha = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(
    new Date(Date.now() + 24 * 60 * 60 * 1000),
  );
  const [anio = 0, mes = 1, dia = 1] = fecha.split('-').map(Number);
  const semana = new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay();
  return NOMBRE_DIA_DE_LA_SEMANA[semana === 0 ? 1 : semana] as string;
}

async function nuevaPagina(browser: Browser): Promise<Page> {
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
}

/** Abre el formulario público y lo llena hasta dejarlo listo para «Enviar inscripción», sin enviarlo. */
async function llenarSinEnviar(pagina: Page, datos: DatosDeLaAcademiaDeCobro, persona: Persona): Promise<void> {
  await pagina.goto(`/a/${datos.nombreCorto}/inscripcion`);
  const siguiente = pagina.getByRole('button', { name: 'Siguiente', exact: true });
  await elegirAQuien(pagina, 'MAYOR');
  await siguiente.click();
  await pagina.getByLabel('Nombres', { exact: true }).fill(persona.nombres);
  await pagina.getByLabel('Apellidos', { exact: true }).fill(persona.apellidos);
  await pagina.getByLabel('DNI', { exact: true }).fill(persona.dni);
  await pagina.getByLabel('Fecha de nacimiento').fill('1995-05-15');
  await pagina.getByLabel('Celular', { exact: true }).fill('987654321');
  await siguiente.click();
  await pagina.getByLabel('Tipo de sangre').selectOption({ index: 1 });
  await pagina.getByLabel('Nombre del contacto').fill('Marta Herrera');
  await pagina.getByLabel('Celular del contacto').fill('912345678');
  await siguiente.click();
  await pagina.getByLabel('Nivel', { exact: true }).selectOption('BASICO');
  await pagina.getByRole('radio', { name: new RegExp(datos.plan.nombre) }).check();
  await elegirMesCompletoSiSePregunta(pagina);
  await pagina.getByRole('group', { name: diaDeClase() }).getByRole('checkbox').check();
  await siguiente.click();
  await expect(pagina.getByRole('heading', { level: 2, name: 'Foto (opcional)' })).toBeVisible();
  await siguiente.click();
  await expect(pagina.getByRole('heading', { level: 2, name: 'Resumen y confirmación' })).toBeVisible();
  await pagina.getByRole('checkbox', { name: 'Acepto el tratamiento de datos personales' }).check();
  await pagina.getByRole('checkbox', { name: 'Acepto el deslinde de responsabilidad' }).check();
}

/** Pulsa «Enviar inscripción» y devuelve la respuesta del envío. */
async function enviar(pagina: Page, nombreCorto: string): Promise<Response> {
  const respuesta = pagina.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/a/${nombreCorto}/inscripcion`,
  );
  await pagina.getByRole('button', { name: 'Enviar inscripción' }).click();
  return respuesta;
}

/** La solicitud quedó registrada: devuelve su código. */
async function codigoRegistrado(pagina: Page): Promise<string> {
  await expect(pagina.getByRole('heading', { level: 1, name: 'Tu solicitud quedó registrada' })).toBeVisible();
  const texto = await pagina.getByRole('region', { name: 'Tu código' }).innerText();
  const codigo = /AQ-[A-Z0-9-]+/.exec(texto)?.[0];
  expect(codigo).toBeTruthy();
  return codigo as string;
}

/** El envío rechazado por la academia llena: 409 sin detalles ni cifras, y el mismo aviso que al abrir, sin sugerir otro plan ni otra hora. */
async function comprobarEnvioCerrado(pagina: Page, respuesta: Response): Promise<void> {
  expect(respuesta.status()).toBe(409);
  expect(await respuesta.json()).toEqual({ codigo: 'INSCRIPCIONES_CERRADAS', mensaje: AVISO_PUBLICO });
  const principal = pagina.getByRole('main');
  // El resumen ya muestra el teléfono de la academia: lo del aviso se mira dentro del aviso.
  const aviso = principal.getByRole('status').filter({ hasText: AVISO_PUBLICO });
  await expect(aviso).toBeVisible();
  await expect(aviso).toContainText('Contáctanos:');
  await expect(aviso.getByRole('link')).toHaveAttribute('href', 'tel:987111222');
  await expect(principal).not.toContainText(/límite|alumnos activos|otro plan|otra hora/i);
  await expect(pagina.getByRole('heading', { level: 1, name: 'Tu solicitud quedó registrada' })).toHaveCount(0);
  await expect(pagina.getByRole('button', { name: 'Enviar inscripción' })).toBeEnabled();
}

/** Lo que la base guarda de la academia y de una persona (por su DNI). */
function enLaBase(academiaId: string, dni: string) {
  return conLaAcademia(academiaId, async (cliente) => {
    const { rows } = await cliente.query<{
      fichas: number;
      estado: string | null;
      usuarios: number;
      matriculas: number;
      cobros: number;
    }>(
      `SELECT (SELECT count(*) FROM alumnos WHERE academia_id = $1::uuid AND dni = $2)::int AS fichas,
              (SELECT estado::text FROM alumnos WHERE academia_id = $1::uuid AND dni = $2) AS estado,
              (SELECT count(*) FROM usuarios WHERE academia_id = $1::uuid AND dni = $2 AND rol = 'ALUMNO')::int AS usuarios,
              (SELECT count(*) FROM matriculas WHERE academia_id = $1::uuid)::int AS matriculas,
              (SELECT count(*) FROM cobros WHERE academia_id = $1::uuid)::int AS cobros`,
      [academiaId, dni],
    );
    return rows[0]!;
  });
}

/** En la lista del Superadmin, con «Límite de alumnos» abierto: comprueba el valor actual, escribe el nuevo, guarda y devuelve el cuerpo del `PUT`. */
async function cambiarLimite(
  superadmin: Page,
  datos: DatosDeLaAcademiaDeCobro,
  actual: string,
  nuevo: string,
): Promise<unknown> {
  await superadmin.getByRole('button', { name: `Límite de alumnos de ${datos.nombreAcademia}`, exact: true }).click();
  const dialogo = superadmin.getByRole('dialog', { name: `Límite de alumnos de ${datos.nombreAcademia}` });
  const campo = dialogo.getByLabel('Límite de alumnos activos');
  await expect(campo).toHaveValue(actual);
  await campo.fill(nuevo);
  const respuesta = superadmin.waitForResponse(
    (r) =>
      r.request().method() === 'PUT' &&
      new URL(r.url()).pathname === `/api/plataforma/academias/${datos.academiaId}/limite-alumnos`,
  );
  await dialogo.getByRole('button', { name: 'Guardar' }).click();
  const recibida = await respuesta;
  expect(recibida.status()).toBe(200);
  await expect(dialogo).toHaveCount(0);
  return recibida.json();
}

test.use({ actionTimeout: 30_000 });

test('con límite 1 entra una persona y la segunda ve el aviso sin cifras; la primera paga y queda como alumna, y al subir el límite entra la segunda', async ({
  browser,
}) => {
  // Si la corrida ya gastó los ingresos del minuto, `pulsarIngresar` espera a que se libere el límite.
  test.setTimeout(240_000);
  const datos = await sembrarAcademiaDeCobro();
  await conLaAcademia(datos.academiaId, async (cliente) => {
    await cliente.query(
      `INSERT INTO configuraciones (academia_id, clave, valor) VALUES ($1::uuid, 'telefono', to_jsonb($2::text))`,
      [datos.academiaId, TELEFONO],
    );
  });
  const usados = new Set([datos.administrador.dni, datos.secretaria.dni]);
  const dniNuevo = (): string => {
    let dni = dniInventado();
    while (usados.has(dni)) dni = dniInventado();
    usados.add(dni);
    return dni;
  };
  const primera: Persona = { nombres: 'Lucía', apellidos: 'Herrera Campos', dni: dniNuevo() };
  const segunda: Persona = { nombres: 'Mateo', apellidos: 'Salas Pinto', dni: dniNuevo() };

  // 1. El Superadmin pone límite 1 (criterios 1 y 24).
  const superadmin = await nuevaPagina(browser);
  await superadmin.goto('/plataforma/ingresar');
  await superadmin.getByLabel('Correo').fill(SUPERADMIN_E2E.correo);
  await superadmin.getByLabel('Contraseña').fill(SUPERADMIN_E2E.clave);
  await pulsarIngresar(superadmin);
  await expect(superadmin.getByRole('heading', { level: 1, name: 'Academias' })).toBeVisible();
  const fila = superadmin.getByRole('listitem').filter({ hasText: datos.nombreCorto });
  await expect(fila).toContainText('0 alumnos activos · sin límite');
  expect(await cambiarLimite(superadmin, datos, '', '1')).toEqual({ limite: 1, activos: 0 });
  await expect(fila).toContainText('0 de 1 alumno activo');
  await expect(fila).not.toContainText('sin límite');

  // 2. Las dos abren y llenan el formulario mientras hay lugar. La primera entra; la segunda recibe el aviso (criterios 10 y 11).
  const paginaDeLaSegunda = await nuevaPagina(browser);
  await llenarSinEnviar(paginaDeLaSegunda, datos, segunda);
  const paginaDeLaPrimera = await nuevaPagina(browser);
  await llenarSinEnviar(paginaDeLaPrimera, datos, primera);
  expect((await enviar(paginaDeLaPrimera, datos.nombreCorto)).status()).toBe(201);
  const codigo = await codigoRegistrado(paginaDeLaPrimera);
  const antes = await enLaBase(datos.academiaId, segunda.dni);

  await comprobarEnvioCerrado(paginaDeLaSegunda, await enviar(paginaDeLaSegunda, datos.nombreCorto));
  expect(await enLaBase(datos.academiaId, segunda.dni), 'el envío rechazado no crea ni cambia nada').toEqual(antes);
  expect(antes).toEqual({ fichas: 0, estado: null, usuarios: 0, matriculas: 1, cobros: 1 });

  // Quien abre el formulario con la academia llena no ve los pasos (criterio 22) ni ninguna cifra.
  const visitante = await nuevaPagina(browser);
  await visitante.goto(`/a/${datos.nombreCorto}/inscripcion`);
  const cerrado = visitante.getByRole('main');
  await expect(cerrado.getByText(AVISO_PUBLICO)).toBeVisible();
  await expect(cerrado.getByText('Contáctanos:')).toBeVisible();
  await expect(cerrado.getByRole('link', { name: TELEFONO })).toHaveAttribute('href', 'tel:987111222');
  await expect(cerrado.getByRole('link', { name: 'Consulta tu solicitud' })).toBeVisible();
  await expect(cerrado.getByRole('link', { name: 'Ingresar' })).toBeVisible();
  await expect(visitante.getByRole('radio')).toHaveCount(0);
  await expect(visitante.getByRole('button', { name: 'Siguiente', exact: true })).toHaveCount(0);
  const textoSinElTelefono = (await cerrado.innerText())
    .replace(TELEFONO, '')
    .replaceAll(datos.nombreAcademia, '')
    .replaceAll(datos.nombreCorto, '');
  expect(textoSinElTelefono).not.toMatch(/\d/);
  const oferta = await visitante.request.get(`/api/a/${datos.nombreCorto}/inscripcion`);
  const cuerpoDeLaOferta = (await oferta.json()) as { recibeInscripciones: boolean };
  expect(cuerpoDeLaOferta.recibeInscripciones).toBe(false);
  // `mesEnCurso.aviso` es de la 039: aquí solo se buscan campos del límite.
  expect(JSON.stringify(cuerpoDeLaOferta)).not.toMatch(/"(limite|activos|lugares|lugaresTomados)"/);

  // 3. Recepción ve su propio texto al abrir el formulario (criterio 22) y cobra a la primera con la academia llena (criterio 14 a y c).
  const secretaria = await nuevaPagina(browser);
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
  await secretaria.goto(`/a/${datos.nombreCorto}/inscripcion`);
  await expect(secretaria.getByRole('main').getByText(AVISO_DE_RECEPCION)).toBeVisible();
  await expect(secretaria.getByRole('main').getByRole('link', { name: 'Ir al panel' })).toBeVisible();
  await expect(secretaria.getByRole('button', { name: 'Siguiente', exact: true })).toHaveCount(0);

  await secretaria.goto('/panel/caja');
  await secretaria.getByLabel('Monto inicial (S/)').fill('100');
  await secretaria.getByRole('button', { name: 'Abrir caja' }).click();
  await expect(secretaria.getByText('Caja abierta con S/ 100.00.')).toBeVisible();
  await secretaria.goto('/panel/solicitudes');
  const tarjeta = secretaria.getByRole('article', { name: `Solicitud ${codigo}` });
  await tarjeta.getByRole('button', { name: `Cobrar en efectivo la solicitud ${codigo}` }).click();
  const cobro = secretaria.getByRole('dialog', { name: `Cobrar en efectivo: ${codigo}` });
  await cobro.getByRole('button', { name: /^Cobrar S\/ / }).click();
  await expect(secretaria.getByRole('dialog', { name: `Cobro registrado: ${codigo}` })).toContainText('en efectivo');

  // Queda como alumna, con su usuario y su carnet.
  expect(await enLaBase(datos.academiaId, primera.dni)).toEqual({
    fichas: 1,
    estado: 'ALUMNO_ACTIVO',
    usuarios: 1,
    matriculas: 1,
    cobros: 1,
  });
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

  // El lugar sigue tomado, ahora por una alumna activa: la segunda todavía no entra.
  await comprobarEnvioCerrado(paginaDeLaSegunda, await enviar(paginaDeLaSegunda, datos.nombreCorto));

  // 4. El Superadmin ve el consumo, sube el límite y la segunda entra desde el mismo botón, sin volver a escribir (criterios 11, 24 y 1).
  await superadmin.reload();
  await expect(fila).toContainText('1 de 1 alumno activo');
  expect(await cambiarLimite(superadmin, datos, '1', '2')).toEqual({ limite: 2, activos: 1 });
  await expect(fila).toContainText('1 de 2 alumnos activos');

  expect((await enviar(paginaDeLaSegunda, datos.nombreCorto)).status()).toBe(201);
  expect(await codigoRegistrado(paginaDeLaSegunda)).not.toBe(codigo);
  expect(await enLaBase(datos.academiaId, segunda.dni)).toMatchObject({ fichas: 1, estado: 'CLIENTE', matriculas: 2 });
});
