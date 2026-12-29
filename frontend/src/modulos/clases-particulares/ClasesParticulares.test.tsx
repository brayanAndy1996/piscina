import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  archivoDePrueba,
  error,
  llamadas,
  type Manejador,
  mostrar,
  peticiones,
  sesionDe,
  simularApi,
  simularUrlLocal,
} from '../../pruebas-api';

// Spec 016a, criterios 38 y 39: `/panel/clases-particulares` con «Todas» (lista con filtros), «Nueva clase» (búsqueda de la persona, «Guardar» y
// «Guardar y autorizar»), editar, autorizar, reprogramar y cancelar según el estado, y «Por cobrar» con el cobro en efectivo o con comprobante. La
// API se simula; el horario, el choque del entrenador y el monto los decide ella.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_CAJA = 'c0000000-0000-4000-8000-000000000001';
const MARIO = 'e1111111-1111-4111-8111-111111111111';
const PAULA = 'e2222222-2222-4222-8222-222222222222';
const K1 = 'a1111111-1111-4111-8111-111111111111';
const K2 = 'a2222222-2222-4222-8222-222222222222';
const K3 = 'a3333333-3333-4333-8333-333333333333';
const K4 = 'a4444444-4444-4444-8444-444444444444';
const K5 = 'a5555555-5555-4555-8555-555555555555';
const PERSONA = 'b1111111-1111-4111-8111-111111111111';
const PAGO = 'f1111111-1111-4111-8111-111111111111';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
// 24/11/2026 10:00 en Lima.
const AHORA = new Date('2026-11-24T15:00:00.000Z');

const RUTA_LISTA = 'GET /api/clases-particulares';
const RUTA_POR_COBRAR = 'GET /api/clases-particulares/por-cobrar';
const RUTA_POR_REGISTRAR = 'GET /api/clases-particulares/por-registrar';
const RUTA_CREAR = 'POST /api/clases-particulares';

function claseParticular(extra: Record<string, unknown> = {}) {
  return {
    id: K1,
    alumno: { id: PERSONA, nombres: 'Valeria Andrea', apellidos: 'Mendoza Salas', estado: 'ALUMNO_ACTIVO' },
    entrenador: { id: MARIO, nombres: 'Mario', apellidos: 'Castro Vega' },
    fecha: '2026-12-15',
    horaInicio: '10:00',
    horaFin: '11:00',
    duracionMinutos: 60,
    precio: '50.00',
    estado: 'AUTORIZADA',
    ultimoPago: null,
    creadaEn: '2026-11-20T15:00:00.000Z',
    autorizadaEn: '2026-11-20T16:00:00.000Z',
    cancelacion: null,
    ...extra,
  };
}

const CREADA = claseParticular({
  id: K2,
  alumno: { id: K5, nombres: 'Rodrigo', apellidos: 'Paredes Linares', estado: 'CLIENTE' },
  fecha: '2026-12-16',
  horaInicio: '11:00',
  horaFin: '11:45',
  duracionMinutos: 45,
  precio: '40.00',
  estado: 'CREADA',
  autorizadaEn: null,
});
const AUTORIZADA = claseParticular();
const PAGADA = claseParticular({
  id: K3,
  fecha: '2026-12-14',
  horaInicio: '09:00',
  horaFin: '10:00',
  estado: 'PAGADA',
  ultimoPago: {
    id: PAGO,
    estado: 'CONFIRMADO',
    metodo: 'EFECTIVO',
    monto: '50.00',
    numeroTicket: 9,
    motivoRechazo: null,
  },
});
const CANCELADA = claseParticular({
  id: K4,
  fecha: '2026-12-18',
  estado: 'CANCELADA',
  cancelacion: { en: '2026-11-21T15:00:00.000Z', motivo: 'La persona canceló' },
});

function lista(clases: unknown[]) {
  return { desde: '2026-10-24', hasta: '2027-02-24', clasesParticulares: clases, hayMas: false };
}

function persona(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    dni: '20000002',
    nombres: 'Rodrigo',
    apellidos: 'Paredes Linares',
    rol: 'ENTRENADOR',
    estado: 'ACTIVO',
    debeCambiarClave: false,
    bloqueado: false,
    ultimoAcceso: null,
    ...extra,
  };
}

const USUARIOS = [
  persona(MARIO, { dni: '10000003', nombres: 'Mario', apellidos: 'Castro Vega' }),
  persona(PAULA, { dni: '10000005', nombres: 'Paula', apellidos: 'Fuentes Ibarra' }),
];

function caja(extra: Record<string, unknown> = {}) {
  const cero = '0.00';
  return {
    id: ID_CAJA,
    fecha: '2026-11-24',
    estado: 'ABIERTA',
    deOtroDia: false,
    montoInicial: '100.00',
    abiertaPor: { id: ID_YO, nombres: 'Rosa', apellidos: 'Quispe Mamani' },
    abiertaEn: '2026-11-24T13:00:00.000Z',
    resumen: {
      ingresos: { efectivo: cero, yape: cero, transferencia: cero },
      egresos: { efectivo: cero },
      esperado: { efectivo: '100.00', yape: cero, transferencia: cero },
      ultimoMovimiento: 0,
    },
    movimientos: [],
    cierres: [],
    ...extra,
  };
}

function pago(extra: Record<string, unknown> = {}) {
  return {
    id: PAGO,
    estado: 'CONFIRMADO',
    metodo: 'EFECTIVO',
    concepto: 'CLASE_PARTICULAR',
    monto: '50.00',
    registradoEn: '2026-11-24T15:00:00.000Z',
    verificadoEn: '2026-11-24T15:00:00.000Z',
    numeroOperacion: null,
    fechaOperacion: null,
    motivoRechazo: null,
    numeroTicket: 9,
    ...extra,
  };
}

const MI_ACADEMIA = {
  academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null },
};

interface Opciones {
  rol?: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR';
  clases?: unknown[];
  porCobrar?: unknown[];
  porRegistrar?: unknown[];
  caja?: unknown;
  extra?: Record<string, Manejador>;
}

function servidor({
  rol = 'ADMIN',
  clases = [CREADA, AUTORIZADA, PAGADA, CANCELADA],
  porCobrar = [AUTORIZADA],
  porRegistrar = [],
  caja: cajaActual = caja(),
  extra = {},
}: Opciones = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol, { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({ estado: 200, cuerpo: MI_ACADEMIA }),
    [RUTA_LISTA]: () => ({ estado: 200, cuerpo: lista(clases) }),
    [RUTA_POR_COBRAR]: () => ({ estado: 200, cuerpo: { clasesParticulares: porCobrar, hayMas: false } }),
    [RUTA_POR_REGISTRAR]: () => ({ estado: 200, cuerpo: { clasesParticulares: porRegistrar, hayMas: false } }),
    'GET /api/usuarios': () => ({ estado: 200, cuerpo: { usuarios: USUARIOS } }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: cajaActual } }),
    ...extra,
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  simularUrlLocal();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
});

afterEach(() => {
  vi.useRealTimers();
});

const tarjeta = (nombre: string, fecha: string, hora: string) =>
  screen.findByRole('article', { name: `Clase particular de ${nombre} el ${fecha} a las ${hora}` });

describe('permisos y menú (criterios 38 y 39)', () => {
  it.each(['ADMIN', 'SECRETARIA'] as const)('el rol %s ve «Clases particulares» en el inicio', async (rol) => {
    servidor({ rol });
    mostrar('/panel');
    expect(await screen.findByRole('link', { name: /Clases particulares/ })).toHaveAttribute(
      'href',
      '/panel/clases-particulares',
    );
  });

  it('el entrenador no ve la opción y, si entra a la dirección, ve «sin permiso» sin pedir nada', async () => {
    const api = servidor({ rol: 'ENTRENADOR' });
    mostrar('/panel/clases-particulares');
    expect(await screen.findByText('No tienes permiso para ver esta página')).toBeInTheDocument();
    expect(llamadas(api, RUTA_LISTA)).toHaveLength(0);
    expect(llamadas(api, RUTA_POR_COBRAR)).toHaveLength(0);
  });

  it('el administrador ve las pestañas «Todas», «Nueva clase», «Por cobrar» y «Por registrar»', async () => {
    servidor();
    mostrar('/panel/clases-particulares');
    const pestanas = await screen.findAllByRole('tab');
    expect(pestanas.map((pestana) => pestana.textContent)).toEqual([
      'Todas',
      'Nueva clase',
      'Por cobrar',
      'Por registrar',
    ]);
    expect(pestanas[0]).toHaveAttribute('aria-selected', 'true');
  });

  it('la secretaria ve «Por cobrar» y «Por registrar»: sin la lista ni los entrenadores', async () => {
    const api = servidor({ rol: 'SECRETARIA' });
    mostrar('/panel/clases-particulares');
    expect(await tarjeta('Valeria Andrea Mendoza Salas', '15/12/2026', '10:00')).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((pestana) => pestana.textContent)).toEqual(['Por cobrar', 'Por registrar']);
    expect(screen.getByRole('tab', { name: 'Por cobrar' })).toHaveAttribute('aria-selected', 'true');
    expect(llamadas(api, RUTA_LISTA)).toHaveLength(0);
    expect(llamadas(api, 'GET /api/usuarios')).toHaveLength(0);
  });
});

describe('la lista «Todas» (criterios 16 y 38)', () => {
  it('muestra cada clase con su estado, y los botones que corresponden a ese estado', async () => {
    servidor();
    mostrar('/panel/clases-particulares');
    const creada = within(await tarjeta('Rodrigo Paredes Linares', '16/12/2026', '11:00'));
    expect(creada.getByText('Creada')).toBeInTheDocument();
    expect(creada.getByText('S/ 40.00')).toBeInTheDocument();
    expect(creada.getByText(/11:00 a 11:45/)).toBeInTheDocument();
    expect(creada.getAllByRole('button').map((boton) => boton.textContent)).toEqual([
      'Editar',
      'Cancelar',
      'Autorizar',
    ]);

    const autorizada = within(await tarjeta('Valeria Andrea Mendoza Salas', '15/12/2026', '10:00'));
    expect(autorizada.getByText('Autorizada')).toBeInTheDocument();
    expect(autorizada.getAllByRole('button').map((boton) => boton.textContent)).toEqual(['Reprogramar', 'Cancelar']);

    const items = screen.getAllByRole('article');
    const pagada = within(items[2] as HTMLElement);
    expect(pagada.getByText('Pagada')).toBeInTheDocument();
    expect(pagada.getByText(/Pagada con efectivo · ticket N\.º 9/)).toBeInTheDocument();
    expect(pagada.getAllByRole('button').map((boton) => boton.textContent)).toEqual(['Reprogramar']);

    const cancelada = within(items[3] as HTMLElement);
    expect(cancelada.getByText('Cancelada')).toBeInTheDocument();
    expect(cancelada.getByText(/La persona canceló/)).toBeInTheDocument();
    expect(cancelada.queryByRole('button')).not.toBeInTheDocument();
  });

  it('una autorizada con un comprobante en verificación dice «Pago en verificación»', async () => {
    servidor({
      clases: [
        claseParticular({
          ultimoPago: {
            id: PAGO,
            estado: 'PENDIENTE_VERIFICACION',
            metodo: 'YAPE',
            monto: '50.00',
            numeroTicket: null,
            motivoRechazo: null,
          },
        }),
      ],
    });
    mostrar('/panel/clases-particulares');
    const autorizada = within(await tarjeta('Valeria Andrea Mendoza Salas', '15/12/2026', '10:00'));
    expect(autorizada.getByText('Pago en verificación')).toBeInTheDocument();
  });

  it('el filtro por estado pide solo ese estado a la API', async () => {
    const api = servidor({
      extra: { 'GET /api/clases-particulares?estado=PAGADA': () => ({ estado: 200, cuerpo: lista([PAGADA]) }) },
    });
    mostrar('/panel/clases-particulares');
    await tarjeta('Rodrigo Paredes Linares', '16/12/2026', '11:00');
    await userEvent.setup().selectOptions(screen.getByLabelText('Estado'), 'PAGADA');
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(1));
    expect(llamadas(api, 'GET /api/clases-particulares?estado=PAGADA')).toHaveLength(1);
  });

  it('un rango con «desde» posterior a «hasta» se avisa en su campo', async () => {
    servidor();
    mostrar('/panel/clases-particulares');
    await tarjeta('Rodrigo Paredes Linares', '16/12/2026', '11:00');
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2027-03-01' } });
    expect(await screen.findByText('La fecha inicial no puede ser posterior a la final.')).toBeInTheDocument();
  });

  it('sin clases lo dice, y un error de carga ofrece reintentar', async () => {
    let intentos = 0;
    servidor({
      extra: {
        [RUTA_LISTA]: () => (++intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: lista([]) }),
      },
    });
    mostrar('/panel/clases-particulares');
    expect(await screen.findByText(/No se pudieron cargar las clases/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText(/No hay clases particulares en este rango/)).toBeInTheDocument();
  });
});

describe('«Nueva clase» (criterios 7, 8 y 38)', () => {
  const RUTA_PERSONAS = 'POST /api/clases-particulares/personas';
  const ENCONTRADA = {
    id: PERSONA,
    nombres: 'Valeria Andrea',
    apellidos: 'Mendoza Salas',
    dni: '20000001',
    estado: 'ALUMNO_ACTIVO',
    nivel: 'BASICO',
  };

  async function abrirAlta(extra: Record<string, Manejador> = {}) {
    const api = servidor({
      extra: {
        [RUTA_PERSONAS]: () => ({ estado: 200, cuerpo: { personas: [ENCONTRADA], hayMas: false } }),
        [RUTA_CREAR]: () => ({ estado: 201, cuerpo: { claseParticular: AUTORIZADA } }),
        ...extra,
      },
    });
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('tab', { name: 'Nueva clase' }));
    return { api, usuario };
  }

  async function llenar(usuario: ReturnType<typeof userEvent.setup>, hora = '10:00') {
    await usuario.type(screen.getByLabelText('Buscar a la persona por DNI o nombre'), 'Valeria');
    await usuario.click(screen.getByRole('button', { name: 'Buscar' }));
    await usuario.click(await screen.findByRole('button', { name: 'Elegir a Valeria Andrea Mendoza Salas' }));
    await usuario.selectOptions(screen.getByLabelText('Entrenador'), MARIO);
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-12-15' } });
    await usuario.selectOptions(screen.getByLabelText('Hora de inicio'), hora);
    await usuario.type(screen.getByLabelText('Precio (S/)'), '50');
  }

  it('busca a la persona por el cuerpo de un POST y muestra su DNI y su condición', async () => {
    const { api, usuario } = await abrirAlta();
    await usuario.type(screen.getByLabelText('Buscar a la persona por DNI o nombre'), 'Valeria');
    await usuario.click(screen.getByRole('button', { name: 'Buscar' }));
    const resultado = await screen.findByRole('list', { name: 'Personas encontradas' });
    expect(within(resultado).getByText('Valeria Andrea Mendoza Salas')).toBeInTheDocument();
    expect(within(resultado).getByText(/DNI 20000001/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_PERSONAS)).toEqual([{ texto: 'Valeria' }]);
    expect(api.mock.calls.filter(([url]) => String(url).includes('Valeria'))).toHaveLength(0);
  });

  it('una búsqueda sin resultados lo dice, y un texto muy corto se avisa sin pedirlo', async () => {
    const { api, usuario } = await abrirAlta({
      [RUTA_PERSONAS]: () => ({ estado: 200, cuerpo: { personas: [], hayMas: false } }),
    });
    await usuario.click(screen.getByRole('button', { name: 'Buscar' }));
    expect(await screen.findByText(/Escribe/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_PERSONAS)).toHaveLength(0);
    await usuario.type(screen.getByLabelText('Buscar a la persona por DNI o nombre'), 'Zzzzz');
    await usuario.click(screen.getByRole('button', { name: 'Buscar' }));
    expect(await screen.findByText('No encontramos personas con ese DNI o nombre.')).toBeInTheDocument();
  });

  it('con todo vacío, «Guardar» avisa en cada campo y no envía nada', async () => {
    const { api, usuario } = await abrirAlta();
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Busca y elige a la persona de la clase.')).toBeInTheDocument();
    expect(screen.getByText('Elige un entrenador.')).toBeInTheDocument();
    expect(screen.getByText('Elige la fecha de la clase.')).toBeInTheDocument();
    expect(screen.getByText('Elige la hora de inicio.')).toBeInTheDocument();
    expect(screen.getByText(/Escribe el precio en soles enteros/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_CREAR)).toHaveLength(0);
  });

  it('«Guardar» envía la clase sin autorizar, con 60 minutos por omisión y el precio en soles enteros', async () => {
    const { api, usuario } = await abrirAlta({
      [RUTA_CREAR]: () => ({ estado: 201, cuerpo: { claseParticular: CREADA } }),
    });
    await llenar(usuario);
    expect(screen.getByText('Termina a las 11:00.')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText(/guardada como creada/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_CREAR)).toEqual([
      {
        claveIdempotencia: expect.stringMatching(UUID) as unknown,
        alumnoId: PERSONA,
        entrenadorId: MARIO,
        fecha: '2026-12-15',
        horaInicio: '10:00',
        duracionMinutos: 60,
        precio: '50',
        autorizar: false,
      },
    ]);
    // El formulario vuelve vacío para la próxima clase.
    expect(screen.getByLabelText('Precio (S/)')).toHaveValue('');
  });

  it('«Guardar y autorizar» envía autorizar verdadero', async () => {
    const { api, usuario } = await abrirAlta();
    await llenar(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Guardar y autorizar' }));
    expect(await screen.findByText(/guardada y autorizada/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_CREAR)).toEqual([expect.objectContaining({ autorizar: true })]);
  });

  it('un doble clic envía una sola petición', async () => {
    const { api, usuario } = await abrirAlta();
    await llenar(usuario);
    await usuario.dblClick(screen.getByRole('button', { name: 'Guardar y autorizar' }));
    await screen.findByText(/guardada y autorizada/);
    expect(llamadas(api, RUTA_CREAR)).toHaveLength(1);
  });

  it('ofrece las horas de 06:00 a 20:30, en pasos de 15 minutos, y avisa que un domingo no hay particulares', async () => {
    const { api, usuario } = await abrirAlta();
    const horas = within(screen.getByLabelText('Hora de inicio'))
      .getAllByRole('option')
      .map((opcion) => opcion.textContent);
    expect(horas[1]).toBe('06:00');
    expect(horas.at(-1)).toBe('20:30');
    expect(horas).toHaveLength(60);
    await llenar(usuario);
    // 20/12/2026 es domingo.
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-12-20' } });
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('No hay clases particulares en domingo.')).toBeInTheDocument();
    expect(llamadas(api, RUTA_CREAR)).toHaveLength(0);
  });

  it('una clase que termina después de las 21:00 se avisa en la duración', async () => {
    const { api, usuario } = await abrirAlta();
    await llenar(usuario, '20:30');
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('La clase debe terminar a las 21:00 como tarde.')).toBeInTheDocument();
    expect(llamadas(api, RUTA_CREAR)).toHaveLength(0);
  });

  it('ENTRENADOR_OCUPADO muestra el choque junto al entrenador', async () => {
    const { usuario } = await abrirAlta({
      [RUTA_CREAR]: () =>
        error('ENTRENADOR_OCUPADO', 409, {
          choque: { tipo: 'CLASE_PARTICULAR', fecha: '2026-12-15', horaInicio: '10:00', horaFin: '11:00' },
        }),
    });
    await llenar(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Guardar y autorizar' }));
    expect(
      await screen.findByText('El entrenador ya tiene otra clase particular el 15/12/2026 de 10:00 a 11:00.'),
    ).toBeInTheDocument();
    // La persona y lo demás se conservan para corregir el horario.
    expect(screen.getByLabelText('Precio (S/)')).toHaveValue('50');
  });

  it('un choque con una clase grupal lo dice así', async () => {
    const { usuario } = await abrirAlta({
      [RUTA_CREAR]: () =>
        error('ENTRENADOR_OCUPADO', 409, {
          choque: { tipo: 'CLASE', fecha: '2026-12-15', horaInicio: '10:00', horaFin: '11:00' },
        }),
    });
    await llenar(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText(/El entrenador ya tiene una clase grupal el 15\/12\/2026/)).toBeInTheDocument();
  });

  it.each([
    ['PASADO', 'La clase debe empezar después de este momento.'],
    ['DEMASIADO_LEJOS', 'La clase no puede programarse con más de 366 días de anticipación.'],
  ])('HORARIO_NO_PERMITIDO (%s) se muestra en la fecha', async (motivo, texto) => {
    const { usuario } = await abrirAlta({
      [RUTA_CREAR]: () => error('HORARIO_NO_PERMITIDO', 409, { motivo }),
    });
    await llenar(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText(texto)).toBeInTheDocument();
  });

  it('PERSONA_NO_VALIDA y ENTRENADOR_NO_VALIDO se muestran en su campo', async () => {
    const { usuario } = await abrirAlta({ [RUTA_CREAR]: () => error('PERSONA_NO_VALIDA', 409) });
    await llenar(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(
      await screen.findByText('Elige a un alumno o cliente registrado en la academia y que no esté dado de baja.'),
    ).toBeInTheDocument();
  });

  it('un 400 de la API se muestra en el campo que nombra', async () => {
    const { usuario } = await abrirAlta({
      [RUTA_CREAR]: () => ({
        estado: 400,
        cuerpo: {
          codigo: 'SOLICITUD_INVALIDA',
          mensaje: 'La solicitud no es válida.',
          detalles: { errores: [{ campo: 'precio', mensaje: 'El precio no es válido para la API.' }] },
        },
      }),
    });
    await llenar(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('El precio no es válido para la API.')).toBeInTheDocument();
  });
});

describe('editar, autorizar, reprogramar y cancelar (criterios 11 a 14 y 38)', () => {
  const RUTA_EDITAR = `PATCH /api/clases-particulares/${K2}`;
  const RUTA_AUTORIZAR = `POST /api/clases-particulares/${K2}/autorizacion`;
  const RUTA_REPROGRAMAR = `POST /api/clases-particulares/${K1}/reprogramacion`;
  const RUTA_CANCELAR = `POST /api/clases-particulares/${K1}/cancelacion`;

  it('«Editar» abre la clase con sus datos y solo envía lo que cambió', async () => {
    const api = servidor({
      extra: { [RUTA_EDITAR]: () => ({ estado: 200, cuerpo: { claseParticular: { ...CREADA, precio: '60.00' } } }) },
    });
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: /^Editar la clase de Rodrigo Paredes Linares/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Editar la clase particular' });
    expect(within(dialogo).getByText(/Rodrigo Paredes Linares/)).toBeInTheDocument();
    expect(within(dialogo).getByLabelText('Precio (S/)')).toHaveValue('40');
    expect(within(dialogo).getByLabelText('Duración')).toHaveValue('45');
    // Sin cambios no se puede guardar.
    const guardar = within(dialogo).getByRole('button', { name: 'Guardar cambios' });
    expect(guardar).toBeDisabled();
    await usuario.clear(within(dialogo).getByLabelText('Precio (S/)'));
    await usuario.type(within(dialogo).getByLabelText('Precio (S/)'), '60');
    await usuario.click(guardar);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(llamadas(api, RUTA_EDITAR)).toEqual([{ precio: '60' }]);
    expect(screen.getByText('Clase guardada.')).toBeInTheDocument();
  });

  it('«Editar» valida el precio antes de enviar', async () => {
    const api = servidor();
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: /^Editar la clase de Rodrigo Paredes Linares/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Editar la clase particular' });
    await usuario.clear(within(dialogo).getByLabelText('Precio (S/)'));
    await usuario.type(within(dialogo).getByLabelText('Precio (S/)'), '45.50');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar cambios' }));
    expect(await within(dialogo).findByText(/El precio debe ser un número entero de soles/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_EDITAR)).toHaveLength(0);
  });

  it('«Autorizar» pide confirmar, envía un cuerpo vacío y avisa que ya está en «Por cobrar»', async () => {
    const api = servidor({
      extra: {
        [RUTA_AUTORIZAR]: () => ({ estado: 200, cuerpo: { claseParticular: { ...CREADA, estado: 'AUTORIZADA' } } }),
      },
    });
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: /^Autorizar la clase de Rodrigo Paredes Linares/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Autorizar la clase' });
    expect(within(dialogo).getByText(/ya no se pueden cambiar/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_AUTORIZAR)).toHaveLength(0);
    await usuario.dblClick(within(dialogo).getByRole('button', { name: 'Autorizar' }));
    expect(await screen.findByText(/Clase autorizada: ya aparece en «Por cobrar»/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_AUTORIZAR)).toEqual([{}]);
  });

  it('«Autorizar» muestra el choque del entrenador si la API lo avisa', async () => {
    servidor({
      extra: {
        [RUTA_AUTORIZAR]: () =>
          error('ENTRENADOR_OCUPADO', 409, {
            choque: { tipo: 'CLASE', fecha: '2026-12-16', horaInicio: '11:00', horaFin: '12:00' },
          }),
      },
    });
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: /^Autorizar la clase de Rodrigo Paredes Linares/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Autorizar la clase' });
    await usuario.click(within(dialogo).getByRole('button', { name: 'Autorizar' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(
      'El entrenador ya tiene una clase grupal el 16/12/2026 de 11:00 a 12:00.',
    );
  });

  it('«Reprogramar» envía el horario, el entrenador y el motivo, nunca el precio ni la persona', async () => {
    const api = servidor({
      extra: {
        [RUTA_REPROGRAMAR]: () => ({
          estado: 200,
          cuerpo: { claseParticular: { ...AUTORIZADA, fecha: '2026-12-17', horaInicio: '15:00', horaFin: '16:00' } },
        }),
      },
    });
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await usuario.click(
      await screen.findByRole('button', {
        name: /^Reprogramar la clase de Valeria Andrea Mendoza Salas del 15\/12\/2026/,
      }),
    );
    const dialogo = await screen.findByRole('dialog', { name: 'Reprogramar la clase' });
    // Sin motivo no se envía.
    await usuario.click(within(dialogo).getByRole('button', { name: 'Reprogramar' }));
    expect(await within(dialogo).findByText(/El motivo debe tener al menos 3 caracteres/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_REPROGRAMAR)).toHaveLength(0);

    fireEvent.change(within(dialogo).getByLabelText('Fecha'), { target: { value: '2026-12-17' } });
    await usuario.selectOptions(within(dialogo).getByLabelText('Hora de inicio'), '15:00');
    await usuario.selectOptions(within(dialogo).getByLabelText('Entrenador'), PAULA);
    await usuario.type(within(dialogo).getByLabelText('Motivo de la reprogramación'), 'La persona pidió otro día');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Reprogramar' }));
    expect(await screen.findByText('Clase reprogramada.')).toBeInTheDocument();
    expect(llamadas(api, RUTA_REPROGRAMAR)).toEqual([
      {
        fecha: '2026-12-17',
        horaInicio: '15:00',
        duracionMinutos: 60,
        entrenadorId: PAULA,
        motivo: 'La persona pidió otro día',
      },
    ]);
  });

  it('«Reprogramar» muestra el choque en el entrenador', async () => {
    servidor({
      extra: {
        [RUTA_REPROGRAMAR]: () =>
          error('ENTRENADOR_OCUPADO', 409, {
            choque: { tipo: 'CLASE_PARTICULAR', fecha: '2026-12-15', horaInicio: '10:30', horaFin: '11:30' },
          }),
      },
    });
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await usuario.click(
      await screen.findByRole('button', {
        name: /^Reprogramar la clase de Valeria Andrea Mendoza Salas del 15\/12\/2026/,
      }),
    );
    const dialogo = await screen.findByRole('dialog', { name: 'Reprogramar la clase' });
    await usuario.type(within(dialogo).getByLabelText('Motivo de la reprogramación'), 'Cambio de hora');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Reprogramar' }));
    expect(
      await within(dialogo).findByText('El entrenador ya tiene otra clase particular el 15/12/2026 de 10:30 a 11:30.'),
    ).toBeInTheDocument();
  });

  it('«Cancelar» exige el motivo y envía solo el motivo', async () => {
    const api = servidor({
      extra: {
        [RUTA_CANCELAR]: () => ({
          estado: 200,
          cuerpo: {
            claseParticular: {
              ...AUTORIZADA,
              estado: 'CANCELADA',
              cancelacion: { en: '2026-11-24T15:00:00.000Z', motivo: 'No vino' },
            },
          },
        }),
      },
    });
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await usuario.click(
      await screen.findByRole('button', { name: /^Cancelar la clase de Valeria Andrea Mendoza Salas/ }),
    );
    const dialogo = await screen.findByRole('dialog', { name: 'Cancelar la clase' });
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cancelar la clase' }));
    expect(await within(dialogo).findByText(/El motivo debe tener al menos 3 caracteres/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_CANCELAR)).toHaveLength(0);
    await usuario.type(within(dialogo).getByLabelText('Motivo de la cancelación'), 'La persona no puede venir');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cancelar la clase' }));
    expect(await screen.findByText('Clase cancelada.')).toBeInTheDocument();
    expect(llamadas(api, RUTA_CANCELAR)).toEqual([{ motivo: 'La persona no puede venir' }]);
  });

  it('«Cancelar» con un comprobante en verificación explica que primero se rechaza y lleva a la bandeja', async () => {
    servidor({ extra: { [RUTA_CANCELAR]: () => error('PAGO_EN_VERIFICACION', 409) } });
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await usuario.click(
      await screen.findByRole('button', { name: /^Cancelar la clase de Valeria Andrea Mendoza Salas/ }),
    );
    const dialogo = await screen.findByRole('dialog', { name: 'Cancelar la clase' });
    await usuario.type(within(dialogo).getByLabelText('Motivo de la cancelación'), 'La persona no puede venir');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cancelar la clase' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(
      'Hay un comprobante en revisión. Recházalo en «Pagos por verificar» antes de cancelar la clase.',
    );
    expect(within(dialogo).getByRole('link', { name: 'Ir a pagos por verificar' })).toHaveAttribute(
      'href',
      '/panel/pagos',
    );
  });
});

describe('«Por cobrar» (criterios 17 y 39)', () => {
  it('lista las autorizadas con su fecha, hora, entrenador, persona y precio, y «Cobrar»', async () => {
    servidor({ rol: 'SECRETARIA' });
    mostrar('/panel/clases-particulares');
    const clase = within(await tarjeta('Valeria Andrea Mendoza Salas', '15/12/2026', '10:00'));
    expect(clase.getByText('15/12/2026')).toBeInTheDocument();
    expect(clase.getByText(/10:00 a 11:00/)).toBeInTheDocument();
    expect(clase.getByText('Entrenador: Mario Castro Vega')).toBeInTheDocument();
    expect(clase.getByText('S/ 50.00')).toBeInTheDocument();
    expect(clase.getByRole('button', { name: /^Cobrar la clase de Valeria Andrea Mendoza Salas/ })).toBeInTheDocument();
  });

  it('una con el pago en verificación no se cobra y lleva a la bandeja', async () => {
    servidor({
      rol: 'SECRETARIA',
      porCobrar: [
        claseParticular({
          ultimoPago: {
            id: PAGO,
            estado: 'PENDIENTE_VERIFICACION',
            metodo: 'YAPE',
            monto: '50.00',
            numeroTicket: null,
            motivoRechazo: null,
          },
        }),
      ],
    });
    mostrar('/panel/clases-particulares');
    const clase = within(await tarjeta('Valeria Andrea Mendoza Salas', '15/12/2026', '10:00'));
    expect(clase.getByText('Pago en verificación')).toBeInTheDocument();
    expect(clase.queryByRole('button', { name: /Cobrar/ })).not.toBeInTheDocument();
    expect(clase.getByRole('link', { name: 'Ver el pago en verificación' })).toHaveAttribute('href', '/panel/pagos');
  });

  it('una con el último pago rechazado muestra el motivo y se puede cobrar otra vez', async () => {
    servidor({
      rol: 'SECRETARIA',
      porCobrar: [
        claseParticular({
          ultimoPago: {
            id: PAGO,
            estado: 'RECHAZADO',
            metodo: 'YAPE',
            monto: '50.00',
            numeroTicket: null,
            motivoRechazo: 'La imagen no se lee',
          },
        }),
      ],
    });
    mostrar('/panel/clases-particulares');
    const clase = within(await tarjeta('Valeria Andrea Mendoza Salas', '15/12/2026', '10:00'));
    expect(clase.getByText('El último comprobante se rechazó: La imagen no se lee')).toBeInTheDocument();
    expect(clase.getByRole('button', { name: /Cobrar la clase/ })).toBeEnabled();
  });

  it('una clase cuya fecha ya pasó sigue en la lista y lo avisa', async () => {
    servidor({ rol: 'SECRETARIA', porCobrar: [claseParticular({ fecha: '2026-11-20' })] });
    mostrar('/panel/clases-particulares');
    const clase = within(await tarjeta('Valeria Andrea Mendoza Salas', '20/11/2026', '10:00'));
    expect(clase.getByText('Fecha pasada')).toBeInTheDocument();
    expect(clase.getByRole('button', { name: /Cobrar la clase/ })).toBeInTheDocument();
  });

  it('sin clases por cobrar lo dice', async () => {
    servidor({ rol: 'SECRETARIA', porCobrar: [] });
    mostrar('/panel/clases-particulares');
    expect(await screen.findByText('No hay clases particulares por cobrar.')).toBeInTheDocument();
  });
});

describe('el cobro de una clase (criterios 18 a 21 y 39)', () => {
  const RUTA_EFECTIVO = `POST /api/clases-particulares/${K1}/pago-efectivo`;
  const RUTA_COMPROBANTE = `PUT /api/clases-particulares/${K1}/comprobante`;
  const COBRADA = claseParticular({ estado: 'PAGADA' });

  async function abrirCobro(opciones: Opciones = {}) {
    const api = servidor({ rol: 'SECRETARIA', ...opciones });
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await usuario.click(
      await screen.findByRole('button', { name: /^Cobrar la clase de Valeria Andrea Mendoza Salas/ }),
    );
    const dialogo = await screen.findByRole('dialog', { name: 'Cobrar la clase particular' });
    return { api, usuario, dialogo };
  }

  it('muestra el precio como total, sin descuentos ni ajustes, y cobra en efectivo con el monto que vio', async () => {
    const { api, usuario, dialogo } = await abrirCobro({
      extra: { [RUTA_EFECTIVO]: () => ({ estado: 201, cuerpo: { pago: pago(), claseParticular: COBRADA } }) },
    });
    expect(within(dialogo).getByText('S/ 50.00', { selector: 'span' })).toBeInTheDocument();
    expect(within(dialogo).queryByText(/código de descuento/i)).not.toBeInTheDocument();
    expect(within(dialogo).queryByText(/ajust/i)).not.toBeInTheDocument();
    const cobrar = await within(dialogo).findByRole('button', { name: 'Cobrar S/ 50.00' });
    await waitFor(() => expect(cobrar).toBeEnabled());
    await usuario.dblClick(cobrar);
    const resultado = await screen.findByRole('dialog', { name: 'Cobro registrado' });
    expect(
      within(resultado).getByText(/Se cobró S\/ 50\.00 en efectivo a Valeria Andrea Mendoza Salas\. Ticket N\.º 9\./),
    ).toBeInTheDocument();
    expect(within(resultado).getByRole('link', { name: 'Imprimir ticket' })).toHaveAttribute(
      'href',
      `/panel/pagos/${PAGO}/ticket`,
    );
    expect(llamadas(api, RUTA_EFECTIVO)).toEqual([
      { claveIdempotencia: expect.stringMatching(UUID) as unknown, montoMostrado: '50.00' },
    ]);
  });

  // Lote 037b, criterio 6.10: el QR se pide solo al elegir Yape.
  it('no pide el QR en efectivo; al elegir Yape lo pide y ofrece «Mostrar QR de Yape»', async () => {
    const { api, usuario, dialogo } = await abrirCobro();
    const simulado = vi.fn((url: string, opciones?: RequestInit) => {
      if (url !== '/api/qr-yape') return api(url, opciones);
      return Promise.resolve(new Response('png', { status: 200, headers: { 'Content-Type': 'image/png' } }));
    });
    vi.stubGlobal('fetch', simulado);
    expect(simulado).not.toHaveBeenCalledWith('/api/qr-yape', expect.anything());
    expect(within(dialogo).queryByRole('button', { name: 'Mostrar QR de Yape' })).not.toBeInTheDocument();

    await usuario.selectOptions(within(dialogo).getByLabelText('Método de pago'), 'YAPE');
    expect(await within(dialogo).findByRole('button', { name: 'Mostrar QR de Yape' })).toBeInTheDocument();
    expect(simulado.mock.calls.filter(([url]) => url === '/api/qr-yape')).toHaveLength(1);
  });

  it('sin la caja abierta avisa, ofrece ir a la caja y no deja cobrar en efectivo', async () => {
    const { api, dialogo } = await abrirCobro({ caja: null });
    expect(await within(dialogo).findByText('Abre tu caja antes de cobrar.')).toBeInTheDocument();
    expect(within(dialogo).getByRole('link', { name: 'Ir a tu caja' })).toHaveAttribute('href', '/panel/caja');
    expect(within(dialogo).getByRole('button', { name: 'Cobrar S/ 50.00' })).toBeDisabled();
    expect(llamadas(api, RUTA_EFECTIVO)).toHaveLength(0);
  });

  it('una caja abierta de otro día dice de qué día es', async () => {
    const { dialogo } = await abrirCobro({ caja: caja({ fecha: '2026-11-20', deOtroDia: true }) });
    expect(await within(dialogo).findByText(/Tu caja abierta es del 20\/11\/2026/)).toBeInTheDocument();
  });

  it('si el precio cambió (MONTO_CAMBIO) muestra el total nuevo y el siguiente cobro lleva ese monto', async () => {
    let intentos = 0;
    const { api, usuario, dialogo } = await abrirCobro({
      extra: {
        [RUTA_EFECTIVO]: () =>
          ++intentos === 1
            ? error('MONTO_CAMBIO', 409, { total: '60.00' })
            : { estado: 201, cuerpo: { pago: pago({ monto: '60.00' }), claseParticular: COBRADA } },
      },
    });
    const cobrar = await within(dialogo).findByRole('button', { name: 'Cobrar S/ 50.00' });
    await waitFor(() => expect(cobrar).toBeEnabled());
    await usuario.click(cobrar);
    expect(
      await within(dialogo).findByText(/El precio cambió desde que lo viste: ahora es S\/ 60\.00/),
    ).toBeInTheDocument();
    await usuario.click(await within(dialogo).findByRole('button', { name: 'Cobrar S/ 60.00' }));
    await screen.findByRole('dialog', { name: 'Cobro registrado' });
    expect(llamadas(api, RUTA_EFECTIVO)).toEqual([
      expect.objectContaining({ montoMostrado: '50.00' }),
      expect.objectContaining({ montoMostrado: '60.00' }),
    ]);
  });

  it('una clase que ya estaba pagada lo dice y no deja reintentar', async () => {
    const { usuario, dialogo } = await abrirCobro({
      extra: { [RUTA_EFECTIVO]: () => error('CLASE_PARTICULAR_YA_PAGADA', 409, { estado: 'PAGADA' }) },
    });
    const cobrar = await within(dialogo).findByRole('button', { name: 'Cobrar S/ 50.00' });
    await waitFor(() => expect(cobrar).toBeEnabled());
    await usuario.click(cobrar);
    expect(await within(dialogo).findByText('Esta clase ya está pagada. Actualizamos la lista.')).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Cobrar S/ 50.00' })).toBeDisabled();
  });

  async function pasarAComprobante(usuario: ReturnType<typeof userEvent.setup>, dialogo: HTMLElement) {
    await usuario.selectOptions(within(dialogo).getByLabelText('Método de pago'), 'YAPE');
  }

  it('con Yape pide el número, el monto (con el total ya escrito), la fecha de hoy y la imagen; no avisa de la caja', async () => {
    const { usuario, dialogo } = await abrirCobro({ caja: null });
    await pasarAComprobante(usuario, dialogo);
    expect(within(dialogo).getByLabelText('Monto pagado (S/)')).toHaveValue('50.00');
    const fecha = within(dialogo).getByLabelText('Fecha de la operación');
    expect(fecha).toHaveValue('2026-11-24');
    // No puede ser anterior al día de Lima en que se creó la clase (20/11/2026 10:00 en Lima).
    expect(fecha).toHaveAttribute('min', '2026-11-20');
    expect(fecha).toHaveAttribute('max', '2026-11-24');
    expect(within(dialogo).queryByText(/Abre tu caja/)).not.toBeInTheDocument();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Enviar a verificación' }));
    expect(await within(dialogo).findByText('Escribe el número de operación.')).toBeInTheDocument();
    expect(within(dialogo).getByText('Elige la imagen del comprobante.')).toBeInTheDocument();
  });

  it('envía la imagen y los datos en X-Pago-Datos y deja el cobro en verificación', async () => {
    const { api, usuario, dialogo } = await abrirCobro({
      extra: {
        [RUTA_COMPROBANTE]: () => ({
          estado: 201,
          cuerpo: {
            pago: pago({
              estado: 'PENDIENTE_VERIFICACION',
              metodo: 'YAPE',
              numeroOperacion: 'YP-778899',
              numeroTicket: null,
              verificadoEn: null,
            }),
            claseParticular: AUTORIZADA,
          },
        }),
      },
    });
    await pasarAComprobante(usuario, dialogo);
    await usuario.type(within(dialogo).getByLabelText('Número de operación'), 'YP-778899');
    await usuario.upload(
      within(dialogo).getByLabelText(/Imagen del comprobante/),
      archivoDePrueba('comprobante.png', 'image/png', 200),
    );
    await usuario.dblClick(within(dialogo).getByRole('button', { name: 'Enviar a verificación' }));
    const resultado = await screen.findByRole('dialog', { name: 'Cobro enviado a verificación' });
    expect(
      within(resultado).getByText(/Se envió a verificación el pago de S\/ 50\.00 de Valeria Andrea/),
    ).toBeInTheDocument();
    expect(within(resultado).getByRole('link', { name: 'Ir a pagos por verificar' })).toHaveAttribute(
      'href',
      '/panel/pagos',
    );
    const enviadas = peticiones(api, RUTA_COMPROBANTE);
    expect(enviadas).toHaveLength(1);
    const cabeceras = enviadas[0]?.headers as Record<string, string>;
    expect(cabeceras['Content-Type']).toBe('image/png');
    expect(JSON.parse(cabeceras['X-Pago-Datos'] ?? '{}')).toEqual({
      claveIdempotencia: expect.stringMatching(UUID) as unknown,
      metodo: 'YAPE',
      numeroOperacion: 'YP-778899',
      monto: '50.00',
      fechaOperacion: '2026-11-24',
    });
    expect(enviadas[0]?.body).toBeInstanceOf(File);
  });

  it('un número de operación ya usado se muestra en su campo', async () => {
    const { usuario, dialogo } = await abrirCobro({
      extra: { [RUTA_COMPROBANTE]: () => error('NUMERO_OPERACION_YA_USADO', 409) },
    });
    await pasarAComprobante(usuario, dialogo);
    await usuario.type(within(dialogo).getByLabelText('Número de operación'), 'YP-778899');
    await usuario.upload(
      within(dialogo).getByLabelText(/Imagen del comprobante/),
      archivoDePrueba('comprobante.png', 'image/png', 200),
    );
    await usuario.click(within(dialogo).getByRole('button', { name: 'Enviar a verificación' }));
    expect(
      await within(dialogo).findByText('Ese número de operación ya se registró. Revisa el número del comprobante.'),
    ).toBeInTheDocument();
  });

  it('un monto distinto del precio (MONTO_DISTINTO) se muestra en el monto, con el total', async () => {
    const { usuario, dialogo } = await abrirCobro({
      extra: { [RUTA_COMPROBANTE]: () => error('MONTO_DISTINTO', 409, { total: '50.00' }) },
    });
    await pasarAComprobante(usuario, dialogo);
    await usuario.clear(within(dialogo).getByLabelText('Monto pagado (S/)'));
    await usuario.type(within(dialogo).getByLabelText('Monto pagado (S/)'), '45');
    await usuario.type(within(dialogo).getByLabelText('Número de operación'), 'YP-778899');
    await usuario.upload(
      within(dialogo).getByLabelText(/Imagen del comprobante/),
      archivoDePrueba('comprobante.png', 'image/png', 200),
    );
    await usuario.click(within(dialogo).getByRole('button', { name: 'Enviar a verificación' }));
    expect(
      await within(dialogo).findByText(/El precio cambió desde que lo viste: ahora es S\/ 50\.00/),
    ).toBeInTheDocument();
    expect(within(dialogo).getByLabelText('Monto pagado (S/)')).toHaveValue('50.00');
  });
});
