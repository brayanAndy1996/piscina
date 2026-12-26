import { randomBytes, randomUUID } from 'node:crypto';
import { type Browser, expect, type Locator, type Page, test } from '@playwright/test';
import sharp from 'sharp';
import { ingresarYCambiarClave, pulsarIngresar, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { hoyEnLima } from '../utilidades/sembrar-panel';
import {
  fotoConUbicacion,
  fotoMuyAncha,
  leerEstadoDeLasFotos,
  sembrarMultimedia,
  TEXTO_EN_LOS_METADATOS,
} from '../utilidades/sembrar-multimedia';
import { esDomingoEnLima } from '../utilidades/horarios';

// Historias 014a (criterio 31) y 041b (lo que sube el entrenador queda pendiente; la secretaria lo ve y lo aprueba), en dos pruebas con sentido propio. Cada una siembra su propia academia por SQL (`utilidades/sembrar-multimedia.ts`) y las
// imágenes se generan en el código: no dependen de la semilla ni de la hora a la que corren. Las pantallas se miran también desde el celular (RNF-01), a 360 px.
//   1. Subida y quién ve: la secretaria registra la autorización de una alumna que no marcó la casilla; el entrenador ingresa, abre a su alumna y sube dos
//      fotos (una con GPS y otra más ancha que 4 000 píxeles, que el navegador achica antes de subir), que quedan pendientes y la alumna todavía no ve; la
//      secretaria las aprueba juntas; la alumna las ve en «Mis fotos» con el nombre de quien las subió; otra entrenadora las ve y no puede borrarlas.
//   2. Borrado y revocación: con la autorización y las fotos ya aprobadas por la API, el administrador ve las dos y borra una; la secretaria revoca la
//      autorización con su aviso y las fotos desaparecen para la alumna y para el entrenador.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

async function ingresar(page: Page, nombreCorto: string, dni: string, contrasena: string) {
  await page.goto(`/a/${nombreCorto}/ingresar`);
  await page.getByLabel('DNI').fill(dni);
  await page.getByLabel('Contraseña').fill(contrasena);
  await pulsarIngresar(page);
  await expect(page).toHaveURL(/\/panel$/);
}

/**
 * Una sesión de navegador propia para cada persona: entra una sola vez y su sesión sigue abierta hasta el final. El ingreso tiene un límite de 10 por
 * minuto y por IP, y el resto de las pruebas de la corrida también entran desde la misma dirección: entrar y salir cada vez gastaría los intentos de las demás.
 */
async function nuevaSesion(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
  });
  return contexto.newPage();
}

/** Todas las imágenes de la sección cargaron de verdad (la API las sirvió con la sesión): tienen ancho propio. */
async function imagenesCargadas(seccion: Locator, cantidad: number) {
  // Las miniaturas se cargan al acercarse a la pantalla (`loading="lazy"`): se baja hasta la sección, como lo haría la persona.
  await seccion.scrollIntoViewIfNeeded();
  const imagenes = seccion.locator('img');
  await expect(imagenes).toHaveCount(cantidad);
  await expect
    .poll(async () =>
      (await imagenes.evaluateAll((lista) => lista.map((img) => (img as HTMLImageElement).naturalWidth))).every(
        (ancho) => ancho > 0,
      ),
    )
    .toBe(true);
}

test('el entrenador sube fotos sin metadatos, la secretaria las aprueba, la alumna las ve y otra entrenadora no puede borrarlas', async ({
  browser,
}) => {
  // Si la corrida ya gastó los ingresos del minuto, `pulsarIngresar` espera a que se libere el límite.
  test.setTimeout(240_000);
  const datos = await sembrarMultimedia();
  const alumna = datos.alumnoConAlergia;
  const nombreDeLaAlumna = `${alumna.nombres} ${alumna.apellidos}`;
  const nombreDelEntrenador = `${datos.entrenador.nombres} ${datos.entrenador.apellidos}`;
  const secretaria = await nuevaSesion(browser);
  const entrenador = await nuevaSesion(browser);
  const alumnaWeb = await nuevaSesion(browser);
  const otraEntrenadora = await nuevaSesion(browser);
  const claves = { secretaria: clave(), entrenador: clave(), alumna: clave() };
  const fichaDeRecepcion = `/panel/alumnos/${alumna.id}`;
  const hoy = hoyEnLima().split('-').reverse().join('/');

  // 1. La secretaria entra, abre la ficha de la alumna: «Uso de imagen: no autorizado» (no marcó la casilla). Ve «Fotos», sin poder subir (041b).
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, claves.secretaria);
  await secretaria.goto(fichaDeRecepcion);
  const uso = secretaria.getByRole('region', { name: 'Uso de imagen' });
  await expect(uso).toContainText('Uso de imagen: no autorizado');
  await expect(uso).toContainText('Todavía no se registró nada.');
  const fotosDeLaSecretaria = secretaria.getByRole('region', { name: 'Fotos' });
  await expect(fotosDeLaSecretaria).toContainText('Todavía no hay fotos de este alumno.');
  await expect(fotosDeLaSecretaria.locator('input')).toHaveCount(0);

  // 2. Registra la autorización: confirma en el diálogo y la sección dice «autorizado», registrado en recepción hoy.
  await uso.getByRole('button', { name: 'Registrar autorización' }).click();
  const dialogoDeAutorizacion = secretaria.getByRole('dialog', { name: 'Registrar autorización' });
  await expect(dialogoDeAutorizacion).toContainText('firmó en recepción la autorización de uso de imagen');
  await dialogoDeAutorizacion.getByRole('button', { name: 'Registrar autorización' }).click();
  await expect(uso).toContainText('Uso de imagen: autorizado');
  await expect(uso).toContainText(`Registrado en recepción el ${hoy}, por su apoderado`);
  await verificarSinDesplazamientoHorizontal(secretaria);

  // 3. Ernesto entra, abre la ficha de su alumna: «Fotos» sin ninguna todavía y con lugar para subir.
  await ingresarYCambiarClave(entrenador, datos.nombreCorto, datos.entrenador.dni, claves.entrenador);
  await entrenador.getByRole('link', { name: /Mi horario/ }).click();
  // En domingo no hay clases de hoy (038a, DT-14): la misma clase está en «Semana».
  if (esDomingoEnLima()) await entrenador.getByRole('tab', { name: 'Semana' }).click();
  await entrenador.getByRole('button', { name: new RegExp(datos.horaDeHoy) }).click();
  await entrenador.getByRole('link', { name: nombreDeLaAlumna }).click();
  await expect(entrenador).toHaveURL(new RegExp(`/panel/mis-alumnos/${alumna.id}$`));
  const fotos = entrenador.getByRole('region', { name: 'Fotos' });
  await expect(fotos).toContainText('0 de 20 este mes');
  await expect(fotos).toContainText('Todavía no hay fotos de este alumno.');
  await expect(fotos).toContainText('Las fotos que subas quedan pendientes');

  // 4. Sube dos fotos de una vez: una con la ubicación en sus metadatos y otra de 4 400 píxeles de ancho, que el navegador achica antes de mandarla.
  const conGps = await fotoConUbicacion();
  const muyAncha = await fotoMuyAncha();
  await fotos.getByLabel('Subir fotos').setInputFiles([
    { name: 'clase-de-hoy.jpg', mimeType: 'image/jpeg', buffer: conGps },
    { name: 'panoramica.jpg', mimeType: 'image/jpeg', buffer: muyAncha },
  ]);
  await expect(fotos).toContainText('Se subieron 2 fotos. Quedan pendientes hasta que recepción las apruebe.');
  await expect(fotos).toContainText('2 de 20 este mes');
  await imagenesCargadas(fotos, 2);
  await expect(fotos.getByRole('button', { name: /^Borrar la foto del / })).toHaveCount(2);
  await expect(fotos.getByText('Pendiente', { exact: true })).toHaveCount(2);
  await verificarSinDesplazamientoHorizontal(entrenador);

  // 5. La foto completa se abre al tocar la miniatura, con quién la subió.
  await fotos
    .getByRole('button', { name: /^Ver la foto del / })
    .first()
    .click();
  const visor = entrenador.getByRole('dialog', { name: /^Foto del / });
  await expect(visor).toContainText(`Subida por ${nombreDelEntrenador}`);
  await imagenesCargadas(visor, 1);
  await visor.getByRole('button', { name: 'Cerrar' }).click();
  await expect(visor).toHaveCount(0);

  // 6. En la base: dos fotos pendientes de Ernesto, una autorización de recepción y ninguna entrada de borrado. Lo que la API sirve no lleva metadatos, ni
  // la ubicación ni el texto marcado, y la foto más ancha quedó en 1 600 píxeles de lado mayor.
  const despuesDeSubir = await leerEstadoDeLasFotos(datos.academiaId, alumna.id);
  expect(despuesDeSubir.fotos.map((foto) => foto.estado)).toEqual(['PENDIENTE', 'PENDIENTE']);
  expect(despuesDeSubir.consentimientos).toHaveLength(1);
  expect(despuesDeSubir.consentimientos[0]).toMatchObject({
    aceptado: true,
    otorgado_por: 'APODERADO',
    solicitud_id: null,
  });
  expect(despuesDeSubir.consentimientos[0]?.registrado_por).not.toBeNull();
  const idsDeLasFotos = despuesDeSubir.fotos.map((foto) => foto.id);
  const medidas: number[] = [];
  for (const id of idsDeLasFotos) {
    for (const tipo of ['archivo', 'miniatura'] as const) {
      const respuesta = await entrenador.request.get(`/api/multimedia/${id}/${tipo}`);
      expect(respuesta.status()).toBe(200);
      expect(respuesta.headers()['content-type']).toBe('image/jpeg');
      expect(respuesta.headers()['cache-control']).toContain('no-store');
      const bytes = await respuesta.body();
      const metadatos = await sharp(bytes).metadata();
      expect(metadatos.exif).toBeUndefined();
      expect(bytes.includes(Buffer.from(TEXTO_EN_LOS_METADATOS))).toBe(false);
      expect(Math.max(metadatos.width ?? 0, metadatos.height ?? 0)).toBeLessThanOrEqual(
        tipo === 'archivo' ? 1600 : 400,
      );
      if (tipo === 'archivo') medidas.push(Math.max(metadatos.width ?? 0, metadatos.height ?? 0));
    }
  }
  expect(medidas.sort((a, b) => a - b)).toEqual([1200, 1600]);

  // 7. La alumna entra y todavía no ve ninguna: ni en «Mis fotos» ni por su dirección, aunque tuviera el id.
  await ingresarYCambiarClave(alumnaWeb, datos.nombreCorto, alumna.dni, claves.alumna);
  const misFotos = alumnaWeb.getByRole('region', { name: 'Mis fotos' });
  await expect(misFotos).toContainText('Todavía no hay fotos.');
  await expect(misFotos.locator('img')).toHaveCount(0);
  const antes = await alumnaWeb.request.get(`/api/mi-panel/multimedia/${idsDeLasFotos[0]}/archivo`);
  expect(antes.status()).toBe(404);

  // La secretaria las ve juntas en «Aprobaciones» y las aprueba de una vez.
  await secretaria.goto('/panel/aprobaciones');
  const porAprobar = secretaria.getByRole('article', { name: `Fotos de ${nombreDeLaAlumna}` });
  await expect(porAprobar).toContainText(nombreDelEntrenador);
  await imagenesCargadas(porAprobar, 2);
  await porAprobar.getByRole('button', { name: 'Aprobar las 2' }).click();
  await expect(secretaria.getByText(`Aprobaste 2 fotos de ${nombreDeLaAlumna}. La familia ya las ve.`)).toBeVisible();
  await expect(secretaria.getByText('No hay nada por aprobar.')).toBeVisible();
  const despuesDeAprobar = await leerEstadoDeLasFotos(datos.academiaId, alumna.id);
  expect(despuesDeAprobar.fotos.map((foto) => foto.estado)).toEqual(['VISIBLE', 'VISIBLE']);

  // Ahora la alumna las ve en «Mis fotos» con el nombre de Ernesto, solo para leer. Si sube o borra con su sesión, la API no se lo permite.
  await alumnaWeb.reload();
  await expect(misFotos.getByText(`Subida por ${nombreDelEntrenador}`)).toHaveCount(2);
  await imagenesCargadas(misFotos, 2);
  await expect(misFotos).not.toContainText('Para que el entrenador pueda subir fotos');
  // Solo lectura: los únicos botones son los de ver cada foto y el de descargarlas (D-43, 22).
  await expect(misFotos.locator('input, textarea, select, button:not([aria-label^="Ver la foto"])')).toHaveText([
    'Descargar todas (2)',
  ]);
  await expect(alumnaWeb.getByRole('main').locator('input, textarea')).toHaveCount(0);
  await verificarSinDesplazamientoHorizontal(alumnaWeb);
  await misFotos
    .getByRole('button', { name: /^Ver la foto del / })
    .first()
    .click();
  await imagenesCargadas(alumnaWeb.getByRole('dialog', { name: /^Foto del / }), 1);
  await alumnaWeb.getByRole('dialog').getByRole('button', { name: 'Cerrar' }).click();
  const lecturaDeLaAlumna = await alumnaWeb.request.get(`/api/mi-panel/multimedia/${idsDeLasFotos[0]}/archivo`);
  expect(lecturaDeLaAlumna.status()).toBe(200);
  expect((await alumnaWeb.request.delete(`/api/multimedia/${idsDeLasFotos[0]}`)).status()).toBe(403);
  expect((await alumnaWeb.request.get(`/api/multimedia/${idsDeLasFotos[0]}/archivo`)).status()).toBe(403);

  // 8. Beatriz, otra entrenadora de la academia, ve las fotos aprobadas de Ernesto (041b, criterio 38) y no puede borrarlas.
  await ingresar(otraEntrenadora, datos.nombreCorto, datos.otroEntrenador.dni, datos.otroEntrenador.dni);
  await otraEntrenadora.goto(`/panel/mis-alumnos/${alumna.id}`);
  const fotosDeBeatriz = otraEntrenadora.getByRole('region', { name: 'Fotos' });
  await expect(fotosDeBeatriz.getByText(`Subida por ${nombreDelEntrenador}`)).toHaveCount(2);
  await imagenesCargadas(fotosDeBeatriz, 2);
  await expect(fotosDeBeatriz.getByRole('button', { name: /^Borrar/ })).toHaveCount(0);
  await expect(otraEntrenadora.locator('body')).not.toContainText(alumna.dni);
  const respuestaDeLista = await otraEntrenadora.request.get(`/api/multimedia/alumnos/${alumna.id}`);
  expect(respuestaDeLista.status()).toBe(200);
  expect(await respuestaDeLista.text()).not.toContain(alumna.dni);
  for (const id of idsDeLasFotos) {
    expect((await otraEntrenadora.request.delete(`/api/multimedia/${id}`)).status()).toBe(404);
    expect((await otraEntrenadora.request.get(`/api/multimedia/${id}/archivo`)).status()).toBe(200);
  }
});

test('el administrador borra una foto y la revocación de la secretaria borra el resto: la alumna y el entrenador dejan de verlas', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const datos = await sembrarMultimedia();
  const alumna = datos.alumnoConAlergia;
  const nombreDeLaAlumna = `${alumna.nombres} ${alumna.apellidos}`;
  const nombreDelEntrenador = `${datos.entrenador.nombres} ${datos.entrenador.apellidos}`;
  const secretaria = await nuevaSesion(browser);
  const entrenador = await nuevaSesion(browser);
  const alumnaWeb = await nuevaSesion(browser);
  const administrador = await nuevaSesion(browser);
  const claves = { secretaria: clave(), entrenador: clave(), alumna: clave(), administrador: clave() };
  const fichaDeRecepcion = `/panel/alumnos/${alumna.id}`;
  const hoy = hoyEnLima().split('-').reverse().join('/');

  // Preparación por la API, con las sesiones reales: la secretaria registra la autorización, el entrenador sube dos fotos y la secretaria las aprueba.
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, claves.secretaria);
  const autorizacion = await secretaria.request.post(`/api/alumnos/${alumna.id}/consentimiento-imagen`, {
    data: { aceptado: true },
  });
  expect(autorizacion.status()).toBe(201);
  await ingresarYCambiarClave(entrenador, datos.nombreCorto, datos.entrenador.dni, claves.entrenador);
  for (const foto of [await fotoConUbicacion(), await fotoMuyAncha()]) {
    const subida = await entrenador.request.post(`/api/multimedia/alumnos/${alumna.id}`, {
      headers: { 'Content-Type': 'image/jpeg', 'X-Clave-Idempotencia': randomUUID() },
      data: foto,
    });
    expect(subida.status()).toBe(201);
    const { multimedia } = (await subida.json()) as { multimedia: { id: string } };
    const aprobacion = await secretaria.request.post(`/api/aprobaciones/fotos/${multimedia.id}/aprobacion`, {
      data: {},
    });
    expect(aprobacion.status()).toBe(200);
  }

  // 1. El administrador ve las dos fotos con el nombre de quien las subió, borra una con su confirmación y queda una.
  await ingresarYCambiarClave(administrador, datos.nombreCorto, datos.administrador.dni, claves.administrador);
  await administrador.goto(fichaDeRecepcion);
  const fotosDelAdministrador = administrador.getByRole('region', { name: 'Fotos' });
  await expect(fotosDelAdministrador.getByText(`Subida por ${nombreDelEntrenador}`)).toHaveCount(2);
  await imagenesCargadas(fotosDelAdministrador, 2);
  await verificarSinDesplazamientoHorizontal(administrador);
  await fotosDelAdministrador
    .getByRole('button', { name: /^Borrar la foto del / })
    .first()
    .click();
  const dialogoDeBorrado = administrador.getByRole('dialog', { name: 'Borrar la foto' });
  await expect(dialogoDeBorrado).toContainText('No se puede deshacer.');
  await dialogoDeBorrado.getByRole('button', { name: 'Borrar la foto' }).click();
  await expect(fotosDelAdministrador).toContainText('Se borró la foto.');
  await expect(fotosDelAdministrador.getByText(`Subida por ${nombreDelEntrenador}`)).toHaveCount(1);
  await expect(fotosDelAdministrador).toContainText('1 de 20 este mes');

  const despuesDeBorrar = await leerEstadoDeLasFotos(datos.academiaId, alumna.id);
  expect(despuesDeBorrar.fotos.map((foto) => foto.estado).sort()).toEqual(['ELIMINADA', 'VISIBLE']);
  const borrada = despuesDeBorrar.fotos.find((foto) => foto.estado === 'ELIMINADA');
  expect(borrada?.eliminada_por).not.toBeNull();
  expect(despuesDeBorrar.auditoria).toEqual(['CONSENTIMIENTO_IMAGEN_REGISTRADO', 'MULTIMEDIA_ELIMINADA']);
  const idDeLaQueQueda = despuesDeBorrar.fotos.find((foto) => foto.estado === 'VISIBLE')?.id as string;

  // La alumna entra y ve la foto que quedó, solo una: la que borró el administrador ya no está.
  await ingresarYCambiarClave(alumnaWeb, datos.nombreCorto, alumna.dni, claves.alumna);
  const misFotosAntes = alumnaWeb.getByRole('region', { name: 'Mis fotos' });
  await expect(misFotosAntes.getByText(`Subida por ${nombreDelEntrenador}`)).toHaveCount(1);
  await imagenesCargadas(misFotosAntes, 1);

  // 2. La secretaria revoca la autorización: la web avisa que se borrarán las fotos y que no se puede deshacer; al confirmar, dice «no autorizado».
  await secretaria.goto(fichaDeRecepcion);
  const usoDespues = secretaria.getByRole('region', { name: 'Uso de imagen' });
  await expect(usoDespues).toContainText('Uso de imagen: autorizado');
  // La secretaria también las ve, así que el aviso dice cuántas se borran (041b).
  await expect(
    secretaria.getByRole('region', { name: 'Fotos' }).getByText(`Subida por ${nombreDelEntrenador}`),
  ).toHaveCount(1);
  await usoDespues.getByRole('button', { name: 'Registrar revocación' }).click();
  const dialogoDeRevocacion = secretaria.getByRole('dialog', { name: 'Registrar revocación' });
  await expect(dialogoDeRevocacion).toContainText(`Se borrará la foto de ${nombreDeLaAlumna}. No se puede deshacer.`);
  await dialogoDeRevocacion.getByRole('button', { name: 'Registrar revocación' }).click();
  await expect(usoDespues).toContainText('Uso de imagen: no autorizado');
  await expect(usoDespues).toContainText(/Se registró la revocación del uso de imagen/);
  await expect(usoDespues).toContainText(`Revocado: Registrado en recepción el ${hoy}`);

  // 3. La alumna ya no ve ninguna foto y la web le dice cómo volver a autorizar. La foto que quedaba ya no se sirve.
  await alumnaWeb.goto('/panel');
  const misFotosDespues = alumnaWeb.getByRole('region', { name: 'Mis fotos' });
  await expect(misFotosDespues).toContainText('Todavía no hay fotos.');
  await expect(misFotosDespues).toContainText(
    'Para que el entrenador pueda subir fotos, autoriza el uso de imagen en recepción.',
  );
  await expect(misFotosDespues.locator('img')).toHaveCount(0);
  expect((await alumnaWeb.request.get(`/api/mi-panel/multimedia/${idDeLaQueQueda}/archivo`)).status()).toBe(404);
  await verificarSinDesplazamientoHorizontal(alumnaWeb);

  // 4. Ernesto ya no ve su foto ni puede subir otra: la web le dice que pida a recepción la autorización y no ofrece subir.
  await entrenador.goto(`/panel/mis-alumnos/${alumna.id}`);
  const fotosDeErnesto = entrenador.getByRole('region', { name: 'Fotos' });
  await expect(fotosDeErnesto).toContainText(
    `${alumna.nombres} no tiene autorización de uso de imagen. Pide a recepción que la registre.`,
  );
  await expect(fotosDeErnesto).toContainText('Todavía no hay fotos de este alumno.');
  await expect(fotosDeErnesto.getByLabel('Subir fotos')).toHaveCount(0);
  await expect(fotosDeErnesto.locator('img')).toHaveCount(0);
  expect((await entrenador.request.get(`/api/multimedia/${idDeLaQueQueda}/archivo`)).status()).toBe(404);

  // 5. En la base: las dos fotos eliminadas (una por el administrador y la otra por la revocación), con sus archivos ya borrados del almacén o por
  // borrar, las dos autorizaciones de recepción y una entrada de auditoría por cada hecho.
  const final = await leerEstadoDeLasFotos(datos.academiaId, alumna.id);
  expect(final.fotos.map((foto) => foto.estado)).toEqual(['ELIMINADA', 'ELIMINADA']);
  expect(final.fotos.every((foto) => foto.eliminada_por !== null)).toBe(true);
  expect(final.consentimientos.map((consentimiento) => consentimiento.aceptado)).toEqual([true, false]);
  expect(final.consentimientos.every((consentimiento) => consentimiento.solicitud_id === null)).toBe(true);
  expect(final.auditoria).toEqual([
    'CONSENTIMIENTO_IMAGEN_REGISTRADO',
    'MULTIMEDIA_ELIMINADA',
    'CONSENTIMIENTO_IMAGEN_REGISTRADO',
  ]);
});
