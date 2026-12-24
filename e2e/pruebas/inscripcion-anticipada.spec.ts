// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): sin domingo y con las horas de 06:00 a 20:00. No cambia lo que comprueban las pruebas que la usan.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 23, 31 y 41; D-43 punto 9): las clases se siembran sin aforo, el horario se elige por día y hora y el cupo es por hora. No cambia lo que comprueba.
// Actualizada por la 038c (spec 038-cupo-por-hora, criterio 44; D-43 punto 5, aprobada por Bryan el 22/12/2026): la oferta de M también trae el plan que empieza en M+1, con solo ese mes en sus `meses`.
// Actualizada por la 038c (spec 038-cupo-por-hora, criterios 45 y 48; D-43): el mes se pregunta después del plan, ya no en «¿Desde cuándo?». No cambia lo que comprueba.
import { randomBytes, randomUUID } from 'node:crypto';
import { type APIRequestContext, expect, test } from '@playwright/test';
import { dniInventado, ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { llamar } from '../capturas/sembrar';
import { elegirAQuien } from '../utilidades/inscripcion';
import { sembrarDescuentos } from '../utilidades/sembrar-descuentos';
import { conLaAcademia } from '../utilidades/sembrar-evaluaciones';

// Historia 031b, criterio 26 (D-40): abrir el mes siguiente, inscribir y cobrar, de punta a punta, con el reloj real.
//   1. El administrador crea un plan «Verano» y tres clases de 19:00 que se dictan desde el mes siguiente (M+1), y abre la inscripción de M+1 desde hoy en «Inscripción anticipada».
//   2. El formulario público, con el plan elegido, ya pregunta el mes con los dos meses y la fecha límite; la oferta de M+1 trae el plan nuevo con la hora abierta, y en la de M sale solo con M+1 en sus `meses`.
//   3. Un cliente se inscribe a una clase vigente desde M+1 (con la sesión del administrador, que es la recepción: no gasta el presupuesto de 10 envíos públicos por hora de la corrida).
//   4. La secretaria abre su caja y cobra en efectivo la inscripción: la persona queda ALUMNO_ACTIVO con la mensualidad de M+1 y todo se ve sin desbordar a 360 px.
// Cada corrida siembra su propia academia (`sembrarDescuentos`). Si la corrida cae en los últimos días del mes, M+1 ya está abierto por la ventana de renovación y no se muestra «Abrir hoy».

const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;
const NOMBRE_MES = [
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

/** Hoy en Lima como `AAAA-MM-DD`, sin depender de la zona del proceso. */
function hoyEnLima(): string {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date())
      .map((parte) => [parte.type, parte.value]),
  );
  return `${partes['year']}-${partes['month']}-${partes['day']}`;
}

function mesSiguiente(mes: string): string {
  const [anio = 0, numero = 1] = mes.split('-').map(Number);
  return numero === 12 ? `${anio + 1}-01` : `${anio}-${String(numero + 1).padStart(2, '0')}`;
}

function ultimoDia(mes: string): string {
  const [anio = 0, numero = 1] = mes.split('-').map(Number);
  return `${mes}-${String(new Date(Date.UTC(anio, numero, 0)).getUTCDate()).padStart(2, '0')}`;
}

/** `d/MM` como lo escribe la web ("5/12", "27/12"). */
function diaYMes(fecha: string): string {
  const [, mes, dia] = fecha.split('-');
  return `${Number(dia)}/${mes}`;
}

interface Formulario {
  mes: string;
  planes: { id: string; nombre: string; vecesPorSemana: number; meses: string[] }[];
  horas: { diaSemana: number; horaInicio: string; cuposRestantes: number }[];
  consentimientos: { version: string };
}

interface MesesInscripcion {
  hoy: string;
  meses: { mes: string; fechaInicio: string; inscripcionHasta: string }[];
  aperturaMesSiguiente: string | null;
}

async function leerMeses(request: APIRequestContext, nombreCorto: string): Promise<MesesInscripcion> {
  return llamar<MesesInscripcion>(request.get(`/api/a/${nombreCorto}/inscripcion/meses`), 'meses de inscripción');
}

async function leerFormulario(request: APIRequestContext, nombreCorto: string, mes: string): Promise<Formulario> {
  return llamar<Formulario>(request.get(`/api/a/${nombreCorto}/inscripcion?mes=${mes}`), `formulario de ${mes}`);
}

test('el administrador abre el mes siguiente, un cliente se inscribe a una clase que se dicta desde entonces y recepción cobra en efectivo', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const datos = await sembrarDescuentos();
  const hoy = hoyEnLima();
  const mes = hoy.slice(0, 7);
  const siguiente = mesSiguiente(mes);
  const nombreDelSiguiente = NOMBRE_MES[Number(siguiente.slice(5, 7)) - 1];

  const contextoAdmin = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
  });
  const administrador = await contextoAdmin.newPage();
  await ingresarYCambiarClave(administrador, datos.nombreCorto, datos.administrador.dni, clave());

  // 1a. El plan «Verano» (de 19:00, desde M+1) y tres clases que se dictan desde M+1, con el entrenador de la academia.
  const usuarios = await llamar<{ usuarios: { id: string; rol: string }[] }>(
    administrador.request.get('/api/usuarios'),
    'usuarios',
  );
  const entrenadorId = usuarios.usuarios.find((usuario) => usuario.rol === 'ENTRENADOR')?.id;
  expect(entrenadorId, 'la academia sembrada tiene un entrenador').toBeTruthy();
  await llamar(
    administrador.request.post('/api/planes', {
      data: {
        nombre: 'Verano E2E',
        vecesPorSemana: 1,
        clasesPorMes: 4,
        precio: '150.00',
        diasPermitidos: [1, 2, 3, 4, 5, 6],
        franjasPermitidas: ['19:00'],
        nivelesAplicables: ['BASICO'],
        vigenciaInicio: `${siguiente}-01`,
      },
    }),
    'plan Verano',
  );
  await llamar(
    administrador.request.post('/api/clases/lote', {
      data: {
        nivel: 'BASICO',
        diasSemana: [1, 3, 5],
        horaInicio: '19:00',
        entrenadorId,
        vigenciaInicio: siguiente,
      },
    }),
    'clases de Verano',
  );

  // El cupo de las 19:00 es de toda la piscina en esa hora: sin escribirlo, la hora está cerrada (038b).
  await llamar(
    administrador.request.put('/api/configuracion/cupos-por-hora', {
      data: { cupos: [{ horaInicio: '19:00', cupo: 20 }] },
    }),
    'cupo de las 19:00',
  );

  // 1b. Antes de abrir, la inscripción no ofrece M+1 (salvo que la corrida caiga dentro de la ventana de renovación).
  const antes = await leerMeses(administrador.request, datos.nombreCorto);
  if (antes.aperturaMesSiguiente !== null) expect(antes.meses.map((m) => m.mes)).toEqual([mes]);

  // 1c. El administrador abre M+1 desde hoy en «Inscripción anticipada».
  await administrador.goto('/panel/clases');
  const seccion = administrador.getByRole('region', { name: 'Inscripción anticipada' });
  await expect(seccion).toBeVisible();
  const tarjeta = seccion.getByRole('article', { name: new RegExp(`Inscripción anticipada de ${nombreDelSiguiente}`) });
  await expect(tarjeta).toBeVisible();
  await verificarSinDesplazamientoHorizontal(administrador);
  const abrirHoy = tarjeta.getByRole('button', { name: 'Abrir hoy' });
  if (await abrirHoy.isVisible()) {
    await abrirHoy.click();
    await expect(tarjeta).toContainText(`Abiertas desde el ${diaYMes(hoy)}.`);
    await expect(tarjeta.getByRole('button', { name: 'Quitar apertura' })).toBeVisible();
  } else {
    await expect(tarjeta).toContainText('Abiertas desde el');
  }
  await verificarSinDesplazamientoHorizontal(administrador);

  // 2. El formulario público, con el plan elegido, pregunta el mes con la fecha límite; la oferta de M+1 trae el plan nuevo con la hora abierta, y en la de M sale solo con M+1 en sus `meses`.
  const despues = await leerMeses(administrador.request, datos.nombreCorto);
  expect(despues.meses.map((m) => m.mes)).toEqual([mes, siguiente]);
  expect(despues.aperturaMesSiguiente).toBeNull();
  expect(despues.meses[1]?.inscripcionHasta).toBe(ultimoDia(mes));
  const ofertaDeM = await leerFormulario(administrador.request, datos.nombreCorto, mes);
  expect(ofertaDeM.planes.find((plan) => plan.nombre === 'Verano E2E')?.meses).toEqual([siguiente]);
  const ofertaDeSiguiente = await leerFormulario(administrador.request, datos.nombreCorto, siguiente);
  const verano = ofertaDeSiguiente.planes.find((plan) => plan.nombre === 'Verano E2E');
  expect(verano, 'el plan Verano se ofrece para M+1').toBeTruthy();
  const horasDeVerano = ofertaDeSiguiente.horas.filter((hora) => hora.horaInicio === '19:00');
  expect(horasDeVerano.map((hora) => hora.diaSemana).sort()).toEqual([1, 2, 3, 4, 5, 6]);
  expect(horasDeVerano.every((hora) => hora.cuposRestantes === 20)).toBe(true);

  const publica = await browser.newPage({ baseURL: test.info().project.use.baseURL as string, locale: 'es-PE' });
  await publica.goto(`/a/${datos.nombreCorto}/inscripcion`);
  const botonSiguiente = publica.getByRole('button', { name: 'Siguiente', exact: true });
  await elegirAQuien(publica, 'MAYOR');
  await botonSiguiente.click();
  await publica.getByLabel('Nombres', { exact: true }).fill('Valentina Isabel');
  await publica.getByLabel('Apellidos', { exact: true }).fill('Núñez Campos');
  await publica.getByLabel('DNI', { exact: true }).fill(dniInventado());
  await publica.getByLabel('Fecha de nacimiento').fill('1994-06-15');
  await publica.getByLabel('Celular', { exact: true }).fill('987654321');
  await botonSiguiente.click();
  await publica.getByLabel('Tipo de sangre').selectOption({ index: 1 });
  await publica.getByLabel('Nombre del contacto').fill('Marta Huamán Rojas');
  await publica.getByLabel('Celular del contacto').fill('988777666');
  await botonSiguiente.click();
  await publica.getByLabel('Nivel', { exact: true }).selectOption('BASICO');
  await publica.getByRole('radio', { name: new RegExp(datos.plan.nombre) }).check();
  await expect(publica.getByRole('radio', { name: /desde hoy/ })).toBeVisible();
  await expect(publica.getByRole('radio', { name: / completo/ })).toBeVisible();
  await expect(
    publica.getByText(`Puedes elegir ${nombreDelSiguiente} hasta el ${diaYMes(ultimoDia(mes))}.`),
  ).toBeVisible();
  await verificarSinDesplazamientoHorizontal(publica);
  await publica.close();

  // 3. Un cliente se inscribe al lunes a las 19:00 de Verano para M+1 (la sesión del administrador es la recepción: no suma en el límite público de envíos).
  const horario = [{ diaSemana: 1, horaInicio: '19:00' }];
  const cotizacion = await llamar<{ cotizacion: { monto: string; fechaInicio: string; esProporcional: boolean } }>(
    administrador.request.post(`/api/a/${datos.nombreCorto}/inscripcion/cotizacion`, {
      data: { planId: verano?.id, nivel: 'BASICO', horario, mes: siguiente },
    }),
    'cotización de M+1',
  );
  expect(cotizacion.cotizacion).toMatchObject({
    monto: '150.00',
    fechaInicio: `${siguiente}-01`,
    esProporcional: false,
  });
  const dniDelCliente = dniInventado();
  const creada = await llamar<{ solicitud: { codigo: string } }>(
    administrador.request.post(`/api/a/${datos.nombreCorto}/inscripcion`, {
      data: {
        claveIdempotencia: randomUUID(),
        alumno: {
          nombres: 'Valentina Isabel',
          apellidos: 'Núñez Campos',
          dni: dniDelCliente,
          fechaNacimiento: '1994-06-15',
          telefono: '987654321',
          nivel: 'BASICO',
        },
        fichaMedica: {
          tipoSangre: 'O_POSITIVO',
          contactoEmergencia: { nombre: 'Marta Huamán Rojas', telefono: '988777666' },
        },
        inscripcion: {
          planId: verano?.id,
          horario,
          mes: siguiente,
          montoMostrado: cotizacion.cotizacion.monto,
        },
        consentimientos: {
          version: ofertaDeSiguiente.consentimientos.version,
          datosPersonales: true,
          deslinde: true,
        },
      },
    }),
    'inscripción a M+1',
  );
  const codigo = creada.solicitud.codigo;

  // 4. La secretaria abre su caja y cobra en efectivo.
  const contextoSecretaria = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
  });
  const secretaria = await contextoSecretaria.newPage();
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
  await secretaria.goto('/panel/caja');
  await secretaria.getByLabel('Monto inicial (S/)').fill('100');
  await secretaria.getByRole('button', { name: 'Abrir caja' }).click();
  await expect(secretaria.getByText('Caja abierta con S/ 100.00.')).toBeVisible();

  await secretaria.goto('/panel/solicitudes');
  const solicitud = secretaria.getByRole('article', { name: `Solicitud ${codigo}` });
  await expect(solicitud).toContainText('150.00');
  await solicitud.getByRole('button', { name: `Cobrar en efectivo la solicitud ${codigo}` }).click();
  const cobro = secretaria.getByRole('dialog', { name: `Cobrar en efectivo: ${codigo}` });
  await cobro.getByRole('button', { name: 'Cobrar S/ 150.00' }).click();
  await expect(secretaria.getByRole('dialog', { name: `Cobro registrado: ${codigo}` })).toContainText('en efectivo');
  await verificarSinDesplazamientoHorizontal(secretaria);

  // La persona quedó como ALUMNO_ACTIVO con la mensualidad de M+1 vigente, aunque todavía estemos en M.
  const alumno = await conLaAcademia(datos.academiaId, async (cliente) =>
    cliente.query<{ estado: string; anio: number; mes: number; estado_matricula: string; clases_totales: number }>(
      `SELECT a.estado::text AS estado, m.anio::int AS anio, m.mes::int AS mes, m.estado::text AS estado_matricula, m.clases_totales::int AS clases_totales
         FROM alumnos a JOIN matriculas m ON m.academia_id = a.academia_id AND m.alumno_id = a.id
        WHERE a.academia_id = $1::uuid AND a.dni = $2`,
      [datos.academiaId, dniDelCliente],
    ),
  );
  expect(alumno.rows).toHaveLength(1);
  expect(alumno.rows[0]).toMatchObject({
    estado: 'ALUMNO_ACTIVO',
    anio: Number(siguiente.slice(0, 4)),
    mes: Number(siguiente.slice(5, 7)),
    estado_matricula: 'VIGENTE',
  });

  await contextoAdmin.close();
  await contextoSecretaria.close();
});
