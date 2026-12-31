import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { sembrarMultimedia } from '../utilidades/sembrar-multimedia';
import { fallasDeAxe } from '../utilidades/sesiones-y-axe';

// Spec 047b, criterio 43 (E2E no protegida): la secretaria descarga los carnets de una academia sembrada (tres alumnos con el mes pagado, dos
// entrenadores, sin logo) y el administrador encuentra «Descargó los carnets» en la auditoría. Cada corrida siembra su propia academia.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

test('la secretaria descarga los carnets y el administrador lo ve en la auditoría', async ({ browser }) => {
  // Entran dos veces y el ingreso tiene límite por minuto: `ingresarYCambiarClave` espera a que se libere.
  test.setTimeout(240_000);
  const datos = await sembrarMultimedia();
  // Sin animaciones: `axe` mide el contraste del diálogo ya quieto y no a media aparición.
  const contextoSecretaria = await browser.newContext({
    locale: 'es-PE',
    timezoneId: 'America/Lima',
    reducedMotion: 'reduce',
  });
  const contextoAdmin = await browser.newContext({ locale: 'es-PE', timezoneId: 'America/Lima' });

  try {
    const secretaria = await contextoSecretaria.newPage();
    secretaria.setDefaultTimeout(90_000);
    await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
    await secretaria.goto('/panel/alumnos');
    await secretaria.getByRole('button', { name: 'Descargar carnets' }).click();
    const dialogo = secretaria.getByRole('dialog', { name: 'Descargar carnets' });
    await expect(dialogo).toContainText('3 alumnos activos de');
    await expect(dialogo).toContainText('2 entrenadores');
    await expect(dialogo).toContainText('salen sin dorso porque la academia no tiene logo');
    await expect(dialogo).toContainText('Este archivo tiene DNI y fotos, también de menores de edad.');
    expect(await fallasDeAxe(secretaria)).toEqual([]);

    // El diálogo también cabe en un celular.
    await secretaria.setViewportSize({ width: 360, height: 780 });
    await verificarSinDesplazamientoHorizontal(secretaria);
    await secretaria.setViewportSize({ width: 1280, height: 800 });

    const descarga = secretaria.waitForEvent('download');
    await dialogo.getByRole('button', { name: 'Descargar', exact: true }).click();
    const archivo = await descarga;
    expect(archivo.suggestedFilename()).toBe('carnets.pdf');
    expect((await readFile(await archivo.path())).subarray(0, 4).toString()).toBe('%PDF');

    const admin = await contextoAdmin.newPage();
    admin.setDefaultTimeout(90_000);
    await ingresarYCambiarClave(admin, datos.nombreCorto, datos.administrador.dni, clave());
    await admin.getByRole('link', { name: 'Auditoría', exact: true }).click();
    const fila = admin.getByRole('list', { name: 'Operaciones' }).getByRole('button', { name: /Descargó los carnets/ });
    await expect(fila).toContainText(`${datos.secretaria.nombres} ${datos.secretaria.apellidos}, Secretaria`);
  } finally {
    await contextoSecretaria.close();
    await contextoAdmin.close();
  }
});
