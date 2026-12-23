import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { leerEstadoDelCambioDeNivel, sembrarEvaluaciones } from '../utilidades/sembrar-evaluaciones';
import { esDomingoEnLima } from '../utilidades/horarios';

// Historia 013, criterio 30: el entrenador ingresa, abre a su alumna, guarda la evaluación del mes con «Crol: Intermedio» y recomienda pasar a
// Intermedio; la secretaria la ve en «Cambios de nivel» y la aprueba; la alumna ingresa y ve «Nivel: Intermedio», «Crol: Intermedio» y la evaluación
// del mes; el entrenador no ve la ficha ni la evaluación del alumno de otro entrenador. Cada corrida siembra su propia academia por SQL
// (`utilidades/sembrar-evaluaciones.ts`): no depende de la semilla ni de la hora a la que corre. Las pantallas del entrenador y de la alumna se
// miran desde el celular (RNF-01), por eso también se revisan a 360 px.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

test('el entrenador evalúa y recomienda, la secretaria aprueba y la alumna ve su progreso con el nivel nuevo', async ({
  page,
}) => {
  // Entra tres veces: si la corrida ya gastó los ingresos del minuto, `pulsarIngresar` espera a que se libere el límite.
  test.setTimeout(180_000);
  const datos = await sembrarEvaluaciones();
  const alumna = datos.alumnoConAlergia;
  const nombreDeLaAlumna = `${alumna.nombres} ${alumna.apellidos}`;
  const nombreDelEntrenador = `${datos.entrenador.nombres} ${datos.entrenador.apellidos}`;
  const nombreDeLaSecretaria = `${datos.secretaria.nombres} ${datos.secretaria.apellidos}`;
  const cuerpo = page.locator('body');
  const motivo = `Domina el crol y la respiración ${randomBytes(3).toString('hex')}`;
  const observaciones = `Mejoró la patada ${randomBytes(3).toString('hex')}`;

  // 1. El entrenador entra con su DNI como usuario y clave, la cambia y abre la ficha de su alumna desde «Mi horario».
  await ingresarYCambiarClave(page, datos.nombreCorto, datos.entrenador.dni, clave());
  await page.getByRole('link', { name: /Mi horario/ }).click();
  // En domingo no hay clases de hoy (038a, DT-14): la misma clase está en «Semana».
  if (esDomingoEnLima()) await page.getByRole('tab', { name: 'Semana' }).click();
  await page.getByRole('button', { name: new RegExp(datos.horaDeHoy) }).click();
  await page.getByRole('link', { name: nombreDeLaAlumna }).click();
  await expect(page).toHaveURL(new RegExp(`/panel/mis-alumnos/${alumna.id}$`));

  // 2. «Progreso»: nivel general Básico y los cuatro estilos «Sin evaluar»; todavía no hay evaluaciones.
  const progreso = page.getByRole('region', { name: 'Progreso' });
  await expect(progreso).toContainText('Nivel: Básico');
  const estilos = progreso.getByRole('list', { name: 'Nivel por estilo' });
  await expect(estilos.getByRole('listitem')).toHaveText([
    'Crol: Sin evaluar',
    'Espalda: Sin evaluar',
    'Pecho: Sin evaluar',
    'Mariposa: Sin evaluar',
  ]);
  await expect(progreso).toContainText('Todavía no hay evaluaciones de este alumno.');

  // 3. «Evaluar {mes}»: la página dice hasta cuándo se corrige (el último día del mes de la API) y guarda «Crol: Intermedio».
  await progreso.getByRole('link', { name: /^Evaluar / }).click();
  await expect(page).toHaveURL(new RegExp(`/panel/mis-alumnos/${alumna.id}/evaluacion$`));
  await expect(page.getByRole('heading', { level: 1, name: /^Evaluación de / })).toBeVisible();
  await expect(page.getByText(`Puedes corregirla hasta el ${datos.ultimoDiaDelMesTexto}.`)).toBeVisible();
  await page.getByLabel('Crol').selectOption('INTERMEDIO');
  await page.getByLabel('Resistencia').selectOption('AVANZADO');
  await page.getByLabel('Tiempo en 25 m').fill('18,45');
  await page.getByLabel('Tiempo en 50 m').fill('1:05,30');
  await page.getByLabel('Observaciones').fill(observaciones);
  await verificarSinDesplazamientoHorizontal(page);
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText(/^Se guardó la evaluación de /)).toBeVisible();

  // 4. De vuelta en la ficha: el estilo ya es «Intermedio», la evaluación es suya y ahora ofrece corregirla.
  await page.getByRole('link', { name: '← Volver a la ficha' }).click();
  await expect(estilos.getByRole('listitem').first()).toHaveText('Crol: Intermedio');
  const evaluaciones = progreso.getByRole('list', { name: 'Evaluaciones por mes' });
  await expect(evaluaciones).toContainText(`Entrenador: ${nombreDelEntrenador}`);
  await expect(evaluaciones).toContainText('Tuya');
  await expect(evaluaciones).toContainText('Tiempo en 25 m: 18,45 s');
  await expect(evaluaciones).toContainText('Tiempo en 50 m: 1:05,30');
  await expect(evaluaciones).toContainText(observaciones);
  await expect(progreso.getByRole('link', { name: /^Corregir la evaluación de / })).toBeVisible();
  await verificarSinDesplazamientoHorizontal(page);

  // 5. «Recomendar cambio de nivel»: pasar a Intermedio con un motivo. Queda pendiente y ya no ofrece recomendar otra.
  await progreso.getByRole('button', { name: 'Recomendar cambio de nivel' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Recomendar cambio de nivel' });
  await dialogo.getByLabel('Nivel propuesto').selectOption('INTERMEDIO');
  await dialogo.getByLabel('Motivo').fill(motivo);
  await dialogo.getByRole('button', { name: 'Enviar recomendación' }).click();
  await expect(page.getByText(/Enviamos tu recomendación a recepción/)).toBeVisible();
  await expect(progreso.getByRole('list', { name: 'Recomendaciones de cambio de nivel' })).toContainText('Pendiente');
  await expect(progreso.getByRole('button', { name: 'Recomendar cambio de nivel' })).toHaveCount(0);
  await expect(progreso).toContainText('Nivel: Básico');

  // 6. No ve al alumno de otro entrenador: ni su ficha ni su evaluación.
  for (const ruta of [
    `/panel/mis-alumnos/${datos.alumnoAjeno.id}`,
    `/panel/mis-alumnos/${datos.alumnoAjeno.id}/evaluacion`,
  ]) {
    await page.goto(ruta);
    await expect(page.getByRole('alert')).toContainText('No encontramos a este alumno entre los tuyos.');
    await expect(cuerpo).not.toContainText(datos.alumnoAjeno.nombres);
    await expect(cuerpo).not.toContainText(datos.alumnoAjeno.dni);
    await expect(page.getByRole('button', { name: 'Guardar' })).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(new RegExp(`/a/${datos.nombreCorto}/ingresar$`));

  // 7. La secretaria ve la recomendación en «Cambios de nivel» (sin datos del alumno de otro entrenador) y la aprueba.
  await ingresarYCambiarClave(page, datos.nombreCorto, datos.secretaria.dni, clave());
  await page.getByRole('link', { name: /Cambios de nivel/ }).click();
  await expect(page).toHaveURL(/\/panel\/cambios-de-nivel$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Cambios de nivel' })).toBeVisible();
  const tarjeta = page.getByRole('article', { name: `Cambio de nivel de ${nombreDeLaAlumna}` });
  await expect(tarjeta).toContainText('Básico → Intermedio');
  await expect(tarjeta).toContainText(nombreDelEntrenador);
  await expect(tarjeta).toContainText(motivo);
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(cuerpo).not.toContainText(datos.alumnoAjeno.nombres);
  await expect(cuerpo).not.toContainText(alumna.dni);
  await page.getByRole('button', { name: `Aprobar el cambio de nivel de ${nombreDeLaAlumna}` }).click();
  await expect(
    page.getByText(
      `El nivel de ${nombreDeLaAlumna} ahora es Intermedio. Sus clases de este mes no cambian: si hace falta, cámbialas desde su ficha.`,
    ),
  ).toBeVisible();
  await expect(page.getByText('No hay recomendaciones de cambio de nivel por resolver.')).toBeVisible();

  // 8. Desde el aviso, la ficha de recepción: la sección «Progreso» en solo lectura, con la recomendación aprobada y quién la resolvió.
  await page.getByRole('link', { name: 'Ir a la ficha del alumno' }).click();
  await expect(page).toHaveURL(new RegExp(`/panel/alumnos/${alumna.id}$`));
  const progresoDeRecepcion = page.getByRole('region', { name: 'Progreso' });
  await expect(progresoDeRecepcion).toContainText('Nivel: Intermedio');
  await expect(
    progresoDeRecepcion.getByRole('list', { name: 'Nivel por estilo' }).getByRole('listitem').first(),
  ).toHaveText('Crol: Intermedio');
  const recomendaciones = progresoDeRecepcion.getByRole('list', { name: 'Recomendaciones de cambio de nivel' });
  await expect(recomendaciones).toContainText('Aprobada');
  await expect(recomendaciones).toContainText(`por ${nombreDelEntrenador}`);
  await expect(recomendaciones).toContainText(`por ${nombreDeLaSecretaria}`);
  await expect(progresoDeRecepcion.locator('input, textarea, select, button')).toHaveCount(0);
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(new RegExp(`/a/${datos.nombreCorto}/ingresar$`));

  // 9. En la base: el nivel cambió una sola vez, la recomendación quedó aprobada por la secretaria y hay una sola entrada de auditoría.
  const estado = await leerEstadoDelCambioDeNivel(datos.academiaId, alumna);
  expect(estado.nivel).toBe('INTERMEDIO');
  expect(estado.evaluaciones).toHaveLength(1);
  expect(estado.evaluaciones[0]).toMatchObject({
    nivel_crol: 'INTERMEDIO',
    resistencia: 'AVANZADO',
    tiempo_25m_cs: 1845,
    tiempo_50m_cs: 6530,
  });
  expect(estado.solicitudes).toHaveLength(1);
  expect(estado.solicitudes[0]).toMatchObject({
    estado: 'APROBADA',
    nivel_actual: 'BASICO',
    nivel_propuesto: 'INTERMEDIO',
  });
  expect(estado.solicitudes[0]?.resuelta_por).not.toBeNull();
  expect(estado.auditoria).toEqual(['NIVEL_CAMBIADO']);

  // 10. La alumna entra con su DNI, cambia la contraseña y ve «Mi progreso» con el nivel nuevo y la evaluación del mes, solo para leer.
  await ingresarYCambiarClave(page, datos.nombreCorto, alumna.dni, clave());
  const miProgreso = page.getByRole('region', { name: 'Mi progreso' });
  await expect(miProgreso).toContainText('Nivel: Intermedio');
  await expect(miProgreso.getByRole('list', { name: 'Nivel por estilo' }).getByRole('listitem').first()).toHaveText(
    'Crol: Intermedio',
  );
  const suEvaluacion = miProgreso.getByRole('list', { name: 'Evaluaciones por mes' });
  await expect(suEvaluacion).toContainText(`Entrenador: ${nombreDelEntrenador}`);
  await expect(suEvaluacion).toContainText('Crol: Intermedio');
  await expect(suEvaluacion).toContainText('Resistencia: Avanzado');
  await expect(suEvaluacion).toContainText('Tiempo en 25 m: 18,45 s');
  await expect(suEvaluacion).toContainText(observaciones);
  await expect(page.getByRole('region', { name: 'Mis datos' })).toContainText('Nivel: Intermedio');
  // Sin recomendaciones en trámite, sin el motivo del entrenador, sin datos del alumno de otro entrenador y sin nada que se edite (D-14).
  await expect(miProgreso).not.toContainText(motivo);
  await expect(miProgreso).not.toContainText('Tuya');
  await expect(cuerpo).not.toContainText(motivo);
  await expect(cuerpo).not.toContainText(datos.alumnoAjeno.nombres);
  await expect(page.getByRole('main').locator('input, textarea')).toHaveCount(0);
  await expect(miProgreso.locator('input, textarea, select, button, a')).toHaveCount(0);
  await verificarSinDesplazamientoHorizontal(page);

  // 11. Con su sesión, la API no le deja evaluar ni recomendar (403) y la evaluación guardada no cambia.
  const intento = await page.request.put(`/api/mis-alumnos/${alumna.id}/evaluacion`, {
    data: {
      mes: datos.mesEnCurso,
      crol: 'AVANZADO',
      espalda: null,
      pecho: null,
      mariposa: null,
      resistencia: null,
      respiracion: null,
      tiempo25m: null,
      tiempo50m: null,
      observaciones: null,
    },
  });
  expect(intento.status()).toBe(403);
  const despues = await leerEstadoDelCambioDeNivel(datos.academiaId, alumna);
  expect(despues.evaluaciones).toEqual(estado.evaluaciones);
});
