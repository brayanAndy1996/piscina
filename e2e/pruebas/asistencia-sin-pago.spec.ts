import { randomBytes } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import {
  ahoraEnLima,
  horaDeClaseEnCurso,
  sembrarAlumnaSinPagar,
  sembrarAsistenciaSinPagoDeHoy,
} from '../utilidades/sembrar-asistencia-sin-pago';
import { fallasDeAxe } from '../utilidades/sesiones-y-axe';

// Historia 043b, criterio 39: la secretaria permite 2 clases sin pago, el escáner deja pasar, marca «Ya avisé», cobra el mes y la ficha dice «Le quedan…» con
// el descuento. Con el reloj real: sin clase en curso (domingo o de noche) el paso del escáner se reemplaza por la asistencia sembrada como la escribiría
// la API, y se anota en el informe. Cada corrida siembra su propia academia.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;
const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'] as const;

async function nuevaPagina(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
    viewport: { width: 1280, height: 900 },
    reducedMotion: 'reduce',
  });
  return contexto.newPage();
}

test.use({ actionTimeout: 30_000 });

test('permitir 2 clases, entrar con el QR, avisar, cobrar el mes y ver el descuento', async ({ browser }) => {
  test.setTimeout(240_000);
  const datos = await sembrarAlumnaSinPagar();
  const { alumna } = datos;
  const nombre = `${alumna.nombres} ${alumna.apellidos}`;

  const secretaria = await nuevaPagina(browser);
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());

  // 1. Sin permiso, el escáner no la deja pasar y ofrece «Ver alumno».
  await secretaria.goto('/panel/asistencia');
  const lectora = secretaria.getByLabel('Lectora de QR');
  await lectora.fill(alumna.contenidoQr);
  await lectora.press('Enter');
  const rechazo = secretaria.getByRole('article', { name: 'Resultado: No puede ingresar' });
  await expect(rechazo).toContainText('No tiene una mensualidad vigente.');
  await rechazo.getByRole('link', { name: `Ver alumno ${nombre}` }).click();

  // 2. En «Mensualidad» de la ficha le permite 2 clases.
  const seccion = secretaria.getByRole('region', { name: 'Mensualidad' });
  await seccion.getByRole('button', { name: 'Permitir asistir sin pago' }).click();
  const dialogo = secretaria.getByRole('dialog', { name: 'Permitir asistir sin pago' });
  await expect(dialogo).toContainText('Vale hasta el');
  expect(await fallasDeAxe(secretaria)).toEqual([]);
  await dialogo.getByLabel('¿Cuántas clases?').fill('2');
  await dialogo.getByRole('button', { name: 'Permitir' }).click();
  await expect(seccion).toContainText('Usó 0 de 2');
  await verificarSinDesplazamientoHorizontal(secretaria);

  // 3. El escáner deja pasar (con clase en curso).
  // La clase es la de la hora de la siembra: si desde entonces cambió la hora, tampoco hay clase suya en curso.
  if (horaDeClaseEnCurso(ahoraEnLima()) !== datos.hora) {
    test.info().annotations.push({
      type: 'escáner sin probar',
      description: 'No hay una clase suya en curso en America/Lima: la asistencia sin pago se sembró sin escanear.',
    });
    await sembrarAsistenciaSinPagoDeHoy(datos);
  } else {
    // Otra pestaña con el mismo QR: la pantalla de recepción ya lo había leído hace un momento (antirrebote).
    await secretaria.goto('/panel/asistencia');
    await secretaria.getByLabel('Lectora de QR').fill(alumna.contenidoQr);
    await secretaria.getByLabel('Lectora de QR').press('Enter');
    const verde = secretaria.getByRole('article', { name: 'Resultado: Asistencia registrada' });
    await expect(verde).toContainText('Sin pago: 1 de 2. Avisa a los padres.');
    await expect(verde).toContainText('Le quedan 1 de 2');
    expect(await fallasDeAxe(secretaria)).toEqual([]);
    await verificarSinDesplazamientoHorizontal(secretaria);
  }

  // 4. «Asistencias sin pago»: «Ya avisé».
  await secretaria.goto('/panel/asistencias-sin-pago');
  const tarjeta = secretaria.getByRole('article', { name: `${alumna.apellidos}, ${alumna.nombres}` });
  await expect(tarjeta).toContainText('usó 1 de 2');
  expect(await fallasDeAxe(secretaria)).toEqual([]);
  await verificarSinDesplazamientoHorizontal(secretaria);
  await tarjeta.getByRole('button', { name: `Ya avisé a los padres de ${nombre}` }).click();
  await expect(secretaria.getByRole('status')).toHaveText(`Marcaste como avisada 1 asistencia de ${nombre}.`);
  await expect(secretaria.getByText('No hay asistencias sin pago por avisar.')).toBeVisible();

  // 5. Cobra el mes en curso: «Renovar» avisa del descuento y la ficha dice cuántas le quedan.
  await secretaria.goto('/panel/caja');
  await secretaria.getByLabel('Monto inicial (S/)').fill('100');
  await secretaria.getByRole('button', { name: 'Abrir caja' }).click();
  await expect(secretaria.getByText('Caja abierta con S/ 100.00.')).toBeVisible();
  await secretaria.goto(`/panel/alumnos/${alumna.id}`);
  await expect(seccion).toContainText('Usó 1 de 2');
  await seccion.getByRole('button', { name: 'Renovar', exact: true }).click();
  const renovar = secretaria.getByRole('dialog', { name: 'Renovar la mensualidad' });
  await expect(renovar).toContainText('Ya asistió a 1 clase sin pagar: se descuenta de este mes.');
  await renovar.getByRole('radio', { name: new RegExp(datos.plan.nombre) }).check();
  await renovar
    .getByRole('group', { name: DIAS[datos.diaSemana - 1], exact: true })
    .getByRole('checkbox')
    .check();
  await renovar.getByRole('button', { name: 'Cobrar S/ 400.00', exact: true }).click();
  const hecho = secretaria.getByRole('dialog', { name: 'Renovación registrada' });
  await hecho.getByRole('button', { name: 'Cerrar', exact: true }).click();

  await expect(seccion).toContainText('Le quedan 3 de 4');
  await expect(seccion).toContainText('Usó 1 de 4');
  await expect(seccion).not.toContainText('Asistir sin pago');
  const asistencia = secretaria.getByRole('region', { name: 'Asistencia', exact: true });
  await expect(asistencia).toContainText('Sin pago');
  await expect(asistencia.getByRole('definition').last()).toHaveText('3');
  await verificarSinDesplazamientoHorizontal(secretaria);
});
