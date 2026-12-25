import { randomBytes } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { type Browser, expect, type Page, test } from '@playwright/test';
import sharp from 'sharp';
import { dniInventado, ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { sqlMatriculaConCobro } from '../utilidades/cobros';
import { elegirAQuien } from '../utilidades/inscripcion';
import { type DatosDeLaAcademiaDeCobro, sembrarAcademiaDeCobro } from '../utilidades/sembrar-academia-de-cobro';
import { cabeceraDeCookie, conCookieDeRecepcion } from '../utilidades/sembrar-021d';
import { conLaAcademia } from '../utilidades/sembrar-evaluaciones';

// Historia 039c, criterio 52: varios meses de punta a punta, con el reloj real y fechas relativas a hoy (los tres recorridos funcionan cualquier día del mes).
//   a) Una persona se inscribe en línea de tres meses desde el celular, sube su Yape, la secretaria lo aprueba, sale un solo ticket y su panel dice hasta cuándo
//      está pagado. Hasta el día 14 los tres meses empiezan en el mes en curso y el panel dice «Pagado hasta»; desde el 15 el mes en curso ya no se elige en línea,
//      empiezan el mes siguiente y el panel dice desde cuándo (el «Pagado hasta» con el mes en curso lo comprueba el recorrido b).
//   b) La secretaria renueva dos meses con una rebaja, el administrador la ve en «Ajustes de monto» y el alumno ve «Pagado hasta» en su panel.
//   c) Rechazar un Yape de varios meses deja el lugar para otra persona.
// La página pública manda sus peticiones de `/api/a/**` con la cookie de recepción (ver `sembrar-021d.ts`): sigue siendo la del visitante, pero no gasta los 10
// envíos por hora de la corrida.

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

const NOMBRES_DE_MES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
] as const;

interface Mes {
  anio: number;
  mes: number;
}

const texto = ({ anio, mes }: Mes) => `${anio}-${String(mes).padStart(2, '0')}`;
const sumar = ({ anio, mes }: Mes, meses: number): Mes => {
  const indice = anio * 12 + (mes - 1) + meses;
  return { anio: Math.floor(indice / 12), mes: (indice % 12) + 1 };
};
const nombreDe = ({ mes }: Mes) => NOMBRES_DE_MES[mes - 1] as string;
const conMayuscula = (palabra: string) => `${palabra.charAt(0).toUpperCase()}${palabra.slice(1)}`;
const ultimoDia = ({ anio, mes }: Mes) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();
const finDe = (mes: Mes) => `${ultimoDia(mes)}/${String(mes.mes).padStart(2, '0')}/${mes.anio}`;
const inicioDe = (mes: Mes) => `01/${String(mes.mes).padStart(2, '0')}/${mes.anio}`;
/** «enero a marzo de 2027» o «noviembre de 2026 a enero de 2027», como lo escribe la web. */
const periodo = (desde: Mes, cantidad: number) => {
  const hasta = sumar(desde, cantidad - 1);
  return desde.anio === hasta.anio
    ? `${nombreDe(desde)} a ${nombreDe(hasta)} de ${desde.anio}`
    : `${nombreDe(desde)} de ${desde.anio} a ${nombreDe(hasta)} de ${hasta.anio}`;
};

function hoyEnLima(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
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

const imagenDelComprobante = async () => ({
  name: 'comprobante.jpg',
  mimeType: 'image/jpeg',
  buffer: await sharp({ create: { width: 360, height: 640, channels: 3, background: '#f4f4f5' } })
    .jpeg()
    .toBuffer(),
});

interface Persona {
  nombres: string;
  apellidos: string;
  dni: string;
}

/** La secretaria entra, abre su caja y devuelve su página y la cookie que usan las páginas públicas. */
async function recepcion(browser: Browser, datos: DatosDeLaAcademiaDeCobro) {
  const secretaria = await nuevaPagina(browser);
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
  await secretaria.goto('/panel/caja');
  await secretaria.getByLabel('Monto inicial (S/)').fill('100');
  await secretaria.getByRole('button', { name: 'Abrir caja' }).click();
  await expect(secretaria.getByText('Caja abierta con S/ 100.00.')).toBeVisible();
  return { secretaria, cookie: cabeceraDeCookie(await secretaria.context().storageState()) };
}

/** El mes en curso de la academia y si todavía se elige en línea, según la API. */
async function mesEnCursoDe(pagina: Page, nombreCorto: string): Promise<{ mes: Mes; enLinea: boolean }> {
  const respuesta = await pagina.request.get(`/api/a/${nombreCorto}/inscripcion`);
  expect(respuesta.ok(), await respuesta.text()).toBe(true);
  const { mesEnCurso } = (await respuesta.json()) as { mesEnCurso: { mes: string; enLinea: boolean } };
  const [anio = 0, mes = 1] = mesEnCurso.mes.split('-').map(Number);
  return { mes: { anio, mes }, enLinea: mesEnCurso.enLinea };
}

/** Del inicio del formulario al paso del plan, con el plan de la academia elegido. */
async function hastaElPlan(pagina: Page, datos: DatosDeLaAcademiaDeCobro, persona: Persona): Promise<void> {
  await pagina.goto(`/a/${datos.nombreCorto}/inscripcion`);
  const siguiente = pagina.getByRole('button', { name: 'Siguiente', exact: true });
  await elegirAQuien(pagina, 'MAYOR');
  await siguiente.click();
  await pagina.getByLabel('Nombres', { exact: true }).fill(persona.nombres);
  await pagina.getByLabel('Apellidos', { exact: true }).fill(persona.apellidos);
  await pagina.getByLabel('DNI', { exact: true }).fill(persona.dni);
  await pagina.getByLabel('Fecha de nacimiento').fill('1995-05-15');
  await pagina.getByLabel('Celular', { exact: true }).fill('987654321');
  await siguiente.click();
  await pagina.getByRole('button', { name: 'Saltar este paso', exact: true }).click();
  await pagina.getByLabel('Nivel', { exact: true }).selectOption('BASICO');
  await pagina.getByRole('radio', { name: new RegExp(datos.plan.nombre) }).check();
}

/** Desde `desde` y `cantidad` meses, el lunes a las 18:00. */
async function elegirMesesYHorario(pagina: Page, desde: Mes, enCurso: Mes, cantidad: number): Promise<void> {
  const titulo =
    texto(desde) === texto(enCurso)
      ? `${conMayuscula(nombreDe(desde))}, desde hoy`
      : `${conMayuscula(nombreDe(desde))} completo`;
  await pagina.getByRole('radio', { name: new RegExp(`^${titulo}\\s*${desde.anio}`) }).check();
  await pagina.getByLabel('¿Cuántos meses?').selectOption(String(cantidad));
  await pagina.getByRole('group', { name: 'Lunes', exact: true }).getByRole('checkbox').check();
}

/** Del plan a la solicitud registrada; devuelve su código. */
async function enviarYTomarElCodigo(pagina: Page): Promise<string> {
  const siguiente = pagina.getByRole('button', { name: 'Siguiente', exact: true });
  await siguiente.click();
  await expect(pagina.getByRole('heading', { level: 2, name: 'Foto (opcional)' })).toBeVisible();
  await siguiente.click();
  await expect(pagina.getByRole('heading', { level: 2, name: 'Resumen y confirmación' })).toBeVisible();
  await pagina.getByRole('checkbox', { name: 'Acepto el tratamiento de datos personales' }).check();
  await pagina.getByRole('checkbox', { name: 'Acepto el deslinde de responsabilidad' }).check();
  await pagina.getByRole('button', { name: 'Enviar inscripción', exact: true }).click();
  await expect(pagina.getByRole('heading', { level: 1, name: 'Tu solicitud quedó registrada' })).toBeVisible();
  const region = await pagina.getByRole('region', { name: 'Tu código' }).innerText();
  const codigo = /AQ-[A-Z0-9-]+/.exec(region)?.[0];
  expect(codigo).toBeTruthy();
  return codigo as string;
}

/** La persona sube su Yape desde su enlace de seguimiento. */
async function subirYape(pagina: Page, total: string): Promise<void> {
  await pagina.getByRole('link', { name: 'Ver el seguimiento de mi solicitud' }).click();
  await pagina.getByLabel('Método de pago').selectOption('YAPE');
  await pagina.getByLabel('Número de operación').fill(`VM${randomBytes(4).toString('hex').toUpperCase()}`);
  await pagina.getByLabel('Monto pagado (S/)').fill(total);
  await pagina.getByLabel('Fecha de la operación').fill(hoyEnLima());
  await pagina
    .locator('input[type="file"]')
    .first()
    .setInputFiles(await imagenDelComprobante());
  await pagina.getByRole('button', { name: 'Enviar comprobante', exact: true }).click();
  await expect(pagina.getByRole('article', { name: 'Tu solicitud' })).toContainText('Comprobante en revisión', {
    timeout: 20_000,
  });
}

test('a) una persona se inscribe en línea de tres meses, sube su Yape, la secretaria lo aprueba, sale un solo ticket y su panel dice hasta cuándo está pagado', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const datos = await sembrarAcademiaDeCobro();
  const { secretaria, cookie } = await recepcion(browser, datos);
  const persona: Persona = { nombres: 'Lucía', apellidos: 'Herrera Campos', dni: dniInventado() };

  // 1. La persona, sin sesión y desde un celular.
  const publico = await nuevaPagina(browser, 360, 780);
  await conCookieDeRecepcion(publico, cookie);
  const { mes: enCurso, enLinea } = await mesEnCursoDe(publico, datos.nombreCorto);
  const desde = enLinea ? enCurso : sumar(enCurso, 1);
  const total = '1200.00';
  await hastaElPlan(publico, datos, persona);
  if (!enLinea) {
    await expect(publico.getByText(/ya no se puede elegir en línea/)).toBeVisible();
  }
  await elegirMesesYHorario(publico, desde, enCurso, 3);
  await expect(publico.getByText(`3 meses · ${periodo(desde, 3)} · S/ 1,200.00`)).toBeVisible();
  await verificarSinDesplazamientoHorizontal(publico);
  const codigo = await enviarYTomarElCodigo(publico);
  await subirYape(publico, total);

  // 2. La secretaria aprueba: un solo pago y un solo ticket por los tres meses.
  await secretaria.goto('/panel/pagos');
  const tarjeta = secretaria.getByRole('article', { name: `Pago de la solicitud ${codigo}` });
  await expect(tarjeta).toContainText(periodo(desde, 3), { ignoreCase: true });
  await tarjeta.getByRole('button', { name: `Aprobar el pago de la solicitud ${codigo}` }).click();
  const confirmacion = secretaria.getByRole('dialog', { name: `Aprobar el pago: ${codigo}` });
  await confirmacion.getByRole('button', { name: /^Aprobar S\/ / }).click();
  const aprobado = secretaria.getByRole('dialog', { name: `Pago aprobado: ${codigo}` });
  await expect(aprobado.getByRole('status')).toContainText('Ticket N.º 1', { timeout: 15_000 });
  await aprobado.getByRole('link', { name: 'Imprimir ticket' }).click();
  const ticket = secretaria.getByRole('article', { name: 'Ticket de pago' });
  await expect(ticket).toContainText(`${periodo(desde, 3)} (3 meses)`);
  await expect(ticket).toContainText('S/ 1,200.00');
  await secretaria.goto('/panel/pagos');
  await expect(secretaria.getByRole('article', { name: `Pago de la solicitud ${codigo}` })).toHaveCount(0);

  // 3. La persona entra con su DNI y mira su panel en el celular.
  const alumna = await nuevaPagina(browser, 360, 780);
  await ingresarYCambiarClave(alumna, datos.nombreCorto, persona.dni, clave());
  const mensualidad = alumna.getByRole('region', { name: 'Mi mensualidad' });
  if (enLinea) {
    await expect(mensualidad).toContainText(`Pagado hasta el ${finDe(sumar(desde, 2))}.`);
  } else {
    await expect(mensualidad).toContainText(`Tu mensualidad empieza el ${inicioDe(desde)}.`);
  }
  await verificarSinDesplazamientoHorizontal(alumna);
});

/** Un alumno activo, con su cuenta, su mensualidad del mes en curso pagada y los lunes a las 18:00. */
async function sembrarAlumnoAlDia(datos: DatosDeLaAcademiaDeCobro, mes: Mes): Promise<Persona> {
  const persona: Persona = { nombres: 'Mateo', apellidos: 'Salas Pinto', dni: dniInventado() };
  const claveHash = await hash(persona.dni);
  await conLaAcademia(datos.academiaId, async (cliente) => {
    const usuario = await cliente.query<{ id: string }>(
      `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
       VALUES ($1::uuid, $2, $3, $4, 'ALUMNO'::rol_usuario, $5, true) RETURNING id::text AS id`,
      [datos.academiaId, persona.dni, persona.nombres, persona.apellidos, claveHash],
    );
    const alumno = await cliente.query<{ id: string }>(
      `INSERT INTO alumnos (academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, usuario_id, qr_token, qr_generado_en)
       VALUES ($1::uuid, $2, $3, $4, '1990-05-15'::date, '987654321', 'BASICO', 'ALUMNO_ACTIVO', $5::uuid, $6, now())
       RETURNING id::text AS id`,
      [
        datos.academiaId,
        persona.dni,
        persona.nombres,
        persona.apellidos,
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
    await cliente.query(
      `INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
       VALUES ($1::uuid, $2::uuid, 1, '18:00'::time, 'BASICO'::nivel_natacion)`,
      [datos.academiaId, matricula.rows[0]?.id],
    );
  });
  return persona;
}

test('b) la secretaria renueva dos meses con una rebaja, el administrador la ve en «Ajustes de monto» y el alumno ve «Pagado hasta»', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const datos = await sembrarAcademiaDeCobro();
  const { secretaria } = await recepcion(browser, datos);
  const { mes: enCurso } = await mesEnCursoDe(secretaria, datos.nombreCorto);
  const alumno = await sembrarAlumnoAlDia(datos, enCurso);
  const siguiente = sumar(enCurso, 1);

  // 1. Desde la ficha: la oferta propone el mes siguiente; dos meses con S/ 100 de rebaja.
  await secretaria.goto('/panel/alumnos');
  await secretaria.getByLabel('Buscar por DNI o nombre').fill(alumno.dni);
  await secretaria.getByRole('button', { name: 'Buscar', exact: true }).click();
  await secretaria
    .getByRole('list', { name: 'Alumnos encontrados' })
    .getByRole('link', { name: new RegExp(alumno.apellidos) })
    .click();
  const seccion = secretaria.getByRole('region', { name: 'Mensualidad' });
  await expect(seccion).toContainText(`Pagado hasta el ${finDe(enCurso)}.`);
  await seccion.getByRole('button', { name: 'Renovar', exact: true }).click();
  const dialogo = secretaria.getByRole('dialog', { name: 'Renovar la mensualidad' });
  await expect(dialogo.getByLabel('¿Desde qué mes?')).toHaveValue(texto(siguiente));
  await dialogo.getByLabel('¿Cuántos meses?').selectOption('2');
  await expect(dialogo.getByText(`2 meses · ${periodo(siguiente, 2)}`)).toBeVisible();
  await dialogo.getByRole('button', { name: 'Cambiar el monto' }).click();
  await dialogo.getByLabel('Monto a cobrar (S/)').fill('700');
  await dialogo.getByLabel('Motivo del cambio').fill('Rebaja por pagar dos meses');
  await verificarSinDesplazamientoHorizontal(secretaria);
  await dialogo.getByRole('button', { name: 'Cobrar S/ 700.00', exact: true }).click();
  await expect(secretaria.getByRole('dialog', { name: 'Renovación registrada' })).toContainText('S/ 700.00');
  await secretaria.getByRole('dialog').getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(seccion).toContainText(`Pagado hasta el ${finDe(sumar(enCurso, 2))}.`);

  // 2. El administrador la ve en el reporte de ajustes, con la rebaja.
  const administrador = await nuevaPagina(browser);
  await ingresarYCambiarClave(administrador, datos.nombreCorto, datos.administrador.dni, clave());
  await administrador.goto('/panel/reportes');
  await administrador.getByLabel('Reporte', { exact: true }).selectOption({ label: 'Ajustes de monto' });
  await administrador.getByRole('button', { name: 'Ver reporte' }).click();
  const reporte = administrador.getByRole('main');
  await expect(reporte).toContainText('Rebaja por pagar dos meses');
  await expect(reporte).toContainText(`${alumno.apellidos}`);
  await expect(reporte).toContainText('S/ 100.00');

  // 3. El alumno, en el celular.
  const panel = await nuevaPagina(browser, 360, 780);
  await ingresarYCambiarClave(panel, datos.nombreCorto, alumno.dni, clave());
  await expect(panel.getByRole('region', { name: 'Mi mensualidad' })).toContainText(
    `Pagado hasta el ${finDe(sumar(enCurso, 2))}.`,
  );
  await verificarSinDesplazamientoHorizontal(panel);
});

test('c) rechazar un Yape de varios meses deja el lugar para otra persona', async ({ browser }) => {
  test.setTimeout(240_000);
  const datos = await sembrarAcademiaDeCobro();
  // Un solo lugar a las 18:00: la primera persona lo ocupa en los tres meses.
  await conLaAcademia(datos.academiaId, async (cliente) => {
    await cliente.query(
      `UPDATE cupos_por_hora SET cupo = 1 WHERE academia_id = $1::uuid AND hora_inicio = '18:00'::time`,
      [datos.academiaId],
    );
  });
  const { secretaria, cookie } = await recepcion(browser, datos);
  const primera: Persona = { nombres: 'Lucía', apellidos: 'Herrera Campos', dni: dniInventado() };
  const segunda: Persona = { nombres: 'Diego', apellidos: 'Rojas Vega', dni: dniInventado() };

  const publico = await nuevaPagina(browser, 360, 780);
  await conCookieDeRecepcion(publico, cookie);
  const { mes: enCurso } = await mesEnCursoDe(publico, datos.nombreCorto);
  // Los meses futuros se pueden elegir cualquier día del mes.
  const desde = sumar(enCurso, 1);
  await hastaElPlan(publico, datos, primera);
  await elegirMesesYHorario(publico, desde, enCurso, 3);
  const codigo = await enviarYTomarElCodigo(publico);
  await subirYape(publico, '1200.00');

  // Mientras está en revisión, la segunda persona no puede tomar el lugar en ninguno de esos meses.
  const otro = await nuevaPagina(browser, 360, 780);
  await conCookieDeRecepcion(otro, cookie);
  await hastaElPlan(otro, datos, segunda);
  await elegirMesesYHorario(otro, desde, enCurso, 3);
  const hora = otro.getByRole('radio', { name: /^18:00 a 19:00/ });
  await expect(hora).toBeDisabled();
  await expect(otro.getByText(/^Llena en /)).toBeVisible();

  // La secretaria rechaza y el lugar queda libre.
  await secretaria.goto('/panel/pagos');
  await secretaria.getByRole('button', { name: `Rechazar el pago de la solicitud ${codigo}` }).click();
  const dialogo = secretaria.getByRole('dialog', { name: `Rechazar el pago: ${codigo}` });
  await dialogo.getByLabel(/Motivo/).fill('El comprobante no corresponde');
  await dialogo.getByRole('button', { name: /^Rechazar/ }).click();
  await expect(secretaria.getByRole('article', { name: `Pago de la solicitud ${codigo}` })).toHaveCount(0, {
    timeout: 15_000,
  });

  // Otra pestaña, sin el borrador de la anterior.
  const despues = await nuevaPagina(browser, 360, 780);
  await conCookieDeRecepcion(despues, cookie);
  await hastaElPlan(despues, datos, segunda);
  await elegirMesesYHorario(despues, desde, enCurso, 3);
  const libre = despues.getByRole('radio', { name: /^18:00 a 19:00/ });
  await expect(libre).toBeEnabled();
  await libre.check();
  await enviarYTomarElCodigo(despues);
});
