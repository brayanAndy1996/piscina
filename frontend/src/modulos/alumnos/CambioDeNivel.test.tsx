import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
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
const C_MAR = 'c2222222-2222-4222-8222-222222222222';
const C_MIE = 'c3333333-3333-4333-8333-333333333333';
const C_VIE = 'c4444444-4444-4444-8444-444444444444';
const C_VIE_LLENA = 'c5555555-5555-4555-8555-555555555555';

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

function claseDelNivel(id: string, dia: number, hora: string, cupos: number) {
  const fin = `${String(Number(hora.slice(0, 2)) + 1).padStart(2, '0')}:00`;
  return {
    id,
    nivel: 'INTERMEDIO',
    diaSemana: dia,
    horaInicio: hora,
    horaFin: fin,
    cuposRestantes: cupos,
    conPrioridad: false,
  };
}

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
      franjasPermitidas: ['18:00'],
    },
    clases: CLASES_ACTUALES,
    clasesTotales: 8,
    clasesUsadas: 2,
    planAplica: true,
    clasesDelPlan: [
      claseDelNivel(C_LUN, 1, '18:00', 4),
      claseDelNivel(C_MAR, 2, '18:00', 5),
      claseDelNivel(C_MIE, 3, '18:00', 1),
      claseDelNivel(C_VIE_LLENA, 5, '17:00', 0),
      claseDelNivel(C_VIE, 5, '18:00', 12),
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

beforeEach(() => {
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

const casilla = (dialogo: HTMLElement, dia: string, hora: string) =>
  within(within(dialogo).getByRole('group', { name: dia })).getByRole('checkbox', { name: new RegExp(`^${hora}`) });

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

  it('con el nivel elegido ofrece cambiar también las clases de la primera matrícula, con sus cupos, y envía nivel, motivo y horario', async () => {
    const api = servidor('SECRETARIA', {
      [RUTA_CAMBIO]: () => ({ estado: 200, cuerpo: respuestaCambio(true) }),
    });
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    expect(llamadas(api, RUTA_OPCIONES_INTERMEDIO)).toHaveLength(1);
    // Sin marcar la casilla no se ofrecen clases y el texto dice que no cambian.
    expect(within(dialogo).queryByRole('group', { name: 'Lunes' })).not.toBeInTheDocument();
    expect(within(dialogo).getByText(/Las clases de sus mensualidades no cambian/)).toBeInTheDocument();
    await usuario.click(within(dialogo).getByLabelText('Cambiar también sus clases de noviembre de 2026'));
    expect(within(dialogo).getByText('Elegiste 0 de 2.')).toBeInTheDocument();
    expect(within(dialogo).getByText('Llena')).toBeInTheDocument();
    expect(casilla(dialogo, 'Viernes', '17:00')).toBeDisabled();
    expect(within(within(dialogo).getByRole('group', { name: 'Miércoles' })).getByText('1 cupo')).toBeInTheDocument();
    // Falta elegir las clases: no se puede enviar.
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Aprobó la evaluación');
    expect(within(dialogo).getByRole('button', { name: 'Cambiar nivel' })).toBeDisabled();
    await usuario.click(casilla(dialogo, 'Lunes', '18:00'));
    await usuario.click(casilla(dialogo, 'Viernes', '18:00'));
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
        horario: { matriculaId: MATRICULA_NOV, claseIds: [C_LUN, C_VIE] },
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
    expect(resultado).toHaveTextContent('Sus clases no cambiaron');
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
        cuerpo: opciones([matricula(MATRICULA_NOV, '2026-11', { planAplica: false, clasesDelPlan: [] })]),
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

  it('SIN_CUPO marca las clases de detalles.claseIds, las quita de lo elegido, vuelve a leer las opciones y deja elegir otra', async () => {
    let intento = 0;
    const api = servidor('SECRETARIA', {
      [RUTA_CAMBIO]: () => {
        intento += 1;
        return intento === 1
          ? error('SIN_CUPO', 409, { claseIds: [C_VIE] })
          : { estado: 200, cuerpo: respuestaCambio(true) };
      },
    });
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    await usuario.click(within(dialogo).getByLabelText('Cambiar también sus clases de noviembre de 2026'));
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Aprobó la evaluación');
    await usuario.click(casilla(dialogo, 'Lunes', '18:00'));
    await usuario.click(casilla(dialogo, 'Viernes', '18:00'));
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar nivel' }));
    expect(await within(dialogo).findByText(/se llenó mientras elegías/)).toBeInTheDocument();
    expect(within(within(dialogo).getByRole('group', { name: 'Viernes' })).getByText('Sin cupo')).toBeInTheDocument();
    expect(casilla(dialogo, 'Viernes', '18:00')).not.toBeChecked();
    expect(within(dialogo).getByText('Elegiste 1 de 2.')).toBeInTheDocument();
    await waitFor(() => expect(llamadas(api, RUTA_OPCIONES_INTERMEDIO).length).toBeGreaterThan(1));
    await usuario.click(casilla(dialogo, 'Martes', '18:00'));
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar nivel' }));
    await screen.findByRole('dialog', { name: 'Nivel cambiado' });
    expect(llamadas(api, RUTA_CAMBIO).map((c) => (c as { horario: { claseIds: string[] } }).horario.claseIds)).toEqual([
      [C_LUN, C_VIE],
      [C_LUN, C_MAR],
    ]);
  });

  it('MATRICULA_NO_MODIFICABLE y PLAN_NO_APLICA_AL_NIVEL desmarcan el cambio de clases y vuelven a leer las opciones', async () => {
    const api = servidor('SECRETARIA', { [RUTA_CAMBIO]: () => error('PLAN_NO_APLICA_AL_NIVEL', 409) });
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    await usuario.click(within(dialogo).getByLabelText('Cambiar también sus clases de noviembre de 2026'));
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Aprobó la evaluación');
    await usuario.click(casilla(dialogo, 'Lunes', '18:00'));
    await usuario.click(casilla(dialogo, 'Viernes', '18:00'));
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

describe('horarios sin entrenador en «Cambiar nivel» (038a, criterio 12)', () => {
  const SIN_CLASE = { id: null, diaSemana: 2, horaInicio: '07:00', horaFin: '08:00' };
  const conHorarioSinClase = () =>
    opciones([matricula(MATRICULA_NOV, '2026-11', { clases: [CLASES_ACTUALES[0], SIN_CLASE] })]);

  it('dice que lo conserva si solo cambia el nivel y que lo deja si cambia también sus clases', async () => {
    servidor('SECRETARIA', { [RUTA_OPCIONES_INTERMEDIO]: () => ({ estado: 200, cuerpo: conHorarioSinClase() }) });
    const { usuario, dialogo } = await abrirDialogo();
    await elegirIntermedio(usuario, dialogo);
    const aviso = within(dialogo).getByRole('group', { name: 'Sin entrenador asignado' });
    expect(aviso).toHaveTextContent('Martes 07:00 a 08:00');
    expect(aviso).toHaveTextContent('Si solo cambias el nivel, lo conserva');
    await usuario.click(within(dialogo).getByRole('checkbox', { name: /Cambiar también sus clases/ }));
    expect(aviso).toHaveTextContent('el alumno lo deja y queda solo con las que marques');
    expect(within(dialogo).queryByRole('checkbox', { name: /^07:00/ })).not.toBeInTheDocument();
  });
});
