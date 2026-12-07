// spec: 019-pagos-entrenadores (pruebas protegidas)
import { randomBytes } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { leerEstadoDeLosPagosEntrenadores, sembrarPagosEntrenadores } from '../utilidades/sembrar-pagos-entrenadores';

// Historia 019, criterio 26: los pagos a entrenadores de punta a punta. Siembra su propia academia por SQL (`utilidades/sembrar-pagos-entrenadores.ts`): un administrador y dos
// entrenadores, sin ninguna caja ni pago. No depende de la semilla ni de la hora a la que corre: las E2E no fijan el reloj (la API usa el del sistema), así que los periodos y
// las fechas se calculan con el día de hoy de Lima. El periodo por omisión del formulario es el mes en curso; el del pago externo se escribe a mano (el mes anterior).
//   1. El administrador entra a `/panel/pagos-entrenadores` (desde el inicio) sin caja abierta: elige «Desde caja» y la pantalla dice «No hay caja abierta»; cambia a «Externo» y
//      registra un pago a Mario del mes anterior (con resumen para confirmar). La lista lo muestra «Cancelado» y «Externo»; no se creó ninguna caja.
//   2. Abre la caja con S/ 500 y registra un pago desde caja de S/ 300 a Mario (el formulario ve «efectivo disponible S/ 500.00»). La lista lo muestra «Desde caja · caja del
//      DD/MM, N.º 1». En `/panel/caja` el egreso se lee «Pago a entrenador: Mario Castro Vega (MM/AAAA)» y el efectivo esperado queda en S/ 200.00.
//   3. Registra un pago externo a Lucía con la caja abierta: la caja no cambia (S/ 200.00 y un solo movimiento).
//   4. Mario entra a `/panel/mis-pagos` (desde el inicio) y ve solo sus dos pagos como «Cancelado», sin origen, sin quién los registró, sin motivo y sin ningún control de
//      edición.
//   5. El administrador anula el pago externo de Mario con un motivo; la lista lo muestra «Anulado» con su motivo, y la caja no cambia. Mario recarga y lo ve «Anulado», sin el
//      motivo.
//   6. Lucía entra y ve solo su pago, no los de Mario.
// En la base: tres pagos (dos de Mario y uno de Lucía), un solo movimiento (el egreso `PAGO_ENTRENADOR` de S/ 300.00 en efectivo), una sola caja y la auditoría de cada acción.
// Lo que la web debe llamar así: el grupo de sugerencias del concepto (`Sugerencias`), los radios `Desde caja` y `Externo`, el botón `Revisar el pago` y, en el resumen,
// `Confirmar y registrar`; la lista `Pagos` (administrador) y `Mis pagos` (entrenador), con el periodo escrito «noviembre 2026».

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

/** La ventana del límite de ingresos (10 por minuto y por IP, criterio 75 de 005), más un margen. */
const VENTANA_DE_INGRESOS_MS = 61_000;

const MOTIVO_DE_LA_ANULACION = 'Monto equivocado en el sueldo del mes';
const CONCEPTO_DE_LUCIA = 'Quincena de clases de Lucía';

/** Una sesión de navegador propia para cada persona (el ingreso tiene un límite por minuto y por IP: se entra una sola vez). */
async function nuevaSesion(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
  });
  return contexto.newPage();
}

test('el administrador registra pagos desde caja y externos, anula uno; cada entrenador ve solo los suyos como «Cancelado» o «Anulado»', async ({
  browser,
}) => {
  // Si la corrida ya gastó los ingresos del minuto, `pulsarIngresar` espera a que se libere el límite.
  test.setTimeout(300_000);
  const datos = await sembrarPagosEntrenadores();
  const administrador = await nuevaSesion(browser);
  const mario = await nuevaSesion(browser);
  const lucia = await nuevaSesion(browser);
  const nombreDeMario = `${datos.entrenadorUno.nombres} ${datos.entrenadorUno.apellidos}`;
  const nombreDeLucia = `${datos.entrenadorDos.nombres} ${datos.entrenadorDos.apellidos}`;
  const anterior = datos.mesAnterior;
  const actual = datos.mesEnCurso;
  const inicioDeLosIngresos = Date.now();

  // 1. Sin caja abierta: «Desde caja» lo dice y se puede cambiar a «Externo».
  await ingresarYCambiarClave(administrador, datos.nombreCorto, datos.administrador.dni, clave());
  await administrador.getByRole('link', { name: /^Pagos a entrenadores/ }).click();
  await expect(administrador).toHaveURL(/\/panel\/pagos-entrenadores$/);
  await expect(administrador.getByRole('heading', { level: 1, name: 'Pagos a entrenadores' })).toBeVisible();
  await expect(administrador.getByText('Todavía no hay pagos en este rango.')).toBeVisible();
  await verificarSinDesplazamientoHorizontal(administrador);

  await administrador.getByRole('button', { name: 'Registrar pago' }).click();
  const formulario = administrador.getByRole('dialog', { name: 'Registrar pago' });
  await formulario.getByLabel('Entrenador').selectOption({ label: nombreDeMario });
  await formulario.getByLabel('Monto (S/)').fill('100');
  await formulario.getByRole('group', { name: 'Sugerencias' }).getByRole('button', { name: 'Sueldo' }).click();
  await expect(formulario.getByLabel('Concepto')).toHaveValue('Sueldo');
  await expect(formulario.getByRole('radio', { name: /Desde caja/ })).toBeChecked();
  await expect(formulario).toContainText('No hay caja abierta.');
  await verificarSinDesplazamientoHorizontal(administrador);

  await formulario.getByRole('radio', { name: /Externo/ }).check();
  await expect(formulario).not.toContainText('No hay caja abierta.');
  await formulario.getByLabel('Fecha del pago').fill(datos.hoy.fecha);
  await formulario.getByLabel('Periodo (mes y año)').fill(anterior.mes);
  await formulario.getByRole('button', { name: 'Revisar el pago' }).click();

  const resumenExterno = administrador.getByRole('dialog', { name: 'Confirmar el pago' });
  await expect(resumenExterno).toContainText(nombreDeMario);
  await expect(resumenExterno).toContainText(anterior.texto);
  await expect(resumenExterno).toContainText('S/ 100.00');
  await expect(resumenExterno).toContainText('Externo');
  await expect(resumenExterno).toContainText('El pago no toca la caja.');
  await resumenExterno.getByRole('button', { name: 'Confirmar y registrar' }).click();
  await expect(
    administrador
      .getByRole('status')
      .filter({ hasText: `Pago registrado: S/ 100.00 a ${nombreDeMario} (periodo ${anterior.texto}).` }),
  ).toBeVisible();
  await expect(administrador.getByRole('dialog')).toHaveCount(0);

  const pagos = administrador.getByRole('list', { name: 'Pagos' });
  await expect(pagos.getByRole('listitem')).toHaveCount(1);
  const pagoExterno = pagos.getByRole('listitem').filter({ hasText: 'Sueldo' });
  await expect(pagoExterno).toContainText(nombreDeMario);
  await expect(pagoExterno).toContainText('Cancelado');
  await expect(pagoExterno).toContainText('S/ 100.00');
  await expect(pagoExterno).toContainText(`Periodo ${anterior.texto}`);
  await expect(pagoExterno).toContainText('Externo');
  await expect(pagoExterno).toContainText('Registró Ana Castillo Vega');
  await expect(pagoExterno.getByRole('button', { name: /^Anular el pago de/ })).toBeVisible();
  await verificarSinDesplazamientoHorizontal(administrador);

  // Un pago externo no crea ninguna caja.
  expect((await leerEstadoDeLosPagosEntrenadores(datos.academiaId)).cajas).toBe(0);

  // 2. Con la caja abierta (S/ 500.00), un pago desde caja de S/ 300.00 sale del efectivo.
  await administrador.goto('/panel/caja');
  await administrador.getByLabel('Monto inicial (S/)').fill('500');
  await administrador.getByRole('button', { name: 'Abrir caja' }).click();
  await expect(administrador.getByText('Caja abierta con S/ 500.00.')).toBeVisible();
  const resumenDeLaCaja = administrador.getByRole('region', { name: 'Resumen de la caja' });
  const efectivoEsperado = resumenDeLaCaja.getByRole('listitem').filter({ hasText: 'Efectivo esperado' });
  await expect(efectivoEsperado).toContainText('S/ 500.00');

  await administrador.goto('/panel/pagos-entrenadores');
  await administrador.getByRole('button', { name: 'Registrar pago' }).click();
  const formularioDeCaja = administrador.getByRole('dialog', { name: 'Registrar pago' });
  await formularioDeCaja.getByLabel('Entrenador').selectOption({ label: nombreDeMario });
  await formularioDeCaja.getByLabel('Monto (S/)').fill('600');
  await formularioDeCaja.getByRole('group', { name: 'Sugerencias' }).getByRole('button', { name: 'Adelanto' }).click();
  await expect(formularioDeCaja.getByRole('radio', { name: /Desde caja/ })).toBeChecked();
  await expect(formularioDeCaja).toContainText(`Caja del ${datos.hoy.diaMes} abierta`);
  await expect(formularioDeCaja).toContainText('efectivo disponible S/ 500.00');
  await expect(formularioDeCaja).toContainText('El monto es mayor que el efectivo disponible');
  await formularioDeCaja.getByLabel('Monto (S/)').fill('300');
  await expect(formularioDeCaja).not.toContainText('El monto es mayor que el efectivo disponible');
  await verificarSinDesplazamientoHorizontal(administrador);
  await formularioDeCaja.getByRole('button', { name: 'Revisar el pago' }).click();

  const resumenDeCaja = administrador.getByRole('dialog', { name: 'Confirmar el pago' });
  await expect(resumenDeCaja).toContainText(actual.texto);
  await expect(resumenDeCaja).toContainText('S/ 300.00');
  await expect(resumenDeCaja).toContainText('Desde caja');
  await expect(resumenDeCaja).toContainText('queda en su cierre');
  await resumenDeCaja.getByRole('button', { name: 'Confirmar y registrar' }).click();
  await expect(
    administrador
      .getByRole('status')
      .filter({ hasText: `Pago registrado: S/ 300.00 a ${nombreDeMario} (periodo ${actual.texto}).` }),
  ).toBeVisible();
  await expect(administrador.getByRole('dialog')).toHaveCount(0);

  await expect(pagos.getByRole('listitem')).toHaveCount(2);
  const pagoDeCaja = pagos.getByRole('listitem').filter({ hasText: 'Adelanto' });
  await expect(pagoDeCaja).toContainText(nombreDeMario);
  await expect(pagoDeCaja).toContainText('Cancelado');
  await expect(pagoDeCaja).toContainText('S/ 300.00');
  await expect(pagoDeCaja).toContainText(`Periodo ${actual.texto}`);
  await expect(pagoDeCaja).toContainText(`Desde caja · caja del ${datos.hoy.diaMes}, N.º 1`);

  // El egreso aparece en la caja con su descripción y baja el efectivo esperado.
  await administrador.goto('/panel/caja');
  const movimientos = administrador.getByRole('list', { name: 'Movimientos' });
  await expect(movimientos.getByRole('listitem')).toHaveCount(1);
  await expect(movimientos).toContainText(`Pago a entrenador: ${nombreDeMario} (${actual.mmAaaa})`);
  await expect(movimientos).toContainText('S/ 300.00');
  await expect(efectivoEsperado).toContainText('S/ 200.00');
  await verificarSinDesplazamientoHorizontal(administrador);

  // 3. Un pago externo con la caja abierta no la toca.
  await administrador.goto('/panel/pagos-entrenadores');
  await administrador.getByRole('button', { name: 'Registrar pago' }).click();
  const formularioDeLucia = administrador.getByRole('dialog', { name: 'Registrar pago' });
  await formularioDeLucia.getByLabel('Entrenador').selectOption({ label: nombreDeLucia });
  await formularioDeLucia.getByLabel('Periodo (mes y año)').fill(anterior.mes);
  await formularioDeLucia.getByLabel('Monto (S/)').fill('50.50');
  await formularioDeLucia.getByLabel('Concepto').fill(CONCEPTO_DE_LUCIA);
  await formularioDeLucia.getByRole('radio', { name: /Externo/ }).check();
  await formularioDeLucia.getByRole('button', { name: 'Revisar el pago' }).click();
  await administrador
    .getByRole('dialog', { name: 'Confirmar el pago' })
    .getByRole('button', { name: 'Confirmar y registrar' })
    .click();
  await expect(
    administrador
      .getByRole('status')
      .filter({ hasText: `Pago registrado: S/ 50.50 a ${nombreDeLucia} (periodo ${anterior.texto}).` }),
  ).toBeVisible();
  await expect(pagos.getByRole('listitem')).toHaveCount(3);

  await administrador.goto('/panel/caja');
  await expect(administrador.getByRole('list', { name: 'Movimientos' }).getByRole('listitem')).toHaveCount(1);
  await expect(efectivoEsperado).toContainText('S/ 200.00');

  // 4. Mario ve solo sus dos pagos, como «Cancelado», sin datos internos y sin controles.
  await ingresarYCambiarClave(mario, datos.nombreCorto, datos.entrenadorUno.dni, clave());
  await mario.getByRole('link', { name: /^Mis pagos/ }).click();
  await expect(mario).toHaveURL(/\/panel\/mis-pagos$/);
  await expect(mario.getByRole('heading', { level: 1, name: 'Mis pagos' })).toBeVisible();
  const misPagos = mario.getByRole('list', { name: 'Mis pagos' });
  await expect(misPagos.getByRole('listitem')).toHaveCount(2);
  const deCaja = misPagos.getByRole('listitem').filter({ hasText: 'Adelanto' });
  await expect(deCaja).toContainText('Cancelado');
  await expect(deCaja).toContainText('S/ 300.00');
  await expect(deCaja).toContainText(`Periodo ${actual.texto}`);
  const externoDeMario = misPagos.getByRole('listitem').filter({ hasText: 'Sueldo' });
  await expect(externoDeMario).toContainText('Cancelado');
  await expect(externoDeMario).toContainText('S/ 100.00');
  await expect(externoDeMario).toContainText(`Periodo ${anterior.texto}`);
  await expect(misPagos).not.toContainText('Desde caja');
  await expect(misPagos).not.toContainText('Externo');
  await expect(misPagos).not.toContainText('Registró');
  await expect(misPagos).not.toContainText('Ana Castillo');
  await expect(misPagos).not.toContainText('Pago a entrenador');
  await expect(misPagos).not.toContainText('N.º');
  await expect(misPagos).not.toContainText('Anulado');
  await expect(misPagos).not.toContainText(CONCEPTO_DE_LUCIA);
  await expect(misPagos.getByRole('button')).toHaveCount(0);
  await expect(misPagos.getByRole('link')).toHaveCount(0);
  await expect(mario.getByRole('button', { name: /Registrar|Anular|Editar/ })).toHaveCount(0);
  await expect(mario.getByRole('textbox')).toHaveCount(0);
  await verificarSinDesplazamientoHorizontal(mario);

  // 5. El administrador anula el pago externo de Mario con un motivo; la caja no cambia.
  await administrador.goto('/panel/pagos-entrenadores');
  const externoEnLaLista = pagos.getByRole('listitem').filter({ hasText: 'Sueldo' });
  await externoEnLaLista
    .getByRole('button', { name: `Anular el pago de ${nombreDeMario} del periodo ${anterior.texto}` })
    .click();
  const anulacion = administrador.getByRole('dialog', { name: 'Anular pago' });
  await anulacion.getByLabel('Motivo de la anulación').fill(MOTIVO_DE_LA_ANULACION);
  await anulacion.getByRole('button', { name: 'Confirmar anulación' }).click();
  await expect(
    administrador
      .getByRole('status')
      .filter({ hasText: `Pago anulado: S/ 100.00 a ${nombreDeMario} (periodo ${anterior.texto}).` }),
  ).toBeVisible();
  await expect(administrador.getByRole('dialog')).toHaveCount(0);
  await expect(externoEnLaLista).toContainText('Anulado');
  await expect(externoEnLaLista).toContainText(MOTIVO_DE_LA_ANULACION);
  await expect(externoEnLaLista.getByRole('button', { name: /^Anular el pago de/ })).toHaveCount(0);
  await expect(pagos.getByRole('listitem').filter({ hasText: 'Adelanto' })).toContainText('Cancelado');
  await verificarSinDesplazamientoHorizontal(administrador);

  await administrador.goto('/panel/caja');
  await expect(administrador.getByRole('list', { name: 'Movimientos' }).getByRole('listitem')).toHaveCount(1);
  await expect(efectivoEsperado).toContainText('S/ 200.00');

  // Mario recarga y lo ve «Anulado», sin el motivo ni el monto como pagado.
  await mario.reload();
  const misPagosActualizados = mario.getByRole('list', { name: 'Mis pagos' });
  await expect(misPagosActualizados.getByRole('listitem')).toHaveCount(2);
  const anuladoDeMario = misPagosActualizados.getByRole('listitem').filter({ hasText: 'Sueldo' });
  await expect(anuladoDeMario).toContainText('Anulado');
  await expect(anuladoDeMario).not.toContainText('Cancelado');
  await expect(misPagosActualizados.getByRole('listitem').filter({ hasText: 'Adelanto' })).toContainText('Cancelado');
  await expect(mario.locator('body')).not.toContainText(MOTIVO_DE_LA_ANULACION);
  await expect(misPagosActualizados.getByRole('button')).toHaveCount(0);

  // 6. Lucía ve solo su pago.
  await ingresarYCambiarClave(lucia, datos.nombreCorto, datos.entrenadorDos.dni, clave());
  await lucia.goto('/panel/mis-pagos');
  const pagosDeLucia = lucia.getByRole('list', { name: 'Mis pagos' });
  await expect(pagosDeLucia.getByRole('listitem')).toHaveCount(1);
  await expect(pagosDeLucia).toContainText(CONCEPTO_DE_LUCIA);
  await expect(pagosDeLucia).toContainText('S/ 50.50');
  await expect(pagosDeLucia).toContainText('Cancelado');
  await expect(pagosDeLucia).not.toContainText('S/ 300.00');
  await expect(pagosDeLucia).not.toContainText('S/ 100.00');
  await expect(pagosDeLucia).not.toContainText('Adelanto');
  await expect(pagosDeLucia).not.toContainText('Sueldo');
  await expect(lucia.locator('body')).not.toContainText(nombreDeMario);
  await verificarSinDesplazamientoHorizontal(lucia);

  // En la base: los tres pagos, un solo egreso, una sola caja y la auditoría de cada acción.
  const estado = await leerEstadoDeLosPagosEntrenadores(datos.academiaId);
  expect(estado.pagos).toEqual([
    {
      entrenador_dni: datos.entrenadorUno.dni,
      periodo: anterior.mes,
      monto: '100.00',
      concepto: 'Sueldo',
      origen: 'EXTERNO',
      estado: 'ANULADO',
      tiene_egreso: false,
      motivo_anulacion: MOTIVO_DE_LA_ANULACION,
    },
    {
      entrenador_dni: datos.entrenadorUno.dni,
      periodo: actual.mes,
      monto: '300.00',
      concepto: 'Adelanto',
      origen: 'DESDE_CAJA',
      estado: 'CANCELADO',
      tiene_egreso: true,
      motivo_anulacion: null,
    },
    {
      entrenador_dni: datos.entrenadorDos.dni,
      periodo: anterior.mes,
      monto: '50.50',
      concepto: CONCEPTO_DE_LUCIA,
      origen: 'EXTERNO',
      estado: 'CANCELADO',
      tiene_egreso: false,
      motivo_anulacion: null,
    },
  ]);
  expect(estado.movimientos).toEqual([
    {
      tipo: 'EGRESO',
      concepto: 'PAGO_ENTRENADOR',
      metodo: 'EFECTIVO',
      monto: '300.00',
      descripcion: `Pago a entrenador: ${nombreDeMario} (${actual.mmAaaa})`,
    },
  ]);
  expect(estado.cajas).toBe(1);
  // El pago y su egreso se auditan en la misma transacción: el orden entre los dos no importa.
  expect([...estado.auditoria].sort()).toEqual(
    [
      'CAJA_EGRESO_REGISTRADO',
      'PAGO_ENTRENADOR_ANULADO',
      'PAGO_ENTRENADOR_REGISTRADO',
      'PAGO_ENTRENADOR_REGISTRADO',
      'PAGO_ENTRENADOR_REGISTRADO',
    ].sort(),
  );

  // Los tres ingresos de esta prueba cuentan en el límite de ingresos por minuto de toda la corrida: se espera a que pase su ventana antes de terminar.
  const faltaParaLiberar = VENTANA_DE_INGRESOS_MS - (Date.now() - inicioDeLosIngresos);
  if (faltaParaLiberar > 0) await lucia.waitForTimeout(faltaParaLiberar);
});
