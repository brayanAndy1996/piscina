import { randomBytes, randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { dniInventado, ingresarYCambiarClave, pulsarIngresar } from '../ayudas-caja';
import { pagarUnMesFuturo } from '../utilidades/mes-futuro';
import {
  sembrarClasesRecuperables,
  type DatosDeLasClasesRecuperables,
} from '../utilidades/sembrar-clases-recuperables';
import { sembrarCupos } from '../utilidades/sembrar-cupos';
import { conLaAcademia } from '../utilidades/sembrar-evaluaciones';
import { hoyEnLima } from '../utilidades/sembrar-panel';

// Historia 042, criterio 34 (E2E no protegida), en una pantalla de celular: la secretaria corrige el DNI y la alergia de un alumno que está dentro de
// su panel; el alumno vuelve al ingreso, entra con el DNI nuevo y su contraseña, su carnet muestra el DNI nuevo y su QR sigue siendo el mismo. Después
// pasa a otro alumno a menor de edad: sin apoderado no puede guardar y con él y el contacto, sí. La academia se siembra con el escenario de 018a.
//
// La asistencia necesita una clase en curso y la API de las E2E no fija el reloj: dentro del horario de clases (de 08:00 a 20:00 de Lima) se siembra una
// recuperación agendada en la clase de esta hora y el QR marca la asistencia; fuera de él y los domingos (no hay clases), no se siembra ninguna: el
// escaneo reconoce al alumno y dice que no puede ingresar.

const CELULAR = { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true };
const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;
const dos = (n: number) => String(n).padStart(2, '0');

/** Con margen antes del final de la clase para que la prueba llegue a escanear dentro de ella. */
function horaDeClaseEnCurso(): number | null {
  const [hora = 0, minuto = 0] = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Lima',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(new Date())
    .split(':')
    .map(Number);
  return hora >= 8 && hora < 20 && minuto < 56 ? hora : null;
}

/** El día de la semana de hoy en Lima: 1 es lunes y 7, domingo. */
function diaDeLaSemanaHoy(): number {
  const [anio = 0, mes = 1, dia = 1] = hoyEnLima().split('-').map(Number);
  return ((new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay() + 6) % 7) + 1;
}

/** Una clase de la hora en curso con el alumno B agendado en ella (su habilitación ya está sembrada). */
async function agendarEnLaClaseDeAhora(datos: DatosDeLasClasesRecuperables, hora: number) {
  const hoy = hoyEnLima();
  const diaDeLaSemana = diaDeLaSemanaHoy();
  await conLaAcademia(datos.academiaId, async (tx) => {
    await sembrarCupos(tx, datos.academiaId, [`${dos(hora)}:00`]);
    // El escenario ya tiene una clase los martes a las 18:00: si es ese bloque, se usa esa.
    await tx.query(
      `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
       SELECT $1::uuid, 'BASICO', $2, $3::time(0), $4::time(0), id FROM usuarios WHERE academia_id = $1::uuid AND rol = 'ENTRENADOR'
       ON CONFLICT DO NOTHING`,
      [datos.academiaId, diaDeLaSemana, `${dos(hora)}:00`, `${dos(hora + 1)}:00`],
    );
    const clase = await tx.query<{ id: string }>(
      `SELECT id::text AS id FROM clases
        WHERE academia_id = $1::uuid AND nivel = 'BASICO' AND dia_semana = $2 AND hora_inicio = $3::time(0) AND activo`,
      [datos.academiaId, diaDeLaSemana, `${dos(hora)}:00`],
    );
    await tx.query(
      `INSERT INTO recuperaciones_agendadas (id, academia_id, clase_recuperable_id, alumno_id, clase_id, fecha, estado, agendada_por, agendada_en,
                                             clave_idempotencia, actualizado_en)
       SELECT gen_random_uuid(), $1::uuid, r.id, r.alumno_id, $3::uuid, $4::date, 'AGENDADA'::estado_recuperacion_agendada, r.autorizado_por, now(),
              $5::uuid, now()
         FROM clases_recuperables r WHERE r.academia_id = $1::uuid AND r.alumno_id = $2::uuid`,
      [datos.academiaId, datos.alumnoB.id, clase.rows[0]?.id, hoy, randomUUID()],
    );
  });
}

async function sinDesplazamientoHorizontal(page: Page) {
  const ancho = await page.evaluate(() => ({ contenido: document.documentElement.scrollWidth, ventana: innerWidth }));
  expect(ancho.contenido).toBeLessThanOrEqual(ancho.ventana);
}

async function abrirEdicion(page: Page, alumnoId: string) {
  await page.goto(`/panel/alumnos/${alumnoId}`);
  await page.getByRole('region', { name: 'Ficha' }).getByRole('link', { name: 'Editar datos' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Editar datos' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guardar cambios' })).toBeInViewport();
  await sinDesplazamientoHorizontal(page);
}

test('corregir el DNI cambia el usuario y el carnet, y pasar a menor exige apoderado y contacto', async ({
  browser,
}) => {
  // Entran tres veces y el ingreso tiene límite por minuto: `pulsarIngresar` espera a que se libere.
  test.setTimeout(240_000);
  const datos = await sembrarClasesRecuperables();
  const x = datos.alumnoB;
  // X entra a su panel y solo tiene pagado el mes anterior: sin un mes futuro quedaría bloqueado desde el día 16 (043a).
  await pagarUnMesFuturo(datos.academiaId, x.id);
  const nombreDeX = `${x.nombres} ${x.apellidos}`;
  const otro = datos.alumnoA;
  let dniNuevo = dniInventado();
  while ([x.dni, otro.dni, datos.secretaria.dni, datos.administrador.dni].includes(dniNuevo)) dniNuevo = dniInventado();
  const claveDeX = clave();
  const opciones = { ...CELULAR, locale: 'es-PE', timezoneId: 'America/Lima' };
  const contextoAlumno = await browser.newContext(opciones);
  const contextoSecretaria = await browser.newContext(opciones);
  const alumno = await contextoAlumno.newPage();
  const secretaria = await contextoSecretaria.newPage();

  // 1. X está dentro de su panel.
  await ingresarYCambiarClave(alumno, datos.nombreCorto, x.dni, claveDeX);
  await expect(alumno.getByRole('heading', { level: 1, name: nombreDeX })).toBeVisible();

  // 2. La secretaria corrige su DNI y su alergia desde la ficha.
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
  await abrirEdicion(secretaria, x.id);
  await secretaria.getByLabel('DNI', { exact: true }).fill(dniNuevo);
  await secretaria.getByLabel('Alergias (opcional)').fill('Alergia al cloro');

  // Con cambios, «Atrás» del navegador pide confirmar y no pierde lo escrito.
  await secretaria.goBack();
  const salir = secretaria.getByRole('dialog', { name: '¿Salir sin guardar?' });
  await expect(salir).toBeVisible();
  await salir.getByRole('button', { name: 'Seguir editando' }).click();
  await expect(secretaria).toHaveURL(new RegExp(`/panel/alumnos/${x.id}/editar$`));
  await expect(secretaria.getByLabel('DNI', { exact: true })).toHaveValue(dniNuevo);

  await secretaria.getByRole('button', { name: 'Guardar cambios' }).click();
  const confirmacion = secretaria.getByRole('dialog', { name: 'Cambiar el DNI' });
  await expect(confirmacion).toContainText(`Su usuario de ingreso pasará a ser ${dniNuevo}.`);
  await confirmacion.getByRole('button', { name: 'Cambiar el DNI' }).click();
  await expect(secretaria.getByText('Se guardaron los cambios.')).toBeVisible();
  await expect(secretaria.getByText(`Avísale que ahora entra con ${dniNuevo}.`)).toBeVisible();
  await expect(
    secretaria.getByText('Descarga el carnet de nuevo si lo tiene impreso; el QR es el mismo.'),
  ).toBeVisible();
  await expect(secretaria).toHaveURL(new RegExp(`/panel/alumnos/${x.id}(#ficha)?$`));
  const ficha = secretaria.getByRole('region', { name: 'Ficha' });
  await expect(ficha.getByRole('region', { name: 'Datos médicos' })).toContainText('Alergia al cloro');
  await expect(ficha.getByRole('region', { name: 'Datos personales' })).toContainText(dniNuevo);
  await sinDesplazamientoHorizontal(secretaria);

  // 3. A X se le cerró la sesión; entra con el DNI nuevo y su contraseña de siempre.
  await alumno.reload();
  await expect(alumno.getByRole('heading', { name: 'Entra por el enlace de tu academia' })).toBeVisible();
  await alumno.goto(`/a/${datos.nombreCorto}/ingresar`);
  await alumno.getByLabel('DNI').fill(dniNuevo);
  await alumno.getByLabel('Contraseña').fill(claveDeX);
  await pulsarIngresar(alumno);
  await expect(alumno).toHaveURL(/\/panel$/);
  await alumno.goto('/panel/mi-carnet');
  await expect(alumno.getByRole('article', { name: `Carnet de ${nombreDeX}` })).toContainText(dniNuevo);
  await sinDesplazamientoHorizontal(alumno);

  // 4. El QR impreso sigue siendo el suyo.
  const domingo = diaDeLaSemanaHoy() === 7;
  if (domingo) {
    test.info().annotations.push({
      type: 'asistencia sin marcar',
      description: 'Hoy es domingo en America/Lima y no hay clases: no se siembra la clase ni se marca asistencia.',
    });
  }
  const hora = domingo ? null : horaDeClaseEnCurso();
  if (hora !== null) await agendarEnLaClaseDeAhora(datos, hora);
  await secretaria.goto('/panel/asistencia');
  await secretaria.getByLabel('Lectora de QR').fill(x.contenidoQr);
  await secretaria.getByLabel('Lectora de QR').press('Enter');
  await expect(secretaria.getByText(nombreDeX).first()).toBeVisible();
  if (hora === null) await expect(secretaria.getByText(/^Recuperables: 2/)).toBeVisible();
  const asistencias = await conLaAcademia(datos.academiaId, async (tx) =>
    tx.query<{ n: string }>(
      'SELECT count(*)::text AS n FROM asistencias WHERE academia_id = $1::uuid AND alumno_id = $2::uuid',
      [datos.academiaId, x.id],
    ),
  );
  expect(asistencias.rows[0]?.n).toBe(hora === null ? '0' : '1');

  // 5. El otro alumno (mayor, sin apoderado) resulta ser menor: sin apoderado, contacto y confirmación no se guarda.
  const anio = Number(hoyEnLima().slice(0, 4));
  await abrirEdicion(secretaria, otro.id);
  await secretaria.getByLabel('Fecha de nacimiento').fill(`${anio - 10}-03-04`);
  await secretaria.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(secretaria.getByText('Revisa los campos marcados.')).toBeVisible();
  await expect(secretaria.getByText(/el contacto de emergencia es obligatorio/)).toBeVisible();
  await expect(secretaria.getByLabel('Nombres del apoderado')).toHaveAttribute('aria-invalid', 'true');
  await expect(secretaria).toHaveURL(new RegExp(`/panel/alumnos/${otro.id}/editar$`));
  await sinDesplazamientoHorizontal(secretaria);

  await secretaria.getByLabel('Nombres del apoderado').fill('Rosa');
  await secretaria.getByLabel('Apellidos del apoderado').fill('Huamán Soto');
  await secretaria.getByLabel('DNI del apoderado').fill('40123456');
  await secretaria.getByLabel('Celular del apoderado').fill('912345678');
  await secretaria.getByLabel('Parentesco').selectOption('MADRE');
  await secretaria.getByLabel(/^Es el apoderado/).check();
  await secretaria.getByLabel('El apoderado los leyó y los aceptó').check();
  await secretaria.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(secretaria.getByText('Se guardaron los cambios.')).toBeVisible();
  await expect(secretaria.getByRole('region', { name: 'Apoderado' })).toContainText('Rosa Huamán Soto');

  await contextoAlumno.close();
  await contextoSecretaria.close();
});
