import { randomBytes } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { dniInventado, ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { sqlMatriculaConCobro } from '../utilidades/cobros';
import { type DatosDeLaAcademiaDeCobro, sembrarAcademiaDeCobro } from '../utilidades/sembrar-academia-de-cobro';
import { conLaAcademia } from '../utilidades/sembrar-evaluaciones';

// Historia 043a, criterio 21 a y b: los avisos, el bloqueo por falta de pago y la reactivación, con el reloj real y fechas relativas a hoy.
//   a) Una alumna con el mes anterior pagado ve el aviso o el bloqueo según el día en que corra la prueba.
//   b) Una alumna bloqueada (su último mes pagado es el antepasado: bloqueada cualquier día) entra, solo ve el mensaje y cambia su contraseña; la
//      secretaria renueva el mes siguiente (vale cualquier día del mes) y pulsa «Reactivar cuenta», y ella ve su panel sin volver a entrar.
// Cada corrida siembra su propia academia por SQL.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

interface Mes {
  anio: number;
  mes: number;
}

const texto = ({ anio, mes }: Mes) => `${anio}-${String(mes).padStart(2, '0')}`;
const sumar = ({ anio, mes }: Mes, meses: number): Mes => {
  const indice = anio * 12 + (mes - 1) + meses;
  return { anio: Math.floor(indice / 12), mes: (indice % 12) + 1 };
};
const ultimoDia = ({ anio, mes }: Mes) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();
const dosDigitos = (n: number) => String(n).padStart(2, '0');
const finDe = (mes: Mes) => `${ultimoDia(mes)}/${dosDigitos(mes.mes)}/${mes.anio}`;
const inicioDe = (mes: Mes) => `01/${dosDigitos(mes.mes)}/${mes.anio}`;

/** Hoy en Lima: el mes en curso y el día. */
function hoyEnLima(): { mes: Mes; dia: number } {
  const [anio = 0, mes = 1, dia = 1] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' })
    .format(new Date())
    .split('-')
    .map(Number);
  return { mes: { anio, mes }, dia };
}

interface Alumna {
  nombres: string;
  apellidos: string;
  dni: string;
}

/** Una alumna con su cuenta cuyo único mes pagado es `mes`, ya terminado, con los lunes a las 18:00. */
async function sembrarAlumna(datos: DatosDeLaAcademiaDeCobro, mes: Mes): Promise<Alumna> {
  const alumna: Alumna = { nombres: 'Valeria', apellidos: 'Ríos Salazar', dni: dniInventado() };
  const claveHash = await hash(alumna.dni);
  await conLaAcademia(datos.academiaId, async (cliente) => {
    const usuario = await cliente.query<{ id: string }>(
      `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
       VALUES ($1::uuid, $2, $3, $4, 'ALUMNO'::rol_usuario, $5, true) RETURNING id::text AS id`,
      [datos.academiaId, alumna.dni, alumna.nombres, alumna.apellidos, claveHash],
    );
    const alumno = await cliente.query<{ id: string }>(
      `INSERT INTO alumnos (academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, usuario_id, qr_token, qr_generado_en)
       VALUES ($1::uuid, $2, $3, $4, '1990-05-15'::date, '987654321', 'BASICO', 'ALUMNO_VENCIDO', $5::uuid, $6, now())
       RETURNING id::text AS id`,
      [
        datos.academiaId,
        alumna.dni,
        alumna.nombres,
        alumna.apellidos,
        usuario.rows[0]?.id,
        randomBytes(32).toString('base64url'),
      ],
    );
    const matricula = await cliente.query<{ id: string }>(
      sqlMatriculaConCobro({
        academia: '$1',
        alumno: '$2',
        plan: '$3',
        anio: '$4',
        mes: '$5',
        inicio: '$6',
        fin: '$7',
        clasesTotales: '4',
        clasesUsadas: '0',
        monto: '400',
        estado: "'VIGENTE'",
      }),
      [
        datos.academiaId,
        alumno.rows[0]?.id,
        datos.plan.id,
        mes.anio,
        mes.mes,
        `${texto(mes)}-01`,
        `${texto(mes)}-${ultimoDia(mes)}`,
      ],
    );
    // El horario solo cambia mientras la matrícula está abierta: se agrega antes de finalizarla.
    await cliente.query(
      `INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
       VALUES ($1::uuid, $2::uuid, 1, '18:00'::time, 'BASICO'::nivel_natacion)`,
      [datos.academiaId, matricula.rows[0]?.id],
    );
    await cliente.query("UPDATE matriculas SET estado = 'FINALIZADA' WHERE academia_id = $1::uuid AND id = $2::uuid", [
      datos.academiaId,
      matricula.rows[0]?.id,
    ]);
  });
  return alumna;
}

async function nuevaPagina(browser: Browser, ancho = 1280, alto = 900): Promise<Page> {
  const contexto = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
    viewport: { width: ancho, height: alto },
  });
  return contexto.newPage();
}

test.use({ actionTimeout: 30_000 });

const TITULO_BLOQUEO = 'Tu cuenta está bloqueada por falta de pago';

test('a) una alumna con el mes anterior pagado ve el aviso o el bloqueo según el día', async ({ browser }) => {
  const datos = await sembrarAcademiaDeCobro();
  const { mes: enCurso, dia } = hoyEnLima();
  const alumna = await sembrarAlumna(datos, sumar(enCurso, -1));
  const panel = await nuevaPagina(browser, 360, 780);
  await ingresarYCambiarClave(panel, datos.nombreCorto, alumna.dni, clave());

  if (dia >= 16) {
    await expect(panel.getByRole('heading', { level: 1, name: TITULO_BLOQUEO })).toBeVisible();
    await expect(panel.getByRole('navigation')).toHaveCount(0);
  } else {
    const aviso =
      dia <= 12
        ? 'Renueva tu plan o tu cuenta será bloqueada'
        : `Tu cuenta se bloqueará ${dia === 15 ? 'mañana' : `en ${16 - dia} días`}. Por favor, cancela tu pago o acércate a la academia`;
    await expect(panel.getByRole('status').filter({ hasText: aviso })).toBeVisible();
    await expect(panel.getByRole('region', { name: 'Mi mensualidad' })).toBeVisible();
  }
  await verificarSinDesplazamientoHorizontal(panel);
});

test('b) una alumna bloqueada solo ve el mensaje; la secretaria renueva y reactiva, y ella ve su panel sin volver a entrar', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const datos = await sembrarAcademiaDeCobro();
  const { mes: enCurso } = hoyEnLima();
  const antepasado = sumar(enCurso, -2);
  const siguiente = sumar(enCurso, 1);
  const alumna = await sembrarAlumna(datos, antepasado);

  // 1. La alumna entra desde el celular: después del cambio obligatorio solo ve el mensaje, en cualquier dirección.
  const panel = await nuevaPagina(browser, 360, 780);
  const primeraClave = clave();
  await ingresarYCambiarClave(panel, datos.nombreCorto, alumna.dni, primeraClave);
  const titulo = panel.getByRole('heading', { level: 1, name: TITULO_BLOQUEO });
  await expect(titulo).toBeVisible();
  await expect(panel.getByText(`Pagado hasta el ${finDe(antepasado)}.`)).toBeVisible();
  await expect(panel.getByText('Para volver a entrar, paga tu mensualidad en la academia')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible();
  await expect(panel.getByRole('navigation')).toHaveCount(0);
  await verificarSinDesplazamientoHorizontal(panel);
  await panel.goto('/panel/mi-carnet');
  await expect(titulo).toBeVisible();
  expect((await panel.request.get('/api/mi-panel')).status()).toBe(403);

  // 2. Cambia su contraseña y sigue bloqueada.
  await panel.getByRole('link', { name: 'Cambiar contraseña' }).click();
  await panel.getByLabel('Contraseña actual').fill(primeraClave);
  const segundaClave = clave();
  await panel.getByLabel('Contraseña nueva', { exact: true }).fill(segundaClave);
  await panel.getByLabel('Confirma la contraseña nueva').fill(segundaClave);
  await panel.getByRole('button', { name: 'Guardar contraseña nueva' }).click();
  await expect(titulo).toBeVisible();

  // 3. La secretaria abre su caja y, desde la ficha, renueva el mes siguiente.
  const secretaria = await nuevaPagina(browser);
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
  await secretaria.goto('/panel/caja');
  await secretaria.getByLabel('Monto inicial (S/)').fill('100');
  await secretaria.getByRole('button', { name: 'Abrir caja' }).click();
  await expect(secretaria.getByText('Caja abierta con S/ 100.00.')).toBeVisible();
  await secretaria.goto('/panel/alumnos');
  await secretaria.getByLabel('Buscar por DNI o nombre').fill(alumna.dni);
  await secretaria.getByRole('button', { name: 'Buscar', exact: true }).click();
  await secretaria
    .getByRole('list', { name: 'Alumnos encontrados' })
    .getByRole('link', { name: new RegExp(alumna.apellidos) })
    .click();
  const seccion = secretaria.getByRole('region', { name: 'Mensualidad' });
  await expect(seccion).toContainText('Bloqueada por falta de pago');
  await expect(seccion.getByRole('button', { name: 'Reactivar cuenta' })).toHaveCount(0);
  await seccion.getByRole('button', { name: 'Renovar', exact: true }).click();
  const dialogo = secretaria.getByRole('dialog', { name: 'Renovar la mensualidad' });
  await dialogo.getByLabel('¿Desde qué mes?').selectOption(texto(siguiente));
  await dialogo.getByRole('radio', { name: new RegExp(datos.plan.nombre) }).check();
  await dialogo.getByRole('group', { name: 'Lunes', exact: true }).getByRole('checkbox').check();
  await dialogo.getByRole('button', { name: 'Cobrar S/ 400.00', exact: true }).click();
  const hecho = secretaria.getByRole('dialog', { name: 'Renovación registrada' });
  await expect(hecho.getByRole('region', { name: 'Cuenta del alumno' })).toContainText('Su cuenta sigue bloqueada');
  await expect(hecho.getByRole('button', { name: 'Reactivar cuenta' })).toBeVisible();
  await hecho.getByRole('button', { name: 'Cerrar', exact: true }).click();

  // 4. Pagar no la reactivó: la alumna sigue bloqueada y se le dice que pida la reactivación.
  await panel.reload();
  await expect(panel.getByText('Ya recibimos tu pago. Pide en recepción que reactiven tu cuenta.')).toBeVisible();

  // 5. En «Mensualidades» aparece en «Por reactivar» y, como su mes aún no empieza, en «Por empezar».
  await secretaria.goto('/panel/mensualidades');
  await secretaria.getByRole('button', { name: 'Por empezar (1)' }).click();
  await expect(secretaria.getByRole('list', { name: 'Por empezar' })).toContainText(
    `Empieza el ${inicioDe(siguiente)}`,
  );
  await secretaria.getByRole('button', { name: 'Por reactivar (1)' }).click();
  await secretaria.getByRole('list', { name: 'Por reactivar' }).getByRole('link').click();
  await expect(seccion).toContainText('Ya pagó: puedes reactivar su cuenta.');
  await expect(seccion).toContainText('Por empezar');
  await seccion.getByRole('button', { name: 'Reactivar cuenta' }).click();
  await expect(seccion).toContainText('Se reactivó la cuenta.');

  // 6. La alumna ve su panel sin volver a entrar: al volver a su pestaña, la web pide la sesión.
  await panel.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(panel.getByRole('region', { name: 'Mi mensualidad' })).toContainText(
    `Tu mensualidad empieza el ${inicioDe(siguiente)}.`,
  );
  await expect(titulo).toHaveCount(0);
});
