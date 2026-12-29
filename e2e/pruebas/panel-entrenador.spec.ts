import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { sembrarPanelDelEntrenador } from '../utilidades/sembrar-entrenador';
import { omitirSiEsDomingo } from '../utilidades/horarios';

// Historia 012, criterio 27: el entrenador ingresa en `/a/{academia}/ingresar` con su DNI como usuario y clave, cambia la contraseña obligatoria, ve en
// «Mi horario» su clase de hoy con «2 alumnos», abre la lista y ve «Aviso médico» solo en el alumno con alergia, abre su ficha y ve la alergia y su
// asistencia, no ve al alumno de otro entrenador en ninguna lista y, al abrir a mano su dirección, ve solo su ficha limitada, sin clases ni asistencia
// (041a, criterios 3 y 5); una dirección que no es de ningún alumno dice «No encontramos a este alumno.».
// Cada corrida siembra su propia academia por SQL (`utilidades/sembrar-entrenador.ts`): no depende de la semilla ni de la hora a la que corre. El
// panel es de solo lectura y se mira desde el celular (RNF-01), por eso también se revisa a 360 px.

test('el entrenador ve su horario con el aviso médico, la ficha de su alumno con la asistencia, del alumno de otro solo lo limitado y cierra sesión', async ({
  page,
}) => {
  omitirSiEsDomingo();
  const datos = await sembrarPanelDelEntrenador();
  const claveNueva = `Clave-nueva-${randomBytes(4).toString('hex')}`;
  const valentina = datos.alumnoConAlergia;
  const nombreDeValentina = `${valentina.nombres} ${valentina.apellidos}`;
  const nombreDeDiego = `${datos.alumnoSinAviso.nombres} ${datos.alumnoSinAviso.apellidos}`;
  const cuerpo = page.locator('body');

  // 1. Entra con su DNI como usuario y clave, la web le exige cambiarla y en el inicio ve «Mi horario».
  await ingresarYCambiarClave(page, datos.nombreCorto, datos.entrenador.dni, claveNueva);
  await expect(
    page.getByRole('heading', { level: 1, name: `${datos.entrenador.nombres} ${datos.entrenador.apellidos}` }),
  ).toBeVisible();
  await page.getByRole('link', { name: /Mi horario/ }).click();
  await expect(page).toHaveURL(/\/panel\/mi-horario$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Mi horario' })).toBeVisible();

  // 2. «Hoy»: su clase con «2 alumnos»; la clase de otro entrenador, que es de hoy también, no sale.
  await expect(page.getByRole('tab', { name: 'Hoy' })).toHaveAttribute('aria-selected', 'true');
  const claseDeHoy = page.getByRole('button', { name: new RegExp(datos.horaDeHoy) });
  await expect(claseDeHoy).toContainText('2 alumnos');
  await expect(page.getByRole('button', { name: new RegExp(datos.horaDeLaClaseAjena) })).toHaveCount(0);

  // 3. La lista de la clase: «Aviso médico» solo en el alumno con alergia, y ni rastro del alumno de otro entrenador.
  await claseDeHoy.click();
  const lista = page.getByRole('list', { name: 'Alumnos de la clase' });
  await expect(lista.getByRole('listitem')).toHaveCount(2);
  const conAviso = lista.getByRole('listitem').filter({ hasText: nombreDeValentina });
  await expect(conAviso).toContainText('Aviso médico');
  await expect(lista.getByRole('listitem').filter({ hasText: nombreDeDiego })).not.toContainText('Aviso médico');
  await expect(cuerpo).not.toContainText(datos.alumnoAjeno.nombres);
  await expect(cuerpo).not.toContainText(datos.alergiaDelAjeno);

  // 4. «Semana»: la otra clase con «1 alumno»; tampoco hay nada del otro entrenador.
  await page.getByRole('tab', { name: 'Semana' }).click();
  await expect(page.getByRole('button', { name: new RegExp(datos.horaDeLaAsistencia) })).toContainText('1 alumno');
  await expect(page.getByRole('button', { name: new RegExp(datos.horaDeLaClaseAjena) })).toHaveCount(0);
  await expect(cuerpo).not.toContainText(datos.alumnoAjeno.nombres);
  await expect(page.getByText('Para corregir un dato del alumno, avisa a recepción.')).toBeVisible();
  await page.getByRole('tab', { name: 'Hoy' }).click();
  await expect(lista.getByRole('listitem')).toHaveCount(2);

  // 5. La ficha de su alumno: los datos médicos arriba con la alergia, el apoderado y la asistencia con su hora, sin el DNI ni nada que se edite.
  await page.getByRole('link', { name: nombreDeValentina }).click();
  await expect(page).toHaveURL(new RegExp(`/panel/mis-alumnos/${valentina.id}$`));
  await expect(page.getByRole('heading', { level: 1, name: nombreDeValentina })).toBeVisible();
  const medicos = page.getByRole('region', { name: 'Datos médicos' });
  await expect(medicos).toContainText(datos.alergia);
  await expect(medicos).toContainText(datos.medicamentos);
  // Spec 041a, criterios 3 y 32: sin tipo de sangre ni teléfonos; del apoderado, solo el nombre.
  await expect(medicos).toContainText('En una emergencia, avisa a recepción: allí están los teléfonos.');
  await expect(medicos).not.toContainText('O+');
  await expect(medicos).not.toContainText(datos.contactoDeEmergencia.telefono);
  const apoderado = page.getByRole('region', { name: 'Apoderado' });
  await expect(apoderado).toContainText(`${datos.apoderado.nombres} ${datos.apoderado.apellidos}`);
  await expect(cuerpo).not.toContainText(datos.apoderado.telefono);
  await expect(page.getByRole('region', { name: 'Tus clases con este alumno' })).toContainText(
    datos.horaDeLaAsistencia,
  );

  const asistencia = page.getByRole('region', { name: 'Asistencia en tus clases' });
  await expect(asistencia.getByLabel('Mes')).toBeVisible();
  if (datos.mesDeLaAsistencia !== datos.mesEnCurso) {
    await asistencia.getByLabel('Mes').selectOption(datos.mesDeLaAsistencia);
  }
  const dia = asistencia
    .getByRole('list', { name: /^Asistencia de / })
    .getByRole('listitem')
    .filter({ hasText: datos.fechaDeLaAsistenciaTexto });
  await expect(dia).toContainText('Clase de 19:00 a 20:00');
  await expect(dia).toContainText('Puntual');
  await expect(dia).toContainText(`Llegó a las ${datos.horaDeLlegada}`);

  await expect(cuerpo).not.toContainText(valentina.dni);
  await expect(cuerpo).not.toContainText(datos.apoderado.dni);
  await expect(cuerpo).not.toContainText(datos.alumnoAjeno.nombres);
  await expect(page.getByRole('main').locator('input, textarea')).toHaveCount(0);
  await expect(page.getByText('Para corregir un dato del alumno, avisa a recepción.')).toBeVisible();

  // 6. Desde el celular (360 px) nada desborda la pantalla.
  await verificarSinDesplazamientoHorizontal(page);

  // 7. Al abrir a mano la dirección del alumno de otro entrenador se ve su ficha limitada: la alergia, sin clases ni asistencia ni teléfonos.
  await page.goto(`/panel/mis-alumnos/${datos.alumnoAjeno.id}`);
  await expect(page.getByRole('region', { name: 'Datos médicos' })).toContainText(datos.alergiaDelAjeno);
  await expect(page.getByRole('region', { name: 'Progreso' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tus clases con este alumno' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Asistencia en tus clases' })).toHaveCount(0);
  await expect(cuerpo).not.toContainText(datos.alumnoAjeno.dni);
  await expect(cuerpo).not.toContainText(datos.contactoDeEmergencia.telefono);
  await verificarSinDesplazamientoHorizontal(page);
  // Una dirección que no es de ningún alumno de la academia: «No encontramos a este alumno.».
  await page.goto('/panel/mis-alumnos/00000000-0000-4000-8000-000000000000');
  await expect(page.getByRole('alert')).toContainText('No encontramos a este alumno.');
  await expect(page.getByRole('region', { name: 'Datos médicos' })).toHaveCount(0);

  // 8. Cierra sesión: vuelve al ingreso de su academia y la sesión ya no abre el panel.
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(new RegExp(`/a/${datos.nombreCorto}/ingresar$`));
  await page.goto('/panel/mi-horario');
  await expect(page.getByRole('heading', { name: 'Entra por el enlace de tu academia' })).toBeVisible();
});
