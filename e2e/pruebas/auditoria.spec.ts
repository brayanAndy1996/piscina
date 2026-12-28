import { randomBytes } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { ingresarYCambiarClave } from '../ayudas-caja';
import { sembrarClasesRecuperables } from '../utilidades/sembrar-clases-recuperables';
import { sembrarCupos } from '../utilidades/sembrar-cupos';
import { conLaAcademia } from '../utilidades/sembrar-evaluaciones';
import { hoyEnLima } from '../utilidades/sembrar-panel';

// Historia 036, criterio 21 (E2E no protegida): la secretaria cambia el horario de un alumno y el administrador lo encuentra en «Auditoría», filtrando por ese
// alumno, con quién lo hizo, cuándo, el horario de antes y el de después. No depende del día ni de la hora: la mensualidad que cambia es de un mes futuro (la
// siembra de 018a se lo paga), y «Desde» se pone en ayer para que un cambio de día o de mes entre los dos pasos no la deje fuera.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

/** El día anterior a una fecha `AAAA-MM-DD`. */
function ayer(fecha: string): string {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}

/** El plan sembrado solo deja el martes a las 18:00: se le suma el jueves, con su clase, para tener adónde cambiar. */
async function abrirElJueves(academiaId: string) {
  await conLaAcademia(academiaId, async (tx) => {
    await sembrarCupos(tx, academiaId, ['18:00']);
    await tx.query('UPDATE planes SET dias_permitidos = ARRAY[2,4]::smallint[] WHERE academia_id = $1::uuid', [
      academiaId,
    ]);
    await tx.query(
      `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
       SELECT $1::uuid, 'BASICO', 4, '18:00'::time(0), '19:00'::time(0), id FROM usuarios WHERE academia_id = $1::uuid AND rol = 'ENTRENADOR'`,
      [academiaId],
    );
  });
}

async function sinDesplazamientoHorizontal(page: Page) {
  const ancho = await page.evaluate(() => ({ contenido: document.documentElement.scrollWidth, ventana: innerWidth }));
  expect(ancho.contenido).toBeLessThanOrEqual(ancho.ventana);
}

test('el administrador encuentra en «Auditoría» el cambio de horario que hizo la secretaria', async ({ browser }) => {
  // Entran dos veces y el ingreso tiene límite por minuto: `pulsarIngresar` espera a que se libere.
  test.setTimeout(240_000);
  const datos = await sembrarClasesRecuperables();
  await abrirElJueves(datos.academiaId);
  const alumno = datos.alumnoB;
  const contextoSecretaria = await browser.newContext({ locale: 'es-PE', timezoneId: 'America/Lima' });
  const contextoAdmin = await browser.newContext({ locale: 'es-PE', timezoneId: 'America/Lima' });
  const secretaria = await contextoSecretaria.newPage();
  const admin = await contextoAdmin.newPage();
  // Sin un límite, un paso que no encuentra su control esperaría hasta que venza la prueba. El ingreso puede esperar un minuto por el límite.
  admin.setDefaultTimeout(90_000);
  secretaria.setDefaultTimeout(90_000);

  // 1. La secretaria cambia el horario desde la ficha del alumno.
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
  await secretaria.goto(`/panel/alumnos/${alumno.id}`);
  await secretaria.getByRole('button', { name: /^Cambiar horario de/ }).click();
  const dialogo = secretaria.getByRole('dialog', { name: 'Cambiar horario' });
  await dialogo.getByRole('group', { name: 'Martes' }).getByRole('checkbox').uncheck();
  await dialogo.getByRole('group', { name: 'Jueves' }).getByRole('checkbox').check();
  await dialogo.getByRole('radio', { name: /18:00 a 19:00/ }).check();
  await dialogo.getByLabel('Motivo').fill('Cambió de turno en el colegio');
  await dialogo.getByRole('button', { name: 'Cambiar horario' }).click();
  await expect(secretaria.getByRole('dialog', { name: 'Horario cambiado' })).toBeVisible();

  // 2. El administrador lo busca en «Auditoría», por ese alumno.
  await ingresarYCambiarClave(admin, datos.nombreCorto, datos.administrador.dni, clave());
  await admin.getByRole('link', { name: 'Auditoría', exact: true }).click();
  await expect(admin.getByRole('heading', { level: 1, name: 'Auditoría' })).toBeVisible();
  // Se calcula una sola vez: si el día cambia a mitad de la prueba, lo comprobado sigue siendo lo escrito.
  const desde = ayer(hoyEnLima());
  await admin.getByLabel('Desde', { exact: true }).fill(desde);
  await admin.getByLabel('Buscar por DNI o nombre').fill(alumno.dni);
  await admin.getByRole('button', { name: 'Buscar', exact: true }).click();
  // Entre los resultados de la búsqueda: las filas de la lista también dicen su nombre.
  await admin.getByRole('list', { name: 'Alumnos encontrados' }).getByRole('button').click();
  await admin.getByRole('button', { name: 'Ver operaciones' }).click();

  const operaciones = admin.getByRole('list', { name: 'Operaciones' });
  // Solo lo de este alumno, y lo único que pasó por la API es este cambio.
  await expect(operaciones.getByRole('button')).toHaveCount(1);
  const fila = operaciones.getByRole('button', { name: /Cambió el horario de un alumno/ });
  await expect(fila).toContainText(`${datos.secretaria.nombres} ${datos.secretaria.apellidos}, Secretaria`);
  await expect(fila).toContainText(`${alumno.nombres} ${alumno.apellidos}`);
  await expect(fila).toContainText(/\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/);

  // 3. El detalle dice el horario de antes y el de después.
  await fila.click();
  const detalle = admin.getByRole('dialog', { name: 'Cambió el horario de un alumno' });
  const cambios = detalle.getByRole('table', { name: 'Qué cambió' });
  const horario = cambios.getByRole('row', { name: /Horario/ });
  await expect(horario.getByRole('cell').nth(0)).toContainText('Martes 18:00');
  await expect(horario.getByRole('cell').nth(1)).toContainText('Jueves 18:00');
  await expect(detalle).toContainText('Motivo: Cambió de turno en el colegio');

  // En el celular, sin desplazamiento horizontal y con el antes encima del después.
  await admin.setViewportSize({ width: 360, height: 780 });
  await sinDesplazamientoHorizontal(admin);
  // Las dos posiciones se leen a la vez: al pasar a 360 px la ventana sube desde abajo (`animate-hoja`).
  const distancia = await horario.evaluate((fila) => {
    const [antes, despues] = [...fila.querySelectorAll('td')].map((celda) => celda.getBoundingClientRect());
    return despues!.top - antes!.bottom;
  });
  expect(distancia).toBeGreaterThanOrEqual(0);

  // Al cerrar el detalle, los filtros siguen puestos.
  await detalle.getByRole('button', { name: 'Cerrar' }).click();
  await expect(admin.getByLabel('Desde', { exact: true })).toHaveValue(desde);
  await expect(operaciones.getByRole('button')).toHaveCount(1);
  await sinDesplazamientoHorizontal(admin);

  await contextoSecretaria.close();
  await contextoAdmin.close();
});
