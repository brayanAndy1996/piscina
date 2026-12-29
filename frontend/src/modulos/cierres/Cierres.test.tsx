import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, type Manejador, mostrar, rutaActual, sesionDe, simularApi } from '../../pruebas-api';
import { detalleDeRechazo, MOTIVO_DE_RECHAZO, mensajeDeRegistroPosterior } from '../asistencia/mensajes';
import { ErrorDeApi } from '../../api/cliente';
import { errorDeCampoDeGestion, mensajeDeGestion } from '../clases-particulares/mensajes';

// Spec 017a, criterios 20 y 21: `/panel/cierres` con la lista, «Registrar cierre», el detalle con las clases afectadas y «Anular cierre»; y los mensajes
// `CLASE_CERRADA` (asistencia) y `HORARIO_CERRADO` (clases particulares). La API se simula; que el cierre sea hacia adelante, que no se cruce y qué
// clases afecta lo decide ella.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_CIERRE = 'c1111111-1111-4111-8111-111111111111';
const ID_ANULADO = 'c2222222-2222-4222-8222-222222222222';
const ID_CLASE = 'd1111111-1111-4111-8111-111111111111';
const ID_ALUMNO_A = 'e1111111-1111-4111-8111-111111111111';
const ID_ALUMNO_B = 'e2222222-2222-4222-8222-222222222222';
const ID_PARTICULAR = 'f1111111-1111-4111-8111-111111111111';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
// 24/11/2026 10:00 en Lima.
const AHORA = new Date('2026-11-24T15:00:00.000Z');

const RUTA_LISTA = 'GET /api/cierres';
const RUTA_REGISTRAR = 'POST /api/cierres';
const RUTA_DETALLE = `GET /api/cierres/${ID_CIERRE}`;
const RUTA_ANULAR = `POST /api/cierres/${ID_CIERRE}/anulacion`;

function cierre(extra: Record<string, unknown> = {}) {
  return {
    id: ID_CIERRE,
    fecha: '2026-12-15',
    todoElDia: true,
    horaInicio: null,
    horaFin: null,
    motivo: 'FERIADO',
    detalle: 'Feriado de prueba',
    estado: 'VIGENTE',
    registradoEn: '2026-11-24T14:00:00.000Z',
    anulacion: null,
    ...extra,
  };
}

const VIGENTE = { ...cierre(), clasesAfectadas: 1 };
const FRANJA = {
  ...cierre({
    id: 'c3333333-3333-4333-8333-333333333333',
    fecha: '2026-12-16',
    todoElDia: false,
    horaInicio: '10:00',
    horaFin: '12:00',
    motivo: 'MANTENIMIENTO',
    detalle: null,
  }),
  clasesAfectadas: 3,
};
const ANULADO = {
  ...cierre({
    id: ID_ANULADO,
    fecha: '2026-12-17',
    estado: 'ANULADO',
    anulacion: { en: '2026-11-24T14:30:00.000Z', motivo: 'Se canceló el feriado' },
  }),
  clasesAfectadas: 0,
};

function lista(cierres: unknown[]) {
  return { desde: '2026-11-01', hasta: '2027-02-24', cierres, hayMas: false };
}

const CLASE = {
  id: ID_CLASE,
  nivel: 'BASICO',
  diaSemana: 2,
  horaInicio: '18:00',
  horaFin: '19:00',
  entrenador: { nombres: 'Ernesto', apellidos: 'Valdivia Soto' },
  alumnos: [
    { id: ID_ALUMNO_A, nombres: 'Lucía', apellidos: 'Herrera Campos', pagoPendiente: false },
    { id: ID_ALUMNO_B, nombres: 'Mateo', apellidos: 'Zevallos Rojas', pagoPendiente: true },
  ],
};
const PARTICULAR = {
  id: ID_PARTICULAR,
  fecha: '2026-12-15',
  horaInicio: '10:00',
  horaFin: '11:00',
  estado: 'AUTORIZADA',
  alumno: { nombres: 'Valeria', apellidos: 'Mendoza Salas' },
  entrenador: { nombres: 'Mario', apellidos: 'Castro Vega' },
};

interface Opciones {
  rol?: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR';
  cierres?: unknown[];
  detalle?: unknown;
  extra?: Record<string, Manejador>;
}

function servidor({
  rol = 'ADMIN',
  cierres = [VIGENTE, FRANJA, ANULADO],
  detalle = { cierre: cierre(), clases: [CLASE], clasesParticulares: [PARTICULAR] },
  extra = {},
}: Opciones = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol, { id: ID_YO }) }),
    [RUTA_LISTA]: () => ({ estado: 200, cuerpo: lista(cierres) }),
    [RUTA_DETALLE]: () => ({ estado: 200, cuerpo: detalle }),
    ...extra,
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

describe('permisos y menú (criterio 20)', () => {
  it('el administrador ve «Días de cierre» en el inicio y llega a /panel/cierres', async () => {
    servidor();
    mostrar('/panel');
    const enlace = await screen.findByRole('link', { name: /^Días de cierre/ });
    expect(enlace).toHaveAttribute('href', '/panel/cierres');
    await userEvent.setup().click(enlace);
    expect(await screen.findByRole('heading', { level: 1, name: 'Días de cierre' })).toBeInTheDocument();
    expect(rutaActual()).toBe('/panel/cierres');
  });

  it.each(['SECRETARIA', 'ENTRENADOR', 'ALUMNO'] as const)(
    'el rol %s no ve la opción y, si abre la dirección, ve «sin permiso» sin pedir nada',
    async (rol) => {
      const api = simularApi({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }) });
      mostrar('/panel');
      expect(await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /^Días de cierre/ })).not.toBeInTheDocument();
      mostrar('/panel/cierres');
      expect(await screen.findByText('No tienes permiso para ver esta página')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Registrar cierre' })).not.toBeInTheDocument();
      expect(llamadas(api, RUTA_LISTA)).toHaveLength(0);
    },
  );
});

describe('la lista de cierres (criterio 20)', () => {
  it('muestra cada cierre con su fecha, horario, motivo, estado y clases afectadas', async () => {
    servidor();
    mostrar('/panel/cierres');
    const vigente = within(await screen.findByRole('article', { name: 'Cierre del 15/12/2026' }));
    expect(vigente.getByText('Vigente')).toBeInTheDocument();
    expect(vigente.getByText(/Todo el día · Feriado/)).toBeInTheDocument();
    expect(vigente.getByText('Feriado de prueba')).toBeInTheDocument();
    expect(vigente.getByText('1 clase afectada')).toBeInTheDocument();
    expect(vigente.getByRole('link', { name: 'Ver las clases afectadas del cierre del 15/12/2026' })).toHaveAttribute(
      'href',
      `/panel/cierres/${ID_CIERRE}`,
    );

    const franja = within(screen.getByRole('article', { name: 'Cierre del 16/12/2026' }));
    expect(franja.getByText(/De 10:00 a 12:00 · Mantenimiento/)).toBeInTheDocument();
    expect(franja.getByText('3 clases afectadas')).toBeInTheDocument();

    const anulado = within(screen.getByRole('article', { name: 'Cierre del 17/12/2026' }));
    expect(anulado.getByText('Anulado')).toBeInTheDocument();
    expect(anulado.getByText(/Se canceló el feriado/)).toBeInTheDocument();
    expect(anulado.queryByText(/clase afectada|clases afectadas/)).not.toBeInTheDocument();
  });

  it('el filtro por estado muestra solo esos cierres, sin pedir otra lista', async () => {
    const api = servidor();
    mostrar('/panel/cierres');
    await screen.findByRole('article', { name: 'Cierre del 15/12/2026' });
    await userEvent.setup().selectOptions(screen.getByLabelText('Estado'), 'ANULADO');
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('article', { name: 'Cierre del 17/12/2026' })).toBeInTheDocument();
    expect(llamadas(api, RUTA_LISTA)).toHaveLength(1);
  });

  it('un rango de fechas se pide a la API, y uno invertido se avisa en su campo', async () => {
    const api = servidor({
      extra: {
        'GET /api/cierres?hasta=2026-10-15': () => ({ estado: 200, cuerpo: lista([]) }),
        'GET /api/cierres?hasta=2027-01-31': () => ({ estado: 200, cuerpo: lista([VIGENTE]) }),
      },
    });
    mostrar('/panel/cierres');
    await screen.findByRole('article', { name: 'Cierre del 15/12/2026' });
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-10-15' } });
    expect(await screen.findByText('La fecha inicial no puede ser posterior a la final.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2027-01-31' } });
    await waitFor(() => {
      const ultima = api.mock.calls.at(-1)?.[0];
      expect(ultima).toBe('/api/cierres?hasta=2027-01-31');
    });
  });

  it('sin cierres lo dice, y un error de carga ofrece reintentar', async () => {
    let intento = 0;
    servidor({
      cierres: [],
      extra: {
        [RUTA_LISTA]: () => (++intento === 1 ? error('ERROR', 500) : { estado: 200, cuerpo: lista([]) }),
      },
    });
    mostrar('/panel/cierres');
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron cargar los cierres.');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText(/No hay cierres en este rango/)).toBeInTheDocument();
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });
});

describe('«Registrar cierre» (criterio 20)', () => {
  async function abrir(extra: Record<string, Manejador> = {}) {
    const api = servidor({
      cierres: [],
      extra: { [RUTA_REGISTRAR]: () => ({ estado: 201, cuerpo: { cierre: cierre() } }), ...extra },
    });
    mostrar('/panel/cierres');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Registrar cierre' }));
    return { api, usuario };
  }

  it('avisa que alumnos y entrenadores verán el motivo y el detalle, y empieza con «Todo el día» marcado', async () => {
    await abrir();
    expect(screen.getByText(/alumnos y entrenadores verán el motivo y el detalle/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Todo el día')).toBeChecked();
    expect(screen.queryByLabelText('Hora de inicio')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Motivo', { exact: true })).toHaveValue('');
  });

  it('con todo vacío avisa en cada campo y no envía nada', async () => {
    const { api, usuario } = await abrir();
    await usuario.click(screen.getByRole('button', { name: 'Guardar cierre' }));
    expect(await screen.findByText('Elige la fecha del cierre.')).toBeInTheDocument();
    expect(screen.getByText('Elige el motivo del cierre.')).toBeInTheDocument();
    expect(llamadas(api, RUTA_REGISTRAR)).toHaveLength(0);
  });

  it('un cierre de todo el día se envía con su clave, sin horas', async () => {
    const { api, usuario } = await abrir();
    fireEvent.change(screen.getByLabelText('Fecha', { exact: true }), { target: { value: '2026-12-15' } });
    await usuario.selectOptions(screen.getByLabelText('Motivo', { exact: true }), 'Feriado');
    await usuario.type(screen.getByLabelText('Detalle'), '  Feriado de prueba ');
    await usuario.click(screen.getByRole('button', { name: 'Guardar cierre' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Cierre del 15/12/2026 registrado');
    expect(llamadas(api, RUTA_REGISTRAR)).toEqual([
      {
        claveIdempotencia: expect.stringMatching(UUID) as unknown,
        fecha: '2026-12-15',
        todoElDia: true,
        motivo: 'FERIADO',
        detalle: 'Feriado de prueba',
      },
    ]);
    // El formulario se cierra y vuelve el botón.
    expect(screen.getByRole('button', { name: 'Registrar cierre' })).toBeInTheDocument();
  });

  it('una franja se envía con horas enteras, y las opciones son de 06:00 a 21:00', async () => {
    const { api, usuario } = await abrir();
    await usuario.click(screen.getByLabelText('Todo el día'));
    const inicio = screen.getByLabelText('Hora de inicio');
    const fin = screen.getByLabelText('Hora de fin');
    expect(
      within(inicio)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual([
      'Elige la hora',
      ...['06', '07', '08', '09', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20'].map(
        (h) => `${h}:00`,
      ),
    ]);
    expect(within(fin).getAllByRole('option').at(-1)).toHaveTextContent('21:00');
    fireEvent.change(screen.getByLabelText('Fecha', { exact: true }), { target: { value: '2026-12-16' } });
    await usuario.selectOptions(inicio, '10:00');
    await usuario.selectOptions(fin, '12:00');
    await usuario.selectOptions(screen.getByLabelText('Motivo', { exact: true }), 'Mantenimiento');
    await usuario.click(screen.getByRole('button', { name: 'Guardar cierre' }));
    await screen.findByText(/registrado/);
    expect(llamadas(api, RUTA_REGISTRAR)).toEqual([
      expect.objectContaining({ todoElDia: false, horaInicio: '10:00', horaFin: '12:00', motivo: 'MANTENIMIENTO' }),
    ]);
  });

  it('con una franja al revés avisa en la hora de fin y no envía nada', async () => {
    const { api, usuario } = await abrir();
    await usuario.click(screen.getByLabelText('Todo el día'));
    fireEvent.change(screen.getByLabelText('Fecha', { exact: true }), { target: { value: '2026-12-16' } });
    await usuario.selectOptions(screen.getByLabelText('Hora de inicio'), '12:00');
    await usuario.selectOptions(screen.getByLabelText('Hora de fin'), '10:00');
    await usuario.selectOptions(screen.getByLabelText('Motivo', { exact: true }), 'Feriado');
    await usuario.click(screen.getByRole('button', { name: 'Guardar cierre' }));
    expect(await screen.findByText('La hora de fin debe ser posterior a la de inicio.')).toBeInTheDocument();
    expect(llamadas(api, RUTA_REGISTRAR)).toHaveLength(0);
  });

  it('con el motivo «Otro» el detalle es obligatorio', async () => {
    const { api, usuario } = await abrir();
    fireEvent.change(screen.getByLabelText('Fecha', { exact: true }), { target: { value: '2026-12-15' } });
    await usuario.selectOptions(screen.getByLabelText('Motivo', { exact: true }), 'Otro');
    await usuario.click(screen.getByRole('button', { name: 'Guardar cierre' }));
    expect(await screen.findByText('Con el motivo «Otro» el detalle es obligatorio.')).toBeInTheDocument();
    expect(llamadas(api, RUTA_REGISTRAR)).toHaveLength(0);
  });

  it('un doble clic envía una sola petición', async () => {
    const { api, usuario } = await abrir();
    fireEvent.change(screen.getByLabelText('Fecha', { exact: true }), { target: { value: '2026-12-15' } });
    await usuario.selectOptions(screen.getByLabelText('Motivo', { exact: true }), 'Feriado');
    await usuario.dblClick(screen.getByRole('button', { name: 'Guardar cierre' }));
    await screen.findByText(/registrado/);
    expect(llamadas(api, RUTA_REGISTRAR)).toHaveLength(1);
  });

  it('CIERRE_NO_PERMITIDO y CIERRE_SUPERPUESTO se dicen junto a la fecha', async () => {
    let respuesta = error('CIERRE_NO_PERMITIDO', 409, { motivo: 'PASADO' });
    const { usuario } = await abrir({ [RUTA_REGISTRAR]: () => respuesta });
    fireEvent.change(screen.getByLabelText('Fecha', { exact: true }), { target: { value: '2026-11-24' } });
    await usuario.selectOptions(screen.getByLabelText('Motivo', { exact: true }), 'Feriado');
    await usuario.click(screen.getByRole('button', { name: 'Guardar cierre' }));
    expect(await screen.findByText(/El cierre debe empezar después de este momento/)).toBeInTheDocument();

    respuesta = error('CIERRE_SUPERPUESTO', 409, {
      cierre: { id: ID_CIERRE, fecha: '2026-11-24', todoElDia: false, horaInicio: '10:00', horaFin: '12:00' },
    });
    fireEvent.change(screen.getByLabelText('Fecha', { exact: true }), { target: { value: '2026-11-25' } });
    await usuario.click(screen.getByRole('button', { name: 'Guardar cierre' }));
    expect(
      await screen.findByText(/se cruza con ese horario \(el del 24\/11\/2026, de 10:00 a 12:00\)/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/El cierre debe empezar después/)).not.toBeInTheDocument();
  });

  it('un error del servidor sin caso propio se dice arriba del botón', async () => {
    const { usuario } = await abrir({ [RUTA_REGISTRAR]: () => error('ERROR', 500) });
    fireEvent.change(screen.getByLabelText('Fecha', { exact: true }), { target: { value: '2026-12-15' } });
    await usuario.selectOptions(screen.getByLabelText('Motivo', { exact: true }), 'Feriado');
    await usuario.click(screen.getByRole('button', { name: 'Guardar cierre' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo contactar al servidor');
  });
});

describe('el detalle del cierre (criterios 12 y 20)', () => {
  it('muestra las clases afectadas con su hora, su entrenador y sus alumnos, y las particulares que se cruzan', async () => {
    servidor();
    mostrar(`/panel/cierres/${ID_CIERRE}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Cierre del 15/12/2026' })).toBeInTheDocument();
    const clases = within(await screen.findByRole('region', { name: 'Clases afectadas' }));
    expect(clases.getByText(/18:00 a 19:00/)).toBeInTheDocument();
    expect(clases.getByText(/Básico/)).toBeInTheDocument();
    expect(clases.getByText('Entrenador: Ernesto Valdivia Soto')).toBeInTheDocument();
    expect(clases.getByText('Lucía Herrera Campos')).toBeInTheDocument();
    expect(clases.getByText('Mateo Zevallos Rojas')).toBeInTheDocument();
    expect(clases.getAllByText('Pago por verificar')).toHaveLength(1);

    const particulares = within(screen.getByRole('region', { name: 'Particulares que se cruzan' }));
    expect(particulares.getByText(/15\/12\/2026, 10:00 a 11:00/)).toBeInTheDocument();
    expect(particulares.getByText(/Valeria Mendoza Salas/)).toBeInTheDocument();
    expect(particulares.getByRole('link', { name: 'Ir a clases particulares' })).toHaveAttribute(
      'href',
      '/panel/clases-particulares',
    );
  });

  it('un cierre sin clases ni particulares lo dice', async () => {
    servidor({ detalle: { cierre: cierre(), clases: [], clasesParticulares: [] } });
    mostrar(`/panel/cierres/${ID_CIERRE}`);
    expect(await screen.findByText('Este cierre no afecta a ninguna clase.')).toBeInTheDocument();
    expect(screen.getByText('Ninguna clase particular se cruza con este cierre.')).toBeInTheDocument();
  });

  const HORARIO_SIN_CLASE = {
    nivel: 'INTERMEDIO',
    diaSemana: 2,
    horaInicio: '07:00',
    horaFin: '08:00',
    alumnos: [{ id: '5f1d9a3e-1111-4222-8333-944455556666', nombres: 'Diego', apellidos: 'Paz', pagoPendiente: true }],
  };

  it('muestra los horarios sin entrenador con sus alumnos y avisa que no llevan recuperación hasta que exista su clase (038a)', async () => {
    servidor({
      detalle: { cierre: cierre(), clases: [], clasesParticulares: [], horariosSinClase: [HORARIO_SIN_CLASE] },
    });
    mostrar(`/panel/cierres/${ID_CIERRE}`);
    const seccion = within(await screen.findByRole('region', { name: 'Horarios sin entrenador asignado' }));
    expect(seccion.getByText(/07:00 a 08:00/)).toHaveTextContent('07:00 a 08:00 · Intermedio · Martes');
    expect(seccion.getByText('Sin entrenador asignado')).toBeInTheDocument();
    expect(seccion.getByText('Diego Paz')).toBeInTheDocument();
    expect(seccion.getByText('Pago por verificar')).toBeInTheDocument();
    expect(seccion.getByText(/no llevan recuperación hasta que exista su clase/)).toBeInTheDocument();
    expect(seccion.queryByRole('button', { name: /recuperación/i })).not.toBeInTheDocument();
    expect(screen.getByText('Este cierre no afecta a ninguna clase con entrenador.')).toBeInTheDocument();
  });

  it('sin horarios sin entrenador, la sección no aparece', async () => {
    servidor({ detalle: { cierre: cierre(), clases: [CLASE], clasesParticulares: [], horariosSinClase: [] } });
    mostrar(`/panel/cierres/${ID_CIERRE}`);
    await screen.findByRole('region', { name: 'Clases afectadas' });
    expect(screen.queryByRole('region', { name: 'Horarios sin entrenador asignado' })).not.toBeInTheDocument();
  });

  it('un cierre anulado muestra su anulación, no ofrece anular y no lista alumnos', async () => {
    servidor({
      detalle: {
        cierre: cierre({
          estado: 'ANULADO',
          anulacion: { en: '2026-11-24T14:30:00.000Z', motivo: 'Se canceló el feriado' },
        }),
        clases: [],
        clasesParticulares: [],
      },
    });
    mostrar(`/panel/cierres/${ID_CIERRE}`);
    expect(await screen.findByText(/Se canceló el feriado/)).toBeInTheDocument();
    expect(screen.getAllByText('Anulado').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Anular cierre' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Clases afectadas' })).not.toBeInTheDocument();
  });

  it('un cierre que no existe lo dice, sin ofrecer reintentar', async () => {
    servidor({ extra: { [RUTA_DETALLE]: () => error('NO_ENCONTRADO', 404) } });
    mostrar(`/panel/cierres/${ID_CIERRE}`);
    expect(await screen.findByRole('alert')).toHaveTextContent('El cierre no existe o no es de tu academia.');
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('la secretaria que abre la dirección ve «sin permiso» sin pedir el cierre', async () => {
    const api = servidor({ rol: 'SECRETARIA' });
    mostrar(`/panel/cierres/${ID_CIERRE}`);
    expect(await screen.findByText('No tienes permiso para ver esta página')).toBeInTheDocument();
    expect(llamadas(api, RUTA_DETALLE)).toHaveLength(0);
  });
});

describe('«Anular cierre» (criterios 9 y 20)', () => {
  async function abrirDialogo(extra: Record<string, Manejador> = {}) {
    const anulado = {
      cierre: cierre({
        estado: 'ANULADO',
        anulacion: { en: '2026-11-24T15:00:00.000Z', motivo: 'Se canceló el feriado' },
      }),
    };
    let estado: 'vigente' | 'anulado' = 'vigente';
    const api = servidor({
      extra: {
        [RUTA_DETALLE]: () => ({
          estado: 200,
          cuerpo:
            estado === 'vigente'
              ? { cierre: cierre(), clases: [CLASE], clasesParticulares: [] }
              : { ...anulado, clases: [], clasesParticulares: [] },
        }),
        [RUTA_ANULAR]: () => {
          estado = 'anulado';
          return { estado: 200, cuerpo: anulado };
        },
        ...extra,
      },
    });
    mostrar(`/panel/cierres/${ID_CIERRE}`);
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Anular cierre' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Anular cierre' });
    return { api, usuario, dialogo };
  }

  it('pide un motivo: vacío avisa y no envía nada', async () => {
    const { api, usuario, dialogo } = await abrirDialogo();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Confirmar anulación' }));
    expect(await within(dialogo).findByText(/motivo/i, { selector: '[role="alert"]' })).toBeInTheDocument();
    expect(llamadas(api, RUTA_ANULAR)).toHaveLength(0);
  });

  it('anula con el motivo, dice «Cierre anulado» y ya no muestra el botón ni a los alumnos', async () => {
    const { api, usuario, dialogo } = await abrirDialogo();
    await usuario.type(within(dialogo).getByLabelText('Motivo de la anulación'), 'Se canceló el feriado');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Confirmar anulación' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Cierre anulado');
    expect(llamadas(api, RUTA_ANULAR)).toEqual([{ motivo: 'Se canceló el feriado' }]);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Anular cierre' })).not.toBeInTheDocument());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Lucía Herrera Campos')).not.toBeInTheDocument());
    expect(screen.getAllByText('Anulado').length).toBeGreaterThan(0);
  });

  it('CIERRE_YA_EMPEZO se dice en el diálogo y deja solo «Cerrar»', async () => {
    const { usuario, dialogo } = await abrirDialogo({ [RUTA_ANULAR]: () => error('CIERRE_YA_EMPEZO', 409) });
    await usuario.type(within(dialogo).getByLabelText('Motivo de la anulación'), 'Ya no hace falta');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Confirmar anulación' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('El cierre ya empezó y no se puede anular.');
    expect(within(dialogo).getByRole('button', { name: 'Confirmar anulación' })).toBeDisabled();
    expect(within(dialogo).getByRole('button', { name: 'Cerrar' })).toBeEnabled();
  });

  it('un doble clic envía una sola petición', async () => {
    const { api, usuario, dialogo } = await abrirDialogo();
    await usuario.type(within(dialogo).getByLabelText('Motivo de la anulación'), 'Se canceló el feriado');
    await usuario.dblClick(within(dialogo).getByRole('button', { name: 'Confirmar anulación' }));
    await screen.findByText(/Cierre anulado/);
    expect(llamadas(api, RUTA_ANULAR)).toHaveLength(1);
  });
});

describe('los mensajes de los cierres en asistencia y particulares (criterios 13, 14, 17 y 20)', () => {
  it('CLASE_CERRADA dice que la piscina está cerrada, con la clase de hoy', () => {
    expect(MOTIVO_DE_RECHAZO.CLASE_CERRADA).toBe('La piscina está cerrada a esta hora.');
    const rechazo = {
      alumno: { id: ID_ALUMNO_A, nombres: 'Lucía', apellidos: 'Herrera Campos' },
      claseDeHoy: { horaInicio: '19:00', horaFin: '20:00' },
    };
    // @ts-expect-error El rechazo de la prueba solo trae lo que lee el mensaje.
    expect(detalleDeRechazo('CLASE_CERRADA', rechazo, '19:10')).toBe('Su clase de hoy es de 19:00 a 20:00.');
  });

  it('en el registro posterior CLASE_CERRADA dice que la piscina estuvo cerrada ese día', () => {
    const falla = new ErrorDeApi(409, { codigo: 'CLASE_CERRADA', mensaje: 'x' });
    expect(mensajeDeRegistroPosterior(falla)).toBe('La piscina estuvo cerrada a la hora de la clase de ese día.');
  });

  it('HORARIO_CERRADO se dice junto a la fecha de la clase particular, con el cierre que la cierra', () => {
    const falla = new ErrorDeApi(409, {
      codigo: 'HORARIO_CERRADO',
      mensaje: 'x',
      detalles: { cierre: { id: ID_CIERRE, fecha: '2026-12-15', todoElDia: true, horaInicio: null, horaFin: null } },
    });
    const mensaje = 'La piscina está cerrada en ese horario (el del 15/12/2026, todo el día). Elige otra fecha u hora.';
    expect(errorDeCampoDeGestion(falla)).toEqual({ campo: 'fecha', mensaje });
    expect(mensajeDeGestion(falla)).toBe(mensaje);
  });

  it('HORARIO_CERRADO sin detalles se dice igual, sin el cierre', () => {
    const falla = new ErrorDeApi(409, { codigo: 'HORARIO_CERRADO', mensaje: 'x' });
    expect(mensajeDeGestion(falla)).toBe('La piscina está cerrada en ese horario. Elige otra fecha u hora.');
  });
});
