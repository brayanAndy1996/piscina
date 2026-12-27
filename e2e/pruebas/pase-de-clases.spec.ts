import { randomBytes } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { ahoraEnLima } from '../utilidades/sembrar-asistencia-sin-pago';
import {
  claseEnCurso,
  proximaClase,
  sembrarPaseDeClases,
  trasladarLaAgendada,
  ultimaClaseTerminada,
} from '../utilidades/sembrar-pase-de-clases';
import { fallasDeAxe } from '../utilidades/sesiones-y-axe';

// Historia 045b, criterios 31 a 34 (D-43 punto 15; P-4): la secretaria ve «Clases por completar», abre desde «Del mes pasado» la ficha, pasa 2 clases,
// agenda una, la marca y ve «Le queda 1 de 2 recuperables»; y la otra alumna ve en su panel el aviso de las que le faltan programar. Con el reloj real: cada
// corrida siembra su propia academia con una clase cada hora y decide según la hora de Lima:
//   - La agenda solo admite clases que no empezaron, así que después de agendar, la agendada se traslada en la base a la clase en curso (como si hubiera
//     llegado su hora) y se escanea el QR. En domingo y de noche no hay clase en curso: se traslada a la última terminada y se registra después; la frase
//     «Le queda 1 de 2 recuperables» solo la dice el escáner, así que ese día se comprueba «Usadas: 1 · Disponibles: 1» y queda anotado.
//   - El último día del mes, ya de noche, no queda clase que agendar: se siembra. El día 1 antes de las 07:00 (o si es domingo) no hay clase en curso ni
//     terminada: no hay nada que marcar y queda anotado.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;
const dos = (n: number) => String(n).padStart(2, '0');
const MOTIVO = 'Estuvo enferma dos semanas';
const CELULAR = { width: 360, height: 800 };
const PC = { width: 1280, height: 900 };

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

/** Sin fallas de axe ni desplazamiento horizontal, en la PC y a 360 px; deja la ventana en la PC. */
async function revisarPantalla(pagina: Page) {
  for (const tamano of [CELULAR, PC]) {
    await pagina.setViewportSize(tamano);
    expect(await fallasDeAxe(pagina)).toEqual([]);
    await verificarSinDesplazamientoHorizontal(pagina);
  }
}

test.use({ actionTimeout: 30_000 });

test('pasar 2 clases desde «Clases por completar», agendar una y marcarla; el aviso de la familia', async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const inicio = ahoraEnLima();
  const ultimoDelMes = new Date(Date.UTC(inicio.anio, inicio.mes, 0)).getUTCDate();
  // En los últimos minutos del mes, el mes sembrado deja de ser el mes en curso a mitad de la prueba.
  test.skip(
    inicio.dia === ultimoDelMes && inicio.hora === 23 && inicio.minuto >= 45,
    'Faltan menos de 15 minutos para que cambie el mes en America/Lima.',
  );
  const datos = await sembrarPaseDeClases();
  const { alumnaP, alumnaF, mesAnterior, mesEnCurso, finDelMes } = datos;

  const secretaria = await nuevaPagina(browser, PC);
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());

  // 1. «Clases por completar», desde el menú: cada lista con su alumna.
  await secretaria.getByRole('link', { name: 'Clases por completar' }).click();
  await expect(secretaria.getByRole('heading', { level: 1, name: 'Clases por completar' })).toBeVisible();
  const esteMes = secretaria.getByRole('list', { name: 'Alumnos con clases por programar' }).getByRole('link');
  await expect(esteMes).toHaveCount(1);
  await expect(esteMes).toContainText(`${alumnaF.apellidos}, ${alumnaF.nombres}`);
  const porProgramar = Number(/Faltan programar (\d+)/.exec((await esteMes.textContent()) ?? '')?.[1]);
  expect(porProgramar).toBeGreaterThan(1);
  await revisarPantalla(secretaria);

  await secretaria.getByRole('button', { name: 'Del mes pasado (1)' }).click();
  const delPasado = secretaria.getByRole('list', { name: 'Alumnos con clases del mes pasado' }).getByRole('link');
  await expect(delPasado).toContainText(`${alumnaP.apellidos}, ${alumnaP.nombres}`);
  await expect(delPasado).toContainText('3 clases sin usar');
  await revisarPantalla(secretaria);
  await delPasado.click();

  // 2. En la ficha pasa 2 de las 3, con el último día del mes ya puesto.
  await expect(secretaria).toHaveURL(new RegExp(`/panel/alumnos/${alumnaP.id}#clases-recuperables$`));
  const seccion = secretaria.getByRole('region', { name: 'Clases recuperables' });
  const nombreDelBoton = new RegExp(`^Pasar clases de ${mesAnterior}$`);
  await seccion.getByRole('button', { name: nombreDelBoton }).click();
  const dialogo = secretaria.getByRole('dialog', { name: nombreDelBoton });
  await expect(dialogo.getByLabel('Cantidad de clases')).toHaveValue('3');
  await expect(dialogo.getByLabel('Fecha límite')).toHaveValue(finDelMes.fecha);
  await expect(dialogo).toContainText('La familia verá este motivo');
  await dialogo.getByLabel('Cantidad de clases').fill('2');
  await dialogo.getByLabel('Motivo', { exact: true }).fill(MOTIVO);
  await revisarPantalla(secretaria);
  await dialogo.getByRole('button', { name: 'Pasar clases' }).click();
  await expect(
    secretaria
      .getByRole('status')
      .filter({ hasText: `Se habilitaron 2 clases recuperables, hasta el ${finDelMes.texto}.` }),
  ).toBeVisible();
  const habilitacion = seccion.getByTestId('clase-recuperable');
  await expect(habilitacion).toContainText('Usadas: 0 · Disponibles: 2');

  // 3. Ya no sale en «Del mes pasado».
  await secretaria.goto('/panel/clases-por-completar?lista=mes-pasado');
  await expect(secretaria.getByText(`No hay clases de ${mesAnterior} por pasar.`)).toBeVisible();

  // 4. Agenda una en la próxima clase del mes, si queda alguna.
  await secretaria.goto(`/panel/alumnos/${alumnaP.id}`);
  const proxima = proximaClase();
  if (proxima === null) {
    anotar('agenda sin probar', 'No queda ninguna clase por empezar en lo que resta del mes: se sembró.');
  } else {
    await seccion.getByRole('button', { name: /^Agendar una recuperación/ }).click();
    const agenda = secretaria.getByRole('dialog', { name: 'Agendar recuperación' });
    await agenda.getByLabel('Fecha de la recuperación').fill(proxima.fecha);
    const opcion = agenda
      .getByLabel('Clase')
      .locator('option', { hasText: `${dos(proxima.hora)}:00 a ${dos(proxima.hora + 1)}:00` });
    await expect(opcion).toHaveCount(1);
    await agenda.getByLabel('Clase').selectOption({ label: (await opcion.textContent()) ?? '' });
    await agenda.getByRole('button', { name: 'Confirmar recuperación' }).click();
    await expect(secretaria.getByRole('status').filter({ hasText: 'Recuperación agendada' })).toBeVisible();
    await expect(habilitacion).toContainText('Usadas: 0 · Disponibles: 1');
  }

  // 5. La marca.
  const enCurso = claseEnCurso();
  const terminada = ultimaClaseTerminada();
  if (enCurso !== null) {
    await trasladarLaAgendada(datos.academiaId, alumnaP.id, enCurso);
    await secretaria.goto('/panel/asistencia');
    const lectora = secretaria.getByLabel('Lectora de QR');
    await lectora.fill(alumnaP.contenidoQr);
    await lectora.press('Enter');
    const verde = secretaria.getByRole('article', { name: 'Resultado: Asistencia registrada' });
    await expect(verde).toContainText('Recuperación');
    await expect(verde).toContainText('Le queda 1 de 2 recuperables');
    await revisarPantalla(secretaria);
    await secretaria.goto(`/panel/alumnos/${alumnaP.id}`);
    await expect(habilitacion).toContainText('Usadas: 1 · Disponibles: 1');
  } else if (terminada !== null) {
    anotar('escáner sin probar', 'No hay clase en curso: la recuperación se registra después.');
    await trasladarLaAgendada(datos.academiaId, alumnaP.id, terminada);
    await secretaria.reload();
    const asistencia = secretaria.getByRole('region', { name: 'Asistencia', exact: true });
    await asistencia.getByRole('button', { name: 'Registrar asistencia posterior' }).click();
    const registro = secretaria.getByRole('dialog', { name: 'Registrar asistencia posterior' });
    // Con faltas en el mes, el diálogo ofrece primero cuál; si no, pide la fecha directamente.
    const cualDia = registro.getByLabel('Día de la clase');
    if ((await cualDia.count()) > 0) await cualDia.selectOption({ label: 'Otro día de este mes' });
    await registro.getByLabel('Fecha de la clase').fill(terminada.fecha);
    await registro.getByLabel('Hora de llegada').fill(`${dos(terminada.hora)}:05`);
    await registro.getByLabel('Motivo').fill('No se leyó su QR en la puerta');
    await registro.getByRole('button', { name: 'Registrar asistencia' }).click();
    await expect(registro).toHaveCount(0);
    await expect(secretaria.getByRole('status').filter({ hasText: `a las ${dos(terminada.hora)}:05` })).toBeVisible();
    await secretaria.reload();
    await expect(habilitacion).toContainText('Usadas: 1 · Disponibles: 1');
  } else {
    anotar('marcado sin probar', 'El mes todavía no tiene ninguna clase en curso ni terminada en America/Lima.');
  }

  // 6. La familia de la otra alumna ve el aviso, con las mismas que dice la lista de recepción.
  const alumna = await nuevaPagina(browser, CELULAR);
  await ingresarYCambiarClave(alumna, datos.nombreCorto, alumnaF.dni, clave());
  await expect(
    alumna.getByRole('heading', { level: 1, name: `${alumnaF.nombres} ${alumnaF.apellidos}` }),
  ).toBeVisible();
  await expect(
    alumna.getByText(
      `Te faltan programar ${porProgramar} clases de ${mesEnCurso}. Pídelas en recepción antes del ${finDelMes.dia} de ${mesEnCurso}.`,
    ),
  ).toBeVisible();
  await revisarPantalla(alumna);
});
