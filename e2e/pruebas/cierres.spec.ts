// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
import { randomBytes } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { leerEstadoDeLosCierres, sembrarCierres } from '../utilidades/sembrar-cierres';

// Historia 017a, criterio 21: el flujo de los días de cierre de punta a punta. Siembra su propia academia por SQL (`utilidades/sembrar-cierres.ts`: un administrador, una
// secretaria, un entrenador, una clase de las 18:00 a las 19:00 y dos alumnos con la matrícula vigente del mes) y no depende de la semilla ni de la hora a la que corre: la
// fecha del cierre es hoy + 40 días de Lima (los cierres solo se registran hacia adelante) y la clase es de ese día de la semana.
//   1. El administrador ve «Días de cierre» en el inicio del panel, entra, no ve cierres y registra uno de todo el día (feriado, con detalle). La lista lo muestra vigente,
//      con su motivo y una clase afectada.
//   2. En el detalle del cierre ve la clase afectada (hora y entrenador) con sus dos alumnos; no hay clases particulares afectadas. Lo anula con un motivo: queda «Anulado» y
//      ya no muestra a los alumnos afectados.
//   3. La secretaria no ve «Días de cierre» en el inicio y, si abre /panel/cierres, se le dice que no tiene permiso.
// En la base: un solo cierre, anulado con su motivo; la auditoría tiene el registro y la anulación; ninguna asistencia ni falta nueva y las dos matrículas siguen.
// Lo que la web debe llamar así (la spec dice «Días de cierre», «Registrar cierre», «Todo el día» y «Anular cierre»; lo demás lo fija esta prueba): el campo `Fecha`, la casilla
// `Todo el día`, el campo `Motivo` (con `Feriado`, `Mantenimiento` y `Otro`), el campo `Detalle`, el botón `Guardar cierre`, el aviso de que alumnos y entrenadores verán el
// motivo y el detalle, la tarjeta `Cierre del DD/MM/AAAA` con su enlace `Ver las clases afectadas del cierre del DD/MM/AAAA`, la región `Clases afectadas`, el botón
// `Anular cierre` con su diálogo (campo `Motivo de la anulación` y botón `Confirmar anulación`) y los avisos `Cierre del DD/MM/AAAA registrado` y `Cierre anulado`.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

/** La ventana del límite de ingresos (10 por minuto y por IP, criterio 75 de 005), más un margen. */
const VENTANA_DE_INGRESOS_MS = 61_000;

/** Una sesión de navegador propia para cada persona (el ingreso tiene un límite por minuto y por IP: se entra una sola vez). */
async function nuevaSesion(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
  });
  return contexto.newPage();
}

test('el administrador registra un cierre de todo el día, ve las clases y los alumnos afectados y lo anula; la secretaria no ve «Días de cierre»', async ({
  browser,
}) => {
  // Si la corrida ya gastó los ingresos del minuto, `pulsarIngresar` espera a que se libere el límite.
  test.setTimeout(240_000);
  const datos = await sembrarCierres();
  const administrador = await nuevaSesion(browser);
  const secretaria = await nuevaSesion(browser);
  const nombresDeLosAlumnos = datos.alumnos.map((alumno) => `${alumno.nombres} ${alumno.apellidos}`);
  const entrenador = `${datos.entrenador.nombres} ${datos.entrenador.apellidos}`;
  const tituloDelCierre = `Cierre del ${datos.fechaTexto}`;

  // 1. El administrador entra, ve la opción en el inicio y abre la lista, que está vacía.
  const inicioDeLosIngresos = Date.now();
  await ingresarYCambiarClave(administrador, datos.nombreCorto, datos.administrador.dni, clave());
  await expect(administrador.getByRole('link', { name: /^Días de cierre/ })).toBeVisible();
  await administrador.getByRole('link', { name: /^Días de cierre/ }).click();
  await expect(administrador).toHaveURL(/\/panel\/cierres$/);
  await expect(administrador.getByRole('heading', { level: 1, name: 'Días de cierre' })).toBeVisible();
  await expect(administrador.getByRole('article', { name: /^Cierre del / })).toHaveCount(0);

  // Registra un cierre de todo el día: feriado, con detalle y con el aviso de quién verá el motivo.
  await administrador.getByRole('button', { name: 'Registrar cierre' }).click();
  await administrador.getByLabel('Fecha', { exact: true }).fill(datos.fecha);
  await administrador.getByLabel('Todo el día').check();
  await administrador.getByLabel('Motivo', { exact: true }).selectOption({ label: 'Feriado' });
  await administrador.getByLabel('Detalle').fill('Feriado de prueba E2E');
  await expect(administrador.getByText(/alumnos y entrenadores verán el motivo y el detalle/i)).toBeVisible();
  await verificarSinDesplazamientoHorizontal(administrador);
  await administrador.getByRole('button', { name: 'Guardar cierre' }).click();
  await expect(
    administrador.getByRole('status').filter({ hasText: `Cierre del ${datos.fechaTexto} registrado` }),
  ).toBeVisible();

  // La lista lo muestra vigente, de todo el día, con su motivo y la clase afectada.
  const tarjeta = administrador.getByRole('article', { name: tituloDelCierre });
  await expect(tarjeta).toContainText('Todo el día');
  await expect(tarjeta).toContainText('Feriado');
  await expect(tarjeta).toContainText('Vigente');
  await expect(tarjeta).toContainText('1 clase afectada');
  await verificarSinDesplazamientoHorizontal(administrador);

  // 2. El detalle muestra la clase afectada con su hora, su entrenador y sus dos alumnos; ninguna particular.
  await tarjeta.getByRole('link', { name: `Ver las clases afectadas del cierre del ${datos.fechaTexto}` }).click();
  await expect(administrador).toHaveURL(/\/panel\/cierres\/[^/]+$/);
  await expect(administrador.getByRole('heading', { level: 1, name: tituloDelCierre })).toBeVisible();
  const clases = administrador.getByRole('region', { name: 'Clases afectadas' });
  await expect(clases).toContainText(datos.claseTexto);
  await expect(clases).toContainText(entrenador);
  for (const alumno of nombresDeLosAlumnos) await expect(clases).toContainText(alumno);
  await verificarSinDesplazamientoHorizontal(administrador);

  // Lo anula con un motivo: queda «Anulado» y la clase vuelve a ser normal (ya no muestra alumnos afectados).
  await administrador.getByRole('button', { name: 'Anular cierre' }).click();
  const dialogo = administrador.getByRole('dialog', { name: 'Anular cierre' });
  await dialogo.getByLabel('Motivo de la anulación').fill('Se canceló el feriado de prueba');
  await dialogo.getByRole('button', { name: 'Confirmar anulación' }).click();
  await expect(administrador.getByRole('status').filter({ hasText: 'Cierre anulado' })).toBeVisible();
  await expect(administrador.getByText('Anulado', { exact: true }).first()).toBeVisible();
  await expect(administrador.getByRole('button', { name: 'Anular cierre' })).toHaveCount(0);
  for (const alumno of nombresDeLosAlumnos) await expect(administrador.getByText(alumno)).toHaveCount(0);

  // 3. La secretaria no ve «Días de cierre» y, si abre la página, se le dice que no tiene permiso.
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
  await expect(secretaria.getByRole('link', { name: /^Días de cierre/ })).toHaveCount(0);
  await secretaria.goto('/panel/cierres');
  await expect(secretaria.getByText('No tienes permiso para ver esta página')).toBeVisible();
  await expect(secretaria.getByRole('button', { name: 'Registrar cierre' })).toHaveCount(0);

  // En la base: un solo cierre de todo el día, anulado con su motivo; la auditoría guarda las dos acciones; nada de asistencia, faltas ni matrículas cambió.
  const estado = await leerEstadoDeLosCierres(datos.academiaId);
  expect(estado.cierres).toEqual([
    {
      fecha: datos.fecha,
      todo_el_dia: true,
      motivo: 'FERIADO',
      detalle: 'Feriado de prueba E2E',
      estado: 'ANULADO',
      motivo_anulacion: 'Se canceló el feriado de prueba',
    },
  ]);
  expect(estado.auditoria).toEqual(['CIERRE_REGISTRADO', 'CIERRE_ANULADO']);
  expect([estado.asistencias, estado.faltas, estado.matriculas]).toEqual([0, 0, 2]);

  // Los dos ingresos de esta prueba cuentan en el límite de ingresos por minuto de toda la corrida: se espera a que pase su ventana antes de terminar.
  const faltaParaLiberar = VENTANA_DE_INGRESOS_MS - (Date.now() - inicioDeLosIngresos);
  if (faltaParaLiberar > 0) await secretaria.waitForTimeout(faltaParaLiberar);
});
