import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, type Manejador, mostrar, sesionDe, simularApi } from '../../pruebas-api';
import { carnetDePrueba, ID_ALUMNO } from '../carnet/pruebas-carnet';

// Lote 029, criterio 2.10: «Cambiar nivel» en la ficha de `/panel/alumnos/{id}` (y en la fila de la lista, ver `Lista.test.tsx`), solo con
// `MODIFICAR_HORARIO_ALUMNO`: elige el nivel nuevo y el motivo; con la lectura `GET /api/alumnos/{id}/cambio-de-nivel?nivel=N`, ofrece cambiar también las
// clases de la primera matrícula si su plan aplica; envía `POST /api/alumnos/{id}/cambio-de-nivel`; cada error 409 tiene su texto. La API se simula: la web no
// calcula cupos ni decide qué plan aplica.

const RUTA_FICHA = `GET /api/alumnos/${ID_ALUMNO}/ficha`;
const RUTA_OPCIONES_INTERMEDIO = `GET /api/alumnos/${ID_ALUMNO}/cambio-de-nivel?nivel=INTERMEDIO`;
const RUTA_CAMBIO = `POST /api/alumnos/${ID_ALUMNO}/cambio-de-nivel`;
const MATRICULA_NOV = 'd1111111-1111-4111-8111-111111111111';
const MATRICULA_DIC = 'd2222222-2222-4222-8222-222222222222';
const PLAN2 = 'b2222222-2222-4222-8222-222222222222';
const RECOMENDACION = 'e1111111-1111-4111-8111-111111111111';
const C_LUN = 'c1111111-1111-4111-8111-111111111111';
const C_VIE = 'c4444444-4444-4444-8444-444444444444';

const CLASES_ACTUALES = [
  { id: 'c9999999-9999-4999-8999-999999999991', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' },
  { id: 'c9999999-9999-4999-8999-999999999992', diaSemana: 3, horaInicio: '18:00', horaFin: '19:00' },
];

const FICHA = {
  alumno: {
    id: ID_ALUMNO,
    dni: '45678912',
    nombres: 'Lucía Fernanda',
    apellidos: 'Prado Quispe',
    fechaNacimiento: '2015-06-02',
    edad: 11,
    esMenor: true,
    telefono: '987 111 222',
    correo: null,
    direccion: null,
    gradoColegio: 'UNIVERSIDAD',
    nivel: 'BASICO',
    estado: 'ALUMNO_ACTIVO',
  },
  fichaMedica: {
    tipoSangre: 'A_NEGATIVO',
    alergias: null,
    enfermedades: null,
    medicamentos: null,
    seguro: null,
    contactoEmergencia: null,
  },
  apoderado: null,
};

function horaDelPlan(dia: number, hora: string, cupos: number) {
  const fin = `${String(Number(hora.slice(0, 2)) + 1).padStart(2, '0')}:00`;
  return { diaSemana: dia, horaInicio: hora, horaFin: fin, cuposRestantes: cupos, conPrioridad: false };
}

const horarioDe = (...dias: number[]) => dias.map((diaSemana) => ({ diaSemana, horaInicio: '18:00' }));

function matricula(id: string, mes: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    mes,
    estado: 'VIGENTE',
    plan: {
      id: PLAN2,
      nombre: 'Plan 2 veces',
      vecesPorSemana: 2,
      diasPermitidos: [1, 2, 3, 5],
      franjasPermitidas: ['17:00', '18:00'],
    },
    clases: CLASES_ACTUALES,
    clasesTotales: 8,
    clasesUsadas: 2,
    planAplica: true,
    horasDelPlan: [
      horaDelPlan(1, '18:00', 4),
      horaDelPlan(2, '18:00', 5),
      horaDelPlan(3, '18:00', 1),
      horaDelPlan(5, '17:00', 0),
      horaDelPlan(5, '18:00', 12),
    ],
    ...extra,
  };
}

function opciones(
  matriculas: unknown[] = [matricula(MATRICULA_NOV, '2026-11')],
  recomendacionPendiente: unknown = null,
) {
  return {
    alumno: { id: ID_ALUMNO, nivel: 'BASICO' },
    nivel: 'INTERMEDIO',
    recomendacionPendiente,
    matriculas,
  };
}

function respuestaCambio(conMatricula: boolean) {
  return {
    alumno: { id: ID_ALUMNO, nivel: 'INTERMEDIO' },
    matricula: conMatricula
      ? {
          id: MATRICULA_NOV,
          mes: '2026-11',
          clases: [
            { id: C_LUN, diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' },
            { id: C_VIE, diaSemana: 5, horaInicio: '18:00', horaFin: '19:00' },
          ],
          clasesTotales: 8,
          clasesUsadas: 2,
          ocurrenciasRestantes: 6,
        }
      : null,
  };
}

let nivelDeLaFicha = 'BASICO';

function servidor(
  rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO' = 'SECRETARIA',
  extra: Record<string, Manejador> = {},
) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    [`GET /api/alumnos/${ID_ALUMNO}/carnet`]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
    [RUTA_FICHA]: () => ({ estado: 200, cuerpo: { ...FICHA, alumno: { ...FICHA.alumno, nivel: nivelDeLaFicha } } }),
    [RUTA_OPCIONES_INTERMEDIO]: () => ({ estado: 200, cuerpo: opciones() }),
    [RUTA_CAMBIO]: () => ({ estado: 200, cuerpo: respuestaCambio(false) }),
    ...extra,
  });
}

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  // Noviembre de 2026 en Lima es el mes en curso: diciembre y los siguientes son posteriores.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-20T15:00:00.000Z') });
  nivelDeLaFicha = 'BASICO';
  localStorage.clear();
  sessionStorage.clear();
});

async function abrirDialogo() {
  const usuario = userEvent.setup();
  mostrar(`/panel/alumnos/${ID_ALUMNO}`);
  const ficha = await screen.findByRole('region', { name: 'Ficha' });
  await usuario.click(await within(ficha).findByRole('button', { name: 'Cambiar nivel' }));
  const dialogo = await screen.findByRole('dialog', { name: 'Cambiar nivel' });
  return { usuario, dialogo };
}

async function elegirIntermedio(usuario: ReturnType<typeof userEvent.setup>, dialogo: HTMLElement) {
  await usuario.selectOptions(within(dialogo).getByLabelText('Nivel nuevo'), 'INTERMEDIO');
  await within(dialogo).findByRole('region', { name: 'Clases del nivel nuevo' });
}

const dia = (dialogo: HTMLElement, nombre: string) => within(dialogo).getByRole('checkbox', { name: nombre });
const hora = (dialogo: HTMLElement, inicio: string) =>
  within(dialogo).getByRole('radio', { name: new RegExp(`^${inicio}`) });

/** Cambia el miércoles del horario actual por el viernes. */
async function miercolesPorViernes(usuario: ReturnType<typeof userEvent.setup>, dialogo: HTMLElement) {
  await usuario.click(dia(dialogo, 'Miércoles'));
  await usuario.click(dia(dialogo, 'Viernes'));
}

describe('«Cambiar nivel» en la ficha (lote 029, criterio 2.10)', () => {
  it.each(['ADMIN', 'SECRETARIA'] as const)('el rol %s ve «Cambiar nivel» junto al nivel', async (rol) => {
    servidor(rol);
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const ficha = await screen.findByRole('region', { name: 'Ficha' });
    expect(await within(ficha).findByRole('button', { name: 'Cambiar nivel' })).toBeInTheDocument();
    expect(within(ficha).getByText('Universidad')).toBeInTheDocument();
  });

  it.each(['ENTRENADOR', 'ALUMNO'] as const)('el rol %s no ve la ficha ni el botón ni pide opciones', async (rol) => {
    const api = servidor(rol);
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    await waitFor(() => expect(llamadas(api, 'GET /api/sesion').length).toBeGreaterThan(0));
    await new Promise((alcanzar) => setTimeout(alcanzar, 50));
    expect(screen.queryByRole('button', { name: 'Cambiar nivel' })).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_OPCIONES_INTERMEDIO)).toHaveLength(0);
  });

  it('el nivel actual no se ofrece como nivel nuevo y no se pide nada hasta elegir uno', async () => {
    const api = servidor();
    const { dialogo } = await abrirDialogo();
    const nivel = within(dialogo).getByLabelText('Nivel nuevo');
    expect(
      within(nivel)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Elige un nivel', 'Intermedio', 'Avanzado']);
    expect(within(dialogo).getByRole('button', { name: 'Cambiar nivel' })).toBeDisabled();
    expect(llamadas(api, RUTA_OPCIONES_INTERMEDIO)).toHaveLength(0);
  });

  it('con el nivel elegido ofrece cambiar también el horario de la primera matrícula, con sus cupos, y envía nivel, motivo y horario', async () => {
    const api = servidor('SECRETARIA', {
      [RUTA_CAMBIO]: () => ({ estado: 200, cuerpo: respuestaCambio(true) }),
    });
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    expect(llamadas(api, RUTA_OPCIONES_INTERMEDIO)).toHaveLength(1);
    // Sin marcar la casilla no se ofrece el horario y el texto dice que no cambian.
    expect(within(dialogo).queryByRole('checkbox', { name: 'Lunes' })).not.toBeInTheDocument();
    expect(
      within(dialogo).getByText(
        'Las clases de noviembre de 2026 no cambian solas: el alumno sigue marcando asistencia en ellas hasta que cambies su horario o renueve con clases del nivel nuevo.',
      ),
    ).toBeInTheDocument();
    await usuario.click(within(dialogo).getByLabelText('Cambiar también sus clases de noviembre de 2026'));
    // Parte del horario actual: sus días y su hora, aunque la hora tenga un solo cupo.
    expect(within(dialogo).getByText('Elegiste 2 de 2.')).toBeInTheDocument();
    expect(dia(dialogo, 'Lunes')).toBeChecked();
    expect(dia(dialogo, 'Miércoles')).toBeChecked();
    expect(hora(dialogo, '18:00')).toBeChecked();
    expect(hora(dialogo, '18:00')).toHaveAccessibleName(/Su horario/);
    expect(hora(dialogo, '17:00')).toBeDisabled();
    expect(hora(dialogo, '17:00')).toHaveAccessibleName(/Llena/);
    // Con un día menos no se puede enviar.
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Aprobó la evaluación');
    await usuario.click(dia(dialogo, 'Miércoles'));
    expect(within(dialogo).getByRole('button', { name: 'Cambiar nivel' })).toBeDisabled();
    await usuario.click(dia(dialogo, 'Viernes'));
    expect(hora(dialogo, '18:00')).toHaveAccessibleName(/12 cupos/);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar nivel' }));

    const resultado = await screen.findByRole('dialog', { name: 'Nivel cambiado' });
    expect(resultado).toHaveTextContent('Se cambió el nivel de Lucía Fernanda Prado Quispe: de Básico a Intermedio.');
    expect(resultado).toHaveTextContent(
      'Horario nuevo de noviembre de 2026: Lunes 18:00 a 19:00 · Viernes 18:00 a 19:00.',
    );
    expect(llamadas(api, RUTA_CAMBIO)).toEqual([
      {
        nivelActual: 'BASICO',
        nivel: 'INTERMEDIO',
        motivo: 'Aprobó la evaluación',
        horario: { matriculaId: MATRICULA_NOV, horario: horarioDe(1, 5) },
      },
    ]);
  });

  it('sin marcar «Cambiar también sus clases» envía solo el nivel y el motivo y dice que las clases no cambiaron', async () => {
    const api = servidor();
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Aprobó la evaluación');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar nivel' }));
    const resultado = await screen.findByRole('dialog', { name: 'Nivel cambiado' });
    expect(resultado).toHaveTextContent('Las clases de noviembre de 2026 no cambiaron');
    expect(llamadas(api, RUTA_CAMBIO)).toEqual([
      { nivelActual: 'BASICO', nivel: 'INTERMEDIO', motivo: 'Aprobó la evaluación' },
    ]);
    // La ficha se vuelve a pedir para ver el nivel nuevo.
    await waitFor(() => expect(llamadas(api, RUTA_FICHA).length).toBeGreaterThan(1));
  });

  it('el resultado dice el nivel con que se abrió el diálogo aunque la ficha se vuelva a pedir con el nivel nuevo', async () => {
    const api = servidor('SECRETARIA', {
      [RUTA_CAMBIO]: () => {
        nivelDeLaFicha = 'INTERMEDIO';
        return { estado: 200, cuerpo: respuestaCambio(false) };
      },
    });
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Aprobó la evaluación');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar nivel' }));
    await screen.findByRole('dialog', { name: 'Nivel cambiado' });
    await waitFor(() => expect(llamadas(api, RUTA_FICHA).length).toBeGreaterThan(1));
    await new Promise((alcanzar) => setTimeout(alcanzar, 50));
    const resultado = screen.getByRole('dialog', { name: 'Nivel cambiado' });
    expect(resultado).toHaveTextContent('de Básico a Intermedio.');
    expect(resultado).not.toHaveTextContent('de Intermedio a Intermedio');
  });

  it('si el plan no es para el nivel nuevo lo dice y no ofrece clases', async () => {
    servidor('SECRETARIA', {
      [RUTA_OPCIONES_INTERMEDIO]: () => ({
        estado: 200,
        cuerpo: opciones([matricula(MATRICULA_NOV, '2026-11', { planAplica: false, horasDelPlan: [] })]),
      }),
    });
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    expect(
      within(dialogo).getByText(/el plan Plan 2 veces no es para Intermedio: sus clases se cambian al renovar/),
    ).toBeInTheDocument();
    expect(within(dialogo).queryByLabelText(/Cambiar también sus clases/)).not.toBeInTheDocument();
  });

  it('con otra matrícula dice que su horario se cambia después con «Cambiar horario»; con una recomendación pendiente lo avisa', async () => {
    servidor('SECRETARIA', {
      [RUTA_OPCIONES_INTERMEDIO]: () => ({
        estado: 200,
        cuerpo: opciones([matricula(MATRICULA_NOV, '2026-11'), matricula(MATRICULA_DIC, '2026-12')], {
          id: RECOMENDACION,
          nivelPropuesto: 'AVANZADO',
        }),
      }),
    });
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    expect(
      within(dialogo).getByText(
        /También tiene la mensualidad de diciembre de 2026 \(Plan 2 veces\): su horario se cambia después con «Cambiar horario»\./,
      ),
    ).toBeInTheDocument();
    expect(within(dialogo).getByText(/recomendación de cambio de nivel pendiente \(a Avanzado\)/)).toBeInTheDocument();
    // Solo la primera matrícula ofrece clases.
    expect(within(dialogo).getAllByLabelText(/Cambiar también sus clases de/)).toHaveLength(1);
  });

  it('con meses siguientes pagados dice cuáles pasan al nivel nuevo, antes y después del cambio (039, criterio 43)', async () => {
    servidor('SECRETARIA', {
      [RUTA_OPCIONES_INTERMEDIO]: () => ({
        estado: 200,
        cuerpo: opciones([
          matricula(MATRICULA_NOV, '2026-11'),
          matricula(MATRICULA_DIC, '2026-12'),
          matricula('d3333333-3333-4333-8333-333333333333', '2027-01'),
        ]),
      }),
    });
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    expect(
      within(dialogo).getByText(
        'Las clases de noviembre de 2026 no cambian solas: el alumno sigue marcando asistencia en ellas hasta que cambies su horario. Las clases ya pagadas de diciembre de 2026 y enero de 2027 pasan a Intermedio y conservan sus días y horas.',
      ),
    ).toBeInTheDocument();
    // Las demás mensualidades se dicen en una sola frase, no una por mes.
    expect(within(dialogo).getAllByText(/También tiene/)).toHaveLength(1);
    expect(
      within(dialogo).getByText(
        'También tiene las mensualidades de diciembre de 2026 y enero de 2027: sus horarios se cambian después con «Cambiar horario».',
      ),
    ).toBeInTheDocument();
    // Si se eligen aquí las clases de noviembre, solo queda decir lo de los siguientes.
    await usuario.click(within(dialogo).getByLabelText(/Cambiar también sus clases de noviembre/));
    expect(
      within(dialogo).getByText(
        'Las clases ya pagadas de diciembre de 2026 y enero de 2027 pasan a Intermedio y conservan sus días y horas.',
      ),
    ).toBeInTheDocument();
    await usuario.click(within(dialogo).getByLabelText(/Cambiar también sus clases de noviembre/));
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Aprobó la evaluación');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar nivel' }));
    const resultado = await screen.findByRole('dialog', { name: 'Nivel cambiado' });
    expect(resultado).toHaveTextContent('Las clases de noviembre de 2026 no cambiaron');
    expect(resultado).toHaveTextContent(
      'Las clases ya pagadas de diciembre de 2026 y enero de 2027 pasaron a Intermedio y conservan sus días y horas.',
    );
  });

  it('solo con meses siguientes no habla del mes en curso, ni manda a renovar aunque el plan no sea del nivel nuevo', async () => {
    servidor('SECRETARIA', {
      [RUTA_OPCIONES_INTERMEDIO]: () => ({
        estado: 200,
        cuerpo: opciones([matricula(MATRICULA_DIC, '2026-12', { planAplica: false, horasDelPlan: [] })]),
      }),
    });
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    expect(
      within(dialogo).getByText(
        'Las clases ya pagadas de diciembre de 2026 pasan a Intermedio y conservan sus días y horas.',
      ),
    ).toBeInTheDocument();
    expect(within(dialogo).getByText(/no es para Intermedio, así que aquí no se eligen/)).toBeInTheDocument();
    expect(dialogo).not.toHaveTextContent('no cambian solas');
    expect(dialogo).not.toHaveTextContent('al renovar');
  });

  it('sin matrículas que se puedan cambiar solo cambia el nivel', async () => {
    servidor('SECRETARIA', { [RUTA_OPCIONES_INTERMEDIO]: () => ({ estado: 200, cuerpo: opciones([]) }) });
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    expect(within(dialogo).getByText(/solo cambia el nivel/)).toBeInTheDocument();
  });

  it('el motivo es obligatorio: uno muy corto no envía nada', async () => {
    const api = servidor();
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'ab');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar nivel' }));
    expect(await within(dialogo).findByRole('alert')).toBeInTheDocument();
    expect(llamadas(api, RUTA_CAMBIO)).toHaveLength(0);
  });

  it('un doble clic envía una sola vez', async () => {
    const api = servidor();
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Aprobó la evaluación');
    await usuario.dblClick(within(dialogo).getByRole('button', { name: 'Cambiar nivel' }));
    await screen.findByRole('dialog', { name: 'Nivel cambiado' });
    expect(llamadas(api, RUTA_CAMBIO)).toHaveLength(1);
  });

  it('NIVEL_DESACTUALIZADO lo dice, vuelve a pedir la ficha y no deja enviar otra vez', async () => {
    const api = servidor('SECRETARIA', { [RUTA_CAMBIO]: () => error('NIVEL_DESACTUALIZADO', 409) });
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Aprobó la evaluación');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar nivel' }));
    expect(await within(dialogo).findByText(/El nivel del alumno cambió mientras tanto/)).toBeInTheDocument();
    await waitFor(() => expect(llamadas(api, RUTA_FICHA).length).toBeGreaterThan(1));
    expect(within(dialogo).getByRole('button', { name: 'Cambiar nivel' })).toBeDisabled();
    expect(within(dialogo).getByRole('button', { name: 'Cerrar' })).toBeEnabled();
  });

  it.each([
    ['ALUMNO_INACTIVO', 409, 'El alumno está inactivo'],
    ['SIN_PERMISO', 403, 'No tienes permiso para cambiar el nivel de un alumno.'],
    ['NO_ENCONTRADO', 404, 'El alumno ya no existe o no es de tu academia.'],
  ])('%s tiene su texto en español y no deja volver a enviar', async (codigo, estado, texto) => {
    servidor('SECRETARIA', { [RUTA_CAMBIO]: () => error(codigo, estado) });
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Aprobó la evaluación');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar nivel' }));
    expect(await within(dialogo).findByText(new RegExp(texto))).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Cambiar nivel' })).toBeDisabled();
  });

  it('SIN_CUPO dice qué día y hora se llenaron, quita la hora, vuelve a leer las opciones y deja elegir otra', async () => {
    let intento = 0;
    const api = servidor('SECRETARIA', {
      [RUTA_CAMBIO]: () => {
        intento += 1;
        return intento === 1
          ? error('SIN_CUPO', 409, { horas: [{ diaSemana: 5, horaInicio: '18:00' }] })
          : { estado: 200, cuerpo: respuestaCambio(true) };
      },
    });
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    await usuario.click(within(dialogo).getByLabelText('Cambiar también sus clases de noviembre de 2026'));
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Aprobó la evaluación');
    await miercolesPorViernes(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar nivel' }));
    expect(await within(dialogo).findByText('Se llenó: Viernes 18:00 a 19:00. Elige otra opción.')).toBeInTheDocument();
    expect(hora(dialogo, '18:00')).not.toBeChecked();
    expect(hora(dialogo, '18:00')).toHaveAccessibleName(/Sin cupo/);
    await waitFor(() => expect(llamadas(api, RUTA_OPCIONES_INTERMEDIO).length).toBeGreaterThan(1));
    await usuario.click(dia(dialogo, 'Viernes'));
    await usuario.click(dia(dialogo, 'Martes'));
    await usuario.click(hora(dialogo, '18:00'));
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar nivel' }));
    await screen.findByRole('dialog', { name: 'Nivel cambiado' });
    expect(llamadas(api, RUTA_CAMBIO).map((c) => (c as { horario: { horario: unknown } }).horario.horario)).toEqual([
      horarioDe(1, 5),
      horarioDe(1, 2),
    ]);
  });

  it('MATRICULA_NO_MODIFICABLE y PLAN_NO_APLICA_AL_NIVEL desmarcan el cambio de clases y vuelven a leer las opciones', async () => {
    const api = servidor('SECRETARIA', { [RUTA_CAMBIO]: () => error('PLAN_NO_APLICA_AL_NIVEL', 409) });
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    await usuario.click(within(dialogo).getByLabelText('Cambiar también sus clases de noviembre de 2026'));
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Aprobó la evaluación');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar nivel' }));
    expect(await within(dialogo).findByText(/no es para el nivel elegido/)).toBeInTheDocument();
    expect(within(dialogo).getByLabelText('Cambiar también sus clases de noviembre de 2026')).not.toBeChecked();
    await waitFor(() => expect(llamadas(api, RUTA_OPCIONES_INTERMEDIO).length).toBeGreaterThan(1));
  });

  it('si las opciones no cargan lo dice y deja volver a intentar', async () => {
    let intentos = 0;
    servidor('SECRETARIA', {
      [RUTA_OPCIONES_INTERMEDIO]: () => {
        intentos += 1;
        return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: opciones() };
      },
    });
    const { usuario, dialogo } = await abrirDialogo();
    await usuario.selectOptions(within(dialogo).getByLabelText('Nivel nuevo'), 'INTERMEDIO');
    expect(await within(dialogo).findByText(/No pudimos cargar las opciones/)).toBeInTheDocument();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Volver a intentar' }));
    expect(await within(dialogo).findByRole('region', { name: 'Clases del nivel nuevo' })).toBeInTheDocument();
  });
});

describe('/panel/aprobaciones: recomendación que quedó obsoleta (lote 029, criterios 2.8 y 2.10)', () => {
  const ID_SOLICITUD = 'b1111111-1111-4111-8111-111111111111';
  const pendiente = (nivelDeAhora: string) => ({
    id: ID_SOLICITUD,
    tipo: 'NIVEL',
    alumno: { id: ID_ALUMNO, nombres: 'Lucía Fernanda', apellidos: 'Prado Quispe', nivel: nivelDeAhora },
    nivelActual: 'BASICO',
    nivelPropuesto: 'INTERMEDIO',
    motivo: 'Domina el crol.',
    entrenador: { nombres: 'Ernesto', apellidos: 'Valdivia Soto' },
    creadaEn: '2026-11-25T15:00:00.000Z',
  });

  it('con el nivel cambiado muestra «El nivel ya cambió a {nivel}» y oculta «Aprobar»; «Rechazar» sigue', async () => {
    servidor('SECRETARIA', {
      'GET /api/aprobaciones': () => ({
        estado: 200,
        cuerpo: {
          pendientes: [pendiente('AVANZADO')],
          hayMas: false,
          totales: { NIVEL: 1, EVALUACION: 0, COMENTARIO: 0, FOTO: 0 },
        },
      }),
    });
    mostrar('/panel/aprobaciones');
    const tarjeta = await screen.findByRole('article', { name: 'Cambio de nivel de Lucía Fernanda Prado Quispe' });
    expect(tarjeta).toHaveTextContent('El nivel ya cambió a Avanzado');
    expect(within(tarjeta).queryByRole('button', { name: /Aprobar/ })).not.toBeInTheDocument();
    expect(within(tarjeta).getByRole('button', { name: /Rechazar/ })).toBeEnabled();
  });

  it('con el mismo nivel de siempre no avisa y «Aprobar» sigue', async () => {
    servidor('SECRETARIA', {
      'GET /api/aprobaciones': () => ({
        estado: 200,
        cuerpo: {
          pendientes: [pendiente('BASICO')],
          hayMas: false,
          totales: { NIVEL: 1, EVALUACION: 0, COMENTARIO: 0, FOTO: 0 },
        },
      }),
    });
    mostrar('/panel/aprobaciones');
    const tarjeta = await screen.findByRole('article', { name: 'Cambio de nivel de Lucía Fernanda Prado Quispe' });
    expect(tarjeta).not.toHaveTextContent('El nivel ya cambió');
    expect(within(tarjeta).getByRole('button', { name: /Aprobar/ })).toBeEnabled();
  });
});

describe('horarios sin entrenador en «Cambiar nivel» (038a, criterio 12; 038b)', () => {
  const SIN_CLASE = { id: null, diaSemana: 2, horaInicio: '18:00', horaFin: '19:00' };
  const conHorarioSinClase = () =>
    opciones([matricula(MATRICULA_NOV, '2026-11', { clases: [CLASES_ACTUALES[0], SIN_CLASE] })]);

  it('entra en el horario como cualquier día: se puede conservar al cambiar de nivel', async () => {
    const api = servidor('SECRETARIA', {
      [RUTA_OPCIONES_INTERMEDIO]: () => ({ estado: 200, cuerpo: conHorarioSinClase() }),
      [RUTA_CAMBIO]: () => ({ estado: 200, cuerpo: respuestaCambio(true) }),
    });
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('checkbox', { name: /Cambiar también sus clases/ }));
    expect(dia(dialogo, 'Martes')).toBeChecked();
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Aprobó la evaluación');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar nivel' }));
    await screen.findByRole('dialog', { name: 'Nivel cambiado' });
    expect(llamadas(api, RUTA_CAMBIO)[0]).toMatchObject({ horario: { horario: horarioDe(1, 2) } });
  });
});
