import { randomBytes } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { darCuentaAlAlumno, sembrarEvaluaciones } from '../utilidades/sembrar-evaluaciones';

// Historia 041a, criterio 34: el entrenador busca a X2 (Camilo, que no tiene clase con él), ve su alergia y ningún teléfono; envía la evaluación,
// un comentario y un cambio de nivel; la familia todavía no ve nada; la secretaria confirma la evaluación y el nivel y rechaza el comentario; la
// familia ve lo confirmado y el entrenador, el motivo del rechazo. Cada corrida siembra su propia academia por SQL. El entrenador y la familia se
// miran desde el celular (360 px) y recepción en PC (RNF-01). Con `CAPTURAS_041A` (una carpeta) guarda capturas de cada paso.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

async function capturar(page: Page, nombre: string) {
  const carpeta = process.env['CAPTURAS_041A'];
  if (carpeta) await page.screenshot({ path: `${carpeta}/${nombre}.png`, fullPage: true });
}

test('el entrenador propone sobre un alumno que no es suyo, recepción resuelve y la familia ve solo lo confirmado', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const datos = await sembrarEvaluaciones();
  const x2 = datos.alumnoAjeno;
  await darCuentaAlAlumno(datos.academiaId, x2);
  const nombreDeX2 = `${x2.nombres} ${x2.apellidos}`;
  const comentario = `Mete bien la cara ${randomBytes(3).toString('hex')}`;
  const motivo = `Domina el crol ${randomBytes(3).toString('hex')}`;
  const motivoDelRechazo = `Falta detalle ${randomBytes(3).toString('hex')}`;

  const celular = { viewport: { width: 360, height: 780 } };
  const contextoEntrenador = await browser.newContext(celular);
  const contextoFamilia = await browser.newContext(celular);
  const contextoSecretaria = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const entrenador = await contextoEntrenador.newPage();
  const familia = await contextoFamilia.newPage();
  const secretaria = await contextoSecretaria.newPage();

  try {
    // 1. E1 busca a X2 en «Alumnos».
    await ingresarYCambiarClave(entrenador, datos.nombreCorto, datos.entrenador.dni, clave());
    await entrenador.getByRole('link', { name: 'Alumnos', exact: true }).click();
    await expect(entrenador.getByRole('heading', { level: 1, name: 'Alumnos' })).toBeVisible();
    await entrenador.getByLabel('Buscar por nombre').fill('camilo');
    await entrenador.getByRole('button', { name: 'Buscar' }).click();
    const encontrados = entrenador.getByRole('list', { name: 'Alumnos encontrados' });
    await expect(encontrados).toContainText(nombreDeX2);
    await expect(entrenador).toHaveURL(/\/panel\/mis-alumnos$/);
    await capturar(entrenador, '01-entrenador-buscador-360');
    await encontrados.getByRole('link', { name: new RegExp(nombreDeX2) }).click();

    // 2. La ficha limitada: la alergia, sin teléfonos, sin DNI y sin clases.
    await expect(entrenador.getByRole('heading', { level: 1, name: nombreDeX2 })).toBeVisible();
    await expect(entrenador.getByRole('region', { name: 'Datos médicos' })).toContainText(datos.alergiaDelAjeno);
    const cuerpo = entrenador.locator('body');
    await expect(cuerpo).not.toContainText(datos.contactoDeEmergencia.telefono);
    await expect(cuerpo).not.toContainText('999000111');
    await expect(cuerpo).not.toContainText(x2.dni);
    await expect(entrenador.locator('main a[href^="tel:"]')).toHaveCount(0);
    await expect(entrenador.getByRole('region', { name: 'Asistencia en tus clases' })).toHaveCount(0);
    // Desde la 041b las fotos son de cualquier alumno: la sección está, todavía sin ninguna.
    await expect(entrenador.getByRole('region', { name: 'Fotos' })).toContainText(
      'Todavía no hay fotos de este alumno.',
    );
    await capturar(entrenador, '02-entrenador-ficha-limitada-360');

    // 3. Envía la evaluación, el comentario y el cambio de nivel: los tres «Pendiente».
    const progreso = entrenador.getByRole('region', { name: 'Progreso' });
    await progreso.getByRole('link', { name: /^Evaluar / }).click();
    await expect(entrenador.getByText('Lo verá la familia cuando recepción lo confirme.')).toBeVisible();
    await entrenador.getByLabel('Crol').selectOption('INTERMEDIO');
    await entrenador.getByLabel('Observaciones').fill('Buen avance.');
    await entrenador.getByRole('button', { name: 'Guardar' }).click();
    await expect(entrenador.getByText('Quedó pendiente de que recepción la confirme.')).toBeVisible();
    await capturar(entrenador, '03-entrenador-evaluacion-360');
    await entrenador.getByRole('link', { name: '← Volver a la ficha' }).click();

    await entrenador.getByRole('button', { name: 'Escribir un comentario' }).click();
    const dialogoComentario = entrenador.getByRole('dialog', { name: 'Escribir un comentario' });
    await dialogoComentario.getByLabel('Comentario').fill(comentario);
    await capturar(entrenador, '04-entrenador-comentario-360');
    await dialogoComentario.getByRole('button', { name: 'Enviar comentario' }).click();
    await expect(entrenador.getByText(/Enviamos tu comentario a recepción/)).toBeVisible();

    await progreso.getByRole('button', { name: 'Recomendar cambio de nivel' }).click();
    const dialogoNivel = entrenador.getByRole('dialog', { name: 'Recomendar cambio de nivel' });
    await dialogoNivel.getByLabel('Nivel propuesto').selectOption('INTERMEDIO');
    await dialogoNivel.getByLabel('Motivo').fill(motivo);
    await dialogoNivel.getByRole('button', { name: 'Enviar recomendación' }).click();
    await expect(progreso.getByRole('list', { name: 'Recomendaciones de cambio de nivel' })).toContainText('Pendiente');
    await expect(progreso.getByRole('region', { name: /^Tu evaluación de / })).toContainText('Pendiente');
    await expect(entrenador.getByRole('list', { name: 'Comentarios' })).toContainText('Pendiente');
    await verificarSinDesplazamientoHorizontal(entrenador);
    await capturar(entrenador, '05-entrenador-pendientes-360');

    // 4. La familia todavía no ve nada.
    await ingresarYCambiarClave(familia, datos.nombreCorto, x2.dni, clave());
    const miProgreso = familia.getByRole('region', { name: 'Mi progreso' });
    await expect(miProgreso).toContainText('Nivel: Básico');
    await expect(miProgreso).toContainText('Tu entrenador todavía no registró evaluaciones.');
    await expect(familia.getByText('Comentarios de los entrenadores')).toHaveCount(0);
    await expect(familia.locator('body')).not.toContainText(comentario);

    // 5. La secretaria confirma la evaluación y el nivel y rechaza el comentario.
    await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
    await secretaria.getByRole('link', { name: /Aprobaciones/ }).click();
    await expect(secretaria.getByRole('heading', { level: 1, name: 'Aprobaciones' })).toBeVisible();
    await expect(secretaria.getByRole('article')).toHaveCount(3);
    const filtros = secretaria.getByRole('group', { name: 'Filtrar por tipo' });
    await expect(filtros.getByRole('button')).toHaveText([
      'Todas (3)',
      'Niveles (1)',
      'Evaluaciones (1)',
      'Comentarios (1)',
      'Fotos (0)',
    ]);
    await capturar(secretaria, '06-secretaria-bandeja-1280');
    await secretaria.setViewportSize({ width: 360, height: 780 });
    await capturar(secretaria, '07-secretaria-bandeja-360');
    await verificarSinDesplazamientoHorizontal(secretaria);
    await secretaria.setViewportSize({ width: 1280, height: 800 });

    await secretaria.getByRole('button', { name: `Aprobar la evaluación de ${nombreDeX2}` }).click();
    await expect(secretaria.getByText(/^Aprobaste la evaluación de /)).toBeVisible();
    await secretaria.getByRole('button', { name: `Aprobar el cambio de nivel de ${nombreDeX2}` }).click();
    await expect(secretaria.getByText(new RegExp(`El nivel de ${nombreDeX2} ahora es Intermedio`))).toBeVisible();
    await secretaria.getByRole('button', { name: `Rechazar el comentario sobre ${nombreDeX2}` }).click();
    const dialogoRechazo = secretaria.getByRole('dialog');
    await dialogoRechazo.getByLabel('Motivo del rechazo').fill(motivoDelRechazo);
    await capturar(secretaria, '08-secretaria-rechazo-1280');
    await dialogoRechazo.getByRole('button', { name: 'Rechazar el comentario' }).click();
    await expect(secretaria.getByText('No hay nada por aprobar.')).toBeVisible();

    // 6. La familia ve lo confirmado, y no lo rechazado.
    await familia.reload();
    await expect(miProgreso).toContainText('Nivel: Intermedio');
    await expect(miProgreso.getByRole('list', { name: 'Evaluaciones por mes' })).toContainText('Crol: Intermedio');
    await expect(familia.getByText('Comentarios de los entrenadores')).toHaveCount(0);
    await expect(familia.locator('body')).not.toContainText(comentario);
    await expect(familia.locator('body')).not.toContainText(motivoDelRechazo);

    // 7. E1 ve el motivo del rechazo, en la ficha y en «Mis propuestas».
    await entrenador.reload();
    await expect(entrenador.getByRole('list', { name: 'Comentarios' })).toContainText(`Rechazada: ${motivoDelRechazo}`);
    await capturar(entrenador, '09-entrenador-rechazo-360');
    await entrenador.getByRole('link', { name: 'Alumnos', exact: true }).click();
    const propuestas = entrenador.getByRole('list', { name: 'Mis propuestas' });
    await expect(propuestas).toContainText(`Rechazada: ${motivoDelRechazo}`);
    await capturar(entrenador, '10-entrenador-mis-propuestas-360');
    await verificarSinDesplazamientoHorizontal(entrenador);

    // 8. Un comentario confirmado llega a la familia; recepción lo ve en la ficha y lo anula.
    await propuestas.getByRole('link', { name: nombreDeX2 }).first().click();
    await entrenador.getByRole('button', { name: 'Escribir un comentario' }).click();
    const segundo = `Ya flota solo ${randomBytes(3).toString('hex')}`;
    await dialogoComentario.getByLabel('Comentario').fill(segundo);
    await dialogoComentario.getByRole('button', { name: 'Enviar comentario' }).click();
    await expect(entrenador.getByText(/Enviamos tu comentario a recepción/)).toBeVisible();
    await secretaria.getByRole('button', { name: 'Actualizar' }).click();
    await secretaria.getByRole('button', { name: `Aprobar el comentario sobre ${nombreDeX2}` }).click();
    await expect(secretaria.getByText(/^Aprobaste el comentario sobre /)).toBeVisible();
    await familia.reload();
    await expect(familia.getByRole('list', { name: 'Comentarios de los entrenadores' })).toContainText(segundo);
    await capturar(familia, '11-familia-mi-progreso-360');
    await verificarSinDesplazamientoHorizontal(familia);

    await secretaria.goto(`/panel/alumnos/${x2.id}`);
    const deLaFicha = secretaria.getByRole('region', { name: 'Comentarios' });
    await expect(deLaFicha).toContainText(segundo);
    await capturar(secretaria, '12-secretaria-ficha-comentarios-1280');
    await deLaFicha.getByRole('button', { name: /^Anular el comentario de / }).click();
    const anular = secretaria.getByRole('dialog', { name: 'Anular el comentario' });
    await anular.getByLabel('Motivo de la anulación').fill('Era de otro alumno.');
    await anular.getByRole('button', { name: 'Anular el comentario' }).click();
    await expect(secretaria.getByText('Se anuló el comentario. La familia ya no lo ve.')).toBeVisible();
    await familia.reload();
    await expect(miProgreso).toContainText('Nivel: Intermedio');
    await expect(familia.locator('body')).not.toContainText(segundo);
  } finally {
    await contextoEntrenador.close();
    await contextoFamilia.close();
    await contextoSecretaria.close();
  }
});
