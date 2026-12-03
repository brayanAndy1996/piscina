import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, type Manejador, mostrar, sesionDe, simularApi } from '../../pruebas-api';

// Spec 016b, criterio 40: la pestaña «Por registrar» de `/panel/clases-particulares` y su diálogo «Registrar asistencia»: durante la clase, un clic; después
// de la clase, la hora de llegada y el motivo. La API se simula: la ventana, el motivo obligatorio y el estado de llegada los decide ella (criterio 31); aquí se
// prueba lo que la web pide, lo que envía y cómo dice cada respuesta.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const MARIO = 'e1111111-1111-4111-8111-111111111111';
const PERSONA = 'b1111111-1111-4111-8111-111111111111';
const K_EN_CURSO = 'a1111111-1111-4111-8111-111111111111';
const K_TERMINADA = 'a2222222-2222-4222-8222-222222222222';
const K_AYER = 'a3333333-3333-4333-8333-333333333333';
const K_ANTES = 'a4444444-4444-4444-8444-444444444444';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
// 24/11/2026 10:00 en Lima.
const AHORA = new Date('2026-11-24T15:00:00.000Z');

const RUTA_POR_REGISTRAR = 'GET /api/clases-particulares/por-registrar';
const RUTA_REGISTRAR = (id: string) => `POST /api/clases-particulares/${id}/asistencia`;

function clase(extra: Record<string, unknown> = {}) {
  return {
    id: K_EN_CURSO,
    alumno: { id: PERSONA, nombres: 'Valeria Andrea', apellidos: 'Mendoza Salas', estado: 'ALUMNO_ACTIVO' },
    entrenador: { id: MARIO, nombres: 'Mario', apellidos: 'Castro Vega' },
    fecha: '2026-11-24',
    horaInicio: '09:30',
    horaFin: '10:30',
    duracionMinutos: 60,
    precio: '50.00',
    estado: 'PAGADA',
    ultimoPago: {
      id: PERSONA,
      estado: 'CONFIRMADO',
      metodo: 'EFECTIVO',
      monto: '50.00',
      numeroTicket: 9,
      motivoRechazo: null,
    },
    creadaEn: '2026-11-20T15:00:00.000Z',
    autorizadaEn: '2026-11-20T16:00:00.000Z',
    cancelacion: null,
    ...extra,
  };
}

const EN_CURSO = clase();
const TERMINADA = clase({ id: K_TERMINADA, horaInicio: '08:00', horaFin: '09:00' });
const AYER = clase({ id: K_AYER, fecha: '2026-11-23', horaInicio: '18:00', horaFin: '19:00' });
const ANTES = clase({ id: K_ANTES, horaInicio: '16:00', horaFin: '17:00' });

function respuestaDeRegistro(base: Record<string, unknown>, asistencia: Record<string, unknown>) {
  return {
    claseParticular: { ...base, estado: 'REALIZADA' },
    asistencia: {
      fecha: '2026-11-24',
      horaLlegada: '10:00',
      estadoLlegada: 'PUNTUAL',
      registroPosterior: false,
      ...asistencia,
    },
  };
}

function servidor(
  rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR',
  porRegistrar: () => unknown[],
  extra: Record<string, Manejador> = {},
) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol, { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    'GET /api/clases-particulares': () => ({
      estado: 200,
      cuerpo: { desde: '2026-10-24', hasta: '2027-02-24', clasesParticulares: [], hayMas: false },
    }),
    'GET /api/clases-particulares/por-cobrar': () => ({
      estado: 200,
      cuerpo: { clasesParticulares: [], hayMas: false },
    }),
    'GET /api/usuarios': () => ({ estado: 200, cuerpo: { usuarios: [] } }),
    [RUTA_POR_REGISTRAR]: () => ({ estado: 200, cuerpo: { clasesParticulares: porRegistrar(), hayMas: false } }),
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

const tarjeta = (fecha: string, hora: string) =>
  screen.findByRole('article', { name: `Clase particular de Valeria Andrea Mendoza Salas el ${fecha} a las ${hora}` });

async function abrirPestana(usuario: ReturnType<typeof userEvent.setup>) {
  await usuario.click(await screen.findByRole('tab', { name: 'Por registrar' }));
}

async function abrirDialogo(fecha: string, hora: string, usuario: ReturnType<typeof userEvent.setup>) {
  const boton = within(await tarjeta(fecha, hora)).getByRole('button', {
    name: /^Registrar la asistencia de la clase/,
  });
  await usuario.click(boton);
  return screen.findByRole('dialog', { name: 'Registrar asistencia' });
}

describe('la pestaña «Por registrar» (criterios 35 y 40)', () => {
  it.each(['ADMIN', 'SECRETARIA'] as const)('el rol %s la ve y solo pide la lista al abrirla', async (rol) => {
    const api = servidor(rol, () => [EN_CURSO]);
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await screen.findByRole('tab', { name: 'Por registrar' });
    expect(llamadas(api, RUTA_POR_REGISTRAR)).toHaveLength(0);
    await abrirPestana(usuario);
    expect(screen.getByRole('tab', { name: 'Por registrar' })).toHaveAttribute('aria-selected', 'true');
    expect(await tarjeta('24/11/2026', '09:30')).toBeInTheDocument();
    expect(llamadas(api, RUTA_POR_REGISTRAR)).toHaveLength(1);
  });

  it('cada clase dice dónde está respecto de ahora: en curso, por empezar o terminada, con su precio y su ticket', async () => {
    servidor('SECRETARIA', () => [AYER, TERMINADA, EN_CURSO, ANTES]);
    mostrar('/panel/clases-particulares');
    await abrirPestana(userEvent.setup());
    const items = within(await screen.findByRole('list', { name: 'Clases por registrar' })).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveTextContent(
      'Ya terminó (23/11/2026, 19:00): se registra con la hora de llegada y el motivo.',
    );
    expect(items[1]).toHaveTextContent('Ya terminó (24/11/2026, 09:00)');
    expect(items[2]).toHaveTextContent('En curso ahora: se registra con un clic.');
    expect(items[3]).toHaveTextContent('Todavía no empieza: empieza a las 16:00.');
    expect(items[2]).toHaveTextContent('S/ 50.00');
    expect(items[2]).toHaveTextContent('Pagada con efectivo · ticket N.º 9');
    // Todas se pueden abrir: quien decide si ya se puede registrar es la API.
    expect(within(items[3] as HTMLElement).getByRole('button', { name: /^Registrar la asistencia/ })).toBeEnabled();
  });

  it('sin clases por registrar lo dice', async () => {
    servidor('ADMIN', () => []);
    mostrar('/panel/clases-particulares');
    await abrirPestana(userEvent.setup());
    expect(await screen.findByText('No hay clases particulares por registrar.')).toBeInTheDocument();
  });

  it('con un error ofrece «Reintentar»', async () => {
    let intentos = 0;
    servidor('ADMIN', () => [EN_CURSO], {
      [RUTA_POR_REGISTRAR]: () => {
        intentos += 1;
        return intentos === 1
          ? error('ERROR_INTERNO', 500)
          : { estado: 200, cuerpo: { clasesParticulares: [EN_CURSO], hayMas: false } };
      },
    });
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await abrirPestana(usuario);
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron cargar las clases');
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await tarjeta('24/11/2026', '09:30')).toBeInTheDocument();
  });

  it('si hay más de 200 lo avisa', async () => {
    servidor('ADMIN', () => [EN_CURSO], {
      [RUTA_POR_REGISTRAR]: () => ({ estado: 200, cuerpo: { clasesParticulares: [EN_CURSO], hayMas: true } }),
    });
    mostrar('/panel/clases-particulares');
    await abrirPestana(userEvent.setup());
    expect(await screen.findByText('Se muestran las primeras 200 clases.')).toBeInTheDocument();
  });
});

describe('durante la clase: un clic (criterios 30, 31 y 40)', () => {
  it('no pide hora ni motivo, envía solo la clave una vez aunque se haga doble clic, y avisa cómo quedó', async () => {
    let registrada = false;
    const api = servidor('SECRETARIA', () => (registrada ? [] : [EN_CURSO]), {
      [RUTA_REGISTRAR(K_EN_CURSO)]: () => {
        registrada = true;
        return { estado: 201, cuerpo: respuestaDeRegistro(EN_CURSO, {}) };
      },
    });
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await abrirPestana(usuario);
    const dialogo = within(await abrirDialogo('24/11/2026', '09:30', usuario));
    expect(dialogo.getByText(/llegó ahora/)).toBeInTheDocument();
    expect(dialogo.queryByLabelText('Hora de llegada')).not.toBeInTheDocument();
    expect(dialogo.queryByLabelText('Motivo del registro posterior')).not.toBeInTheDocument();
    await usuario.dblClick(dialogo.getByRole('button', { name: 'Registrar asistencia' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Asistencia registrada: Valeria Andrea Mendoza Salas llegó a las 10:00 (puntual). La clase quedó realizada.',
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_REGISTRAR(K_EN_CURSO))).toEqual([
      { claveIdempotencia: expect.stringMatching(UUID) as unknown },
    ]);
    // La lista se vuelve a pedir y la clase ya no está.
    expect(await screen.findByText('No hay clases particulares por registrar.')).toBeInTheDocument();
  });

  it('un reintento con la misma clave (200) lo dice sin registrar otra vez', async () => {
    servidor('ADMIN', () => [EN_CURSO], {
      [RUTA_REGISTRAR(K_EN_CURSO)]: () => ({
        estado: 200,
        cuerpo: respuestaDeRegistro(EN_CURSO, { estadoLlegada: 'TARDE', horaLlegada: '09:45' }),
      }),
    });
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await abrirPestana(usuario);
    const dialogo = within(await abrirDialogo('24/11/2026', '09:30', usuario));
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar asistencia' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      /llegó a las 09:45 \(tarde\)\. La clase quedó realizada\. Ya estaba registrada con esta misma solicitud/,
    );
  });

  it('si la API dice que falta el motivo, el diálogo pide la hora y el motivo y reintenta con la misma clave', async () => {
    let intentos = 0;
    const api = servidor('ADMIN', () => [EN_CURSO], {
      [RUTA_REGISTRAR(K_EN_CURSO)]: () => {
        intentos += 1;
        return intentos === 1
          ? error('MOTIVO_OBLIGATORIO', 409)
          : { estado: 201, cuerpo: respuestaDeRegistro(EN_CURSO, { horaLlegada: '09:40', registroPosterior: true }) };
      },
    });
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await abrirPestana(usuario);
    const dialogo = within(await abrirDialogo('24/11/2026', '09:30', usuario));
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar asistencia' }));
    expect(await dialogo.findByLabelText('Hora de llegada')).toBeInTheDocument();
    expect(dialogo.getByText(/La clase ya terminó\. Escribe la hora en que llegó/)).toBeInTheDocument();
    // El aviso no se repite como un error rojo.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.change(dialogo.getByLabelText('Hora de llegada'), { target: { value: '09:40' } });
    await usuario.type(dialogo.getByLabelText('Motivo del registro posterior'), 'No se anotó a tiempo');
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar asistencia' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/llegó a las 09:40 \(puntual\), registro posterior/);
    const [primero, segundo] = llamadas(api, RUTA_REGISTRAR(K_EN_CURSO)) as { claveIdempotencia: string }[];
    expect(primero).toEqual({ claveIdempotencia: expect.stringMatching(UUID) as unknown });
    expect(segundo).toEqual({
      claveIdempotencia: primero?.claveIdempotencia,
      horaLlegada: '09:40',
      motivo: 'No se anotó a tiempo',
    });
  });

  it('«La clase todavía no empieza» se dice en el diálogo, que sigue abierto para volver a intentar', async () => {
    servidor('ADMIN', () => [ANTES], {
      [RUTA_REGISTRAR(K_ANTES)]: () => error('CLASE_NO_INICIADA', 409),
    });
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await abrirPestana(usuario);
    const dialogo = within(await abrirDialogo('24/11/2026', '16:00', usuario));
    expect(
      dialogo.getByText('La clase empieza a las 16:00: hasta entonces no se puede registrar su asistencia.'),
    ).toBeInTheDocument();
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar asistencia' }));
    expect(await dialogo.findByRole('alert')).toHaveTextContent('La clase todavía no empieza.');
    expect(dialogo.getByRole('button', { name: 'Registrar asistencia' })).toBeEnabled();
  });
});

describe('después de la clase: hora de llegada y motivo (criterios 30, 31 y 40)', () => {
  async function abrirTerminada(
    extra: Record<string, Manejador> = {},
    clase = TERMINADA,
    fecha = '24/11/2026',
    hora = '08:00',
  ) {
    const api = servidor('SECRETARIA', () => [clase], extra);
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await abrirPestana(usuario);
    const dialogo = within(await abrirDialogo(fecha, hora, usuario));
    return { api, usuario, dialogo };
  }

  it('pide la hora de llegada y el motivo, no envía nada si faltan y avisa en cada campo', async () => {
    const { api, usuario, dialogo } = await abrirTerminada();
    expect(dialogo.getByText(/La clase ya terminó\. Indica a qué hora llegó/)).toBeInTheDocument();
    expect(dialogo.getByText('Dentro de la clase: de 08:00 a 09:00, hora de Lima.')).toBeInTheDocument();
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar asistencia' }));
    expect(await dialogo.findByText('Escribe la hora de llegada de la persona.')).toBeInTheDocument();
    fireEvent.change(dialogo.getByLabelText('Hora de llegada'), { target: { value: '08:05' } });
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar asistencia' }));
    expect(await dialogo.findByText('Escribe el motivo del registro posterior.')).toBeInTheDocument();
    await usuario.type(dialogo.getByLabelText('Motivo del registro posterior'), 'ab');
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar asistencia' }));
    expect(await dialogo.findByText(/al menos 3 caracteres/i)).toBeInTheDocument();
    expect(llamadas(api, RUTA_REGISTRAR(K_TERMINADA))).toHaveLength(0);
  });

  it('envía la hora y el motivo, y avisa que fue un registro posterior', async () => {
    const { api, usuario, dialogo } = await abrirTerminada({
      [RUTA_REGISTRAR(K_TERMINADA)]: () => ({
        estado: 201,
        cuerpo: respuestaDeRegistro(TERMINADA, {
          horaLlegada: '08:20',
          estadoLlegada: 'TARDE',
          registroPosterior: true,
        }),
      }),
    });
    fireEvent.change(dialogo.getByLabelText('Hora de llegada'), { target: { value: '08:20' } });
    await usuario.type(dialogo.getByLabelText('Motivo del registro posterior'), '  No se anotó el día de la clase  ');
    await usuario.dblClick(dialogo.getByRole('button', { name: 'Registrar asistencia' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Asistencia registrada: Valeria Andrea Mendoza Salas llegó a las 08:20 (tarde), registro posterior. La clase quedó realizada.',
    );
    expect(llamadas(api, RUTA_REGISTRAR(K_TERMINADA))).toEqual([
      {
        claveIdempotencia: expect.stringMatching(UUID) as unknown,
        horaLlegada: '08:20',
        motivo: 'No se anotó el día de la clase',
      },
    ]);
  });

  it('una clase de un día anterior también pide la hora y el motivo', async () => {
    const { dialogo } = await abrirTerminada({}, AYER, '23/11/2026', '18:00');
    expect(dialogo.getByLabelText('Hora de llegada')).toBeInTheDocument();
    expect(dialogo.getByText('Dentro de la clase: de 18:00 a 19:00, hora de Lima.')).toBeInTheDocument();
  });

  it('«la hora no está dentro de la clase» se dice junto al campo', async () => {
    const { usuario, dialogo } = await abrirTerminada({
      [RUTA_REGISTRAR(K_TERMINADA)]: () => error('HORA_FUERA_DE_LA_CLASE', 409),
    });
    fireEvent.change(dialogo.getByLabelText('Hora de llegada'), { target: { value: '12:00' } });
    await usuario.type(dialogo.getByLabelText('Motivo del registro posterior'), 'Llegó más tarde');
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar asistencia' }));
    expect(
      await dialogo.findByText('La hora de llegada tiene que estar dentro del horario de la clase.'),
    ).toBeInTheDocument();
    expect(dialogo.getByLabelText('Hora de llegada')).toBeInvalid();
    expect(dialogo.getByRole('button', { name: 'Registrar asistencia' })).toBeEnabled();
  });

  it('si la API dice que la clase está en curso (sobran la hora y el motivo), vuelve al clic único', async () => {
    const { usuario, dialogo } = await abrirTerminada({
      [RUTA_REGISTRAR(K_TERMINADA)]: () =>
        error('SOLICITUD_INVALIDA', 400, {
          errores: [
            { campo: 'horaLlegada', mensaje: 'La hora de llegada solo se indica después de que la clase terminó.' },
            { campo: 'motivo', mensaje: 'El motivo solo se indica después de que la clase terminó.' },
          ],
        }),
    });
    fireEvent.change(dialogo.getByLabelText('Hora de llegada'), { target: { value: '08:20' } });
    await usuario.type(dialogo.getByLabelText('Motivo del registro posterior'), 'Llegó más tarde');
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar asistencia' }));
    expect(
      await dialogo.findByText('La clase está en curso: se registra con un solo clic, sin hora ni motivo.'),
    ).toBeInTheDocument();
    expect(dialogo.queryByLabelText('Hora de llegada')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('cuando la clase ya no se puede registrar (criterio 30)', () => {
  it.each([
    ['ASISTENCIA_YA_REGISTRADA', {}, 'La asistencia de esta clase ya está registrada. Actualizamos la lista.'],
    ['CLASE_PARTICULAR_NO_PAGADA', { estado: 'AUTORIZADA' }, 'La clase todavía no está pagada'],
    ['CLASE_PARTICULAR_NO_REGISTRABLE', { estado: 'CANCELADA' }, 'La clase se canceló: no se registra su asistencia.'],
    ['CLASE_PARTICULAR_NO_REGISTRABLE', { estado: 'CREADA' }, 'La clase todavía no está autorizada ni pagada'],
    ['CLAVE_YA_USADA', {}, 'Este registro ya se había hecho con otros datos.'],
  ])('%s %j se dice y no deja volver a enviar', async (codigo, detalles, texto) => {
    const api = servidor('ADMIN', () => [EN_CURSO], {
      [RUTA_REGISTRAR(K_EN_CURSO)]: () => error(codigo, 409, detalles),
    });
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await abrirPestana(usuario);
    const dialogo = within(await abrirDialogo('24/11/2026', '09:30', usuario));
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar asistencia' }));
    expect(await dialogo.findByRole('alert')).toHaveTextContent(texto);
    expect(dialogo.getByRole('button', { name: 'Registrar asistencia' })).toBeDisabled();
    // La lista se vuelve a pedir: lo que se veía ya no es lo que hay.
    await waitFor(() => expect(llamadas(api, RUTA_POR_REGISTRAR).length).toBeGreaterThan(1));
    await usuario.click(dialogo.getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('un 404 dice que la clase ya no existe', async () => {
    servidor('ADMIN', () => [EN_CURSO], { [RUTA_REGISTRAR(K_EN_CURSO)]: () => error('NO_ENCONTRADO', 404) });
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await abrirPestana(usuario);
    const dialogo = within(await abrirDialogo('24/11/2026', '09:30', usuario));
    await usuario.click(dialogo.getByRole('button', { name: 'Registrar asistencia' }));
    expect(await dialogo.findByRole('alert')).toHaveTextContent('La clase ya no existe o no es de tu academia.');
  });

  it('«Volver» cierra el diálogo sin enviar nada', async () => {
    const api = servidor('ADMIN', () => [EN_CURSO]);
    mostrar('/panel/clases-particulares');
    const usuario = userEvent.setup();
    await abrirPestana(usuario);
    const dialogo = within(await abrirDialogo('24/11/2026', '09:30', usuario));
    await usuario.click(dialogo.getByRole('button', { name: 'Volver' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_REGISTRAR(K_EN_CURSO))).toHaveLength(0);
  });
});

describe('quién ve qué', () => {
  it('el entrenador no entra a la página: sin permiso y sin pedir la lista', async () => {
    const api = servidor('ENTRENADOR', () => [EN_CURSO]);
    mostrar('/panel/clases-particulares');
    expect(await screen.findByText('No tienes permiso para ver esta página')).toBeInTheDocument();
    expect(llamadas(api, RUTA_POR_REGISTRAR)).toHaveLength(0);
  });
});
