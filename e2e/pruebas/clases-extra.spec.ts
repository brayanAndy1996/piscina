import { randomBytes } from 'node:crypto';
import { type Browser, expect, type Locator, type Page, test } from '@playwright/test';
import { ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { ahoraEnLima } from '../utilidades/sembrar-asistencia-sin-pago';
import {
  CLASES_DEL_PLAN,
  horaEnCurso,
  type Marca,
  sembrarClasesExtra,
  sembrarDosExtrasDeA,
} from '../utilidades/sembrar-clases-extra';
import { fallasDeAxe } from '../utilidades/sesiones-y-axe';

// Historia 045a, criterio 24 (D-43 punto 15): la secretaria asigna dos clases extra el mismo día, la alumna las ve en su panel, la secretaria quita una, y a otra alumna le marca dos
// clases del mismo día (con el escáner la que está en curso y después, con motivo, las que ya terminaron): la ficha baja de dos en dos. Con el reloj real: cada corrida siembra su propia academia con
// una clase cada hora y decide según la hora de Lima. Lo que a esa hora no se puede hacer (no hay dos horas por delante en lo que queda del mes, ninguna clase en curso o ninguna terminada) se anota
// en el informe.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;
const dos = (n: number) => String(n).padStart(2, '0');
const DIA_CON_CLASE = /^(Lunes|Martes|Miércoles|Jueves|Viernes|Sábado) \d{1,2}\/\d{1,2}$/;

async function nuevaPagina(browser: Browser, viewport: { width: number; height: number }): Promise<Page> {
  const contexto = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
    viewport,
    reducedMotion: 'reduce',
  });
  return contexto.newPage();
}

const anotar = (type: string, description: string) => test.info().annotations.push({ type, description });

/** «faltan programar N» de la sección «Clases del mes». */
async function faltanProgramar(seccion: Locator): Promise<number> {
  await expect(seccion).toContainText(/faltan programar \d+/);
  return Number(/faltan programar (\d+)/.exec((await seccion.textContent()) ?? '')?.[1]);
}

/** Marca las dos casillas más lejanas de un mismo día que tenga dos libres; `null` si en lo que queda del mes no hay ninguno. */
async function elegirDosDelMismoDia(dialogo: Locator): Promise<string | null> {
  const dias = dialogo.getByRole('group', { name: DIA_CON_CLASE });
  await expect(dias.first().or(dialogo.getByText('No quedan clases que se le puedan asignar este mes.'))).toBeVisible();
  for (let i = (await dias.count()) - 1; i >= 0; i -= 1) {
    const dia = dias.nth(i);
    const libres = dia.getByRole('checkbox', { disabled: false });
    const cuantas = await libres.count();
    if (cuantas < 2) continue;
    const primera = libres.nth(cuantas - 2);
    const segunda = libres.nth(cuantas - 1);
    await primera.check();
    // Tras marcar la primera las demás pueden deshabilitarse, pero la segunda es de otra hora.
    await segunda.check();
    return (await dia.locator('legend').textContent())?.toLowerCase() ?? null;
  }
  return null;
}

async function registrarPosterior(pagina: Page, marca: Marca) {
  const asistencia = pagina.getByRole('region', { name: 'Asistencia', exact: true });
  await asistencia.getByRole('button', { name: 'Registrar asistencia posterior' }).click();
  const dialogo = pagina.getByRole('dialog', { name: 'Registrar asistencia posterior' });
  await dialogo.getByLabel('Fecha de la clase').fill(marca.fecha);
  await dialogo.getByLabel('Hora de llegada').fill(`${dos(marca.hora)}:05`);
  await dialogo.getByLabel('Motivo').fill('No se leyó su QR en la puerta');
  await dialogo.getByRole('button', { name: 'Registrar asistencia' }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(pagina.getByRole('status').filter({ hasText: `a las ${dos(marca.hora)}:05` })).toBeVisible();
}

test.use({ actionTimeout: 30_000 });

test('asignar dos clases extra, verlas en el panel, quitar una y marcar dos del mismo día', async ({ browser }) => {
  test.setTimeout(300_000);
  const inicio = ahoraEnLima();
  const ultimoDelMes = new Date(Date.UTC(inicio.anio, inicio.mes, 0)).getUTCDate();
  // En los últimos minutos del mes, el mes sembrado deja de ser el mes en curso a mitad de la prueba.
  test.skip(
    inicio.dia === ultimoDelMes && inicio.hora === 23 && inicio.minuto >= 45,
    'Faltan menos de 15 minutos para que cambie el mes en America/Lima.',
  );
  const datos = await sembrarClasesExtra();
  const nombreDeA = `${datos.alumnaA.nombres} ${datos.alumnaA.apellidos}`;

  const secretaria = await nuevaPagina(browser, { width: 1280, height: 900 });
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());

  // 1. La secretaria asigna dos clases extra del mismo día.
  await secretaria.goto(`/panel/alumnos/${datos.alumnaA.id}`);
  const seccion = secretaria.getByRole('region', { name: 'Clases del mes' });
  await expect(seccion).toContainText(`Le quedan ${CLASES_DEL_PLAN} · `);
  const antes = await faltanProgramar(seccion);
  await seccion.getByRole('button', { name: 'Asignar clases extra' }).click();
  const dialogo = secretaria.getByRole('dialog', { name: 'Asignar clases extra' });
  const dia = await elegirDosDelMismoDia(dialogo);
  const extras = seccion.getByRole('list', { name: 'Clases extra' }).getByRole('listitem');
  if (dia === null) {
    anotar(
      'asignar sin probar',
      'En lo que queda del mes no hay un día con dos horas libres: las extras se sembraron.',
    );
    await sembrarDosExtrasDeA(datos);
    await secretaria.reload();
    await expect(extras).toHaveCount(2);
  } else {
    await expect(dialogo).toContainText(`2 de ${antes} clases elegidas`);
    expect(await fallasDeAxe(secretaria)).toEqual([]);
    await verificarSinDesplazamientoHorizontal(secretaria);
    await dialogo.getByRole('button', { name: 'Asignar 2 clases' }).click();
    await expect(seccion.getByRole('status')).toHaveText('Se asignaron 2 clases extra.');
    await expect(extras).toHaveCount(2);
    for (const fila of await extras.all()) await expect(fila).toContainText(dia);
    await expect(seccion).toContainText('2 clases extra');
    expect(await faltanProgramar(seccion)).toBe(antes - 2);
  }
  expect(await fallasDeAxe(secretaria)).toEqual([]);
  await verificarSinDesplazamientoHorizontal(secretaria);

  // 2. La alumna las ve en su panel, las dos el mismo día.
  const alumna = await nuevaPagina(browser, { width: 390, height: 844 });
  await ingresarYCambiarClave(alumna, datos.nombreCorto, datos.alumnaA.dni, clave());
  await expect(alumna.getByRole('heading', { level: 1, name: nombreDeA })).toBeVisible();
  const mias = alumna.getByRole('region', { name: 'Mis clases extra' });
  const misFilas = mias.getByTestId('mi-recuperacion');
  await expect(misFilas).toHaveCount(2);
  for (const fila of await misFilas.all()) {
    await expect(fila).toContainText('Clase extra');
    if (dia !== null) await expect(fila).toContainText(dia);
  }
  await expect(mias.getByRole('button')).toHaveCount(0);
  expect(await fallasDeAxe(alumna)).toEqual([]);
  await verificarSinDesplazamientoHorizontal(alumna);

  // 3. La secretaria quita una: vuelve a faltar.
  if (dia !== null) {
    await extras
      .last()
      .getByRole('button', { name: /^Quitar la clase extra/ })
      .click();
    await secretaria
      .getByRole('dialog', { name: 'Quitar clase extra' })
      .getByRole('button', { name: 'Quitar clase extra' })
      .click();
    await expect(seccion.getByRole('status')).toHaveText('Se quitó la clase extra.');
    await expect(extras).toHaveCount(1);
    expect(await faltanProgramar(seccion)).toBe(antes - 1);
  }

  // 4. A la otra alumna le marca dos clases del mismo día: la ficha baja de dos en dos.
  const { marcas, alumnaB } = datos;
  if (marcas === null) {
    anotar('marcado sin probar', 'El mes todavía no tiene dos horas de clase terminadas en America/Lima.');
    return;
  }
  await secretaria.goto(`/panel/alumnos/${alumnaB.id}`);
  await expect(seccion).toContainText(`Le quedan ${CLASES_DEL_PLAN} · `);
  await expect(extras).toHaveCount(2);

  const [primera, segunda] = marcas;
  const hoy = ahoraEnLima();
  const enCurso = primera.fecha === `${hoy.anio}-${dos(hoy.mes)}-${dos(hoy.dia)}` && horaEnCurso(hoy) === primera.hora;
  if (enCurso) {
    await secretaria.goto('/panel/asistencia');
    const lectora = secretaria.getByLabel('Lectora de QR');
    await lectora.fill(alumnaB.contenidoQr);
    await lectora.press('Enter');
    const verde = secretaria.getByRole('article', { name: 'Resultado: Asistencia registrada' });
    await expect(verde).toContainText('Clase extra');
    await expect(verde).toContainText(`Le quedan ${CLASES_DEL_PLAN - 1} de ${CLASES_DEL_PLAN}`);
    expect(await fallasDeAxe(secretaria)).toEqual([]);
    await verificarSinDesplazamientoHorizontal(secretaria);
    await secretaria.goto(`/panel/alumnos/${alumnaB.id}`);
  } else {
    anotar('escáner sin probar', 'Ninguna de sus clases extra está en curso: las dos se registran después.');
    await registrarPosterior(secretaria, primera);
  }
  await registrarPosterior(secretaria, segunda);

  await secretaria.reload();
  await expect(seccion).toContainText(`Le quedan ${CLASES_DEL_PLAN - 2} · `);
  await expect(seccion.getByTestId('clase-extra').filter({ hasText: 'Asistida' })).toHaveCount(2);
  const asistencia = secretaria.getByRole('region', { name: 'Asistencia', exact: true });
  await expect(asistencia.getByText('Clase extra')).toHaveCount(2);
  await verificarSinDesplazamientoHorizontal(secretaria);
});
