import { randomBytes } from 'node:crypto';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { darCuentaAlAlumno } from '../utilidades/sembrar-evaluaciones';
import { fotoConUbicacion, leerEstadoDeLasFotos, sembrarMultimedia } from '../utilidades/sembrar-multimedia';

// Historia 041b, criterio 49: E1 (Ernesto) sube una foto de X2 (Camilo, que no tiene clase con él); la familia no la ve; la secretaria la aprueba; la
// familia la ve; otra se rechaza y E1 lee el motivo. Cada corrida siembra su propia academia por SQL. El entrenador y la familia se miran desde el
// celular (360 px) y recepción en PC (RNF-01). Con `CAPTURAS_041B` (una carpeta) guarda capturas de cada paso.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

async function capturar(page: Page, nombre: string) {
  const carpeta = process.env['CAPTURAS_041B'];
  if (carpeta) await page.screenshot({ path: `${carpeta}/${nombre}.png`, fullPage: true });
}

/** Las imágenes de la zona cargaron de verdad: la API las sirvió con la sesión. */
async function imagenesCargadas(zona: Locator, cantidad: number) {
  await zona.scrollIntoViewIfNeeded();
  const imagenes = zona.locator('img');
  await expect(imagenes).toHaveCount(cantidad);
  await expect
    .poll(async () =>
      (await imagenes.evaluateAll((lista) => lista.map((img) => (img as HTMLImageElement).naturalWidth))).every(
        (ancho) => ancho > 0,
      ),
    )
    .toBe(true);
}

test('la foto de un entrenador espera a recepción: aprobada la ve la familia; rechazada, el entrenador lee el motivo', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const datos = await sembrarMultimedia();
  const x2 = datos.alumnoAjeno;
  await darCuentaAlAlumno(datos.academiaId, x2);
  const nombreDeX2 = `${x2.nombres} ${x2.apellidos}`;
  const nombreDelEntrenador = `${datos.entrenador.nombres} ${datos.entrenador.apellidos}`;
  const motivo = `Se ve a otro niño ${randomBytes(3).toString('hex')}`;
  const foto = { mimeType: 'image/jpeg', buffer: await fotoConUbicacion() };

  const celular = { viewport: { width: 360, height: 780 } };
  const contextoEntrenador = await browser.newContext(celular);
  const contextoFamilia = await browser.newContext(celular);
  const contextoSecretaria = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const entrenador = await contextoEntrenador.newPage();
  const familia = await contextoFamilia.newPage();
  const secretaria = await contextoSecretaria.newPage();

  try {
    // 1. La secretaria registra la autorización de uso de imagen de X2.
    await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
    await secretaria.goto(`/panel/alumnos/${x2.id}`);
    const uso = secretaria.getByRole('region', { name: 'Uso de imagen' });
    await uso.getByRole('button', { name: 'Registrar autorización' }).click();
    await secretaria
      .getByRole('dialog', { name: 'Registrar autorización' })
      .getByRole('button', { name: 'Registrar autorización' })
      .click();
    await expect(uso).toContainText('Uso de imagen: autorizado');

    // 2. E1 busca a X2 y sube una foto: queda pendiente.
    await ingresarYCambiarClave(entrenador, datos.nombreCorto, datos.entrenador.dni, clave());
    await entrenador.getByRole('link', { name: 'Alumnos', exact: true }).click();
    await entrenador.getByLabel('Buscar por nombre').fill(x2.nombres);
    await entrenador.getByRole('button', { name: 'Buscar' }).click();
    await entrenador
      .getByRole('list', { name: 'Alumnos encontrados' })
      .getByRole('link', { name: new RegExp(nombreDeX2) })
      .click();
    const fotos = entrenador.getByRole('region', { name: 'Fotos' });
    await expect(fotos).toContainText('Las fotos que subas quedan pendientes');
    await fotos.getByLabel('Subir fotos').setInputFiles({ name: 'primera.jpg', ...foto });
    await expect(fotos).toContainText('Se subió 1 foto. Queda pendiente hasta que recepción la apruebe.');
    await expect(fotos.getByText('Pendiente', { exact: true })).toHaveCount(1);
    await imagenesCargadas(fotos, 1);
    await verificarSinDesplazamientoHorizontal(entrenador);
    await capturar(entrenador, '01-entrenador-pendiente-360');

    // 3. La familia no la ve.
    await ingresarYCambiarClave(familia, datos.nombreCorto, x2.dni, clave());
    const misFotos = familia.getByRole('region', { name: 'Mis fotos' });
    await expect(misFotos).toContainText('Todavía no hay fotos.');
    await expect(misFotos.locator('img')).toHaveCount(0);
    const [primera] = (await leerEstadoDeLasFotos(datos.academiaId, x2.id)).fotos;
    expect(primera?.estado).toBe('PENDIENTE');
    for (const tipo of ['archivo', 'miniatura']) {
      expect((await familia.request.get(`/api/mi-panel/multimedia/${primera?.id}/${tipo}`)).status()).toBe(404);
    }

    // 4. La secretaria la ve en «Aprobaciones», la abre grande y la aprueba.
    await secretaria.getByRole('link', { name: /Aprobaciones/ }).click();
    const tarjeta = secretaria.getByRole('article', { name: `Foto de ${nombreDeX2}` });
    await expect(tarjeta).toContainText(nombreDelEntrenador);
    await imagenesCargadas(tarjeta, 1);
    await capturar(secretaria, '02-secretaria-bandeja-1280');
    await tarjeta.getByRole('button', { name: `Ver grande la foto de ${nombreDeX2}` }).click();
    const visor = secretaria.getByRole('dialog', { name: `Foto de ${nombreDeX2}` });
    await imagenesCargadas(visor, 1);
    await capturar(secretaria, '03-secretaria-foto-grande-1280');
    await visor.getByRole('button', { name: 'Cerrar' }).click();
    await tarjeta.getByRole('button', { name: `Aprobar la foto de ${nombreDeX2}` }).click();
    await expect(secretaria.getByText(`Aprobaste la foto de ${nombreDeX2}. La familia ya la ve.`)).toBeVisible();

    // 5. La familia la ve.
    await familia.reload();
    await expect(misFotos.getByText(`Subida por ${nombreDelEntrenador}`)).toHaveCount(1);
    await imagenesCargadas(misFotos, 1);
    await capturar(familia, '04-familia-mis-fotos-360');

    // 6. E1 sube otra; la secretaria la rechaza con un motivo.
    await entrenador.reload();
    await fotos.getByLabel('Subir fotos').setInputFiles({ name: 'segunda.jpg', ...foto });
    await expect(fotos).toContainText('2 de 20 este mes');
    await secretaria.getByRole('button', { name: 'Actualizar' }).click();
    await secretaria.getByRole('button', { name: `Rechazar la foto de ${nombreDeX2}` }).click();
    const rechazo = secretaria.getByRole('dialog', { name: `Rechazar la foto de ${nombreDeX2}` });
    await rechazo.getByLabel('Motivo del rechazo').fill(motivo);
    await capturar(secretaria, '05-secretaria-rechazo-1280');
    await rechazo.getByRole('button', { name: 'Rechazar la foto' }).click();
    await expect(secretaria.getByText('No hay nada por aprobar.')).toBeVisible();

    // 7. E1 lee el motivo, sin imagen, en la ficha y en «Mis propuestas».
    await entrenador.reload();
    await expect(fotos).toContainText(`Rechazada: ${motivo}`);
    await imagenesCargadas(fotos, 1);
    await verificarSinDesplazamientoHorizontal(entrenador);
    await capturar(entrenador, '06-entrenador-rechazada-360');
    await entrenador.getByRole('link', { name: 'Alumnos', exact: true }).click();
    const propuestas = entrenador.getByRole('list', { name: 'Mis propuestas' });
    await expect(propuestas).toContainText('Foto');
    await expect(propuestas).toContainText(`Rechazada: ${motivo}`);
    await capturar(entrenador, '07-entrenador-mis-propuestas-360');

    // 8. La familia sigue viendo solo la aprobada, sin rastro del motivo.
    await familia.reload();
    await expect(misFotos.getByText(`Subida por ${nombreDelEntrenador}`)).toHaveCount(1);
    await expect(familia.locator('body')).not.toContainText(motivo);
    await verificarSinDesplazamientoHorizontal(familia);
  } finally {
    await contextoEntrenador.close();
    await contextoFamilia.close();
    await contextoSecretaria.close();
  }
});
