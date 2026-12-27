import { type BoundFunctions, fireEvent, type queries, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorDeApi } from '../../api/cliente';
import { error, llamadas, type Manejador, mostrar, sesionDe, simularApi } from '../../pruebas-api';
import { ListaDeAsistencia } from '../asistencia/ListaDeAsistencia';
import { ResultadoAsistencia } from '../asistencia/ResultadoAsistencia';
import { carnetDePrueba, ID_ALUMNO } from '../carnet/pruebas-carnet';
import { fechaDeOfertaEnRango } from './hooks';
import { errorDeCampoDeAgendar, esAgendarSinSalida, mensajeDeAgendar, mensajeDeCancelar } from './mensajes';

// Spec 018b, criterio 39: «Agendar» y «Cancelar» en la sección «Clases recuperables» de la ficha, «Recuperación» en el escaneo y en la lista del mes,
// «Mis recuperaciones» en el panel del alumno y «Recuperaciones en mis clases» en `/panel/mi-horario`. La API se simula; qué se ofrece, qué cupos hay y
// qué se rechaza lo decide ella.

const ID_HABILITACION = 'f1111111-1111-4111-8111-111111111111';
const ID_CLASE = 'c1111111-1111-4111-8111-111111111111';
const ID_CLASE_LLENA = 'c2222222-2222-4222-8222-222222222222';
const ID_AGENDADA = 'a1111111-1111-4111-8111-111111111111';
const ID_ASISTIDA = 'a2222222-2222-4222-8222-222222222222';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
// 24/11/2026 10:00 en Lima (martes).
const AHORA = new Date('2026-11-24T15:00:00.000Z');

const RUTA_CARNET = `GET /api/alumnos/${ID_ALUMNO}/carnet`;
const RUTA_LISTA = `GET /api/alumnos/${ID_ALUMNO}/clases-recuperables`;
const RUTA_DETALLE = `GET /api/clases-recuperables/${ID_HABILITACION}`;
const RUTA_OFERTA = `GET /api/clases-recuperables/${ID_HABILITACION}/oferta?fecha=2026-12-01`;
const RUTA_AGENDAR = `POST /api/clases-recuperables/${ID_HABILITACION}/recuperaciones`;
const RUTA_CANCELAR = `POST /api/recuperaciones-agendadas/${ID_AGENDADA}/cancelacion`;

const MES_ANTERIOR = {
  mes: '2026-10',
  estado: 'FINALIZADA',
  clasesTotales: 12,
  clasesUsadas: 8,
  noUsadas: 4,
  habilitable: false,
};

function habilitacion(extra: Record<string, unknown> = {}) {
  return {
    id: ID_HABILITACION,
    mesOrigen: '2026-10',
    cantidad: 2,
    usadas: 0,
    disponibles: 2,
    fechaLimite: '2026-12-15',
    motivo: 'Estuvo enfermo todo el mes',
    estadoVisible: 'VIGENTE',
    autorizadoPor: { nombres: 'Rosa', apellidos: 'Quispe Mamani' },
    autorizadoEn: '2026-11-20T14:00:00.000Z',
    anulacion: null,
    ...extra,
  };
}

function agendada(extra: Record<string, unknown> = {}) {
  return {
    id: ID_AGENDADA,
    fecha: '2026-12-01',
    horaInicio: '17:00',
    horaFin: '18:00',
    nivel: 'INTERMEDIO',
    estadoVisible: 'PENDIENTE',
    ...extra,
  };
}

const OFERTA = {
  fecha: '2026-12-01',
  clases: [
    {
      id: ID_CLASE,
      horaInicio: '17:00',
      horaFin: '18:00',
      cuposRestantes: 20,
      entrenador: { nombres: 'Marco', apellidos: 'Salas Vega' },
    },
    {
      id: ID_CLASE_LLENA,
      horaInicio: '18:00',
      horaFin: '19:00',
      cuposRestantes: 0,
      entrenador: { nombres: 'Elena', apellidos: 'Rivas Soto' },
    },
  ],
};

function lista(claseRecuperables: unknown[]) {
  return { hoy: '2026-11-24', mesAnterior: MES_ANTERIOR, claseRecuperables };
}

function detalle(agendadas: unknown[] = [], extra: Record<string, unknown> = {}) {
  return { claseRecuperable: { ...habilitacion(extra), agendadas } };
}

function servidor(rol: 'ADMIN' | 'SECRETARIA', rutas: Record<string, Manejador> = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
    [RUTA_LISTA]: () => ({ estado: 200, cuerpo: lista([habilitacion()]) }),
    [RUTA_DETALLE]: () => ({ estado: 200, cuerpo: detalle() }),
    [RUTA_OFERTA]: () => ({ estado: 200, cuerpo: OFERTA }),
    ...rutas,
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
});

afterEach(() => {
  vi.useRealTimers();
});

async function abrirFicha(rutas: Record<string, Manejador> = {}, rol: 'ADMIN' | 'SECRETARIA' = 'SECRETARIA') {
  const api = servidor(rol, rutas);
  mostrar(`/panel/alumnos/${ID_ALUMNO}`);
  const usuario = userEvent.setup();
  const seccion = within(await screen.findByRole('region', { name: 'Clases recuperables' }));
  await seccion.findByText(/Mes anterior|No tuvo una mensualidad/);
  return { api, usuario, seccion };
}

async function abrirDialogoDeAgendar(rutas: Record<string, Manejador> = {}) {
  const abierta = await abrirFicha(rutas);
  await abierta.usuario.click(
    abierta.seccion.getByRole('button', { name: 'Agendar una recuperación de octubre de 2026' }),
  );
  const dialogo = within(await screen.findByRole('dialog', { name: 'Agendar recuperación' }));
  return { ...abierta, dialogo };
}

/** Elige la fecha de la prueba y la clase de las 17:00 de la oferta. */
async function elegirFechaYClase(dialogo: BoundFunctions<typeof queries>, usuario: ReturnType<typeof userEvent.setup>) {
  fireEvent.change(dialogo.getByLabelText('Fecha de la recuperación'), { target: { value: '2026-12-01' } });
  await dialogo.findByRole('option', { name: /17:00 a 18:00/ });
  await usuario.selectOptions(dialogo.getByLabelText('Clase'), ID_CLASE);
}

describe('«Agendar» en la ficha (criterio 39)', () => {
  it('ofrece «Agendar» en cada habilitación vigente con disponibles, con el mes en su nombre accesible', async () => {
    const { seccion } = await abrirFicha({}, 'SECRETARIA');
    expect(seccion.getByRole('button', { name: 'Agendar una recuperación de octubre de 2026' })).toBeInTheDocument();
  });

  it('no lo ofrece si no quedan disponibles, si venció o si está anulada', async () => {
    const OTRA = 'f2222222-2222-4222-8222-222222222222';
    const OTRA_MAS = 'f3333333-3333-4333-8333-333333333333';
    const { seccion } = await abrirFicha({
      [RUTA_LISTA]: () => ({
        estado: 200,
        cuerpo: lista([
          habilitacion({ id: ID_HABILITACION, mesOrigen: '2026-10', disponibles: 0, estadoVisible: 'AGOTADA' }),
          habilitacion({ id: OTRA, mesOrigen: '2026-09', estadoVisible: 'VENCIDA', fechaLimite: '2026-11-10' }),
          habilitacion({
            id: OTRA_MAS,
            mesOrigen: '2026-08',
            estadoVisible: 'ANULADA',
            anulacion: { en: '2026-11-21T14:00:00.000Z', motivo: 'Por error' },
          }),
        ]),
      }),
      [RUTA_DETALLE]: () => ({ estado: 200, cuerpo: detalle() }),
    });
    expect(seccion.getAllByTestId('clase-recuperable')).toHaveLength(3);
    expect(seccion.queryByRole('button', { name: /Agendar/ })).not.toBeInTheDocument();
  });

  it('lista las agendadas con su día, su horario y su estado; «Cancelar» solo en las pendientes', async () => {
    const { seccion } = await abrirFicha({
      [RUTA_DETALLE]: () => ({
        estado: 200,
        cuerpo: detalle([
          agendada(),
          agendada({ id: ID_ASISTIDA, fecha: '2026-11-17', estadoVisible: 'ASISTIDA' }),
          agendada({ id: 'a3333333-3333-4333-8333-333333333333', fecha: '2026-11-10', estadoVisible: 'FALTA' }),
          agendada({ id: 'a4444444-4444-4444-8444-444444444444', fecha: '2026-12-08', estadoVisible: 'CANCELADA' }),
        ]),
      }),
    });
    const elementos = await seccion.findAllByTestId('recuperacion-agendada');
    expect(elementos).toHaveLength(4);
    expect(elementos[0]).toHaveAttribute('data-estado', 'PENDIENTE');
    expect(elementos[0]).toHaveTextContent('martes 1/12 de 17:00 a 18:00');
    expect(elementos[0]).toHaveTextContent('Pendiente');
    expect(within(elementos[0] as HTMLElement).getByRole('button', { name: /Cancelar/ })).toBeInTheDocument();
    expect(elementos[1]).toHaveTextContent('Asistida');
    expect(elementos[2]).toHaveTextContent('Falta');
    expect(elementos[3]).toHaveTextContent('Cancelada');
    expect(seccion.getAllByRole('button', { name: /Cancelar/ })).toHaveLength(1);
  });

  it('sin agendadas no muestra la lista', async () => {
    const { seccion, api } = await abrirFicha();
    await waitFor(() => expect(llamadas(api, RUTA_DETALLE)).toHaveLength(1));
    expect(seccion.queryByTestId('recuperacion-agendada')).not.toBeInTheDocument();
  });

  it('abre el diálogo con la fecha de hoy como mínimo y la fecha límite como máximo, y sin clases hasta elegir la fecha', async () => {
    const { dialogo, api } = await abrirDialogoDeAgendar();
    const fecha = dialogo.getByLabelText('Fecha de la recuperación');
    expect(fecha).toHaveAttribute('min', '2026-11-24');
    expect(fecha).toHaveAttribute('max', '2026-12-15');
    expect(dialogo.getByLabelText('Clase')).toBeDisabled();
    expect(llamadas(api, RUTA_OFERTA)).toHaveLength(0);
  });

  it('con una fecha fuera de la habilitación no pide la oferta y lo dice en lugar de quedarse buscando; los dos extremos sí se piden', async () => {
    const { dialogo, api } = await abrirDialogoDeAgendar();
    const campo = dialogo.getByLabelText('Fecha de la recuperación');
    const ofertas = () => api.mock.calls.filter(([url]) => String(url).includes('/oferta?'));
    for (const fuera of ['0002-12-14', '2026-11-23', '2026-12-16', '9999-01-01']) {
      fireEvent.change(campo, { target: { value: fuera } });
      expect(await dialogo.findByRole('option', { name: 'Elige una fecha dentro del rango' })).toBeInTheDocument();
      expect(dialogo.queryByRole('option', { name: 'Buscando clases…' })).not.toBeInTheDocument();
    }
    expect(ofertas()).toHaveLength(0);
    fireEvent.change(campo, { target: { value: '2026-11-24' } });
    await waitFor(() => expect(ofertas()).toHaveLength(1));
    fireEvent.change(campo, { target: { value: '2026-12-15' } });
    await waitFor(() => expect(ofertas()).toHaveLength(2));
  });

  it('fechaDeOfertaEnRango: entre hoy y la fecha límite, ambos inclusive, y solo con la fecha completa', () => {
    expect(fechaDeOfertaEnRango('2026-11-24', '2026-11-24', '2026-12-15')).toBe(true);
    expect(fechaDeOfertaEnRango('2026-12-15', '2026-11-24', '2026-12-15')).toBe(true);
    expect(fechaDeOfertaEnRango('2026-11-23', '2026-11-24', '2026-12-15')).toBe(false);
    expect(fechaDeOfertaEnRango('2026-12-16', '2026-11-24', '2026-12-15')).toBe(false);
    expect(fechaDeOfertaEnRango('0002-12-14', '2026-11-24', '2026-12-15')).toBe(false);
    expect(fechaDeOfertaEnRango('', '2026-11-24', '2026-12-15')).toBe(false);
    expect(fechaDeOfertaEnRango('2026-12', '2026-11-24', '2026-12-15')).toBe(false);
  });

  it('con la fecha pide la oferta y muestra cada clase con su horario y sus cupos; sin cupos solo se informa, no se bloquea (DT-27)', async () => {
    const { dialogo } = await abrirDialogoDeAgendar();
    fireEvent.change(dialogo.getByLabelText('Fecha de la recuperación'), { target: { value: '2026-12-01' } });
    const opcion = await dialogo.findByRole('option', { name: /17:00 a 18:00/ });
    expect(opcion).toHaveTextContent('17:00 a 18:00 · 20 cupos · con Marco Salas Vega');
    const llena = dialogo.getByRole('option', { name: /18:00 a 19:00/ });
    expect(llena).toHaveTextContent('sin cupos');
    expect(llena).toBeEnabled();
    expect(dialogo.getByLabelText('Clase')).toBeEnabled();
  });

  it('una clase que la oferta marca sin cupos se puede elegir y enviar: decide la API (DT-27)', async () => {
    const { api, usuario, dialogo } = await abrirDialogoDeAgendar({
      [RUTA_AGENDAR]: () => ({ estado: 201, cuerpo: { recuperacionAgendada: agendada({ horaInicio: '18:00' }) } }),
    });
    fireEvent.change(dialogo.getByLabelText('Fecha de la recuperación'), { target: { value: '2026-12-01' } });
    await dialogo.findByRole('option', { name: /18:00 a 19:00/ });
    await usuario.selectOptions(dialogo.getByLabelText('Clase'), ID_CLASE_LLENA);
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar recuperación' }));
    await screen.findByText(/Recuperación agendada:/);
    expect(llamadas(api, RUTA_AGENDAR)).toEqual([
      { claseId: ID_CLASE_LLENA, fecha: '2026-12-01', claveIdempotencia: expect.stringMatching(UUID) as unknown },
    ]);
  });

  it('una fecha sin clases lo dice y deja la lista sin opciones', async () => {
    const { dialogo } = await abrirDialogoDeAgendar({
      [RUTA_OFERTA]: () => ({ estado: 200, cuerpo: { fecha: '2026-12-01', clases: [] } }),
    });
    fireEvent.change(dialogo.getByLabelText('Fecha de la recuperación'), { target: { value: '2026-12-01' } });
    expect(await dialogo.findByText(/No hay clases del nivel del alumno con cupo ese día/)).toBeInTheDocument();
    expect(dialogo.getByLabelText('Clase')).toBeDisabled();
  });

  it('sin fecha ni clase avisa en cada campo y no envía nada', async () => {
    const { api, usuario, dialogo } = await abrirDialogoDeAgendar();
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar recuperación' }));
    expect(await dialogo.findByText('Elige la fecha de la recuperación.')).toBeInTheDocument();
    fireEvent.change(dialogo.getByLabelText('Fecha de la recuperación'), { target: { value: '2026-12-01' } });
    await dialogo.findByRole('option', { name: /17:00 a 18:00/ });
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar recuperación' }));
    expect(await dialogo.findByText('Elige la clase de la lista.')).toBeInTheDocument();
    expect(llamadas(api, RUTA_AGENDAR)).toHaveLength(0);
  });

  it('envía la clase, la fecha y una clave; al terminar lo dice y vuelve a pedir la ficha', async () => {
    let creada = false;
    const { api, usuario, seccion, dialogo } = await abrirDialogoDeAgendar({
      [RUTA_AGENDAR]: () => {
        creada = true;
        return { estado: 201, cuerpo: { recuperacionAgendada: agendada() } };
      },
      [RUTA_LISTA]: () => ({
        estado: 200,
        cuerpo: lista([habilitacion(creada ? { disponibles: 1 } : {})]),
      }),
      [RUTA_DETALLE]: () => ({ estado: 200, cuerpo: detalle(creada ? [agendada()] : []) }),
    });
    await elegirFechaYClase(dialogo, usuario);
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar recuperación' }));

    expect(await seccion.findByRole('status')).toHaveTextContent('Recuperación agendada: martes 1/12 de 17:00 a 18:00');
    const enviados = llamadas(api, RUTA_AGENDAR);
    expect(enviados).toEqual([
      { claseId: ID_CLASE, fecha: '2026-12-01', claveIdempotencia: expect.stringMatching(UUID) as unknown },
    ]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const nueva = await seccion.findByTestId('recuperacion-agendada');
    expect(nueva).toHaveAttribute('data-estado', 'PENDIENTE');
    expect(nueva).toHaveTextContent('martes 1/12 de 17:00 a 18:00');
    expect(await seccion.findByTestId('clase-recuperable')).toHaveTextContent('Usadas: 0 · Disponibles: 1');
  });

  it('un doble clic envía una sola petición', async () => {
    const { api, usuario, dialogo } = await abrirDialogoDeAgendar({
      [RUTA_AGENDAR]: () => ({ estado: 201, cuerpo: { recuperacionAgendada: agendada() } }),
    });
    await elegirFechaYClase(dialogo, usuario);
    await usuario.dblClick(dialogo.getByRole('button', { name: 'Confirmar recuperación' }));
    await screen.findByText(/Recuperación agendada:/);
    expect(llamadas(api, RUTA_AGENDAR)).toHaveLength(1);
  });

  it('el reintento tras un corte del servidor usa la misma clave', async () => {
    let intentos = 0;
    const { api, usuario, dialogo } = await abrirDialogoDeAgendar({
      [RUTA_AGENDAR]: () => {
        intentos += 1;
        return intentos === 1
          ? error('ERROR_INTERNO', 500)
          : { estado: 200, cuerpo: { recuperacionAgendada: agendada() } };
      },
    });
    await elegirFechaYClase(dialogo, usuario);
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar recuperación' }));
    expect(await dialogo.findByRole('alert')).toBeInTheDocument();
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar recuperación' }));
    await screen.findByText(/Recuperación agendada:/);
    const enviados = llamadas(api, RUTA_AGENDAR) as { claveIdempotencia: string }[];
    expect(enviados).toHaveLength(2);
    expect(enviados[1]?.claveIdempotencia).toBe(enviados[0]?.claveIdempotencia);
  });

  it('un 409 de cupo se muestra junto a la clase, vuelve a pedir la oferta y el diálogo sigue abierto para elegir otra', async () => {
    let ofertas = 0;
    const { api, usuario, dialogo } = await abrirDialogoDeAgendar({
      [RUTA_AGENDAR]: () => error('SIN_CUPO', 409, { claseIds: [ID_CLASE] }),
      [RUTA_OFERTA]: () => {
        ofertas += 1;
        // La segunda oferta ya trae la clase de las 17:00 sin cupos y la de las 18:00 con uno que se liberó.
        const clases =
          ofertas === 1
            ? OFERTA.clases
            : [
                { ...OFERTA.clases[0], cuposRestantes: 0 },
                { ...OFERTA.clases[1], cuposRestantes: 1 },
              ];
        return { estado: 200, cuerpo: { ...OFERTA, clases } };
      },
    });
    await elegirFechaYClase(dialogo, usuario);
    expect(llamadas(api, RUTA_OFERTA)).toHaveLength(1);
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar recuperación' }));
    expect(
      await dialogo.findByText('La hora de esa clase ya no tiene cupo ese día. Elige otra hora.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(llamadas(api, RUTA_OFERTA)).toHaveLength(2));
    expect(await dialogo.findByRole('option', { name: /18:00 a 19:00/ })).toHaveTextContent('1 cupo');
    expect(dialogo.getByRole('option', { name: /17:00 a 18:00/ })).toHaveTextContent('sin cupos');
    expect(dialogo.getAllByRole('alert')).toHaveLength(1);
    expect(dialogo.getByRole('button', { name: 'Confirmar recuperación' })).toBeEnabled();
  });

  it('un 409 de hora ocupada se muestra junto a la fecha, con el horario de lo que ya tiene', async () => {
    const { usuario, dialogo } = await abrirDialogoDeAgendar({
      [RUTA_AGENDAR]: () =>
        error('ALUMNO_CON_SESION_A_ESA_HORA', 409, {
          sesion: { tipo: 'NORMAL', horaInicio: '18:00', horaFin: '19:00' },
        }),
    });
    await elegirFechaYClase(dialogo, usuario);
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar recuperación' }));
    expect(
      await dialogo.findByText(
        'El alumno ya tiene una clase de su mensualidad a esa hora ese día, de 18:00 a 19:00. Elige otra hora u otro día.',
      ),
    ).toBeInTheDocument();
    expect(dialogo.getAllByRole('alert')).toHaveLength(1);
  });

  it('un 409 que cambia lo que se veía lo dice y deja solo cerrar', async () => {
    const { usuario, dialogo } = await abrirDialogoDeAgendar({
      [RUTA_AGENDAR]: () => error('RECUPERABLE_NO_DISPONIBLE', 409, { motivo: 'SIN_DISPONIBLES' }),
    });
    await elegirFechaYClase(dialogo, usuario);
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar recuperación' }));
    expect(await dialogo.findByRole('alert')).toHaveTextContent('ya no tiene clases recuperables disponibles');
    expect(dialogo.getByRole('button', { name: 'Confirmar recuperación' })).toBeDisabled();
    expect(dialogo.getByRole('button', { name: 'Cerrar' })).toBeEnabled();
  });

  it('un error al cargar la oferta lo dice y ofrece volver a intentar', async () => {
    const { dialogo } = await abrirDialogoDeAgendar({ [RUTA_OFERTA]: () => error('ERROR_INTERNO', 500) });
    fireEvent.change(dialogo.getByLabelText('Fecha de la recuperación'), { target: { value: '2026-12-01' } });
    expect(await dialogo.findByRole('alert')).toHaveTextContent('No pudimos cargar las clases de ese día.');
    expect(dialogo.getByRole('button', { name: 'Volver a intentar' })).toBeInTheDocument();
  });
});

describe('«Cancelar» una recuperación (criterio 39)', () => {
  async function abrirDialogoDeCancelar(rutas: Record<string, Manejador> = {}) {
    const abierta = await abrirFicha({
      [RUTA_DETALLE]: () => ({ estado: 200, cuerpo: detalle([agendada()]) }),
      ...rutas,
    });
    await abierta.usuario.click(await abierta.seccion.findByRole('button', { name: /Cancelar la recuperación/ }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Cancelar recuperación' }));
    return { ...abierta, dialogo };
  }

  it('pide el motivo, cancela, lo dice y vuelve a pedir la ficha', async () => {
    let cancelada = false;
    const { api, usuario, seccion, dialogo } = await abrirDialogoDeCancelar({
      [RUTA_CANCELAR]: () => {
        cancelada = true;
        return { estado: 200, cuerpo: { recuperacionAgendada: agendada({ estadoVisible: 'CANCELADA' }) } };
      },
      [RUTA_DETALLE]: () => ({
        estado: 200,
        cuerpo: detalle([agendada(cancelada ? { estadoVisible: 'CANCELADA' } : {})]),
      }),
    });
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar cancelación' }));
    expect(await dialogo.findByRole('alert')).toHaveTextContent('El motivo debe tener al menos 3 caracteres.');
    expect(llamadas(api, RUTA_CANCELAR)).toHaveLength(0);

    await usuario.type(dialogo.getByLabelText('Motivo de la cancelación'), '  El alumno pidió otro día ');
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar cancelación' }));
    expect(await seccion.findByRole('status')).toHaveTextContent(
      'Se canceló la recuperación del martes 1/12 de 17:00 a 18:00',
    );
    expect(llamadas(api, RUTA_CANCELAR)).toEqual([{ motivo: 'El alumno pidió otro día' }]);
    await waitFor(() =>
      expect(seccion.getByTestId('recuperacion-agendada')).toHaveAttribute('data-estado', 'CANCELADA'),
    );
    expect(seccion.queryByRole('button', { name: /Cancelar la recuperación/ })).not.toBeInTheDocument();
  });

  it('si la clase ya empezó la API lo rechaza y el diálogo lo dice sin salida', async () => {
    const { usuario, dialogo } = await abrirDialogoDeCancelar({
      [RUTA_CANCELAR]: () => error('RECUPERACION_YA_EMPEZO', 409),
    });
    await usuario.type(dialogo.getByLabelText('Motivo de la cancelación'), 'Pidió otro día');
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar cancelación' }));
    expect(await dialogo.findByRole('alert')).toHaveTextContent('ya empezó y no se puede cancelar');
    expect(dialogo.getByRole('button', { name: 'Confirmar cancelación' })).toBeDisabled();
    expect(dialogo.getByRole('button', { name: 'Cerrar' })).toBeEnabled();
  });
});

describe('los mensajes de error de la agenda (criterios 25 y 26)', () => {
  const conflicto = (codigo: string, detalles?: unknown) =>
    new ErrorDeApi(409, { codigo, mensaje: `Mensaje de ${codigo}`, ...(detalles ? { detalles } : {}) });

  it('cada rechazo va junto a su campo o se dice en general, en español claro', () => {
    expect(errorDeCampoDeAgendar(conflicto('SIN_CUPO'))?.campo).toBe('claseId');
    expect(errorDeCampoDeAgendar(conflicto('NIVEL_DISTINTO'))?.campo).toBe('claseId');
    expect(errorDeCampoDeAgendar(conflicto('HORARIO_NO_PERMITIDO', { motivo: 'CLASE_INACTIVA' }))?.campo).toBe(
      'claseId',
    );
    expect(errorDeCampoDeAgendar(conflicto('HORARIO_NO_PERMITIDO', { motivo: 'PASADO' }))).toEqual({
      campo: 'fecha',
      mensaje: 'Esa clase ya empezó o ya pasó. Elige otra fecha u otra clase.',
    });
    expect(errorDeCampoDeAgendar(conflicto('RECUPERABLE_NO_DISPONIBLE', { motivo: 'FECHA_LIMITE' }))?.campo).toBe(
      'fecha',
    );
    expect(errorDeCampoDeAgendar(conflicto('RECUPERABLE_NO_DISPONIBLE', { motivo: 'VENCIDA' }))).toBeNull();
    expect(mensajeDeAgendar(conflicto('RECUPERABLE_NO_DISPONIBLE', { motivo: 'VENCIDA' }))).toContain('ya vencieron');
    expect(mensajeDeAgendar(conflicto('RECUPERABLE_NO_DISPONIBLE', { motivo: 'ANULADA' }))).toContain('anuladas');
    expect(mensajeDeAgendar(conflicto('ALUMNO_INACTIVO'))).toContain('inactivo');
    expect(mensajeDeAgendar(conflicto('CLAVE_YA_USADA'))).toContain('otros datos');
  });

  it('la piscina cerrada dice cuál es el cierre', () => {
    const cierre = { fecha: '2026-12-01', todoElDia: false, horaInicio: '17:00', horaFin: '19:00' };
    expect(errorDeCampoDeAgendar(conflicto('HORARIO_CERRADO', { cierre }))?.mensaje).toBe(
      'La piscina está cerrada en ese horario (el del 01/12/2026, de 17:00 a 19:00). Elige otra fecha.',
    );
  });

  it('solo lo que ya no tiene arreglo en el mismo diálogo deja cerrar', () => {
    expect(esAgendarSinSalida(conflicto('ALUMNO_INACTIVO'))).toBe(true);
    expect(esAgendarSinSalida(conflicto('RECUPERABLE_NO_DISPONIBLE', { motivo: 'SIN_DISPONIBLES' }))).toBe(true);
    expect(esAgendarSinSalida(conflicto('RECUPERABLE_NO_DISPONIBLE', { motivo: 'FECHA_LIMITE' }))).toBe(false);
    expect(esAgendarSinSalida(conflicto('SIN_CUPO'))).toBe(false);
  });

  it('cancelar dice por qué no se pudo', () => {
    expect(mensajeDeCancelar(conflicto('RECUPERACION_ASISTIDA'))).toContain('ya asistió');
    expect(mensajeDeCancelar(conflicto('RECUPERACION_YA_EMPEZO'))).toContain('ya empezó');
  });
});

describe('«Recuperación» en el escaneo (criterio 39)', () => {
  const ALUMNO = {
    id: ID_ALUMNO,
    nombres: 'Lucía Fernanda',
    apellidos: 'Prado Quispe',
    nivel: 'INTERMEDIO',
    foto: null,
  };
  const RESULTADO = {
    asistencia: { fecha: '2026-12-01', horaLlegada: '17:03', estadoLlegada: 'PUNTUAL' },
    alumno: ALUMNO,
    clase: { diaSemana: 2, horaInicio: '17:00', horaFin: '18:00' },
    clases: { usadas: 1, totales: 2, restantes: 1 },
    repetida: false,
  };

  it('la recuperación agendada lleva la etiqueta, su horario y «Le quedan X de Y recuperables»', () => {
    render(
      <ResultadoAsistencia
        respuesta={
          {
            tipo: 'REGISTRADA',
            resultado: { ...RESULTADO, recuperacionAgendada: { mesOrigen: '2026-10', fechaLimite: '2026-12-15' } },
          } as never
        }
      />,
    );
    const tarjeta = within(screen.getByRole('article', { name: 'Resultado: Asistencia registrada' }));
    expect(tarjeta.getByText('Recuperación')).toBeInTheDocument();
    expect(tarjeta.getByText('martes 1/12 de 17:00 a 18:00')).toBeInTheDocument();
    expect(
      tarjeta.getByText('Recupera una clase no usada de octubre de 2026, que vence el 15/12.'),
    ).toBeInTheDocument();
    expect(tarjeta.getByText('Le quedan 1 de 2 recuperables')).toBeInTheDocument();
    expect(tarjeta.queryByText(/Clase de/)).not.toBeInTheDocument();
  });

  it('una asistencia normal no lleva la etiqueta ni dice «recuperables»', () => {
    render(<ResultadoAsistencia respuesta={{ tipo: 'REGISTRADA', resultado: RESULTADO } as never} />);
    expect(screen.queryByText('Recuperación')).not.toBeInTheDocument();
    expect(screen.getByText('Le quedan 1 de 2')).toBeInTheDocument();
    expect(screen.getByText('Clase de Martes de 17:00 a 18:00')).toBeInTheDocument();
  });
});

describe('«Recuperación» en la lista del mes (criterio 39)', () => {
  const REGISTRO = {
    tipo: 'ASISTENCIA',
    fecha: '2026-11-17',
    clase: { horaInicio: '10:00', horaFin: '11:00' },
    horaLlegada: '10:02',
    estadoLlegada: 'PUNTUAL',
    metodo: 'QR',
    registroPosterior: false,
    faltaCubierta: false,
  };

  it('la asistencia y la falta de una agendada llevan «Recuperación» y el mes de donde sale; las normales no', () => {
    render(
      <ListaDeAsistencia
        mes="2026-11"
        datos={
          {
            mes: '2026-11',
            matricula: null,
            registros: [
              { ...REGISTRO, recuperacionAgendada: { mesOrigen: '2026-10' } },
              {
                tipo: 'FALTA',
                fecha: '2026-11-10',
                clase: { horaInicio: '10:00', horaFin: '11:00' },
                recuperacionAgendada: { mesOrigen: '2026-10' },
              },
              { ...REGISTRO, fecha: '2026-11-03', clase: { horaInicio: '18:00', horaFin: '19:00' } },
            ],
          } as never
        }
      />,
    );
    const filas = within(screen.getByRole('list', { name: 'Asistencia de noviembre de 2026' })).getAllByRole(
      'listitem',
    );
    expect(filas).toHaveLength(3);
    expect(filas[0]).toHaveTextContent('Clase de 10:00 a 11:00');
    expect(filas[0]).toHaveTextContent('Recuperación');
    expect(filas[0]).toHaveTextContent('Recupera una clase no usada de octubre de 2026');
    expect(filas[1]).toHaveTextContent('Recuperación');
    expect(filas[1]).toHaveTextContent('Falta');
    expect(filas[2]).not.toHaveTextContent('Recuperación');
  });
});

describe('«Mis recuperaciones» en el panel del alumno (criterio 39)', () => {
  const RESUMEN = {
    hoy: '2026-11-24',
    mesEnCurso: '2026-11',
    alumno: {
      nombres: 'Lucía Fernanda',
      apellidos: 'Prado Quispe',
      dni: '45678912',
      nivel: 'BASICO',
      edad: 11,
      estado: 'ALUMNO_ACTIVO',
    },
    mensualidad: { estado: null, actual: null, siguiente: null, pagadoHasta: null, proximoInicio: null },
    mesesDeAsistencia: ['2026-11'],
  };
  const MIA = {
    fecha: '2026-12-01',
    horaInicio: '17:00',
    horaFin: '18:00',
    nivel: 'INTERMEDIO',
    entrenador: { nombres: 'Marco', apellidos: 'Salas Vega' },
    estadoVisible: 'PENDIENTE',
  };

  function panel(recuperaciones: unknown[]) {
    return simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ALUMNO') }),
      'GET /api/mi-panel': () => ({ estado: 200, cuerpo: RESUMEN }),
      'GET /api/mi-panel/recuperaciones-agendadas': () => ({
        estado: 200,
        cuerpo: { hoy: '2026-11-24', recuperaciones },
      }),
    });
  }

  it('lista cada recuperación con su día, su horario, el entrenador y su estado, sin botones', async () => {
    panel([MIA, { ...MIA, fecha: '2026-11-17', estadoVisible: 'ASISTIDA' }]);
    mostrar('/panel');
    const seccion = within(await screen.findByRole('region', { name: 'Mis recuperaciones' }));
    const elementos = await seccion.findAllByTestId('mi-recuperacion');
    expect(elementos).toHaveLength(2);
    expect(elementos[0]).toHaveAttribute('data-estado', 'PENDIENTE');
    expect(elementos[0]).toHaveTextContent('martes 1/12 de 17:00 a 18:00');
    expect(elementos[0]).toHaveTextContent('Pendiente');
    expect(elementos[0]).toHaveTextContent('Marco Salas Vega');
    expect(elementos[1]).toHaveTextContent('Asistida');
    expect(seccion.queryByRole('button')).not.toBeInTheDocument();
  });

  it('sin recuperaciones no muestra la sección', async () => {
    const api = panel([]);
    mostrar('/panel');
    await waitFor(() => expect(llamadas(api, 'GET /api/mi-panel/recuperaciones-agendadas')).toHaveLength(1));
    expect(screen.queryByRole('region', { name: 'Mis recuperaciones' })).not.toBeInTheDocument();
  });

  it('un error de carga lo dice y ofrece volver a intentar', async () => {
    simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ALUMNO') }),
      'GET /api/mi-panel': () => ({ estado: 200, cuerpo: RESUMEN }),
      'GET /api/mi-panel/recuperaciones-agendadas': () => error('ERROR_INTERNO', 500),
    });
    mostrar('/panel');
    const seccion = within(await screen.findByRole('region', { name: 'Mis recuperaciones' }));
    expect(await seccion.findByRole('alert')).toHaveTextContent('No pudimos cargar tus recuperaciones.');
    expect(seccion.getByRole('button', { name: 'Volver a intentar' })).toBeInTheDocument();
  });
});

describe('«Recuperaciones en mis clases» en «Mi horario» (criterio 39)', () => {
  const HORARIO = { hoy: '2026-11-30', diaSemanaHoy: 1, mes: '2026-11', clases: [] };

  function horario(recuperaciones: unknown[]) {
    return simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ENTRENADOR') }),
      'GET /api/mi-horario': () => ({ estado: 200, cuerpo: HORARIO }),
      'GET /api/mi-horario/cierres': () => ({ estado: 200, cuerpo: { hoy: '2026-11-30', cierres: [] } }),
      'GET /api/mi-horario/clases-particulares': () => ({
        estado: 200,
        cuerpo: { hoy: '2026-11-30', clasesParticulares: [] },
      }),
      'GET /api/mi-horario/recuperaciones': () => ({ estado: 200, cuerpo: { hoy: '2026-11-30', recuperaciones } }),
    });
  }

  it('lista quién recupera, cuándo y en qué clase, sin enlace a la ficha', async () => {
    horario([
      {
        fecha: '2026-11-30',
        clase: { horaInicio: '18:00', horaFin: '19:00', nivel: 'INTERMEDIO' },
        alumno: { nombres: 'Lucía Fernanda', apellidos: 'Prado Quispe' },
      },
      {
        fecha: '2026-12-02',
        clase: { horaInicio: '17:00', horaFin: '18:00', nivel: 'INTERMEDIO' },
        alumno: { nombres: 'Mario', apellidos: 'Rojas Díaz' },
      },
    ]);
    mostrar('/panel/mi-horario');
    const seccion = within(await screen.findByRole('region', { name: 'Recuperaciones en mis clases' }));
    const elementos = await seccion.findAllByTestId('recuperacion-en-mi-clase');
    expect(elementos).toHaveLength(2);
    expect(elementos[0]).toHaveTextContent('lunes 30/11 de 18:00 a 19:00');
    expect(elementos[0]).toHaveTextContent('Lucía Fernanda Prado Quispe');
    expect(elementos[0]).toHaveTextContent('Hoy');
    expect(elementos[1]).toHaveTextContent('miércoles 2/12 de 17:00 a 18:00');
    expect(elementos[1]).not.toHaveTextContent('Hoy');
    expect(seccion.queryByRole('link')).not.toBeInTheDocument();
    expect(seccion.queryByRole('button')).not.toBeInTheDocument();
  });

  it('sin recuperaciones no muestra la sección', async () => {
    const api = horario([]);
    mostrar('/panel/mi-horario');
    await waitFor(() => expect(llamadas(api, 'GET /api/mi-horario/recuperaciones')).toHaveLength(1));
    expect(screen.queryByRole('region', { name: 'Recuperaciones en mis clases' })).not.toBeInTheDocument();
  });
});
