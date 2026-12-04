// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
import { randomBytes } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { leerEstadoDeLasRecuperaciones, sembrarRecuperaciones } from '../utilidades/sembrar-recuperaciones';

// Historia 017b, criterio 39: las recuperaciones de punta a punta. Siembra su propia academia por SQL (`utilidades/sembrar-recuperaciones.ts`) y no depende de la semilla
// ni de la hora a la que corre: todo se calcula con el día de hoy de Lima (el cierre cae en el mes siguiente, el día 10; la recuperación, un día después, a las 10:00).
//   1. La alumna ve en su panel, antes de que el administrador asigne nada, «Cerrado el D/M (feriado) · Recuperación por definir».
//   2. El administrador abre el cierre, ve la clase afectada con la alumna y «Asignar recuperación»: elige la fecha y la hora y la guarda. La clase muestra la recuperación y el
//      botón pasa a «Cambiar recuperación».
//   3. La alumna recarga su panel y ve «Cerrado el D/M (feriado) · se recupera el <día> D/M de 10:00 a 11:00».
//   4. Una recuperación sembrada ayer (de otra clase y otro alumno) se registra después: el administrador abre al alumno, «Registrar asistencia posterior», elige «Otro día de
//      este mes», la fecha de ayer, la hora de llegada y el motivo, y la web confirma el registro; la lista del mes muestra la clase con las horas de la recuperación. El día 1
//      de cada mes ayer es del mes anterior y este paso no existe (la prueba lo salta).
// En la base: una sola recuperación (la asignada), con la fecha y la hora elegidas; la auditoría tiene `RECUPERACION_ASIGNADA` y, en el paso 4, `ASISTENCIA_POSTERIOR_REGISTRADA`;
// la asistencia de ayer es de tipo `RECUPERACION` con registro posterior y su motivo.
// Lo que la web debe llamar así (la spec dice «Asignar recuperación», «Cambiar», «Cierres y recuperaciones», «Recuperación por definir» y el texto «Cerrado el 7/12 (feriado) · se
// recupera el sábado 12/12 de 19:00 a 20:00»; lo demás lo fija esta prueba): en el detalle del cierre, dentro de la región `Clases afectadas`, el botón `Asignar recuperación` (y,
// con una recuperación, `Cambiar recuperación`) que abre el diálogo `Asignar recuperación` (o `Cambiar recuperación`) con el campo de fecha `Fecha de la recuperación`, la lista
// `Hora de inicio` con las horas en punto (`08:00` a `19:00`), `Motivo del cambio` (solo al cambiar) y el botón `Guardar recuperación`; el aviso `Recuperación asignada`; en la clase,
// el texto `Recuperación: <día> D/M de 10:00 a 11:00`. En el panel de la alumna, la región `Cierres y recuperaciones`. El diálogo de la asistencia posterior es el de la 009
// (`Registrar asistencia posterior`, `Día de la clase`, `Fecha de la clase`, `Hora de llegada`, `Motivo`, `Registrar asistencia`).

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

/** La ventana del límite de ingresos (10 por minuto y por IP, criterio 75 de 005), más un margen. */
const VENTANA_DE_INGRESOS_MS = 61_000;

async function nuevaSesion(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
  });
  return contexto.newPage();
}

test('el administrador asigna la recuperación y la alumna la ve en su panel; una recuperación de ayer se registra después con motivo', async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const datos = await sembrarRecuperaciones();
  const administrador = await nuevaSesion(browser);
  const alumna = await nuevaSesion(browser);
  const nombreDeLaAlumna = `${datos.alumna.nombres} ${datos.alumna.apellidos}`;
  const tituloDelCierre = `Cierre del ${datos.cierre.fechaTexto}`;
  const textoDeLaRecuperacion = `${datos.recuperacion.nombreDelDia} ${datos.recuperacion.diaMes} de ${datos.recuperacion.horaInicio} a ${datos.recuperacion.horaFin}`;
  const inicioDeLosIngresos = Date.now();

  // 1. La alumna entra y ve el cierre con «Recuperación por definir».
  await ingresarYCambiarClave(alumna, datos.nombreCorto, datos.alumna.dni, clave());
  const cierresDeLaAlumna = alumna.getByRole('region', { name: 'Cierres y recuperaciones' });
  await expect(cierresDeLaAlumna).toContainText(`Cerrado el ${datos.cierre.diaMes} (feriado)`);
  await expect(cierresDeLaAlumna).toContainText('Recuperación por definir');
  await expect(cierresDeLaAlumna).not.toContainText('se recupera el');
  await verificarSinDesplazamientoHorizontal(alumna);

  // 2. El administrador abre el cierre, ve la clase y a la alumna, y asigna la recuperación.
  await ingresarYCambiarClave(administrador, datos.nombreCorto, datos.administrador.dni, clave());
  await administrador.getByRole('link', { name: /^Días de cierre/ }).click();
  await expect(administrador).toHaveURL(/\/panel\/cierres$/);
  const tarjeta = administrador.getByRole('article', { name: tituloDelCierre });
  await expect(tarjeta).toContainText('1 clase afectada');
  await tarjeta
    .getByRole('link', { name: `Ver las clases afectadas del cierre del ${datos.cierre.fechaTexto}` })
    .click();
  await expect(administrador.getByRole('heading', { level: 1, name: tituloDelCierre })).toBeVisible();
  const clases = administrador.getByRole('region', { name: 'Clases afectadas' });
  await expect(clases).toContainText(nombreDeLaAlumna);
  await expect(clases).toContainText('Recuperación por definir');

  await clases.getByRole('button', { name: /^Asignar recuperación/ }).click();
  const dialogo = administrador.getByRole('dialog', { name: 'Asignar recuperación' });
  await dialogo.getByLabel('Fecha de la recuperación').fill(datos.recuperacion.fecha);
  await dialogo.getByLabel('Hora de inicio').selectOption({ label: datos.recuperacion.horaInicio });
  await expect(dialogo.getByLabel('Motivo del cambio')).toHaveCount(0);
  await verificarSinDesplazamientoHorizontal(administrador);
  await dialogo.getByRole('button', { name: 'Guardar recuperación' }).click();
  await expect(administrador.getByRole('status').filter({ hasText: 'Recuperación asignada' })).toBeVisible();
  await expect(clases).toContainText(`Recuperación: ${textoDeLaRecuperacion}`);
  await expect(clases.getByRole('button', { name: /^Cambiar recuperación/ })).toBeVisible();
  await expect(clases.getByRole('button', { name: /^Asignar recuperación/ })).toHaveCount(0);

  // 3. La alumna recarga su panel y ve cuándo recupera.
  await alumna.reload();
  await expect(alumna.getByRole('heading', { level: 1, name: nombreDeLaAlumna })).toBeVisible();
  await expect(alumna.getByRole('region', { name: 'Cierres y recuperaciones' })).toContainText(
    `Cerrado el ${datos.cierre.diaMes} (feriado) · se recupera el ${textoDeLaRecuperacion}`,
  );
  await expect(alumna.getByRole('region', { name: 'Cierres y recuperaciones' })).not.toContainText(
    'Recuperación por definir',
  );
  await verificarSinDesplazamientoHorizontal(alumna);

  // 4. Una recuperación sembrada ayer se registra después con motivo (no existe el día 1 de cada mes).
  if (datos.ayer === null) {
    test.info().annotations.push({
      type: 'paso saltado',
      description:
        'Hoy es el día 1 del mes: ayer es del mes anterior y el registro posterior solo vale en el mes en curso.',
    });
  } else {
    const delDeAyer = datos.ayer.alumno;
    await administrador.goto(`/panel/alumnos/${delDeAyer.id}`);
    const asistencia = administrador.getByRole('region', { name: 'Asistencia' });
    await asistencia.getByRole('button', { name: 'Registrar asistencia posterior' }).click();
    const posterior = administrador.getByRole('dialog', { name: 'Registrar asistencia posterior' });
    const dia = posterior.getByLabel('Día de la clase');
    if ((await dia.count()) > 0) await dia.selectOption({ label: 'Otro día de este mes' });
    await posterior.getByLabel('Fecha de la clase').fill(datos.ayer.fecha);
    await posterior.getByLabel('Hora de llegada').fill(datos.ayer.horaDeLlegada);
    await posterior.getByLabel('Motivo').fill('No se leyó su QR en la puerta durante la recuperación');
    await posterior.getByRole('button', { name: 'Registrar asistencia' }).click();
    await expect(
      administrador.getByRole('status').filter({ hasText: `a las ${datos.ayer.horaDeLlegada}` }),
    ).toBeVisible();
    await expect(asistencia).toContainText(`Clase de ${datos.ayer.horaInicio} a ${datos.ayer.horaFin}`);
    await verificarSinDesplazamientoHorizontal(administrador);
  }

  // En la base: la recuperación asignada, su auditoría y, si hubo registro posterior, la asistencia de tipo RECUPERACION.
  const estado = await leerEstadoDeLasRecuperaciones(datos.academiaId);
  const asignada = estado.recuperaciones.filter((fila) => fila.cierre_fecha === datos.cierre.fecha);
  expect(asignada).toEqual([
    {
      fecha: datos.recuperacion.fecha,
      hora_inicio: datos.recuperacion.horaInicio,
      hora_fin: datos.recuperacion.horaFin,
      cierre_fecha: datos.cierre.fecha,
    },
  ]);
  expect(estado.auditoria).toContain('RECUPERACION_ASIGNADA');
  expect(estado.auditoria.filter((accion) => accion === 'RECUPERACION_ASIGNADA')).toHaveLength(1);
  if (datos.ayer === null) {
    expect(estado.asistencias).toEqual([]);
  } else {
    expect(estado.auditoria).toContain('ASISTENCIA_POSTERIOR_REGISTRADA');
    expect(estado.asistencias).toEqual([
      {
        tipo: 'RECUPERACION',
        fecha: datos.ayer.fecha,
        registro_posterior: true,
        motivo: 'No se leyó su QR en la puerta durante la recuperación',
        alumno_id: datos.ayer.alumno.id,
      },
    ]);
  }

  // Los ingresos de esta prueba cuentan en el límite de ingresos por minuto de toda la corrida: se espera a que pase su ventana antes de terminar.
  const faltaParaLiberar = VENTANA_DE_INGRESOS_MS - (Date.now() - inicioDeLosIngresos);
  if (faltaParaLiberar > 0) await administrador.waitForTimeout(faltaParaLiberar);
});
