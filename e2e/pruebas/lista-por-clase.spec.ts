// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 23, 31 y 41; D-43 punto 9): las clases se siembran sin aforo, el horario se elige por día y hora y el cupo es por hora. No cambia lo que comprueba.
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { registrarLaAsistenciaDeHoy, sembrarListaPorClase } from '../utilidades/sembrar-025b';
import { omitirSiEsDomingo } from '../utilidades/horarios';
import { entrar, fallasDeAxe } from '../utilidades/sesiones-y-axe';

// Historia 025b, criterio 39 (E2E; P16, P-1 a P-3): la vista por clase de la lista de alumnos y la asistencia de hoy del entrenador, de punta a punta con un
// navegador real. Siembra su propia academia (`sembrar-025b.ts`: la de la multimedia, con la clase de hoy de 18:00 a 19:00 de Ernesto, que tiene a Valentina y a
// Diego con su mensualidad pagada) y una inscripción nueva con el Yape en verificación en esa clase, hecha por la API pública como lo haría la persona.
//   1. El administrador abre Clases y sigue «Ver alumnos (3)» de la clase: ve a Valentina y a Diego, y a la inscripción nueva con «Inscripción nueva» y «Pago
//      pendiente», sin enlace a una ficha ni menú «Acciones», pero con «Ver en Solicitudes». Cambia a «Mes siguiente» (nadie tiene cupo ese mes) y vuelve.
//   2. La secretaria llega a la misma vista con el filtro «Clase» de la lista.
//   3. El entrenador de la clase abre «Mi horario» y ve a sus dos alumnos «Sin registro» (el cliente no sale); la secretaria registra la asistencia de Valentina
//      y, con «Actualizar», el entrenador ve «Puntual · 18:04». La asistencia se escribe por SQL, como la de la E2E de la 020: la API de las E2E no fija el reloj y
//      solo se puede marcar con la clase en curso; la lectura, la pantalla y el «Actualizar» sí son los reales.
//   axe pasa en 360 y 1280 px, sin desplazamiento horizontal.
// Los datos son inventados y la academia es propia de la corrida: no depende de la semilla ni de la hora a la que corre.

const ANCHOS = [360, 1280] as const;

async function revisarAccesibilidad(page: Page, preparar: () => Promise<void>) {
  for (const ancho of ANCHOS) {
    await page.setViewportSize({ width: ancho, height: 800 });
    await preparar();
    await page.evaluate(() => document.fonts.ready);
    expect(await fallasDeAxe(page), `axe a ${ancho} px`).toEqual([]);
    await verificarSinDesplazamientoHorizontal(page);
  }
}

test('el administrador y la secretaria ven a quienes tienen cupo en una clase, con el pago pendiente, y el entrenador ve quién llegó hoy', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(240_000);
  const datos = await sembrarListaPorClase();
  const valentina = `${datos.alumnoConAlergia.apellidos}, ${datos.alumnoConAlergia.nombres}`;
  const diego = `${datos.alumnoSinAviso.apellidos}, ${datos.alumnoSinAviso.nombres}`;
  const cliente = `${datos.cliente.apellidos}, ${datos.cliente.nombres}`;
  const tituloDeLaClase = (mes: string) =>
    `Alumnos de la clase Básico del ${datos.nombreDelDia} de 18:00 a 19:00 · ${mes}`;
  const filaDe = (page: Page, nombre: string) =>
    page.getByRole('list', { name: 'Alumnos encontrados' }).getByRole('listitem').filter({ hasText: nombre });

  const contextos = new Map<string, BrowserContext>();
  const nuevoContexto = () =>
    browser.newContext({
      baseURL: baseURL as string,
      locale: 'es-PE',
      timezoneId: 'America/Lima',
      reducedMotion: 'reduce',
    });
  try {
    // 1. El administrador sigue «Ver alumnos (N)» desde Clases.
    const contextoAdmin = await entrar(contextos, nuevoContexto, datos.nombreCorto, datos.administrador.dni);
    const admin = await contextoAdmin.newPage();
    await admin.setViewportSize({ width: 1280, height: 800 });
    await admin.goto('/panel/clases');
    await expect(admin.getByRole('heading', { level: 1, name: 'Clases y horarios' })).toBeVisible();
    const enlaceDeLaClase = admin.getByRole('link', {
      name: `Ver alumnos de la clase Básico del ${datos.nombreDelDia} de 18:00 a 19:00 (3)`,
    });
    await expect(enlaceDeLaClase).toBeVisible();
    // Lo que se ve es «Ver alumnos (3)»; el resto del nombre accesible va en un texto solo para lectores de pantalla.
    await expect(enlaceDeLaClase.locator('span.sr-only')).toHaveCount(1);
    // El botón de editar sigue siendo un botón aparte, con «Inscritos X».
    await expect(
      admin.getByRole('button', {
        name: new RegExp(`^Editar la clase Básico del ${datos.nombreDelDia} de 18:00 a 19:00`),
      }),
    ).toContainText('Inscritos 3');
    await revisarAccesibilidad(admin, async () => {
      await admin.goto('/panel/clases');
      // En el celular la grilla muestra un día a la vez y abre en el de hoy (en el lunes si hoy es domingo): se elige el de la clase.
      if ((admin.viewportSize()?.width ?? 0) < 768) {
        await admin
          .getByRole('group', { name: 'Día de la semana' })
          .getByRole('button', { name: datos.nombreDelDiaCapitalizado, exact: true })
          .click();
      }
      await expect(enlaceDeLaClase).toBeVisible();
    });

    await admin.setViewportSize({ width: 1280, height: 800 });
    await admin.goto('/panel/clases');
    await admin
      .getByRole('link', { name: `Ver alumnos de la clase Básico del ${datos.nombreDelDia} de 18:00 a 19:00 (3)` })
      .click();
    await expect(admin).toHaveURL(new RegExp(`/panel/alumnos\\?clase=${datos.claseId}$`));
    await expect(admin.getByRole('heading', { level: 2, name: tituloDeLaClase(datos.mesEnCurso) })).toBeVisible();
    await expect(admin.getByRole('button', { name: 'Mes en curso' })).toHaveAttribute('aria-pressed', 'true');
    await expect(admin.getByText('3 alumnos', { exact: true })).toBeVisible();
    await expect(filaDe(admin, valentina)).toHaveCount(1);
    await expect(filaDe(admin, diego)).toHaveCount(1);
    await expect(filaDe(admin, valentina)).not.toContainText('Pago pendiente');
    await expect(filaDe(admin, diego)).not.toContainText('Pago pendiente');
    // La inscripción nueva: «Inscripción nueva» y «Pago pendiente»; sin enlace a una ficha ni menú «Acciones»; con «Ver en Solicitudes».
    const filaDelCliente = filaDe(admin, cliente);
    await expect(filaDelCliente).toHaveCount(1);
    await expect(filaDelCliente).toContainText('Inscripción nueva');
    await expect(filaDelCliente).toContainText('Pago pendiente');
    await expect(filaDelCliente.getByRole('button', { name: /Acciones/ })).toHaveCount(0);
    await expect(filaDelCliente.getByRole('link')).toHaveCount(1);
    await expect(filaDelCliente.getByRole('link', { name: 'Ver en Solicitudes' })).toHaveAttribute(
      'href',
      '/panel/solicitudes',
    );
    // Los alumnos pagados siguen teniendo su ficha y su menú, y ninguna fila muestra un DNI.
    await expect(filaDe(admin, valentina).getByRole('button', { name: /^Acciones de / })).toBeVisible();
    for (const dni of [datos.alumnoConAlergia.dni, datos.alumnoSinAviso.dni, datos.cliente.dni]) {
      await expect(admin.locator('main')).not.toContainText(dni);
    }
    await revisarAccesibilidad(admin, async () => {
      await admin.goto(`/panel/alumnos?clase=${datos.claseId}`);
      await expect(admin.getByRole('list', { name: 'Alumnos encontrados' })).toBeVisible();
    });

    // «Mes siguiente»: nadie tiene cupo en la clase ese mes; «Mes en curso» devuelve a los tres.
    await admin.setViewportSize({ width: 1280, height: 800 });
    await admin.goto(`/panel/alumnos?clase=${datos.claseId}`);
    await expect(admin.getByRole('list', { name: 'Alumnos encontrados' })).toBeVisible();
    await admin.getByRole('button', { name: 'Mes siguiente' }).click();
    await expect(admin).toHaveURL(new RegExp(`\\?clase=${datos.claseId}&mes=siguiente$`));
    await expect(admin.getByRole('heading', { level: 2, name: tituloDeLaClase(datos.mesSiguiente) })).toBeVisible();
    await expect(admin.getByRole('button', { name: 'Mes siguiente' })).toHaveAttribute('aria-pressed', 'true');
    await expect(admin.getByText('Esta clase no tiene alumnos en este mes.')).toBeVisible();
    await admin.getByRole('button', { name: 'Mes en curso' }).click();
    await expect(admin).toHaveURL(new RegExp(`\\?clase=${datos.claseId}$`));
    await expect(admin.getByText('3 alumnos', { exact: true })).toBeVisible();

    // 2. La secretaria llega a la misma vista con el filtro «Clase» de la lista.
    const contextoSecretaria = await entrar(contextos, nuevoContexto, datos.nombreCorto, datos.secretaria.dni);
    const secretaria = await contextoSecretaria.newPage();
    await secretaria.setViewportSize({ width: 1280, height: 800 });
    await secretaria.goto('/panel/alumnos');
    await expect(secretaria.getByRole('list', { name: 'Alumnos encontrados' })).toBeVisible();
    await secretaria
      .getByLabel('Clase', { exact: true })
      .selectOption({ label: `${datos.nombreDelDiaCapitalizado} 18:00 a 19:00 · Básico` });
    await expect(secretaria).toHaveURL(new RegExp(`/panel/alumnos\\?clase=${datos.claseId}$`));
    await expect(secretaria.getByRole('heading', { level: 2, name: tituloDeLaClase(datos.mesEnCurso) })).toBeVisible();
    await expect(secretaria.getByText('3 alumnos', { exact: true })).toBeVisible();
    await expect(filaDe(secretaria, cliente)).toContainText('Pago pendiente');
    await expect(filaDe(secretaria, valentina)).toHaveCount(1);
    // «Todas» vuelve a la lista general, sin la inscripción nueva (todavía es un cliente: no es alumna).
    await secretaria.getByLabel('Clase', { exact: true }).selectOption({ label: 'Todas' });
    await expect(secretaria).toHaveURL(/\/panel\/alumnos$/);
    await expect(filaDe(secretaria, cliente)).toHaveCount(0);

    // Lo que sigue es la asistencia de hoy: en domingo no hay clases (038a, DT-14); lo anterior ya se comprobó.
    omitirSiEsDomingo();

    // 3. El entrenador ve a sus dos alumnos «Sin registro» y, cuando la secretaria registra la asistencia, «Puntual · 18:04» con «Actualizar».
    const contextoEntrenador = await entrar(contextos, nuevoContexto, datos.nombreCorto, datos.entrenador.dni);
    const entrenador = await contextoEntrenador.newPage();
    await entrenador.setViewportSize({ width: 1280, height: 800 });
    await entrenador.goto('/panel/mi-horario');
    await expect(entrenador.getByRole('heading', { level: 1, name: 'Mi horario' })).toBeVisible();
    const zona = entrenador.getByRole('region', { name: 'Asistencia de hoy' });
    await expect(zona.getByRole('button', { name: 'Actualizar' })).toBeVisible();
    await entrenador.getByRole('button', { name: new RegExp(datos.horaDeHoy) }).click();
    const lista = entrenador.getByRole('list', { name: 'Alumnos de la clase' });
    await expect(lista.getByRole('listitem')).toHaveCount(2);
    const deValentina = lista.getByRole('listitem').filter({ hasText: datos.alumnoConAlergia.nombres });
    const deDiego = lista.getByRole('listitem').filter({ hasText: datos.alumnoSinAviso.nombres });
    await expect(deValentina).toContainText('Sin registro');
    await expect(deDiego).toContainText('Sin registro');
    await expect(entrenador.locator('main')).not.toContainText(datos.cliente.nombres);

    await registrarLaAsistenciaDeHoy(datos);
    await zona.getByRole('button', { name: 'Actualizar' }).click();
    await expect(deValentina).toContainText(`Puntual · ${datos.horaDeLlegada}`);
    await expect(deValentina).toContainText('Aviso médico');
    await expect(deDiego).toContainText('Sin registro');
    // La pestaña «Semana» muestra lo mismo en la clase de hoy.
    await entrenador.getByRole('tab', { name: 'Semana' }).click();
    await expect(entrenador.getByRole('region', { name: 'Asistencia de hoy' })).toBeVisible();

    await revisarAccesibilidad(entrenador, async () => {
      await entrenador.goto('/panel/mi-horario');
      await expect(entrenador.getByRole('region', { name: 'Asistencia de hoy' })).toBeVisible();
      await entrenador.getByRole('button', { name: new RegExp(datos.horaDeHoy) }).click();
      await expect(entrenador.getByRole('list', { name: 'Alumnos de la clase' })).toBeVisible();
      await expect(
        entrenador
          .getByRole('list', { name: 'Alumnos de la clase' })
          .getByRole('listitem')
          .filter({ hasText: datos.alumnoConAlergia.nombres }),
      ).toContainText(`Puntual · ${datos.horaDeLlegada}`);
    });
  } finally {
    for (const contexto of contextos.values()) await contexto.close().catch(() => undefined);
  }
});
