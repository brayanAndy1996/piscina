// spec: 018-clases-recuperables (pruebas protegidas)
// Actualizada por la 045b (spec 045-clases-extra, criterios 25, 27 y 33 y «Pruebas protegidas existentes que cambian»; D-43 punto 15, aprobada por Bryan el 26/12/2026): la secretaria también pasa y anula; «Habilitar» y su diálogo pasan a llamarse «Pasar clases de <mes>», con todas las no usadas y el último día del mes ya puestos; la fecha límite es como mucho el último día del mes en curso.
// Actualizada por la 043a (spec 043-pagos-pendientes, criterio 21; D-43 punto 20): la siembra le suma a B un mes futuro pagado, para que su panel no esté bloqueado desde el día 16; la comprobación de sus matrículas
// sigue siendo exacta: la `FINALIZADA` del mes anterior y la `VIGENTE` sembrada dentro de dos meses, y ninguna más.
import { randomBytes } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import {
  leerEstadoDeLasClasesRecuperables,
  sembrarClasesRecuperables,
} from '../utilidades/sembrar-clases-recuperables';

// Historia 018a, criterio 16: las clases recuperables de punta a punta. Siembra su propia academia por SQL (`utilidades/sembrar-clases-recuperables.ts`) y no depende de la
// semilla ni de la hora a la que corre: las E2E no fijan el reloj (la API usa el del sistema), así que todo se calcula con el día de hoy de Lima, como las E2E de la 017. El mes
// anterior de los dos alumnos está `FINALIZADO` y la fecha límite de lo que se habilita es el último día del mes siguiente (el máximo permitido), que vale cualquier día.
//   1. El administrador abre la ficha del alumno A (sin habilitaciones: usó 1 de 4 clases del mes anterior y no usó 3), pulsa «Pasar clases de <mes>», que trae puestas las 3 y el
//      último día del mes en curso, pide 2 con su motivo, y las ve como «Vigente» (con «Usadas: 0 · Disponibles: 2», «Vence el …» y su motivo). Ya no se ofrece pasar (un pase vigente
//      por matrícula). Las anula con un motivo: la ficha las muestra «Anulada», con «Anular» fuera, y «Pasar clases de <mes>» vuelve (DR-4).
//   2. La secretaria abre la ficha del alumno B (con un pase vigente sembrado de 2 clases hasta el último día del mes): ve la sección, el pase y «Anular», sin «Pasar clases de
//      <mes>»; en la ficha del alumno A (con el pase anulado) sí ve «Pasar clases de <mes>».
//   3. La secretaria escanea el QR de B en `/panel/asistencia`: B no tiene mensualidad del mes en curso y se rechaza, y el rechazo dice «Recuperables: 2, vencen el D/M» (día y
//      mes sin ceros a la izquierda).
//   4. B entra y ve en su panel la sección «Clases recuperables» con su habilitación vigente (2 clases del mes anterior, «Usadas: 0 · Te quedan: 2», «Vence el …» y el motivo),
//      sin ningún botón y sin quién la autorizó.
// En la base: la habilitación de B sigue igual; la de A quedó anulada con su motivo; la auditoría tiene solo `CLASES_RECUPERABLES_HABILITADAS` y `CLASES_RECUPERABLES_ANULADAS`
// (lo sembrado no audita); las matrículas sembradas no cambian (ni sus clases ni su estado) ni aparece ninguna otra; y no hay asistencias, faltas ni pagos.
// Lo que la web debe llamar así (la spec dice «Clases recuperables», «Pasar clases de <mes>», «Anular», «Recuperables: 2, vencen el 15/11» y «Vigente»; lo demás lo fija esta prueba): la
// región `Clases recuperables` (en la ficha y en el panel) con la lista de habilitaciones (`li` con `data-testid="clase-recuperable"` en la ficha y `"mi-clase-recuperable"` en
// el panel, y `data-estado` con `VIGENTE`, `AGOTADA`, `VENCIDA` o `ANULADA`), el texto `N clases de <mes> de <año>`, `Usadas: U · Disponibles: D` (`Te quedan: D` en el
// panel), `Vence el DD/MM/AAAA`, `Motivo: …` y el resumen `Mes anterior (<mes> de <año>): usó U de T clases · no usó N.`; el botón `Pasar clases de <mes>` (el año es opcional) con
// su diálogo del mismo nombre (campos `Cantidad de clases`, `Fecha límite` y `Motivo`, un botón que empieza por `Pasar` y el aviso de que la familia verá el motivo) y el aviso
// `Se habilitaron N clases recuperables, hasta el DD/MM/AAAA.`; el
// botón `Anular` (con el nombre accesible `Anular las clases recuperables de <mes> de <año>`) con su diálogo `Anular clases recuperables` (campo `Motivo de la anulación`,
// botón `Confirmar anulación`) y el aviso `Se anularon las N clases recuperables de <mes> de <año>.`; en el escaneo, el texto `Recuperables: D, vencen el D/M`.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

/** La ventana del límite de ingresos (10 por minuto y por IP, criterio 75 de 005), más un margen. */
const VENTANA_DE_INGRESOS_MS = 61_000;

const MOTIVO_DE_A = 'Cierre de la piscina por mantenimiento en noviembre';
const MOTIVO_DE_LA_ANULACION = 'Se habilitaron por error al alumno equivocado';

/** Una sesión de navegador propia para cada persona (el ingreso tiene un límite por minuto y por IP: se entra una sola vez). */
async function nuevaSesion(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
  });
  return contexto.newPage();
}

test('el administrador pasa y anula clases recuperables; la secretaria también ve pasar y «Anular» y el escaneo las dice; el alumno las ve en su panel', async ({
  browser,
}) => {
  // Si la corrida ya gastó los ingresos del minuto, `pulsarIngresar` espera a que se libere el límite.
  test.setTimeout(300_000);
  const datos = await sembrarClasesRecuperables();
  const administrador = await nuevaSesion(browser);
  const secretaria = await nuevaSesion(browser);
  const alumno = await nuevaSesion(browser);
  const nombreDeA = `${datos.alumnoA.nombres} ${datos.alumnoA.apellidos}`;
  const nombreDeB = `${datos.alumnoB.nombres} ${datos.alumnoB.apellidos}`;
  const mes = datos.mesAnterior.texto;
  // «Pasar clases de marzo» (045b, criterio 33): el mes de origen, con o sin el año.
  const pasarClases = new RegExp(`^Pasar clases de ${mes.split(' ')[0]}( de \\d{4})?$`, 'i');
  // El último día del mes en curso: el máximo al pasarlas (045b, criterio 27). La siembra usa el mismo para el pase de B.
  const finDelMes = datos.limiteDeB;
  const inicioDeLosIngresos = Date.now();

  // 1. El administrador pasa dos clases del alumno A y las ve en la ficha.
  await ingresarYCambiarClave(administrador, datos.nombreCorto, datos.administrador.dni, clave());
  await administrador.goto(`/panel/alumnos/${datos.alumnoA.id}`);
  const seccion = administrador.getByRole('region', { name: 'Clases recuperables' });
  await expect(seccion).toContainText(`Mes anterior (${mes}): usó 1 de 4 clases · no usó 3.`);
  await expect(seccion).toContainText('Todavía no hay clases recuperables habilitadas.');
  await expect(seccion.getByTestId('clase-recuperable')).toHaveCount(0);
  await verificarSinDesplazamientoHorizontal(administrador);

  await seccion.getByRole('button', { name: pasarClases }).click();
  const dialogo = administrador.getByRole('dialog', { name: pasarClases });
  await expect(dialogo.getByLabel('Cantidad de clases')).toHaveValue('3');
  await expect(dialogo.getByLabel('Fecha límite')).toHaveValue(finDelMes.fecha);
  await expect(dialogo).toContainText(/familia/i);
  await dialogo.getByLabel('Cantidad de clases').fill('2');
  await dialogo.getByLabel('Motivo', { exact: true }).fill(MOTIVO_DE_A);
  await verificarSinDesplazamientoHorizontal(administrador);
  await dialogo.getByRole('button', { name: /^Pasar/i }).click();
  await expect(
    administrador
      .getByRole('status')
      .filter({ hasText: `Se habilitaron 2 clases recuperables, hasta el ${finDelMes.texto}.` }),
  ).toBeVisible();
  await expect(dialogo).toHaveCount(0);

  const habilitacion = seccion.getByTestId('clase-recuperable');
  await expect(habilitacion).toHaveCount(1);
  await expect(habilitacion).toHaveAttribute('data-estado', 'VIGENTE');
  await expect(habilitacion).toContainText(`2 clases de ${mes}`);
  await expect(habilitacion).toContainText('Vigente');
  await expect(habilitacion).toContainText('Usadas: 0 · Disponibles: 2');
  await expect(habilitacion).toContainText(`Vence el ${finDelMes.texto}`);
  await expect(habilitacion).toContainText(`Motivo: ${MOTIVO_DE_A}`);
  // Un solo pase vigente por matrícula: ya no se ofrece pasar, y «Anular» sí.
  await expect(seccion.getByRole('button', { name: pasarClases })).toHaveCount(0);
  await expect(seccion.getByRole('button', { name: `Anular las clases recuperables de ${mes}` })).toBeVisible();
  await verificarSinDesplazamientoHorizontal(administrador);

  // Las anula con un motivo: queda «Anulada», sin «Anular», y la matrícula se puede habilitar de nuevo.
  await seccion.getByRole('button', { name: `Anular las clases recuperables de ${mes}` }).click();
  const anulacion = administrador.getByRole('dialog', { name: 'Anular clases recuperables' });
  await anulacion.getByLabel('Motivo de la anulación').fill(MOTIVO_DE_LA_ANULACION);
  await anulacion.getByRole('button', { name: 'Confirmar anulación' }).click();
  await expect(
    administrador.getByRole('status').filter({ hasText: `Se anularon las 2 clases recuperables de ${mes}.` }),
  ).toBeVisible();
  await expect(habilitacion).toHaveAttribute('data-estado', 'ANULADA');
  await expect(habilitacion).toContainText('Anulada');
  await expect(habilitacion).toContainText(MOTIVO_DE_LA_ANULACION);
  await expect(seccion.getByRole('button', { name: /^Anular las clases recuperables/ })).toHaveCount(0);
  await expect(seccion.getByRole('button', { name: pasarClases })).toBeVisible();
  await verificarSinDesplazamientoHorizontal(administrador);

  // 2. La secretaria ve el pase de B con «Anular», y en la ficha de A, «Pasar clases de <mes>».
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
  await secretaria.goto(`/panel/alumnos/${datos.alumnoB.id}`);
  const seccionDeLaSecretaria = secretaria.getByRole('region', { name: 'Clases recuperables' });
  await expect(seccionDeLaSecretaria).toContainText(`Mes anterior (${mes}): usó 2 de 4 clases · no usó 2.`);
  const deB = seccionDeLaSecretaria.getByTestId('clase-recuperable');
  await expect(deB).toHaveCount(1);
  await expect(deB).toHaveAttribute('data-estado', 'VIGENTE');
  await expect(deB).toContainText(`2 clases de ${mes}`);
  await expect(deB).toContainText('Usadas: 0 · Disponibles: 2');
  await expect(deB).toContainText(`Vence el ${datos.limiteDeB.texto}`);
  await expect(deB).toContainText('Motivo: Lluvias de fin de mes: la academia cerró dos días');
  await expect(seccionDeLaSecretaria.getByRole('button', { name: pasarClases })).toHaveCount(0);
  await expect(
    seccionDeLaSecretaria.getByRole('button', { name: `Anular las clases recuperables de ${mes}` }),
  ).toBeVisible();
  await verificarSinDesplazamientoHorizontal(secretaria);
  await secretaria.goto(`/panel/alumnos/${datos.alumnoA.id}`);
  await expect(
    secretaria.getByRole('region', { name: 'Clases recuperables' }).getByRole('button', { name: pasarClases }),
  ).toBeVisible();

  // 3. La secretaria escanea el QR de B: no tiene mensualidad del mes, se rechaza y el rechazo dice cuántas recuperables tiene y cuándo vencen.
  await secretaria.goto('/panel/asistencia');
  await secretaria.getByLabel('Lectora de QR').fill(datos.alumnoB.contenidoQr);
  await secretaria.getByLabel('Lectora de QR').press('Enter');
  await expect(secretaria.getByText(`Recuperables: 2, vencen el ${datos.limiteDeB.diaMes}`)).toBeVisible();
  await expect(secretaria.getByText(nombreDeB).first()).toBeVisible();
  await verificarSinDesplazamientoHorizontal(secretaria);

  // 4. B entra y ve su habilitación en su panel, en solo lectura.
  await ingresarYCambiarClave(alumno, datos.nombreCorto, datos.alumnoB.dni, clave());
  await expect(alumno.getByRole('heading', { level: 1, name: nombreDeB })).toBeVisible();
  const miSeccion = alumno.getByRole('region', { name: 'Clases recuperables' });
  const mia = miSeccion.getByTestId('mi-clase-recuperable');
  await expect(mia).toHaveCount(1);
  await expect(mia).toHaveAttribute('data-estado', 'VIGENTE');
  await expect(mia).toContainText(`2 clases de ${mes}`);
  await expect(mia).toContainText('Vigente');
  await expect(mia).toContainText('Usadas: 0 · Te quedan: 2');
  await expect(mia).toContainText(`Vence el ${datos.limiteDeB.texto}`);
  await expect(mia).toContainText('Motivo: Lluvias de fin de mes: la academia cerró dos días');
  await expect(miSeccion.getByRole('button')).toHaveCount(0);
  await expect(miSeccion).not.toContainText('Autorizó');
  await expect(miSeccion).not.toContainText(nombreDeA);
  await verificarSinDesplazamientoHorizontal(alumno);

  // En la base: lo sembrado no cambió, lo habilitado y anulado quedó con su motivo y su auditoría, y nada más se escribió.
  const estado = await leerEstadoDeLasClasesRecuperables(datos.academiaId);
  expect(estado.habilitaciones).toEqual([
    {
      alumno_id: datos.alumnoB.id,
      cantidad: 2,
      usadas: 0,
      fecha_limite: datos.limiteDeB.fecha,
      motivo: 'Lluvias de fin de mes: la academia cerró dos días',
      estado: 'VIGENTE',
      motivo_anulacion: null,
    },
    {
      alumno_id: datos.alumnoA.id,
      cantidad: 2,
      usadas: 0,
      fecha_limite: finDelMes.fecha,
      motivo: MOTIVO_DE_A,
      estado: 'ANULADA',
      motivo_anulacion: MOTIVO_DE_LA_ANULACION,
    },
  ]);
  expect(estado.auditoria).toEqual(['CLASES_RECUPERABLES_HABILITADAS', 'CLASES_RECUPERABLES_ANULADAS']);
  const matricula = (alumnoId: string) => estado.matriculas.filter((fila) => fila.alumno_id === alumnoId);
  expect(matricula(datos.alumnoA.id)).toEqual([
    expect.objectContaining({ clases_totales: 4, clases_usadas: 1, estado: 'FINALIZADA' }),
  ]);
  // B tiene además el mes futuro sembrado (043a), dos meses después del mes en curso: tres después del anterior.
  const mesDelAnterior = Number(datos.mesAnterior.mes.slice(5));
  const mesFuturo = ((mesDelAnterior - 1 + 3) % 12) + 1;
  expect(matricula(datos.alumnoB.id)).toEqual([
    expect.objectContaining({ mes: mesDelAnterior, clases_totales: 4, clases_usadas: 2, estado: 'FINALIZADA' }),
    expect.objectContaining({ mes: mesFuturo, clases_totales: 4, clases_usadas: 0, estado: 'VIGENTE' }),
  ]);
  expect([estado.asistencias, estado.faltas, estado.pagos]).toEqual([0, 0, 0]);

  // Los tres ingresos de esta prueba cuentan en el límite de ingresos por minuto de toda la corrida: se espera a que pase su ventana antes de terminar.
  const faltaParaLiberar = VENTANA_DE_INGRESOS_MS - (Date.now() - inicioDeLosIngresos);
  if (faltaParaLiberar > 0) await alumno.waitForTimeout(faltaParaLiberar);
});
