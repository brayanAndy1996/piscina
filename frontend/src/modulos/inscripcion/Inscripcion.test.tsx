import {
  CABECERA_TOKEN_SOLICITUD,
  FOTO_TAMANO_MAXIMO,
  textosConsentimiento,
  VERSION_CONSENTIMIENTOS,
  periodoDeMeses,
} from '@aquagestion/contratos';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  archivoDePrueba,
  error,
  llamadas,
  type Manejador,
  mostrar,
  peticiones,
  simularApi,
  sesionDe,
  simularUrlLocal,
} from '../../pruebas-api';

// Spec 005, criterio 43 (005a): el formulario público de inscripción por pasos, con los esquemas compartidos, la cotización, la clave de
// idempotencia, el envío y el manejo de cada 409; spec 038c, criterios 45 a 49: a quién se inscribe, el orden de los pasos y el plan con su
// mes. La API se simula; los criterios de la API los prueba el backend.

const NOMBRE = 'Academia de Natación Los Delfines';
const TELEFONO = '987654321';
const P2 = 'a1111111-1111-4111-8111-111111111111';
const P3 = 'a2222222-2222-4222-8222-222222222222';
const TOKEN = 'dUg8U3s15Gr1QAQy0Rjl0cG5bd86JkGqUa__duZr1Ew';

const PLAN_2 = {
  id: P2,
  nombre: 'Plan 2 veces',
  vecesPorSemana: 2,
  clasesPorMes: 8,
  duracionMinutos: 60,
  precio: '90.00',
  diasPermitidos: [1, 3, 5],
  franjasPermitidas: ['17:00', '18:00'],
  nivelesAplicables: ['BASICO', 'INTERMEDIO'],
  vigenciaInicio: null,
  meses: ['2026-11'],
};
const PLAN_3 = {
  ...PLAN_2,
  id: P3,
  nombre: 'Plan 3 veces',
  vecesPorSemana: 3,
  clasesPorMes: 12,
  precio: '210.00',
  franjasPermitidas: ['18:00'],
  nivelesAplicables: ['BASICO'],
};

/** Los dos planes con sus meses de inscripción. */
function planesDe(mesesDelPlan: string[]) {
  return [PLAN_2, PLAN_3].map((plan) => ({ ...plan, meses: mesesDelPlan }));
}

/** Los lugares de un día y una hora abiertos (038b): el cupo es de toda la piscina, sin nivel ni clase. */
function hora(diaSemana: number, horaInicio: string, cuposRestantes = 12) {
  return { diaSemana, horaInicio, cuposRestantes };
}

const HORAS = [
  hora(1, '17:00', 5),
  hora(1, '18:00', 1),
  hora(3, '17:00', 8),
  hora(3, '18:00'),
  hora(5, '17:00'),
  hora(5, '18:00'),
  // Fuera de la franja y fuera de los días de los planes: no se ofrecen.
  hora(1, '19:00'),
  hora(2, '17:00'),
];

/** Lo que se envía con `elegirPlanDeDos`: lunes y miércoles a las 17:00. */
const HORARIO = [
  { diaSemana: 1, horaInicio: '17:00' },
  { diaSemana: 3, horaInicio: '17:00' },
];

function oferta(extra: Record<string, unknown> = {}) {
  return {
    academia: { nombre: NOMBRE, telefono: TELEFONO },
    mes: '2026-11',
    hoy: '2026-11-20',
    planes: [PLAN_2, PLAN_3],
    horas: HORAS,
    consentimientos: {
      version: VERSION_CONSENTIMIENTOS,
      textos: textosConsentimiento(NOMBRE, { menor: false }),
      textosMenor: textosConsentimiento(NOMBRE, { menor: true }),
    },
    ...extra,
  };
}

const COTIZACION = {
  periodo: periodoDeMeses('2026-11'),
  fechaInicio: '2026-11-20',
  fechaFin: '2026-11-30',
  clasesRestantes: 3,
  clasesTotales: 3,
  clasesPorMes: 8,
  precioPlan: '90.00',
  monto: '34.00',
};

const COTIZACION_DICIEMBRE = {
  periodo: periodoDeMeses('2026-12'),
  fechaInicio: '2026-12-01',
  fechaFin: '2026-12-31',
  clasesRestantes: 8,
  clasesTotales: 8,
  clasesPorMes: 8,
  precioPlan: '90.00',
  monto: '90.00',
};

const CREADA = {
  solicitud: {
    codigo: 'AQ-7F3K9X',
    token: TOKEN,
    enlace: `/a/delfines/solicitud/${TOKEN}`,
    estado: 'PENDIENTE_PAGO',
    reservaVenceEn: '2026-11-21T20:30:00.000Z',
    cotizacion: COTIZACION,
  },
};

const CREADA_DICIEMBRE = {
  solicitud: { ...CREADA.solicitud, reservaVenceEn: '2026-11-28T15:00:00.000Z', cotizacion: COTIZACION_DICIEMBRE },
};

const GET_ACADEMIA = 'GET /api/a/delfines';
const GET_MESES = 'GET /api/a/delfines/inscripcion/meses';
const GET_OFERTA = 'GET /api/a/delfines/inscripcion?mes=2026-11';
const GET_OFERTA_DICIEMBRE = 'GET /api/a/delfines/inscripcion?mes=2026-12';
const POST_COTIZACION = 'POST /api/a/delfines/inscripcion/cotizacion';
const POST_ENVIO = 'POST /api/a/delfines/inscripcion';
const PUT_FOTO = 'PUT /api/a/delfines/solicitudes/foto';

/** Los meses de inscripción: con la ventana cerrada, solo el mes en curso; el 26/11 de 2026 con 5 días, también diciembre. */
function meses(extra: Record<string, unknown> = {}) {
  return {
    hoy: '2026-11-20',
    meses: [{ mes: '2026-11', fechaInicio: '2026-11-20', inscripcionHasta: '2026-11-30' }],
    aperturaMesSiguiente: '2026-11-26',
    ...extra,
  };
}

function servidor(extra: Record<string, Manejador> = {}) {
  return simularApi({
    [GET_MESES]: () => ({ estado: 200, cuerpo: meses() }),
    [GET_ACADEMIA]: () => ({
      estado: 200,
      cuerpo: { nombreCorto: 'delfines', nombre: NOMBRE, telefono: TELEFONO },
    }),
    [GET_OFERTA]: () => ({ estado: 200, cuerpo: oferta() }),
    [POST_COTIZACION]: () => ({ estado: 200, cuerpo: { cotizacion: COTIZACION } }),
    [POST_ENVIO]: () => ({ estado: 201, cuerpo: CREADA }),
    [PUT_FOTO]: () => ({ estado: 204 }),
    ...extra,
  });
}

let urls: ReturnType<typeof simularUrlLocal>;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  urls = simularUrlLocal();
});

// --- Ayudas para recorrer los pasos -------------------------------------------------------------------------------------------------

function escribir(etiqueta: string, valor: string) {
  fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } });
}

const PRIMER_PASO = '¿A quién inscribes?';

/** Responde a quién se inscribe y queda en el paso que sigue: «Apoderado» para un menor y los datos para un mayor (038c, criterio 45). */
async function abrir(quien: 'MENOR' | 'MAYOR' = 'MAYOR', opciones: Parameters<typeof userEvent.setup>[0] = {}) {
  const user = userEvent.setup(opciones);
  mostrar('/a/delfines/inscripcion');
  await screen.findByRole('heading', { name: PRIMER_PASO });
  await user.click(
    screen.getByLabelText(quien === 'MENOR' ? 'A un menor de edad' : /A mí|A una persona mayor de edad/),
  );
  await siguiente(user, quien === 'MENOR' ? 'Apoderado' : 'Datos personales del alumno');
  return user;
}

async function siguiente(user: ReturnType<typeof userEvent.setup>, titulo: string) {
  await user.click(screen.getByRole('button', { name: 'Siguiente' }));
  await screen.findByRole('heading', { name: titulo });
}

async function llenarDatos(user: ReturnType<typeof userEvent.setup>, fecha: string, titulo: string) {
  escribir('Nombres', 'Lucía Fernanda');
  escribir('Apellidos', 'Prado Quispe');
  escribir('DNI', '45678912');
  escribir('Fecha de nacimiento', fecha);
  escribir('Celular', '987 654 321');
  await siguiente(user, titulo);
}

async function llenarFicha(user: ReturnType<typeof userEvent.setup>, titulo: string) {
  await user.selectOptions(screen.getByLabelText('Tipo de sangre (opcional)'), 'O_POSITIVO');
  escribir('Nombre del contacto', 'Marta Prado');
  escribir('Celular del contacto', '955443322');
  await siguiente(user, titulo);
}

async function llenarApoderado(user: ReturnType<typeof userEvent.setup>) {
  escribir('Nombres del apoderado', 'Marta');
  escribir('Apellidos del apoderado', 'Quispe Rojas');
  escribir('DNI del apoderado', '41234567');
  escribir('Celular del apoderado', '955443322');
  await user.selectOptions(screen.getByLabelText('Parentesco'), 'MADRE');
  await siguiente(user, 'Datos personales del alumno');
}

async function marcarDia(user: ReturnType<typeof userEvent.setup>, dia: string) {
  await user.click(screen.getByRole('checkbox', { name: dia }));
}

/** La hora de todos los días (con «Días» completos). */
function radioDeHora(horario: RegExp) {
  return screen.getByRole('radio', { name: horario });
}

/** Plan de 2 veces, nivel Básico, lunes y miércoles a las 17:00. */
async function elegirPlanDeDos(user: ReturnType<typeof userEvent.setup>) {
  await user.selectOptions(screen.getByLabelText('Nivel'), 'BASICO');
  await user.click(screen.getByLabelText(/Plan 2 veces/));
  await marcarDia(user, 'Lunes');
  await marcarDia(user, 'Miércoles');
  await user.click(radioDeHora(/17:00 a 18:00/));
}

/** Del paso del plan al resumen, pasando por el paso de la foto (opcional) sin elegir ninguna. */
async function pasarPorLaFotoAlResumen(user: ReturnType<typeof userEvent.setup>) {
  await siguiente(user, 'Foto (opcional)');
  await siguiente(user, 'Resumen y confirmación');
}

/** Recorre el formulario de una persona mayor de edad hasta el resumen. */
async function llegarAlResumen(user: ReturnType<typeof userEvent.setup>) {
  await llenarDatos(user, '2000-05-10', 'Ficha médica');
  await llenarFicha(user, 'Plan y horario');
  await elegirPlanDeDos(user);
  await pasarPorLaFotoAlResumen(user);
}

async function aceptarYEnviar(user: ReturnType<typeof userEvent.setup>, boton = 'Enviar inscripción') {
  await user.click(screen.getByLabelText(/Acepto el tratamiento de datos personales/));
  await user.click(screen.getByLabelText(/Acepto el deslinde de responsabilidad/));
  await user.click(screen.getByRole('button', { name: boton }));
}

function cuerpoDeEnvio(api: ReturnType<typeof simularApi>, posicion = 0) {
  return llamadas(api, POST_ENVIO)[posicion] as Record<string, unknown>;
}

function diferido() {
  let resolver: () => void = () => undefined;
  const promesa = new Promise<void>((resolve) => {
    resolver = resolve;
  });
  return { promesa, resolver };
}

// ---------------------------------------------------------------------------------------------------------------------------------

describe('Formulario de inscripción: pasos y validación (criterio 43)', () => {
  it('muestra el nombre y el teléfono de la academia y empieza por a quién se inscribe (038c, criterio 45)', async () => {
    servidor();
    mostrar('/a/delfines/inscripcion');
    await screen.findByRole('heading', { name: PRIMER_PASO });
    expect(screen.getByText(NOMBRE)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: TELEFONO })).toHaveAttribute('href', `tel:${TELEFONO}`);
    expect(screen.getByText('Paso 1 de 6')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'A un menor de edad' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'A mí (soy mayor de edad)' })).not.toBeChecked();
    expect(screen.queryByText(/¿Desde cuándo\?/)).not.toBeInTheDocument();
  });

  it('valida cada paso con los esquemas compartidos y no avanza con datos inválidos', async () => {
    servidor();
    const user = await abrir();
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getAllByText('Este dato es obligatorio.')).toHaveLength(5);
    expect(screen.getByRole('heading', { name: 'Datos personales del alumno' })).toBeInTheDocument();

    escribir('Nombres', 'Lucía');
    escribir('Apellidos', 'Prado');
    escribir('DNI', '1234');
    escribir('Fecha de nacimiento', '2000-05-10');
    escribir('Celular', '812345678');
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByText('El DNI debe tener exactamente 8 dígitos.')).toBeInTheDocument();
    expect(screen.getByText('El celular debe tener 9 dígitos y empezar con 9.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Datos personales del alumno' })).toBeInTheDocument();
  });

  it('una fecha de nacimiento futura se rechaza con la fecha de hoy que dio la API', async () => {
    servidor();
    const user = await abrir();
    escribir('Nombres', 'Lucía');
    escribir('Apellidos', 'Prado');
    escribir('DNI', '45678912');
    escribir('Fecha de nacimiento', '2026-11-21');
    escribir('Celular', '987654321');
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByText('La fecha de nacimiento no puede ser futura.')).toBeInTheDocument();
  });

  it('exige los datos del apoderado de un menor; el DNI repetido se avisa en los datos del alumno (038c, criterio 47)', async () => {
    servidor();
    const user = await abrir('MENOR');
    expect(screen.getByText(/menor de 18 años/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getAllByText('Este dato es obligatorio.').length).toBeGreaterThanOrEqual(4);
    expect(screen.getByText('Elige una opción.')).toBeInTheDocument();

    await llenarApoderado(user);
    escribir('Nombres', 'Lucía');
    escribir('Apellidos', 'Prado');
    escribir('DNI', '41234567');
    escribir('Fecha de nacimiento', '2014-05-10');
    escribir('Celular', '987654321');
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(
      screen.getByText('Este DNI es el del apoderado. Escribe el DNI de la persona que se inscribe.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('DNI')).toHaveFocus();
    expect(screen.getByRole('heading', { name: 'Datos personales del alumno' })).toBeInTheDocument();
  });

  it('se pueden elegir solo los planes del nivel y, con los días completos, las horas abiertas del plan con el menor cupo de esos días', async () => {
    servidor();
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');

    // Sin nivel no hay planes. Con Avanzado se ven los dos, desactivados con su motivo.
    expect(screen.queryByLabelText(/Plan 2 veces/)).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Nivel'), 'AVANZADO');
    expect(screen.getByRole('radio', { name: /Plan 2 veces.*Para Básico e Intermedio/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /Plan 3 veces.*Para Básico/ })).toBeDisabled();
    expect(screen.getByText(/Por ahora no puedes elegir ningún plan de este nivel/)).toHaveTextContent(TELEFONO);

    // Intermedio: solo se puede el plan de 2 veces.
    await user.selectOptions(screen.getByLabelText('Nivel'), 'INTERMEDIO');
    expect(screen.getByRole('radio', { name: /Plan 2 veces/ })).toBeEnabled();
    expect(screen.getByRole('radio', { name: /Plan 3 veces/ })).toBeDisabled();

    // Básico: los dos planes. Con el de 2 veces, primero los días del plan (no el martes) y las horas esperan.
    await user.selectOptions(screen.getByLabelText('Nivel'), 'BASICO');
    expect(screen.getByLabelText(/Plan 3 veces/)).toBeEnabled();
    await user.click(screen.getByLabelText(/Plan 2 veces/));
    // Con un solo mes, se muestra sin preguntar (criterio 48).
    expect(screen.getByText('Noviembre, desde hoy')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /Noviembre/ })).not.toBeInTheDocument();
    expect(screen.getByText('Elige primero tus 2 días.')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Martes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /a 18:00/ })).not.toBeInTheDocument();

    await marcarDia(user, 'Lunes');
    await marcarDia(user, 'Miércoles');
    expect(radioDeHora(/17:00 a 18:00/)).toHaveAccessibleName(/5 cupos/);
    expect(radioDeHora(/18:00 a 19:00/)).toHaveAccessibleName(/1 cupo\b/);
    // La de las 19:00 está fuera de las franjas del plan. Sin sesión de recepción no hay horas distintas.
    expect(screen.queryByRole('radio', { name: /19:00 a 20:00/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Horas distintas por día/)).not.toBeInTheDocument();
  });

  it('elige tantos días como las veces por semana del plan, mostrando cuántos lleva, y una sola hora', async () => {
    servidor();
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await user.selectOptions(screen.getByLabelText('Nivel'), 'BASICO');
    await user.click(screen.getByLabelText(/Plan 2 veces/));
    expect(screen.getByText('Elegiste 0 de 2.')).toBeInTheDocument();

    await marcarDia(user, 'Lunes');
    expect(screen.getByText('Elegiste 1 de 2.')).toBeInTheDocument();
    await marcarDia(user, 'Miércoles');
    expect(screen.getByText('Elegiste 2 de 2.')).toBeInTheDocument();
    // Con los dos elegidos, el viernes ya no se puede marcar hasta quitar uno.
    expect(screen.getByRole('checkbox', { name: 'Viernes' })).toBeDisabled();
    await user.click(radioDeHora(/17:00 a 18:00/));
    await user.click(radioDeHora(/18:00 a 19:00/));
    expect(radioDeHora(/17:00 a 18:00/)).not.toBeChecked();
    expect(radioDeHora(/18:00 a 19:00/)).toBeChecked();
    await marcarDia(user, 'Miércoles');
    expect(screen.getByRole('checkbox', { name: 'Viernes' })).toBeEnabled();
    await marcarDia(user, 'Viernes');
    // La hora elegida sigue libre el viernes: se conserva.
    expect(radioDeHora(/18:00 a 19:00/)).toBeChecked();
  });

  it('si el día nuevo no tiene lugar a esa hora, la quita y lo dice', async () => {
    servidor({
      [GET_OFERTA]: () => ({
        estado: 200,
        cuerpo: oferta({ horas: [hora(1, '17:00'), hora(3, '17:00'), hora(5, '17:00', 0)] }),
      }),
    });
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await marcarDia(user, 'Miércoles');
    await marcarDia(user, 'Viernes');
    expect(screen.getByText(/Quitamos la hora porque ya no hay lugar: Viernes 17:00 a 18:00/)).toBeInTheDocument();
    expect(radioDeHora(/17:00 a 18:00/)).toBeDisabled();
    expect(radioDeHora(/17:00 a 18:00/)).toHaveAccessibleName(/Llena/);
    expect(radioDeHora(/17:00 a 18:00/)).not.toBeChecked();
  });

  it('un plan con tantos días permitidos como veces por semana ya los trae marcados', async () => {
    servidor();
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await user.selectOptions(screen.getByLabelText('Nivel'), 'BASICO');
    await user.click(screen.getByLabelText(/Plan 3 veces/));
    expect(screen.getByText('Elegiste 3 de 3.')).toBeInTheDocument();
    expect(radioDeHora(/18:00 a 19:00/)).toHaveAccessibleName(/1 cupo\b/);
  });

  it('un plan sin horarios abiertos lo dice con el teléfono y no deja seguir', async () => {
    servidor({ [GET_OFERTA]: () => ({ estado: 200, cuerpo: oferta({ horas: [] }) }) });
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await user.selectOptions(screen.getByLabelText('Nivel'), 'BASICO');
    await user.click(screen.getByLabelText(/Plan 2 veces/));
    expect(screen.getByText(/Este plan no tiene horarios abiertos por ahora/)).toHaveTextContent(TELEFONO);
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByRole('heading', { name: 'Plan y horario' })).toBeInTheDocument();
  });

  it('con una sola hora abierta en el plan, al completar los días ya va marcada; cada día es un grupo con su nombre', async () => {
    servidor({
      [GET_OFERTA]: () => ({ estado: 200, cuerpo: oferta({ horas: [hora(1, '18:00'), hora(3, '18:00')] }) }),
    });
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await user.selectOptions(screen.getByLabelText('Nivel'), 'BASICO');
    await user.click(screen.getByLabelText(/Plan 2 veces/));
    await user.click(within(screen.getByRole('group', { name: 'Lunes' })).getByRole('checkbox'));
    await user.click(within(screen.getByRole('group', { name: 'Miércoles' })).getByRole('checkbox'));
    expect(radioDeHora(/18:00 a 19:00/)).toBeChecked();
    await siguiente(user, 'Foto (opcional)');
  });

  it('pide el nivel, el plan, los días y la hora antes de seguir', async () => {
    servidor();
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByText('Elige tu nivel.')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Nivel'), 'BASICO');
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByText('Elige un plan.')).toBeInTheDocument();

    await user.click(screen.getByLabelText(/Plan 2 veces/));
    await marcarDia(user, 'Lunes');
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByText('Elige 2 días.')).toBeInTheDocument();
    await marcarDia(user, 'Miércoles');
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByText('Elige la hora.')).toBeInTheDocument();
  });

  it('cambiar el nivel o el plan limpia lo elegido', async () => {
    servidor();
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await user.click(screen.getByLabelText(/Plan 3 veces/));
    // Los días son los del plan nuevo y la hora de antes (17:00) ya no existe; la única que tiene va marcada.
    expect(screen.getByText('Elegiste 3 de 3.')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /17:00 a 18:00/ })).not.toBeInTheDocument();
    expect(radioDeHora(/18:00 a 19:00/)).toBeChecked();
    await user.selectOptions(screen.getByLabelText('Nivel'), 'INTERMEDIO');
    expect(screen.queryByText(/Elegiste/)).not.toBeInTheDocument();
  });
});

describe('Formulario de inscripción: cotización y envío (criterio 43)', () => {
  it('pide la cotización con el plan, el nivel y el horario, y muestra el monto en soles, el IGV y los consentimientos', async () => {
    const api = servidor();
    const user = await abrir();
    await llegarAlResumen(user);

    expect(llamadas(api, POST_COTIZACION)).toEqual([{ planId: P2, nivel: 'BASICO', horario: HORARIO, mes: '2026-11' }]);
    const monto = screen.getByRole('region', { name: 'Monto a pagar' });
    expect(within(monto).getByText('S/ 34.00')).toBeInTheDocument();
    expect(within(monto).getByText('El precio ya incluye IGV.')).toBeInTheDocument();
    expect(screen.getByText('Lucía Fernanda Prado Quispe')).toBeInTheDocument();
    expect(screen.getByText(textosConsentimiento(NOMBRE, { menor: false }).DATOS_PERSONALES)).toBeInTheDocument();
    expect(screen.getByText(textosConsentimiento(NOMBRE, { menor: false }).DESLINDE)).toBeInTheDocument();
    expect(screen.getByLabelText('Autorizo el uso de imagen (opcional)')).not.toBeChecked();
  });

  // 039, criterio 14: precio fijo, sin nada de proporcional.
  it.each([
    [1, 'queda 1 fecha'],
    [3, 'quedan 3 fechas'],
  ])(
    'con %i fecha(s) por delante dice que paga el mes completo, recibe las clases del plan y cuántas quedan',
    async (clasesRestantes, frase) => {
      servidor({
        [POST_COTIZACION]: () => ({
          estado: 200,
          cuerpo: {
            cotizacion: {
              ...COTIZACION,
              periodo: periodoDeMeses('2026-11'),
              fechaInicio: '2026-11-28',
              fechaFin: '2026-11-30',
              clasesRestantes,
              clasesTotales: 12,
              clasesPorMes: 12,
              precioPlan: '100.00',
              monto: '100.00',
            },
          },
        }),
      });
      const user = await abrir();
      await llegarAlResumen(user);
      const monto = screen.getByRole('region', { name: 'Monto a pagar' });
      expect(within(monto).getByText('S/ 100.00')).toBeInTheDocument();
      expect(monto).toHaveTextContent(
        `Pagas el mes completo y recibes las 12 clases del plan. En noviembre ${frase} de tu horario; consulta con la academia cómo recuperar las demás.`,
      );
      expect(monto).not.toHaveTextContent(/proporcional/i);
    },
  );

  it('con fechas suficientes en el mes no habla de recuperar clases', async () => {
    servidor({
      [POST_COTIZACION]: () => ({
        estado: 200,
        cuerpo: {
          cotizacion: { ...COTIZACION, clasesRestantes: 9, clasesTotales: 8, monto: '90.00' },
        },
      }),
    });
    const user = await abrir();
    await llegarAlResumen(user);
    const monto = screen.getByRole('region', { name: 'Monto a pagar' });
    expect(within(monto).getByText('S/ 90.00')).toBeInTheDocument();
    expect(monto).toHaveTextContent('Pagas el mes completo y recibes las 8 clases del plan.');
    expect(monto).not.toHaveTextContent(/recuperar|proporcional/i);
  });

  it('con un plan de una sola clase habla en singular', async () => {
    servidor({
      [POST_COTIZACION]: () => ({
        estado: 200,
        cuerpo: { cotizacion: { ...COTIZACION, clasesRestantes: 1, clasesTotales: 1, clasesPorMes: 1 } },
      }),
    });
    const user = await abrir();
    await llegarAlResumen(user);
    expect(screen.getByRole('region', { name: 'Monto a pagar' })).toHaveTextContent(
      'Pagas el mes completo y recibes la clase del plan.',
    );
  });

  // 039, criterio 7: no queda ningún campo de código en el formulario.
  it('el resumen no tiene campo de código de descuento y sí el comentario de los hermanos', async () => {
    servidor();
    const user = await abrir();
    await llegarAlResumen(user);
    expect(screen.queryByLabelText(/Código de descuento/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aplicar' })).not.toBeInTheDocument();
    expect(screen.getByText(/¿Inscribes a hermanos\?/)).toBeInTheDocument();
  });

  it('exige aceptar los dos consentimientos obligatorios; el de imagen es opcional', async () => {
    const api = servidor();
    const user = await abrir();
    await llegarAlResumen(user);
    await user.click(screen.getByRole('button', { name: 'Enviar inscripción' }));
    expect(screen.getByText('Debes aceptar el tratamiento de datos personales.')).toBeInTheDocument();
    expect(screen.getByText('Debes aceptar el deslinde de responsabilidad.')).toBeInTheDocument();
    expect(llamadas(api, POST_ENVIO)).toHaveLength(0);
  });

  it('envía el formulario con la clave de idempotencia, el mes y el monto de la cotización y la versión de los textos, y muestra el código y el enlace', async () => {
    const api = servidor();
    const user = await abrir();
    await llegarAlResumen(user);
    await aceptarYEnviar(user);

    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    const cuerpo = cuerpoDeEnvio(api);
    expect(cuerpo['claveIdempotencia']).toMatch(/^[0-9a-f-]{36}$/);
    expect(cuerpo['alumno']).toEqual({
      nombres: 'Lucía Fernanda',
      apellidos: 'Prado Quispe',
      dni: '45678912',
      fechaNacimiento: '2000-05-10',
      telefono: '987654321',
      nivel: 'BASICO',
    });
    expect(cuerpo['fichaMedica']).toEqual({
      tipoSangre: 'O_POSITIVO',
      contactoEmergencia: { nombre: 'Marta Prado', telefono: '955443322' },
    });
    expect(cuerpo['apoderado']).toBeUndefined();
    // La respuesta a «¿A quién inscribes?» no se envía (DT-11).
    expect(cuerpo).not.toHaveProperty('quien');
    expect(cuerpo['inscripcion']).toEqual({
      planId: P2,
      horario: HORARIO,
      mes: '2026-11',
      montoMostrado: '34.00',
    });
    expect(cuerpo['consentimientos']).toEqual({
      version: VERSION_CONSENTIMIENTOS,
      datosPersonales: true,
      deslinde: true,
      imagen: false,
    });

    expect(screen.getByText('AQ-7F3K9X')).toBeInTheDocument();
    expect(screen.getByText(`${window.location.origin}/a/delfines/solicitud/${TOKEN}`)).toBeInTheDocument();
    expect(screen.getByText(/Guarda tu código y tu enlace/)).toBeInTheDocument();
    // El cupo vence el 21/11 a las 15:30 en Lima (20:30 UTC).
    expect(screen.getByText(/21\/11\/2026 15:30/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver el seguimiento de mi solicitud' })).toHaveAttribute(
      'href',
      `/a/delfines/solicitud/${TOKEN}`,
    );
    // El token no se guarda en el navegador.
    expect(JSON.stringify({ ...localStorage })).not.toContain(TOKEN);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(TOKEN);
    expect(document.cookie).not.toContain(TOKEN);
  });

  it('copia el código y el enlace', async () => {
    servidor();
    const user = await abrir();
    await llegarAlResumen(user);
    await aceptarYEnviar(user);
    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });

    await user.click(screen.getByRole('button', { name: 'Copiar código' }));
    expect(await navigator.clipboard.readText()).toBe('AQ-7F3K9X');
    await user.click(screen.getByRole('button', { name: 'Copiar enlace' }));
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/a/delfines/solicitud/${TOKEN}`);
    expect(screen.getAllByText('Copiado').length).toBeGreaterThan(0);
  });

  it('un menor envía los datos del apoderado y ve los textos que acepta el apoderado', async () => {
    const api = servidor();
    const user = await abrir('MENOR');
    await llenarApoderado(user);
    await llenarDatos(user, '2014-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await pasarPorLaFotoAlResumen(user);
    expect(screen.getByText(textosConsentimiento(NOMBRE, { menor: true }).DATOS_PERSONALES)).toBeInTheDocument();
    await user.click(
      screen.getByLabelText(/Acepto, como padre, madre o apoderado, el tratamiento de datos personales/),
    );
    await user.click(screen.getByLabelText(/Acepto, como padre, madre o apoderado, el deslinde de responsabilidad/));
    await user.click(screen.getByRole('button', { name: 'Enviar inscripción' }));
    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    expect(cuerpoDeEnvio(api)['apoderado']).toEqual({
      nombres: 'Marta',
      apellidos: 'Quispe Rojas',
      dni: '41234567',
      telefono: '955443322',
      parentesco: 'MADRE',
    });
  });

  it('desactiva el envío mientras espera y un segundo clic no envía otra vez', async () => {
    const espera = diferido();
    const api = servidor({
      [POST_ENVIO]: async () => {
        await espera.promesa;
        return { estado: 201, cuerpo: CREADA };
      },
    });
    const user = await abrir();
    await llegarAlResumen(user);
    await aceptarYEnviar(user);
    const boton = await screen.findByRole('button', { name: 'Enviando…' });
    expect(boton).toBeDisabled();
    fireEvent.submit(boton.closest('form') as HTMLFormElement);
    await user.click(boton);
    expect(llamadas(api, POST_ENVIO)).toHaveLength(1);
    espera.resolver();
    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    expect(llamadas(api, POST_ENVIO)).toHaveLength(1);
  });

  it('un 400 del servidor marca el campo y lleva al paso que corresponde', async () => {
    servidor({
      [POST_ENVIO]: () =>
        error('SOLICITUD_INVALIDA', 400, { errores: [{ campo: 'alumno.dni', mensaje: 'El DNI no es válido.' }] }),
    });
    const user = await abrir();
    await llegarAlResumen(user);
    await aceptarYEnviar(user);
    await screen.findByRole('heading', { name: 'Datos personales del alumno' });
    expect(screen.getByText('El DNI no es válido.')).toBeInTheDocument();
    expect(screen.getByText('Revisa los datos marcados en rojo.')).toBeInTheDocument();
  });
});

describe('Formulario de inscripción: respuestas de la API que piden otra decisión (criterio 43)', () => {
  it('SIN_CUPO: dice qué día y hora se llenaron, los quita, vuelve a pedir la oferta y pide otra opción', async () => {
    let ofertas = 0;
    const api = servidor({
      [GET_OFERTA]: () => {
        ofertas += 1;
        // Al volver a pedirla, el lunes a las 17:00 ya no tiene lugar.
        return {
          estado: 200,
          cuerpo: oferta(
            ofertas > 1 ? { horas: HORAS.map((h) => (h === HORAS[0] ? { ...h, cuposRestantes: 0 } : h)) } : {},
          ),
        };
      },
      [POST_ENVIO]: () => error('SIN_CUPO', 409, { horas: [{ diaSemana: 1, horaInicio: '17:00' }] }),
    });
    const user = await abrir();
    await llegarAlResumen(user);
    await aceptarYEnviar(user);

    await screen.findByRole('heading', { name: 'Plan y horario' });
    expect(screen.getByText('Se llenó: Lunes 17:00 a 18:00. Elige otra opción.')).toBeInTheDocument();
    await waitFor(() => expect(llamadas(api, GET_OFERTA)).toHaveLength(2));
    await waitFor(() => expect(radioDeHora(/17:00 a 18:00/)).toBeDisabled());
    expect(radioDeHora(/17:00 a 18:00/)).toHaveAccessibleName(/Llena/);
    // Los días siguen elegidos; la hora llena se quitó.
    expect(screen.getByText('Elegiste 2 de 2.')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /a 1[89]:00/, checked: true })).not.toBeInTheDocument();
    await user.click(radioDeHora(/18:00 a 19:00/));
    await pasarPorLaFotoAlResumen(user);
    expect(llamadas(api, POST_COTIZACION)).toHaveLength(2);
    expect(llamadas(api, POST_COTIZACION)[1]).toEqual({
      planId: P2,
      nivel: 'BASICO',
      horario: [
        { diaSemana: 1, horaInicio: '18:00' },
        { diaSemana: 3, horaInicio: '18:00' },
      ],
      mes: '2026-11',
    });
  });

  it('con sesión de recepción de la academia ofrece «Horas distintas por día» y las envía', async () => {
    const api = servidor({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA') }) });
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await user.click(screen.getByRole('checkbox', { name: /Horas distintas por día/ }));
    await user.click(
      within(screen.getByRole('group', { name: 'Hora del miércoles' })).getByRole('radio', { name: /18:00 a 19:00/ }),
    );
    await pasarPorLaFotoAlResumen(user);
    expect(llamadas(api, POST_COTIZACION)[0]).toMatchObject({
      horario: [
        { diaSemana: 1, horaInicio: '17:00' },
        { diaSemana: 3, horaInicio: '18:00' },
      ],
    });
    const resumen = screen.getByRole('region', { name: 'Lo que elegiste' });
    expect(within(resumen).getByText('Miércoles 18:00 a 19:00')).toBeInTheDocument();
    await aceptarYEnviar(user);
    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    expect(cuerpoDeEnvio(api)['inscripcion']).toMatchObject({
      horario: [
        { diaSemana: 1, horaInicio: '17:00' },
        { diaSemana: 3, horaInicio: '18:00' },
      ],
    });
  });

  it('una sesión de un entrenador no ofrece horas distintas', async () => {
    servidor({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ENTRENADOR') }) });
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    expect(screen.queryByLabelText(/Horas distintas por día/)).not.toBeInTheDocument();
  });

  it('MONTO_CAMBIO: muestra el monto nuevo y pide confirmar antes de enviar otra vez, con la misma clave', async () => {
    let envios = 0;
    const api = servidor({
      [POST_ENVIO]: () => {
        envios += 1;
        return envios === 1
          ? error('MONTO_CAMBIO', 409, { cotizacion: { ...COTIZACION, monto: '36.00', precioPlan: '96.00' } })
          : { estado: 201, cuerpo: CREADA };
      },
    });
    const user = await abrir();
    await llegarAlResumen(user);
    await aceptarYEnviar(user);

    const aviso = await screen.findByRole('status');
    expect(aviso).toHaveTextContent('Antes: S/ 34.00. Ahora: S/ 36.00.');
    expect(within(screen.getByRole('region', { name: 'Monto a pagar' })).getByText('S/ 36.00')).toBeInTheDocument();
    // No se envió solo: hay que confirmar.
    expect(llamadas(api, POST_ENVIO)).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Confirmar el nuevo monto y enviar' }));
    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    expect(cuerpoDeEnvio(api, 1)['inscripcion']).toMatchObject({ montoMostrado: '36.00' });
    expect(cuerpoDeEnvio(api, 1)['claveIdempotencia']).toBe(cuerpoDeEnvio(api, 0)['claveIdempotencia']);
  });

  it('MES_CAMBIO con un solo mes: pide los meses y la oferta otra vez y pide elegir el plan y el horario de nuevo', async () => {
    let pedidosDeMeses = 0;
    let envios = 0;
    const api = servidor({
      [GET_MESES]: () => {
        pedidosDeMeses += 1;
        return {
          estado: 200,
          cuerpo:
            pedidosDeMeses === 1
              ? meses()
              : meses({
                  hoy: '2026-12-01',
                  meses: [{ mes: '2026-12', fechaInicio: '2026-12-01', inscripcionHasta: '2026-12-31' }],
                  aperturaMesSiguiente: '2026-12-27',
                }),
        };
      },
      [GET_OFERTA_DICIEMBRE]: () => ({
        estado: 200,
        cuerpo: oferta({ mes: '2026-12', hoy: '2026-12-01', planes: planesDe(['2026-12']) }),
      }),
      [POST_COTIZACION]: (cuerpo) => ({
        estado: 200,
        cuerpo: { cotizacion: (cuerpo as { mes?: string }).mes === '2026-12' ? COTIZACION_DICIEMBRE : COTIZACION },
      }),
      [POST_ENVIO]: () => {
        envios += 1;
        return envios === 1 ? error('MES_CAMBIO', 409, { mes: '2026-12' }) : { estado: 201, cuerpo: CREADA_DICIEMBRE };
      },
    });
    const user = await abrir();
    await llegarAlResumen(user);
    await aceptarYEnviar(user);

    // Sin mes que elegir (un solo mes), vuelve al plan con la oferta de diciembre y nada elegido.
    await screen.findByRole('heading', { name: 'Plan y horario' });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Cambió el mes desde que empezaste la inscripción. Elige otra vez el plan y el horario.',
    );
    expect(llamadas(api, GET_MESES)).toHaveLength(2);
    await waitFor(() => expect(llamadas(api, GET_OFERTA_DICIEMBRE)).toHaveLength(1));
    expect(screen.queryByRole('radio', { checked: true })).not.toBeInTheDocument();
    expect(llamadas(api, POST_ENVIO)).toHaveLength(1);

    await user.click(await screen.findByLabelText(/Plan 2 veces/));
    await marcarDia(user, 'Lunes');
    await marcarDia(user, 'Miércoles');
    await user.click(radioDeHora(/17:00 a 18:00/));
    await pasarPorLaFotoAlResumen(user);
    expect(llamadas(api, POST_COTIZACION)[1]).toMatchObject({ mes: '2026-12' });
    expect(screen.getByText('Diciembre de 2026, desde el 1/12')).toBeInTheDocument();
    // Los consentimientos que ya aceptó siguen aceptados: solo falta enviar.
    await user.click(screen.getByRole('button', { name: 'Enviar inscripción' }));
    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    expect(cuerpoDeEnvio(api, 1)['inscripcion']).toMatchObject({ mes: '2026-12', montoMostrado: '90.00' });
  });

  it('TEXTOS_ACTUALIZADOS: muestra los textos nuevos, pide aceptarlos otra vez y envía con la versión nueva', async () => {
    let envios = 0;
    const nuevos = { ...textosConsentimiento(NOMBRE, { menor: false }), DESLINDE: 'Texto nuevo del deslinde.' };
    const api = servidor({
      [POST_ENVIO]: () => {
        envios += 1;
        return envios === 1
          ? error('TEXTOS_ACTUALIZADOS', 409, { version: '2026-12-v2', textos: nuevos })
          : { estado: 201, cuerpo: CREADA };
      },
    });
    const user = await abrir();
    await llegarAlResumen(user);
    await aceptarYEnviar(user);

    expect(await screen.findByText('Texto nuevo del deslinde.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Mensaje de TEXTOS_ACTUALIZADOS');
    expect(screen.getByLabelText(/Acepto el tratamiento de datos personales/)).not.toBeChecked();
    expect(screen.getByLabelText(/Acepto el deslinde de responsabilidad/)).not.toBeChecked();
    await aceptarYEnviar(user);
    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    expect(cuerpoDeEnvio(api, 1)['consentimientos']).toMatchObject({ version: '2026-12-v2' });
  });

  it('DNI_YA_REGISTRADO: un mensaje claro con el teléfono de la academia y la consulta con código y DNI', async () => {
    servidor({ [POST_ENVIO]: () => error('DNI_YA_REGISTRADO', 409) });
    const user = await abrir();
    await llegarAlResumen(user);
    await aceptarYEnviar(user);
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Mensaje de DNI_YA_REGISTRADO');
    expect(alerta).toHaveTextContent(`llama a la academia al ${TELEFONO}`);
    expect(screen.getByRole('link', { name: /Consultar mi solicitud/ })).toHaveAttribute(
      'href',
      '/a/delfines/solicitud',
    );
    // El formulario sigue con lo escrito: se puede corregir el DNI.
    expect(screen.getByRole('button', { name: 'Enviar inscripción' })).toBeEnabled();
  });

  it('SOLICITUD_YA_REGISTRADA: dice el código para seguirla con el DNI', async () => {
    servidor({ [POST_ENVIO]: () => error('SOLICITUD_YA_REGISTRADA', 409, { codigo: 'AQ-7F3K9X' }) });
    const user = await abrir();
    await llegarAlResumen(user);
    await aceptarYEnviar(user);
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Tu solicitud ya se registró. Tu código es AQ-7F3K9X.');
    expect(screen.getByRole('link', { name: /Consultar mi solicitud/ })).toBeInTheDocument();
  });

  it('LIMITE_DE_RESERVAS_PENDIENTES y 429: un mensaje claro con el teléfono de la academia', async () => {
    let respuesta = error('LIMITE_DE_RESERVAS_PENDIENTES', 409);
    servidor({ [POST_ENVIO]: () => respuesta });
    const user = await abrir();
    await llegarAlResumen(user);
    await aceptarYEnviar(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(`llama a la academia al ${TELEFONO}`);

    respuesta = error('DEMASIADAS_SOLICITUDES', 429);
    await user.click(screen.getByRole('button', { name: 'Enviar inscripción' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Hiciste demasiados envíos'));
    expect(screen.getByRole('alert')).toHaveTextContent(`llama a la academia al ${TELEFONO}`);
  });

  it('SELECCION_NO_VALIDA en la cotización: vuelve al paso del plan con el mensaje', async () => {
    const api = servidor({ [POST_COTIZACION]: () => error('SELECCION_NO_VALIDA', 409) });
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Mensaje de SELECCION_NO_VALIDA');
    expect(screen.getByRole('heading', { name: 'Plan y horario' })).toBeInTheDocument();
    await waitFor(() => expect(llamadas(api, GET_OFERTA)).toHaveLength(2));
  });

  it('SIN_CLASES_EN_EL_MES: avisa desde qué fecha se abre el mes siguiente y no pasa al resumen (DR-4)', async () => {
    servidor({ [POST_COTIZACION]: () => error('SIN_CLASES_EN_EL_MES', 409) });
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Ya no quedan clases este mes con los días elegidos.');
    expect(alerta).toHaveTextContent('Las inscripciones para diciembre se abren el 26/11.');
    expect(alerta).not.toHaveTextContent('Vuelve el primer día');
    expect(screen.queryByRole('heading', { name: 'Resumen y confirmación' })).not.toBeInTheDocument();
  });

  it('SIN_CLASES_EN_EL_MES sin mes siguiente a la vista ni fecha de apertura: muestra el mensaje de la API', async () => {
    servidor({
      [GET_MESES]: () => ({ estado: 200, cuerpo: meses({ aperturaMesSiguiente: null }) }),
      [POST_COTIZACION]: () => error('SIN_CLASES_EN_EL_MES', 409),
    });
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Mensaje de SIN_CLASES_EN_EL_MES');
  });
});

describe('Formulario de inscripción: academia y errores de carga', () => {
  it('una academia que no existe muestra un mensaje en lugar del formulario', async () => {
    simularApi({ [GET_ACADEMIA]: () => error('ACADEMIA_NO_ENCONTRADA', 404) });
    mostrar('/a/delfines/inscripcion');
    expect(await screen.findByText(/No encontramos esa academia/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: PRIMER_PASO })).not.toBeInTheDocument();
  });

  it('una academia suspendida muestra que no está disponible', async () => {
    simularApi({ [GET_ACADEMIA]: () => error('ACADEMIA_SUSPENDIDA', 403) });
    mostrar('/a/delfines/inscripcion');
    expect(await screen.findByText('Academia no disponible por el momento.')).toBeInTheDocument();
  });

  it('si la oferta no carga, ofrece reintentar', async () => {
    let intentos = 0;
    servidor({
      [GET_OFERTA]: () => {
        intentos += 1;
        return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: oferta() };
      },
    });
    const user = userEvent.setup();
    mostrar('/a/delfines/inscripcion');
    await user.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { name: PRIMER_PASO })).toBeInTheDocument();
  });
});

describe('Formulario de inscripción: paso de la foto (criterio 43, 005b)', () => {
  /** Como `abrir`, pero el selector de archivos no filtra por `accept`: así se prueba el aviso con un tipo que el navegador no ofrecería. */
  async function abrirEnLaFoto() {
    const user = await abrir('MAYOR', { applyAccept: false });
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await siguiente(user, 'Foto (opcional)');
    return user;
  }

  const entradaDeFoto = () => screen.getByLabelText(/Elegir (una|otra) foto|Cambiar la foto/);

  it('va entre el plan y el resumen, es opcional y se puede seguir sin foto', async () => {
    const api = servidor();
    const user = await abrirEnLaFoto();
    expect(screen.getByText('Paso 5 de 6')).toBeInTheDocument();
    expect(screen.getByText(/Es opcional/)).toBeInTheDocument();
    expect(entradaDeFoto()).toHaveAttribute('accept', 'image/jpeg,image/png');
    await siguiente(user, 'Resumen y confirmación');
    await aceptarYEnviar(user);
    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    // Sin foto elegida, no se llama a la API de la foto.
    expect(peticiones(api, PUT_FOTO)).toHaveLength(0);
    expect(screen.queryByText(/Subiendo tu foto/)).not.toBeInTheDocument();
  });

  it('avisa, sin llamar a la API, si el archivo no es JPG ni PNG', async () => {
    const api = servidor();
    const user = await abrirEnLaFoto();
    await user.upload(entradaDeFoto(), archivoDePrueba('foto.gif', 'image/gif'));
    expect(screen.getByRole('alert')).toHaveTextContent('La foto debe ser un archivo JPG o PNG.');
    expect(screen.queryByAltText('Vista previa de la foto elegida')).not.toBeInTheDocument();
    expect(urls.crear).not.toHaveBeenCalled();
    expect(peticiones(api, PUT_FOTO)).toHaveLength(0);
    // Se sigue sin foto.
    await siguiente(user, 'Resumen y confirmación');
  });

  it('avisa, sin llamar a la API, si pasa de 5 MB: 5 242 880 bytes pasan y 5 242 881 no', async () => {
    const api = servidor();
    const user = await abrirEnLaFoto();
    await user.upload(entradaDeFoto(), archivoDePrueba('grande.png', 'image/png', FOTO_TAMANO_MAXIMO + 1));
    expect(screen.getByRole('alert')).toHaveTextContent('La foto pesa más de 5 MB.');
    expect(screen.queryByAltText('Vista previa de la foto elegida')).not.toBeInTheDocument();

    await user.upload(entradaDeFoto(), archivoDePrueba('justa.png', 'image/png', FOTO_TAMANO_MAXIMO));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByAltText('Vista previa de la foto elegida')).toBeInTheDocument();
    expect(peticiones(api, PUT_FOTO)).toHaveLength(0);
  });

  it('muestra una vista previa con una dirección local y la libera al cambiar de foto, al quitarla y al salir', async () => {
    servidor();
    const user = await abrirEnLaFoto();
    await user.upload(entradaDeFoto(), archivoDePrueba('uno.jpg', 'image/jpeg'));
    expect(screen.getByAltText('Vista previa de la foto elegida')).toHaveAttribute('src', 'blob:prueba-1');
    expect(screen.getByText('uno.jpg')).toBeInTheDocument();

    await user.upload(entradaDeFoto(), archivoDePrueba('dos.png', 'image/png'));
    expect(urls.liberar).toHaveBeenCalledWith('blob:prueba-1');
    expect(screen.getByAltText('Vista previa de la foto elegida')).toHaveAttribute('src', 'blob:prueba-2');

    await user.click(screen.getByRole('button', { name: 'Quitar la foto' }));
    expect(urls.liberar).toHaveBeenCalledWith('blob:prueba-2');
    expect(screen.queryByAltText('Vista previa de la foto elegida')).not.toBeInTheDocument();

    await user.upload(entradaDeFoto(), archivoDePrueba('tres.png', 'image/png'));
    expect(urls.liberar).not.toHaveBeenCalledWith('blob:prueba-3');
    cleanup();
    expect(urls.liberar).toHaveBeenCalledWith('blob:prueba-3');
  });

  it('la foto elegida se conserva al volver desde el resumen', async () => {
    const api = servidor();
    const user = await abrirEnLaFoto();
    await user.upload(entradaDeFoto(), archivoDePrueba('uno.jpg', 'image/jpeg'));
    await siguiente(user, 'Resumen y confirmación');
    await user.click(screen.getByRole('button', { name: 'Atrás' }));
    await screen.findByRole('heading', { name: 'Foto (opcional)' });
    expect(screen.getByAltText('Vista previa de la foto elegida')).toBeInTheDocument();
    expect(peticiones(api, PUT_FOTO)).toHaveLength(0);
  });

  it('después del 201 sube la foto una sola vez, con su tipo y el token en X-Token-Solicitud, y muestra el código y el enlace', async () => {
    const api = servidor();
    const user = await abrirEnLaFoto();
    const foto = archivoDePrueba('uno.png', 'image/png', 2048);
    await user.upload(entradaDeFoto(), foto);
    await siguiente(user, 'Resumen y confirmación');
    await aceptarYEnviar(user);

    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    await screen.findByText('Foto cargada.');
    const subidas = peticiones(api, PUT_FOTO);
    expect(subidas).toHaveLength(1);
    const subida = subidas[0] as RequestInit;
    expect(subida.body).toBe(foto);
    expect(subida.headers).toMatchObject({ 'Content-Type': 'image/png', [CABECERA_TOKEN_SOLICITUD]: TOKEN });
    // El token solo va en la cabecera: no en la dirección, y no se guarda en el navegador.
    for (const [url] of api.mock.calls) expect(String(url)).not.toContain(TOKEN);
    expect(JSON.stringify({ ...localStorage })).not.toContain(TOKEN);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(TOKEN);
    expect(document.cookie).not.toContain(TOKEN);
    // El envío del formulario no lleva la foto.
    expect(JSON.stringify(cuerpoDeEnvio(api))).not.toContain('uno.png');
    expect(screen.getByText('AQ-7F3K9X')).toBeInTheDocument();
  });

  it('un JPG se sube con image/jpeg', async () => {
    const api = servidor();
    const user = await abrirEnLaFoto();
    await user.upload(entradaDeFoto(), archivoDePrueba('uno.jpg', 'image/jpeg'));
    await siguiente(user, 'Resumen y confirmación');
    await aceptarYEnviar(user);
    await screen.findByText('Foto cargada.');
    expect((peticiones(api, PUT_FOTO)[0] as RequestInit).headers).toMatchObject({ 'Content-Type': 'image/jpeg' });
  });

  it.each([
    ['400 IMAGEN_NO_VALIDA', () => error('IMAGEN_NO_VALIDA', 400)],
    ['413 CARGA_EXCESIVA', () => error('CARGA_EXCESIVA', 413)],
    ['429 DEMASIADAS_SOLICITUDES', () => error('DEMASIADAS_SOLICITUDES', 429)],
    ['500', () => error('ERROR_INTERNO', 500)],
  ])(
    'si la foto falla (%s), la solicitud quedó creada: muestra el código y el enlace y avisa que la foto se sube desde el seguimiento',
    async (_nombre, respuesta) => {
      const api = servidor({ [PUT_FOTO]: respuesta });
      const user = await abrirEnLaFoto();
      await user.upload(entradaDeFoto(), archivoDePrueba('uno.png', 'image/png'));
      await siguiente(user, 'Resumen y confirmación');
      await aceptarYEnviar(user);

      await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
      const alerta = await screen.findByRole('alert');
      expect(alerta).toHaveTextContent('Tu solicitud quedó creada, pero no pudimos subir la foto.');
      expect(alerta).toHaveTextContent('desde el enlace de seguimiento');
      expect(alerta).toHaveTextContent(`llama a la academia al ${TELEFONO}`);
      expect(screen.getByText('AQ-7F3K9X')).toBeInTheDocument();
      expect(screen.getByText(`${window.location.origin}/a/delfines/solicitud/${TOKEN}`)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Ver el seguimiento de mi solicitud' })).toBeInTheDocument();
      // Un solo intento: no hay reintentos automáticos de la subida.
      expect(peticiones(api, PUT_FOTO)).toHaveLength(1);
    },
  );

  it('si la red falla al subir la foto, también muestra el código y el enlace', async () => {
    servidor();
    const original = globalThis.fetch;
    const user = await abrirEnLaFoto();
    await user.upload(entradaDeFoto(), archivoDePrueba('uno.png', 'image/png'));
    await siguiente(user, 'Resumen y confirmación');
    const conRedCaida = (url: string, opciones?: RequestInit) =>
      opciones?.method === 'PUT' ? Promise.reject(new TypeError('red')) : original(url, opciones);
    vi.stubGlobal('fetch', vi.fn(conRedCaida));
    await aceptarYEnviar(user);
    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    expect(await screen.findByRole('alert')).toHaveTextContent('no pudimos subir la foto');
    expect(screen.getByText('AQ-7F3K9X')).toBeInTheDocument();
  });

  it('mientras sube, lo dice sin ocultar el código', async () => {
    const espera = diferido();
    servidor({
      [PUT_FOTO]: async () => {
        await espera.promesa;
        return { estado: 204 };
      },
    });
    const user = await abrirEnLaFoto();
    await user.upload(entradaDeFoto(), archivoDePrueba('uno.png', 'image/png'));
    await siguiente(user, 'Resumen y confirmación');
    await aceptarYEnviar(user);
    expect(await screen.findByText('Subiendo tu foto…')).toBeInTheDocument();
    expect(screen.getByText('AQ-7F3K9X')).toBeInTheDocument();
    espera.resolver();
    expect(await screen.findByText('Foto cargada.')).toBeInTheDocument();
  });
});

// --- Spec 010d, criterio 17, y 038c, criterio 48: la inscripción al mes siguiente, dentro del paso del plan ---------------------------

const MES_DE_NOVIEMBRE = /^Noviembre, desde hoy/;
const MES_DE_DICIEMBRE = /^Diciembre completo/;

describe('Formulario de inscripción: el mes con la ventana abierta (010d, criterio 17; 038c, criterio 48)', () => {
  const MESES_DOS = {
    hoy: '2026-11-27',
    meses: [
      { mes: '2026-11', fechaInicio: '2026-11-27', inscripcionHasta: '2026-11-30' },
      { mes: '2026-12', fechaInicio: '2026-12-01', inscripcionHasta: '2026-11-30' },
    ],
    aperturaMesSiguiente: null,
  };
  const PLANES = planesDe(['2026-11', '2026-12']);
  // Los cupos de diciembre son otros (los lugares apartados de quienes ya renovaron no se ofrecen).
  const HORAS_DICIEMBRE = [hora(1, '17:00', 3), hora(1, '18:00', 1), hora(3, '17:00', 4), hora(3, '18:00', 2)];

  // Con `hoy` el 27/11, la cotización de este mes empieza el 27/11.
  const COTIZACION_HOY_27 = { ...COTIZACION, fechaInicio: '2026-11-27' };

  const ofertaDeDiciembre = (horas = HORAS_DICIEMBRE) =>
    oferta({ mes: '2026-12', hoy: '2026-11-27', planes: PLANES, horas });

  function servidorConDosMeses(extra: Record<string, Manejador> = {}) {
    return servidor({
      [GET_MESES]: () => ({ estado: 200, cuerpo: MESES_DOS }),
      [GET_OFERTA]: () => ({ estado: 200, cuerpo: oferta({ hoy: '2026-11-27', planes: PLANES }) }),
      [GET_OFERTA_DICIEMBRE]: () => ({ estado: 200, cuerpo: ofertaDeDiciembre() }),
      [POST_COTIZACION]: (cuerpo) => ({
        estado: 200,
        cuerpo: {
          cotizacion: (cuerpo as { mes?: string }).mes === '2026-12' ? COTIZACION_DICIEMBRE : COTIZACION_HOY_27,
        },
      }),
      [POST_ENVIO]: (cuerpo) => ({
        estado: 201,
        cuerpo: (cuerpo as { inscripcion: { mes: string } }).inscripcion.mes === '2026-12' ? CREADA_DICIEMBRE : CREADA,
      }),
      ...extra,
    });
  }

  /** Un mayor hasta el paso del plan, con el nivel y el plan de 2 veces elegidos. */
  async function hastaElPlanDeDos() {
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await user.selectOptions(screen.getByLabelText('Nivel'), 'BASICO');
    await user.click(screen.getByLabelText(/Plan 2 veces/));
    return user;
  }

  async function elegirDiasYHora(user: ReturnType<typeof userEvent.setup>) {
    await marcarDia(user, 'Lunes');
    await marcarDia(user, 'Miércoles');
    await user.click(radioDeHora(/17:00 a 18:00/));
  }

  it('con dos meses se pregunta dentro del plan, sin marcar ninguno ni sugerirlo (DR-5); sin mes no hay días', async () => {
    const api = servidorConDosMeses();
    const user = await hastaElPlanDeDos();
    expect(screen.getByRole('radio', { name: MES_DE_NOVIEMBRE })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: MES_DE_DICIEMBRE })).not.toBeChecked();
    expect(screen.getByText('Puedes elegir diciembre hasta el 30/11.')).toBeInTheDocument();
    expect(screen.queryByText(/recomend|último día|aprovech|prioridad/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Lunes' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByText('Elige el mes.')).toBeInTheDocument();
    expect(llamadas(api, POST_COTIZACION)).toHaveLength(0);
  });

  it('con diciembre elegido, los cupos, la cotización y el envío son de diciembre, y el resumen y la confirmación dicen el mes', async () => {
    const api = servidorConDosMeses();
    const user = await hastaElPlanDeDos();
    await user.click(screen.getByRole('radio', { name: MES_DE_DICIEMBRE }));
    await screen.findByRole('checkbox', { name: 'Lunes' });
    expect(llamadas(api, GET_OFERTA_DICIEMBRE)).toHaveLength(1);
    await elegirDiasYHora(user);
    // Los cupos son los de diciembre.
    expect(radioDeHora(/17:00 a 18:00/)).toHaveAccessibleName(/3 cupos/);
    await pasarPorLaFotoAlResumen(user);

    expect(llamadas(api, POST_COTIZACION)).toEqual([{ planId: P2, nivel: 'BASICO', horario: HORARIO, mes: '2026-12' }]);
    const resumen = screen.getByRole('region', { name: 'Lo que elegiste' });
    expect(within(resumen).getByText('Diciembre de 2026, desde el 1/12')).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Monto a pagar' })).getByText('Monto a pagar por diciembre de 2026'),
    ).toBeInTheDocument();

    await aceptarYEnviar(user);
    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    expect(cuerpoDeEnvio(api)['inscripcion']).toMatchObject({ mes: '2026-12', montoMostrado: '90.00' });
    expect(screen.getByText('Diciembre de 2026, desde el 1/12')).toBeInTheDocument();
  });

  it('con este mes elegido no pide la oferta de diciembre y el resumen dice la fecha de hoy', async () => {
    const api = servidorConDosMeses();
    const user = await hastaElPlanDeDos();
    await user.click(screen.getByRole('radio', { name: MES_DE_NOVIEMBRE }));
    await elegirDiasYHora(user);
    await pasarPorLaFotoAlResumen(user);
    expect(llamadas(api, GET_OFERTA_DICIEMBRE)).toHaveLength(0);
    expect(llamadas(api, POST_COTIZACION)[0]).toMatchObject({ mes: '2026-11' });
    const resumen = screen.getByRole('region', { name: 'Lo que elegiste' });
    expect(within(resumen).getByText('Noviembre de 2026, desde el 27/11')).toBeInTheDocument();
  });

  it('cambiar de mes conserva el plan, los días y la hora si siguen libres, y muestra los cupos del otro mes', async () => {
    const api = servidorConDosMeses();
    const user = await hastaElPlanDeDos();
    await user.click(screen.getByRole('radio', { name: MES_DE_NOVIEMBRE }));
    await elegirDiasYHora(user);
    await user.click(screen.getByRole('radio', { name: MES_DE_DICIEMBRE }));
    await waitFor(() => expect(radioDeHora(/17:00 a 18:00/)).toHaveAccessibleName(/3 cupos/));
    expect(screen.getByRole('radio', { name: /Plan 2 veces/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Lunes' })).toBeChecked();
    expect(radioDeHora(/17:00 a 18:00/)).toBeChecked();
    expect(screen.queryByText(/Quitamos la hora/)).not.toBeInTheDocument();
    await pasarPorLaFotoAlResumen(user);
    expect(llamadas(api, POST_COTIZACION)).toEqual([{ planId: P2, nivel: 'BASICO', horario: HORARIO, mes: '2026-12' }]);
  });

  it('si en el otro mes la hora está llena, la quita, lo dice y conserva el plan y los días', async () => {
    servidorConDosMeses({
      [GET_OFERTA_DICIEMBRE]: () => ({
        estado: 200,
        cuerpo: ofertaDeDiciembre([hora(1, '17:00', 0), hora(3, '17:00', 4), hora(1, '18:00'), hora(3, '18:00')]),
      }),
    });
    const user = await hastaElPlanDeDos();
    await user.click(screen.getByRole('radio', { name: MES_DE_NOVIEMBRE }));
    await elegirDiasYHora(user);
    await user.click(screen.getByRole('radio', { name: MES_DE_DICIEMBRE }));
    expect(await screen.findByText(/Quitamos la hora porque ya no hay lugar: Lunes 17:00 a 18:00/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Miércoles' })).toBeChecked();
    expect(radioDeHora(/17:00 a 18:00/)).not.toBeChecked();
    await user.click(radioDeHora(/18:00 a 19:00/));
    expect(screen.queryByText(/Quitamos la hora/)).not.toBeInTheDocument();
  });

  it('si los cupos del mes elegido no cargan, ofrece reintentar y no deja seguir', async () => {
    let intentos = 0;
    servidorConDosMeses({
      [GET_OFERTA_DICIEMBRE]: () => {
        intentos += 1;
        return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: ofertaDeDiciembre() };
      },
    });
    const user = await hastaElPlanDeDos();
    await user.click(screen.getByRole('radio', { name: MES_DE_DICIEMBRE }));
    const reintentar = await screen.findByRole('button', { name: 'Reintentar' });
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
    await user.click(reintentar);
    expect(await screen.findByRole('checkbox', { name: 'Lunes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeEnabled();
  });

  it('MES_CAMBIO pide la oferta otra vez aunque no se puedan recargar los meses', async () => {
    let pedidosDeMeses = 0;
    let envios = 0;
    const api = servidor({
      [GET_MESES]: () => {
        pedidosDeMeses += 1;
        return pedidosDeMeses === 1 ? { estado: 200, cuerpo: meses() } : error('ERROR_INTERNO', 500);
      },
      [POST_ENVIO]: () => {
        envios += 1;
        return error('MES_CAMBIO', 409, { mes: '2026-12' });
      },
    });
    const user = await abrir();
    await llegarAlResumen(user);
    const ofertasAntes = llamadas(api, GET_OFERTA).length;
    await aceptarYEnviar(user);
    await screen.findByRole('heading', { name: 'Plan y horario' });
    expect(pedidosDeMeses).toBe(2);
    expect(envios).toBe(1);
    await waitFor(() => expect(llamadas(api, GET_OFERTA).length).toBeGreaterThan(ofertasAntes));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cambió el mes desde que empezaste la inscripción.');
  });

  it('MES_CAMBIO con dos meses: pide los meses y la oferta otra vez y vuelve al plan sin mes, plan ni horario', async () => {
    let pedidosDeMeses = 0;
    const api = servidorConDosMeses({
      [GET_MESES]: () => {
        pedidosDeMeses += 1;
        return { estado: 200, cuerpo: MESES_DOS };
      },
      [POST_ENVIO]: () => error('MES_CAMBIO', 409, { mes: '2026-11' }),
    });
    const user = await hastaElPlanDeDos();
    await user.click(screen.getByRole('radio', { name: MES_DE_DICIEMBRE }));
    await screen.findByRole('checkbox', { name: 'Lunes' });
    await elegirDiasYHora(user);
    await pasarPorLaFotoAlResumen(user);
    await aceptarYEnviar(user);

    await screen.findByRole('heading', { name: 'Plan y horario' });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Cambió el mes desde que empezaste la inscripción. Elige otra vez el plan y el horario.',
    );
    expect(pedidosDeMeses).toBe(2);
    expect(screen.queryByRole('radio', { checked: true })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Lunes' })).not.toBeInTheDocument();
    expect(llamadas(api, POST_ENVIO)).toHaveLength(1);
    // Al elegir otra vez el plan, el mes vuelve a preguntarse.
    await user.click(screen.getByLabelText(/Plan 2 veces/));
    expect(screen.getByRole('radio', { name: MES_DE_DICIEMBRE })).not.toBeChecked();
  });

  it('SIN_CLASES_EN_EL_MES con la ventana abierta: dice que se puede elegir el mes siguiente ahí mismo', async () => {
    servidorConDosMeses({ [POST_COTIZACION]: () => error('SIN_CLASES_EN_EL_MES', 409) });
    const user = await hastaElPlanDeDos();
    await user.click(screen.getByRole('radio', { name: MES_DE_NOVIEMBRE }));
    await elegirDiasYHora(user);
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ya no quedan clases este mes con los días elegidos. Puedes elegir diciembre completo aquí mismo.',
    );
    expect(screen.getByRole('radio', { name: MES_DE_DICIEMBRE })).toBeInTheDocument();
  });

  it('si no cargan los meses, ofrece reintentar', async () => {
    let intentos = 0;
    servidor({
      [GET_MESES]: () => {
        intentos += 1;
        return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: meses() };
      },
    });
    const user = userEvent.setup();
    mostrar('/a/delfines/inscripcion');
    await user.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { name: PRIMER_PASO })).toBeInTheDocument();
  });
});

describe('Formulario de inscripción: contacto de emergencia opcional y grado de estudios (lote 029, criterios 1.3 y 4.5)', () => {
  it('de un mayor, el contacto se titula «(opcional)» y se puede seguir y enviar sin llenarlo: el envío no lleva contactoEmergencia', async () => {
    const api = servidor();
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    expect(screen.getByText('Contacto de emergencia (opcional)')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Tipo de sangre (opcional)'), 'O_POSITIVO');
    await siguiente(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await pasarPorLaFotoAlResumen(user);
    await aceptarYEnviar(user);

    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    expect(cuerpoDeEnvio(api)['fichaMedica']).toEqual({ tipoSangre: 'O_POSITIVO' });
  });

  it('si se llena solo uno de los dos datos del contacto, pide el otro y no avanza', async () => {
    servidor();
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await user.selectOptions(screen.getByLabelText('Tipo de sangre (opcional)'), 'O_POSITIVO');
    escribir('Nombre del contacto', 'Marta Prado');
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByText('Completa también el celular del contacto.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ficha médica' })).toBeInTheDocument();

    escribir('Nombre del contacto', '');
    escribir('Celular del contacto', '955443322');
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByText('Completa también el nombre del contacto.')).toBeInTheDocument();
  });

  it('el grado de estudios ofrece Superior técnico y Universidad antes de «No estudia» y los envía', async () => {
    const api = servidor();
    const user = await abrir();
    const selector = screen.getByLabelText('Grado de estudios (opcional)');
    const opciones = within(selector)
      .getAllByRole('option')
      .map((opcion) => opcion.textContent);
    const posicion = (texto: string) => opciones.indexOf(texto);
    expect(posicion('5.° de secundaria')).toBeGreaterThan(-1);
    expect(posicion('Superior técnico')).toBe(posicion('5.° de secundaria') + 1);
    expect(posicion('Universidad')).toBe(posicion('Superior técnico') + 1);
    expect(posicion('No estudia')).toBe(posicion('Universidad') + 1);

    await user.selectOptions(selector, 'UNIVERSIDAD');
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await pasarPorLaFotoAlResumen(user);
    await aceptarYEnviar(user);
    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    expect((cuerpoDeEnvio(api)['alumno'] as Record<string, unknown>)['gradoColegio']).toBe('UNIVERSIDAD');
  });
});

// --- Spec 031b, criterio 26: el mes siguiente abierto por la apertura anticipada ------------------------------------------------------

describe('Formulario de inscripción con la apertura anticipada (031b, criterio 26)', () => {
  // El 10/12/2026 la ventana (del 27 al 31) aún no abre, pero el administrador abrió enero desde el 10/12: la API ofrece los dos meses.
  const MESES_APERTURA = {
    hoy: '2026-12-10',
    meses: [
      { mes: '2026-12', fechaInicio: '2026-12-10', inscripcionHasta: '2026-12-31' },
      { mes: '2027-01', fechaInicio: '2027-01-01', inscripcionHasta: '2026-12-31' },
    ],
    aperturaMesSiguiente: null,
  };

  it('ofrece enero dentro del plan, con su fecha límite, tal como lo dice la API', async () => {
    servidor({
      [GET_MESES]: () => ({ estado: 200, cuerpo: MESES_APERTURA }),
      [GET_OFERTA_DICIEMBRE]: () => ({
        estado: 200,
        cuerpo: oferta({ mes: '2026-12', hoy: '2026-12-10', planes: planesDe(['2026-12', '2027-01']) }),
      }),
    });
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await user.selectOptions(screen.getByLabelText('Nivel'), 'BASICO');
    await user.click(screen.getByLabelText(/Plan 2 veces/));
    expect(screen.getByRole('radio', { name: /^Diciembre, desde hoy/ })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: /^Enero completo/ })).not.toBeChecked();
    expect(screen.getByText('Puedes elegir enero hasta el 31/12.')).toBeInTheDocument();
    expect(screen.getByText(/Empiezas el 1\/01 con el mes entero/)).toBeInTheDocument();
  });

  it('SIN_CLASES_EN_EL_MES usa la fecha de apertura que da la API, aunque sea anterior a la ventana', async () => {
    servidor({
      [GET_MESES]: () => ({
        estado: 200,
        cuerpo: {
          hoy: '2026-12-05',
          meses: [{ mes: '2026-12', fechaInicio: '2026-12-05', inscripcionHasta: '2026-12-31' }],
          aperturaMesSiguiente: '2026-12-10',
        },
      }),
      [GET_OFERTA_DICIEMBRE]: () => ({
        estado: 200,
        cuerpo: oferta({ mes: '2026-12', hoy: '2026-12-05', planes: planesDe(['2026-12']) }),
      }),
      [POST_COTIZACION]: () => error('SIN_CLASES_EN_EL_MES', 409),
    });
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Ya no quedan clases este mes con los días elegidos.');
    expect(alerta).toHaveTextContent('Las inscripciones para enero se abren el 10/12.');
  });
});

// --- Lote 037, cambios 2 a 4 --------------------------------------------------------------------------------------------------------

describe('Formulario de inscripción: ficha médica opcional y contacto del menor (037, criterios 4.5 a 4.7)', () => {
  const MENSAJE_DEL_MENOR =
    'Para un menor de edad, el contacto de emergencia es obligatorio. Puedes usar los datos del apoderado.';
  const CASILLA = 'Es el apoderado (Marta Quispe Rojas, 955443322)';
  const DEL_APODERADO = { nombre: 'Marta Quispe Rojas', telefono: '955443322' };

  async function menorEnLaFicha() {
    const user = await abrir('MENOR');
    await llenarApoderado(user);
    await llenarDatos(user, '2014-05-10', 'Ficha médica');
    return user;
  }

  async function enviarDesdeElPlan(user: ReturnType<typeof userEvent.setup>) {
    await elegirPlanDeDos(user);
    await pasarPorLaFotoAlResumen(user);
    await user.click(screen.getByLabelText(/tratamiento de datos personales/));
    await user.click(screen.getByLabelText(/deslinde de responsabilidad/));
    await user.click(screen.getByRole('button', { name: 'Enviar inscripción' }));
    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
  }

  it('un menor sin contacto no avanza; con «Es el apoderado» los campos se desactivan y se envían sus datos', async () => {
    const api = servidor();
    const user = await menorEnLaFicha();
    expect(screen.getByText('Contacto de emergencia')).toBeInTheDocument();
    expect(screen.queryByText('Contacto de emergencia (opcional)')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJE_DEL_MENOR);
    expect(screen.getByRole('heading', { name: 'Ficha médica' })).toBeInTheDocument();
    expect(screen.getByLabelText(CASILLA)).toHaveFocus();

    await user.click(screen.getByLabelText(CASILLA));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Nombre del contacto')).toBeDisabled();
    expect(screen.getByLabelText('Nombre del contacto')).toHaveValue('Marta Quispe Rojas');
    expect(screen.getByLabelText('Celular del contacto')).toBeDisabled();
    expect(screen.getByLabelText('Celular del contacto')).toHaveValue('955443322');

    await siguiente(user, 'Plan y horario');
    await enviarDesdeElPlan(user);
    expect(cuerpoDeEnvio(api)['fichaMedica']).toEqual({ contactoEmergencia: DEL_APODERADO });
  });

  it('al desmarcar la casilla vuelve lo que se había escrito', async () => {
    servidor();
    const user = await menorEnLaFicha();
    escribir('Nombre del contacto', 'Rosa Prado');
    await user.click(screen.getByLabelText(CASILLA));
    await user.click(screen.getByLabelText(CASILLA));
    expect(screen.getByLabelText('Nombre del contacto')).toBeEnabled();
    expect(screen.getByLabelText('Nombre del contacto')).toHaveValue('Rosa Prado');
  });

  it('«Saltar este paso» sin nada escrito no pregunta; a un menor le usa el apoderado', async () => {
    const api = servidor();
    const user = await menorEnLaFicha();
    await user.click(screen.getByRole('button', { name: 'Saltar este paso' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await screen.findByRole('heading', { name: 'Plan y horario' });
    expect(screen.queryByRole('button', { name: 'Saltar este paso' })).not.toBeInTheDocument();
    await enviarDesdeElPlan(user);
    expect(cuerpoDeEnvio(api)['fichaMedica']).toEqual({ contactoEmergencia: DEL_APODERADO });
  });

  it('con algo escrito pide confirmar: «Cancelar» no borra y al saltar se envía la ficha vacía', async () => {
    const api = servidor();
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await user.selectOptions(screen.getByLabelText('Tipo de sangre (opcional)'), 'O_POSITIVO');
    escribir('Alergias (opcional)', 'Penicilina');
    escribir('Nombre del contacto', 'Marta Prado');

    await user.click(screen.getByRole('button', { name: 'Saltar este paso' }));
    const dialogo = screen.getByRole('dialog', { name: 'Saltar este paso' });
    expect(dialogo).toHaveTextContent('Se borrará lo que escribiste en la ficha médica');
    await user.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByLabelText('Alergias (opcional)')).toHaveValue('Penicilina');

    await user.click(screen.getByRole('button', { name: 'Saltar este paso' }));
    await user.click(screen.getByRole('button', { name: 'Borrar y saltar' }));
    await screen.findByRole('heading', { name: 'Plan y horario' });
    await user.click(screen.getByRole('button', { name: 'Atrás' }));
    expect(screen.getByLabelText('Alergias (opcional)')).toHaveValue('');
    expect(screen.getByLabelText('Tipo de sangre (opcional)')).toHaveValue('');
    await siguiente(user, 'Plan y horario');
    await enviarDesdeElPlan(user);
    expect(cuerpoDeEnvio(api)['fichaMedica']).toEqual({});
  });

  it('si deja de ser menor, la casilla se ignora y el contacto vuelve a ser opcional', async () => {
    const api = servidor();
    const user = await menorEnLaFicha();
    await user.click(screen.getByLabelText(CASILLA));
    await user.click(screen.getByRole('button', { name: 'Atrás' }));
    escribir('Fecha de nacimiento', '2000-05-10');
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    await user.click(screen.getByRole('button', { name: 'Inscribir como mayor de edad' }));
    await screen.findByRole('heading', { name: 'Ficha médica' });
    expect(screen.getByText('Contacto de emergencia (opcional)')).toBeInTheDocument();
    expect(screen.queryByLabelText(CASILLA)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Nombre del contacto')).toHaveValue('');
    await siguiente(user, 'Plan y horario');
    await enviarDesdeElPlan(user);
    expect(cuerpoDeEnvio(api)['fichaMedica']).toEqual({});
  });

  it('un 400 en fichaMedica.contactoEmergencia se ve en el paso de la ficha', async () => {
    const mensaje = 'Para una persona menor de edad, el contacto de emergencia es obligatorio; puede ser su apoderado.';
    servidor({
      [POST_ENVIO]: () =>
        error('SOLICITUD_INVALIDA', 400, { errores: [{ campo: 'fichaMedica.contactoEmergencia', mensaje }] }),
    });
    const user = await abrir();
    await llegarAlResumen(user);
    await aceptarYEnviar(user);
    await screen.findByRole('heading', { name: 'Ficha médica' });
    expect(screen.getByText(mensaje)).toBeInTheDocument();
    expect(screen.getByText('Revisa los datos marcados en rojo.')).toBeInTheDocument();
  });
});

describe('Formulario de inscripción: descuento por hermanos (037, criterio 3.1)', () => {
  const texto = () => screen.getByText(/¿Inscribes a hermanos\?/).textContent;

  it('dice el teléfono de la academia', async () => {
    servidor();
    const user = await abrir();
    await llegarAlResumen(user);
    expect(texto()).toBe(
      '¿Inscribes a hermanos? Para el descuento por hermanos, comunícate con la academia al 987654321 o acércate a ella.',
    );
  });

  it('sin teléfono, pide acercarse a la academia', async () => {
    servidor({
      [GET_OFERTA]: () => ({ estado: 200, cuerpo: oferta({ academia: { nombre: NOMBRE, telefono: null } }) }),
    });
    const user = await abrir();
    await llegarAlResumen(user);
    expect(texto()).toBe('¿Inscribes a hermanos? Para el descuento por hermanos, acércate a la academia.');
  });
});

// --- Spec 038c, criterios 45 a 49 ---------------------------------------------------------------------------------------------------

describe('Formulario de inscripción: ¿A quién inscribes? (038c, criterios 45 y 46)', () => {
  const ES_MAYOR = 'Según la fecha de nacimiento, es mayor de edad.';
  const ES_MENOR = 'Según la fecha de nacimiento, es menor de edad: se inscribe con su apoderado.';

  it('no avanza sin responder', async () => {
    servidor();
    const user = userEvent.setup();
    mostrar('/a/delfines/inscripcion');
    await screen.findByRole('heading', { name: PRIMER_PASO });
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByText('Elige a quién inscribes.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: PRIMER_PASO })).toBeInTheDocument();
  });

  it('con sesión de recepción dice «A una persona mayor de edad»', async () => {
    servidor({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA') }) });
    mostrar('/a/delfines/inscripcion');
    expect(await screen.findByRole('radio', { name: 'A una persona mayor de edad' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /A mí/ })).not.toBeInTheDocument();
  });

  it('para un menor el apoderado va antes que los datos, y son 7 pasos', async () => {
    servidor();
    await abrir('MENOR');
    expect(screen.getByText('Paso 2 de 7')).toBeInTheDocument();
    expect(screen.getByText('3. Datos personales del alumno')).toBeInTheDocument();
  });

  it.each([
    ['cumple 18 hoy: es mayor', '2008-11-20', 'MAYOR' as const],
    ['los cumple mañana: es menor', '2008-11-21', 'MENOR' as const],
  ])('%s', async (_caso, fecha, quien) => {
    servidor();
    const user = await abrir(quien);
    if (quien === 'MENOR') await llenarApoderado(user);
    await llenarDatos(user, fecha, 'Ficha médica');
    expect(screen.queryByText(/Según la fecha de nacimiento/)).not.toBeInTheDocument();
  });

  it('dijo menor y es mayor: no avanza; «Corregir la fecha» lleva al campo y, corregida, sigue con lo escrito', async () => {
    servidor();
    const user = await abrir('MENOR');
    await llenarApoderado(user);
    await llenarDatos(user, '2008-11-20', 'Datos personales del alumno');
    expect(screen.getByRole('alert')).toHaveTextContent(ES_MAYOR);
    await user.click(screen.getByRole('button', { name: 'Corregir la fecha' }));
    expect(screen.queryByText(ES_MAYOR)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Fecha de nacimiento')).toHaveFocus();
    escribir('Fecha de nacimiento', '2014-05-10');
    expect(screen.getByLabelText('Nombres')).toHaveValue('Lucía Fernanda');
    await siguiente(user, 'Ficha médica');
  });

  it('«Inscribir como mayor de edad» sigue sin apoderado y no lo envía', async () => {
    const api = servidor();
    const user = await abrir('MENOR');
    await llenarApoderado(user);
    await llenarDatos(user, '2000-05-10', 'Datos personales del alumno');
    await user.click(screen.getByRole('button', { name: 'Inscribir como mayor de edad' }));
    await screen.findByRole('heading', { name: 'Ficha médica' });
    expect(screen.getByText('Paso 3 de 6')).toBeInTheDocument();
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await pasarPorLaFotoAlResumen(user);
    await aceptarYEnviar(user);
    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    expect(cuerpoDeEnvio(api)).not.toHaveProperty('apoderado');
  });

  it('dijo mayor y es menor: no avanza; «Agregar al apoderado» lleva a ese paso y conserva lo escrito', async () => {
    const api = servidor();
    const user = await abrir();
    await llenarDatos(user, '2014-05-10', 'Datos personales del alumno');
    expect(screen.getByRole('alert')).toHaveTextContent(ES_MENOR);
    await user.click(screen.getByRole('button', { name: 'Agregar al apoderado' }));
    await screen.findByRole('heading', { name: 'Apoderado' });
    await llenarApoderado(user);
    expect(screen.getByLabelText('Nombres')).toHaveValue('Lucía Fernanda');
    expect(screen.getByLabelText('Fecha de nacimiento')).toHaveValue('2014-05-10');
    await siguiente(user, 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await pasarPorLaFotoAlResumen(user);
    await user.click(screen.getByLabelText(/tratamiento de datos personales/));
    await user.click(screen.getByLabelText(/deslinde de responsabilidad/));
    await user.click(screen.getByRole('button', { name: 'Enviar inscripción' }));
    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    expect(cuerpoDeEnvio(api)['apoderado']).toMatchObject({ dni: '41234567' });
  });

  it('volver a la primera pregunta y cambiar la respuesta no borra lo escrito', async () => {
    servidor();
    const user = await abrir('MENOR');
    await llenarApoderado(user);
    await user.click(screen.getByRole('button', { name: 'Atrás' }));
    await user.click(screen.getByRole('button', { name: 'Atrás' }));
    await user.click(screen.getByRole('radio', { name: 'A mí (soy mayor de edad)' }));
    await siguiente(user, 'Datos personales del alumno');
    await user.click(screen.getByRole('button', { name: 'Atrás' }));
    await user.click(screen.getByRole('radio', { name: 'A un menor de edad' }));
    await siguiente(user, 'Apoderado');
    expect(screen.getByLabelText('Nombres del apoderado')).toHaveValue('Marta');
  });

  it('un 400 de la API en apoderado.dni lleva al paso del apoderado (criterio 47)', async () => {
    servidor({
      [POST_ENVIO]: () =>
        error('SOLICITUD_INVALIDA', 400, { errores: [{ campo: 'apoderado.dni', mensaje: 'Revisa ese DNI.' }] }),
    });
    const user = await abrir('MENOR');
    await llenarApoderado(user);
    await llenarDatos(user, '2014-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await pasarPorLaFotoAlResumen(user);
    await user.click(screen.getByLabelText(/tratamiento de datos personales/));
    await user.click(screen.getByLabelText(/deslinde de responsabilidad/));
    await user.click(screen.getByRole('button', { name: 'Enviar inscripción' }));
    await screen.findByRole('heading', { name: 'Apoderado' });
    expect(screen.getByText('Revisa ese DNI.')).toBeInTheDocument();
  });
});

describe('Formulario de inscripción: todos los planes (038c, criterios 48 y 49)', () => {
  const PLAN_DE_DICIEMBRE = {
    ...PLAN_2,
    id: 'a3333333-3333-4333-8333-333333333333',
    nombre: 'Plan de verano',
    vigenciaInicio: '2026-12-01',
    meses: [],
  };
  const PLAN_DE_MARZO = {
    ...PLAN_DE_DICIEMBRE,
    id: 'a4444444-4444-4444-8444-444444444444',
    nombre: 'Plan de otoño',
    vigenciaInicio: '2027-03-01',
  };

  it('los que todavía no tienen meses se ven desactivados con desde cuándo', async () => {
    servidor({
      [GET_OFERTA]: () => ({
        estado: 200,
        cuerpo: oferta({ planes: [PLAN_2, PLAN_DE_DICIEMBRE, PLAN_DE_MARZO] }),
      }),
    });
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await user.selectOptions(screen.getByLabelText('Nivel'), 'BASICO');
    expect(screen.getByRole('radio', { name: /Plan de verano.*Se podrá elegir desde el 26\/11/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /Plan de otoño.*Desde marzo de 2027/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /Plan 2 veces/ })).toBeEnabled();
  });

  it('PLAN_NO_DISPONIBLE vuelve al plan con el mensaje, sin el plan elegido, y pide la oferta otra vez', async () => {
    const api = servidor({ [POST_ENVIO]: () => error('PLAN_NO_DISPONIBLE', 409) });
    const user = await abrir();
    await llegarAlResumen(user);
    await aceptarYEnviar(user);
    await screen.findByRole('heading', { name: 'Plan y horario' });
    expect(screen.getByRole('alert')).toHaveTextContent('Mensaje de PLAN_NO_DISPONIBLE');
    expect(screen.getByRole('radio', { name: /Plan 2 veces/ })).not.toBeChecked();
    await waitFor(() => expect(llamadas(api, GET_OFERTA)).toHaveLength(2));
  });
});

// --- Ataque de la 038c: lo que llega con el formulario abierto -----------------------------------------------------------------------

/** Vuelve la conexión: la página pide otra vez los meses y la oferta. */
async function reconectar() {
  await act(async () => {
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
    await new Promise((resolver) => setTimeout(resolver, 50));
  });
}

describe('Formulario de inscripción: una oferta nueva no elige por la persona (038c, criterio 48)', () => {
  const SIN_LAS_17 = HORAS.filter((h) => h.horaInicio !== '17:00');
  const AVISO_HORARIO = 'El horario que elegiste ya no está disponible. Revisa y elige otra vez.';

  it('en el resumen, si la hora elegida se cierra, vuelve al plan con aviso y no marca la que queda', async () => {
    let horas = HORAS;
    const api = servidor({ [GET_OFERTA]: () => ({ estado: 200, cuerpo: oferta({ horas }) }) });
    const user = await abrir();
    await llegarAlResumen(user);
    horas = SIN_LAS_17;
    await reconectar();

    await screen.findByRole('heading', { name: 'Plan y horario' });
    expect(screen.getByText(AVISO_HORARIO)).toBeInTheDocument();
    expect(screen.getByText(/Quitamos la hora porque ya no hay lugar: Lunes 17:00 a 18:00/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Lunes' })).toBeChecked();
    expect(radioDeHora(/18:00 a 19:00/)).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByText('Elige la hora.')).toBeInTheDocument();
    expect(llamadas(api, POST_ENVIO)).toHaveLength(0);
    expect(llamadas(api, POST_COTIZACION)).toHaveLength(1);
  });

  it('si lo elegido sigue valiendo, no pasa nada', async () => {
    let horas = HORAS;
    servidor({ [GET_OFERTA]: () => ({ estado: 200, cuerpo: oferta({ horas }) }) });
    const user = await abrir();
    await llegarAlResumen(user);
    horas = HORAS.map((h) => ({ ...h, cuposRestantes: h.cuposRestantes + 1 }));
    await reconectar();
    expect(screen.getByRole('heading', { name: 'Resumen y confirmación' })).toBeInTheDocument();
    expect(screen.queryByText(AVISO_HORARIO)).not.toBeInTheDocument();
  });

  it('si la hora se cierra mientras se está cotizando, no se queda en la foto: vuelve al plan con aviso', async () => {
    let horas = HORAS;
    const espera = diferido();
    servidor({
      [GET_OFERTA]: () => ({ estado: 200, cuerpo: oferta({ horas }) }),
      [POST_COTIZACION]: async () => {
        await espera.promesa;
        return { estado: 200, cuerpo: { cotizacion: COTIZACION } };
      },
    });
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    horas = SIN_LAS_17;
    await reconectar();
    await act(async () => {
      espera.resolver();
      await new Promise((resolver) => setTimeout(resolver, 50));
    });
    expect(await screen.findByText(AVISO_HORARIO)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Plan y horario' })).toBeInTheDocument();
    expect(radioDeHora(/18:00 a 19:00/)).not.toBeChecked();
  });

  it('antes del paso del plan no cambia nada: se revisa al llegar', async () => {
    let horas = HORAS;
    servidor({ [GET_OFERTA]: () => ({ estado: 200, cuerpo: oferta({ horas }) }) });
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await user.click(screen.getByRole('button', { name: 'Atrás' }));

    horas = SIN_LAS_17;
    await reconectar();
    expect(screen.getByRole('heading', { name: 'Ficha médica' })).toBeInTheDocument();
    horas = HORAS;
    await reconectar();
    await siguiente(user, 'Plan y horario');
    expect(radioDeHora(/17:00 a 18:00/)).toBeChecked();
    expect(screen.queryByText(/Quitamos la hora/)).not.toBeInTheDocument();
  });

  it('si el plan deja de ofrecerse en el resumen, vuelve al plan con aviso (nunca queda vacío)', async () => {
    let planes = [PLAN_2, PLAN_3];
    servidor({ [GET_OFERTA]: () => ({ estado: 200, cuerpo: oferta({ planes }) }) });
    const user = await abrir();
    await llegarAlResumen(user);
    planes = [PLAN_3];
    await reconectar();
    await screen.findByRole('heading', { name: 'Plan y horario' });
    expect(
      screen.getByText('El plan que elegiste ya no se puede elegir. Elige otro plan y su horario.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Plan 3 veces/ })).not.toBeChecked();
  });

  const DOS_MESES = [
    { mes: '2026-11', fechaInicio: '2026-11-27', inscripcionHasta: '2026-11-30' },
    { mes: '2026-12', fechaInicio: '2026-12-01', inscripcionHasta: '2026-11-30' },
  ];
  /** Diciembre se puede cerrar y abrir mientras la persona está en el formulario. */
  function conDiciembre(abierto: () => boolean, extra: Record<string, Manejador> = {}) {
    const planes = () => planesDe(abierto() ? ['2026-11', '2026-12'] : ['2026-11']);
    return servidor({
      [GET_MESES]: () => ({
        estado: 200,
        cuerpo: {
          hoy: '2026-11-27',
          meses: abierto() ? DOS_MESES : DOS_MESES.slice(0, 1),
          aperturaMesSiguiente: abierto() ? null : '2026-11-29',
        },
      }),
      [GET_OFERTA]: () => ({ estado: 200, cuerpo: oferta({ hoy: '2026-11-27', planes: planes() }) }),
      [GET_OFERTA_DICIEMBRE]: () => ({
        estado: 200,
        cuerpo: oferta({ mes: '2026-12', hoy: '2026-11-27', planes: planes() }),
      }),
      [POST_COTIZACION]: (cuerpo) => {
        const cotizacion = (cuerpo as { mes: string }).mes === '2026-12' ? COTIZACION_DICIEMBRE : COTIZACION;
        return { estado: 200, cuerpo: { cotizacion } };
      },
      ...extra,
    });
  }

  it('si se cierra el mes elegido, vuelve al plan diciéndolo y no cotiza otro mes por la persona', async () => {
    let abierto = true;
    const api = conDiciembre(() => abierto);
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await user.selectOptions(screen.getByLabelText('Nivel'), 'BASICO');
    await user.click(screen.getByLabelText(/Plan 2 veces/));
    await user.click(screen.getByRole('radio', { name: /^Diciembre completo/ }));
    await screen.findByRole('checkbox', { name: 'Lunes' });
    await marcarDia(user, 'Lunes');
    await marcarDia(user, 'Miércoles');
    await user.click(radioDeHora(/17:00 a 18:00/));
    await pasarPorLaFotoAlResumen(user);

    abierto = false;
    await reconectar();
    await screen.findByRole('heading', { name: 'Plan y horario' });
    expect(
      screen.getByText('El mes que elegiste ya no está disponible. Revisa el mes y el horario.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Noviembre, desde hoy')).toBeInTheDocument();
    expect(llamadas(api, POST_COTIZACION)).toHaveLength(1);
  });

  it('un 400 en el apoderado pide la oferta otra vez, y con la fecha de hoy nueva sale el aviso de edad (criterio 46)', async () => {
    let hoy = '2026-11-20';
    const api = servidor({
      [GET_OFERTA]: () => ({ estado: 200, cuerpo: oferta({ hoy }) }),
      [POST_ENVIO]: () =>
        error('SOLICITUD_INVALIDA', 400, { errores: [{ campo: 'apoderado', mensaje: 'No lleva apoderado.' }] }),
    });
    const user = await abrir('MENOR');
    await llenarApoderado(user);
    await llenarDatos(user, '2008-11-21', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await pasarPorLaFotoAlResumen(user);
    hoy = '2026-11-21';
    await user.click(screen.getByLabelText(/tratamiento de datos personales/));
    await user.click(screen.getByLabelText(/deslinde de responsabilidad/));
    await user.click(screen.getByRole('button', { name: 'Enviar inscripción' }));
    await screen.findByRole('heading', { name: 'Apoderado' });
    await waitFor(() => expect(llamadas(api, GET_OFERTA)).toHaveLength(2));
    await siguiente(user, 'Datos personales del alumno');
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByText('Según la fecha de nacimiento, es mayor de edad.')).toBeInTheDocument();
  });

  it('al volver a elegir se piden también los meses, y el aviso de sin clases los usa', async () => {
    let abierto = false;
    const api = conDiciembre(() => abierto, {
      // La ventana se abre justo cuando la persona intenta seguir.
      [POST_COTIZACION]: () => {
        abierto = true;
        return error('SIN_CLASES_EN_EL_MES', 409);
      },
    });
    const user = await abrir();
    await llenarDatos(user, '2000-05-10', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Puedes elegir diciembre completo aquí mismo.'),
    );
    expect(screen.getByRole('radio', { name: /^Diciembre completo/ })).not.toBeChecked();
    expect(llamadas(api, GET_MESES).length).toBeGreaterThan(1);
  });

  it('«Inscribir como mayor de edad» revisa los datos, quita los consentimientos y no guarda el apoderado', async () => {
    let hoy = '2026-11-20';
    servidor({ [GET_OFERTA]: () => ({ estado: 200, cuerpo: oferta({ hoy }) }) });
    const user = await abrir('MENOR');
    await llenarApoderado(user);
    await llenarDatos(user, '2008-11-21', 'Ficha médica');
    await llenarFicha(user, 'Plan y horario');
    await elegirPlanDeDos(user);
    await pasarPorLaFotoAlResumen(user);
    await user.click(screen.getByLabelText(/tratamiento de datos personales/));
    await user.click(screen.getByLabelText(/deslinde de responsabilidad/));
    await user.click(screen.getByLabelText(/uso de imagen/));
    hoy = '2026-11-21';
    await reconectar();
    await user.click(screen.getByRole('button', { name: 'Enviar inscripción' }));

    await screen.findByRole('heading', { name: 'Datos personales del alumno' });
    escribir('DNI', '1');
    await user.click(screen.getByRole('button', { name: 'Inscribir como mayor de edad' }));
    expect(screen.getByRole('heading', { name: 'Datos personales del alumno' })).toBeInTheDocument();
    expect(screen.getByText('El DNI debe tener exactamente 8 dígitos.')).toBeInTheDocument();
    escribir('DNI', '45678912');
    await siguiente(user, 'Ficha médica');
    await siguiente(user, 'Plan y horario');
    await pasarPorLaFotoAlResumen(user);
    for (const casilla of screen.getAllByRole('checkbox')) expect(casilla).not.toBeChecked();
    await waitFor(
      () => {
        const guardado = JSON.parse(sessionStorage.getItem('aquagestion:inscripcion:delfines') ?? '{}') as {
          paso?: string;
          campos?: { apoderado: { nombres: string; dni: string } };
        };
        expect(guardado.paso).toBe('resumen');
        expect(guardado.campos?.apoderado).toMatchObject({ nombres: '', dni: '' });
      },
      { timeout: 3000 },
    );
  });
});

describe('un cobro de tres meses en el formulario (039b, criterios 18 y 21)', () => {
  const TRES = {
    ...COTIZACION,
    periodo: periodoDeMeses('2026-11', 3),
    fechaFin: '2027-01-31',
    monto: '300.00',
  };

  it('el resumen dice el periodo y que las clases son de cada mes', async () => {
    servidor({ [POST_COTIZACION]: () => ({ estado: 200, cuerpo: { cotizacion: TRES } }) });
    const user = await abrir();
    await llegarAlResumen(user);
    const monto = screen.getByRole('region', { name: 'Monto a pagar' });
    expect(monto).toHaveTextContent('Monto a pagar por noviembre de 2026 a enero de 2027');
    expect(monto).toHaveTextContent('S/ 300.00');
    expect(monto).toHaveTextContent('Pagas los 3 meses completos y recibes las 3 clases del plan en cada uno.');
    const resumen = screen.getByRole('region', { name: 'Lo que elegiste' });
    expect(within(resumen).getByText('Meses')).toBeInTheDocument();
    expect(within(resumen).getByText('Noviembre de 2026 a enero de 2027, desde el 20/11')).toBeInTheDocument();
  });

  it('SIN_CUPO con meses dice en cuáles se llenó la hora', async () => {
    servidor({
      [POST_ENVIO]: () =>
        error('SIN_CUPO', 409, {
          horas: [{ diaSemana: 1, horaInicio: '17:00', meses: ['2026-12', '2027-01'] }],
        }),
    });
    const user = await abrir();
    await llegarAlResumen(user);
    await aceptarYEnviar(user);
    expect(
      await screen.findByText('Se llenó: Lunes 17:00 a 18:00 (diciembre de 2026 y enero de 2027). Elige otra opción.'),
    ).toBeInTheDocument();
  });
});
