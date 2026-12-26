// spec: 018-clases-recuperables (pruebas protegidas)
// Actualizada por la 043a (spec 043-pagos-pendientes, criterio 21; D-43 punto 20): la siembra le suma a F un mes futuro pagado, para que su panel no esté bloqueado desde el día 16. No cambia lo que comprueba la prueba.
import { randomBytes } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import {
  leerEstadoDeLasRecuperacionesAgendadas,
  sembrarRecuperacionesAgendadas,
} from '../utilidades/sembrar-recuperaciones-agendadas';

// Historia 018b, criterio 40: la agenda de recuperación de punta a punta. Siembra su propia academia por SQL (`utilidades/sembrar-recuperaciones-agendadas.ts`) y no depende de la semilla ni de la hora a la que corre: las E2E no fijan el reloj (la API usa el del sistema), así que todo se calcula con el día de hoy de Lima (la agenda es de mañana
// y el registro posterior, de ayer).
//   1. La secretaria abre la ficha del alumno F (con una habilitación vigente de 2 clases del mes anterior y sin matrícula del mes de mañana), pulsa «Agendar», elige la fecha de mañana y, en la oferta, la clase de las 17:00 con sus cupos (20), y la agenda. La ficha muestra la recuperación como «Pendiente» y la habilitación queda
//      con «Usadas: 0 · Disponibles: 1» (la agendada aparta su unidad).
//   2. F entra y ve en su panel la sección «Mis recuperaciones» con esa recuperación (el día, el horario, el entrenador y «Pendiente»), sin ningún botón.
//   3. Una agendada sembrada ayer (de otro alumno, G, en una clase de las 10:00, ya terminada y sin asistencia) se registra después con motivo: la secretaria abre a G, «Registrar asistencia posterior», elige «Otro día de este mes», la fecha de ayer, la hora de llegada y el motivo, y la web confirma el registro; la lista del mes muestra la clase con las horas
//      de la recuperación y la etiqueta «Recuperación». El día 1 de cada mes ayer es del mes anterior y este paso no existe (la prueba lo salta).
// En la base: las dos agendadas (la de ayer con su asistencia y la de mañana `AGENDADA` sin ella); la habilitación de G con 1 usada y la de F con 0 (por fecha de autorización: la de G, sembrada el día 1, va antes); la auditoría tiene `RECUPERACION_AGENDADA` y, si hubo registro posterior, `ASISTENCIA_POSTERIOR_REGISTRADA` (lo sembrado no audita); la asistencia de ayer es de tipo `RECUPERACION` con registro
// posterior y su motivo.
// Lo que la web debe llamar así (la spec dice «Clases recuperables», «Agendar», «Cancelar», «Mis recuperaciones» y «Recuperación»; lo demás lo fija esta prueba): en la región `Clases recuperables` de la ficha, el botón `Agendar` (con el nombre accesible `Agendar una recuperación de <mes> de <año>`, del mes de origen de la habilitación) con su diálogo `Agendar recuperación`
// (campos `Fecha de la recuperación` y `Clase`, esta última una lista cuyas opciones dicen `<HH:MM> a <HH:MM>` y `<N> cupos`, y el botón `Confirmar recuperación`) y el aviso `Recuperación agendada`; la lista de agendadas de la habilitación con `li data-testid="recuperacion-agendada"` y `data-estado` con `PENDIENTE`, `ASISTIDA`, `FALTA` o `CANCELADA`, y el texto `<día> D/M de HH:MM a HH:MM`; en el panel
// del alumno, la región `Mis recuperaciones` con `li data-testid="mi-recuperacion"` (y `data-estado`) y el texto `<día> D/M de HH:MM a HH:MM` y el nombre del entrenador. El diálogo del registro posterior es el de la 009 (`Registrar asistencia posterior`, `Día de la clase`, `Fecha de la clase`, `Hora de llegada`, `Motivo`, `Registrar asistencia`) y, en la región `Asistencia`, el texto `Clase de HH:MM a HH:MM` de la 009b.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

/** La ventana del límite de ingresos (10 por minuto y por IP, criterio 75 de 005), más un margen. */
const VENTANA_DE_INGRESOS_MS = 61_000;

const MOTIVO_DEL_REGISTRO = 'No se leyó su QR en la puerta durante la recuperación';

/** Una sesión de navegador propia para cada persona (el ingreso tiene un límite por minuto y por IP: se entra una sola vez). */
async function nuevaSesion(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
  });
  return contexto.newPage();
}

test('la secretaria agenda una recuperación con la oferta y el alumno la ve en su panel; una agendada de ayer se registra después con motivo', async ({
  browser,
}) => {
  // Si la corrida ya gastó los ingresos del minuto, `pulsarIngresar` espera a que se libere el límite.
  test.setTimeout(300_000);
  const datos = await sembrarRecuperacionesAgendadas();
  const secretaria = await nuevaSesion(browser);
  const alumno = await nuevaSesion(browser);
  const nombreDeF = `${datos.alumnoF.nombres} ${datos.alumnoF.apellidos}`;
  const nombreDelEntrenador = `${datos.entrenador.nombres} ${datos.entrenador.apellidos}`;
  const inicioDeLosIngresos = Date.now();

  // 1. La secretaria agenda la clase de mañana con la oferta.
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
  await secretaria.goto(`/panel/alumnos/${datos.alumnoF.id}`);
  const seccion = secretaria.getByRole('region', { name: 'Clases recuperables' });
  const habilitacion = seccion.getByTestId('clase-recuperable');
  await expect(habilitacion).toHaveCount(1);
  await expect(habilitacion).toContainText('Usadas: 0 · Disponibles: 2');
  await expect(seccion.getByTestId('recuperacion-agendada')).toHaveCount(0);
  await verificarSinDesplazamientoHorizontal(secretaria);

  await seccion.getByRole('button', { name: `Agendar una recuperación de ${datos.mesDeOrigen}` }).click();
  const dialogo = secretaria.getByRole('dialog', { name: 'Agendar recuperación' });
  await dialogo.getByLabel('Fecha de la recuperación').fill(datos.agenda.fecha);
  const opcion = dialogo
    .getByLabel('Clase')
    .locator('option', { hasText: `${datos.agenda.horaInicio} a ${datos.agenda.horaFin}` });
  await expect(opcion).toHaveCount(1);
  await expect(opcion).toContainText(`${datos.agenda.cupos} cupos`);
  await dialogo.getByLabel('Clase').selectOption({ label: (await opcion.textContent()) ?? '' });
  await verificarSinDesplazamientoHorizontal(secretaria);
  await dialogo.getByRole('button', { name: 'Confirmar recuperación' }).click();
  await expect(secretaria.getByRole('status').filter({ hasText: 'Recuperación agendada' })).toBeVisible();
  await expect(dialogo).toHaveCount(0);

  const agendada = seccion.getByTestId('recuperacion-agendada');
  await expect(agendada).toHaveCount(1);
  await expect(agendada).toHaveAttribute('data-estado', 'PENDIENTE');
  await expect(agendada).toContainText(datos.agenda.texto);
  await expect(agendada).toContainText('Pendiente');
  await expect(habilitacion).toContainText('Usadas: 0 · Disponibles: 1');
  await verificarSinDesplazamientoHorizontal(secretaria);

  // 2. F entra y ve su recuperación en su panel, en solo lectura.
  await ingresarYCambiarClave(alumno, datos.nombreCorto, datos.alumnoF.dni, clave());
  await expect(alumno.getByRole('heading', { level: 1, name: nombreDeF })).toBeVisible();
  const miSeccion = alumno.getByRole('region', { name: 'Mis recuperaciones' });
  const mia = miSeccion.getByTestId('mi-recuperacion');
  await expect(mia).toHaveCount(1);
  await expect(mia).toHaveAttribute('data-estado', 'PENDIENTE');
  await expect(mia).toContainText(datos.agenda.texto);
  await expect(mia).toContainText(nombreDelEntrenador);
  await expect(mia).toContainText('Pendiente');
  await expect(miSeccion.getByRole('button')).toHaveCount(0);
  await verificarSinDesplazamientoHorizontal(alumno);

  // 3. Una agendada sembrada ayer se registra después con motivo (no existe el día 1 de cada mes).
  if (datos.ayer === null) {
    test.info().annotations.push({
      type: 'paso saltado',
      description:
        'Hoy es el día 1 del mes: ayer es del mes anterior y el registro posterior solo vale en el mes en curso.',
    });
  } else {
    const delDeAyer = datos.ayer.alumnoG;
    await secretaria.goto(`/panel/alumnos/${delDeAyer.id}`);
    const asistencia = secretaria.getByRole('region', { name: 'Asistencia' });
    await asistencia.getByRole('button', { name: 'Registrar asistencia posterior' }).click();
    const posterior = secretaria.getByRole('dialog', { name: 'Registrar asistencia posterior' });
    const dia = posterior.getByLabel('Día de la clase');
    if ((await dia.count()) > 0) await dia.selectOption({ label: 'Otro día de este mes' });
    await posterior.getByLabel('Fecha de la clase').fill(datos.ayer.fecha);
    await posterior.getByLabel('Hora de llegada').fill(datos.ayer.horaDeLlegada);
    await posterior.getByLabel('Motivo').fill(MOTIVO_DEL_REGISTRO);
    await posterior.getByRole('button', { name: 'Registrar asistencia' }).click();
    await expect(secretaria.getByRole('status').filter({ hasText: `a las ${datos.ayer.horaDeLlegada}` })).toBeVisible();
    await expect(asistencia).toContainText(`Clase de ${datos.ayer.horaInicio} a ${datos.ayer.horaFin}`);
    await expect(asistencia).toContainText('Recuperación');
    await verificarSinDesplazamientoHorizontal(secretaria);
  }

  // En la base: la agendada de F sigue sin asistencia, la de G quedó con la suya, y la auditoría tiene solo lo hecho por la web.
  const estado = await leerEstadoDeLasRecuperacionesAgendadas(datos.academiaId);
  const deF = {
    alumno_id: datos.alumnoF.id,
    fecha: datos.agenda.fecha,
    hora_inicio: datos.agenda.horaInicio,
    hora_fin: datos.agenda.horaFin,
    estado: 'AGENDADA',
    con_asistencia: false,
  };
  if (datos.ayer === null) {
    expect(estado.agendadas).toEqual([deF]);
    expect(estado.habilitaciones).toEqual([{ alumno_id: datos.alumnoF.id, cantidad: 2, usadas: 0 }]);
    expect(estado.auditoria).toEqual(['RECUPERACION_AGENDADA']);
    expect(estado.asistencias).toEqual([]);
  } else {
    expect(estado.agendadas).toEqual([
      {
        alumno_id: datos.ayer.alumnoG.id,
        fecha: datos.ayer.fecha,
        hora_inicio: datos.ayer.horaInicio,
        hora_fin: datos.ayer.horaFin,
        estado: 'AGENDADA',
        con_asistencia: true,
      },
      deF,
    ]);
    expect(estado.habilitaciones).toEqual([
      { alumno_id: datos.ayer.alumnoG.id, cantidad: 2, usadas: 1 },
      { alumno_id: datos.alumnoF.id, cantidad: 2, usadas: 0 },
    ]);
    expect(estado.auditoria).toEqual(['RECUPERACION_AGENDADA', 'ASISTENCIA_POSTERIOR_REGISTRADA']);
    expect(estado.asistencias).toEqual([
      {
        tipo: 'RECUPERACION',
        fecha: datos.ayer.fecha,
        registro_posterior: true,
        motivo: MOTIVO_DEL_REGISTRO,
        alumno_id: datos.ayer.alumnoG.id,
      },
    ]);
  }

  // Los dos ingresos de esta prueba cuentan en el límite de ingresos por minuto de toda la corrida: se espera a que pase su ventana antes de terminar.
  const faltaParaLiberar = VENTANA_DE_INGRESOS_MS - (Date.now() - inicioDeLosIngresos);
  if (faltaParaLiberar > 0) await alumno.waitForTimeout(faltaParaLiberar);
});
