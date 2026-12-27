import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, mostrar, sesionDe, simularApi } from '../../pruebas-api';
import { misFotos, RUTA_MIS_FOTOS } from '../multimedia/pruebas-multimedia';

// Spec 011, criterios 18 y 19: el panel del alumno en `/panel` (sus datos, su mensualidad, su asistencia del mes con un selector) y que sea de
// solo lectura. La API se simula; lo que lleva cada respuesta y su aislamiento los prueba el backend.

const RUTA_PANEL = 'GET /api/mi-panel';
const RUTA_NOVIEMBRE = 'GET /api/mi-panel/asistencias?mes=2026-11';
const RUTA_OCTUBRE = 'GET /api/mi-panel/asistencias?mes=2026-10';
const RUTA_PROGRESO = 'GET /api/mi-panel/progreso';
const RUTA_CIERRES = 'GET /api/mi-panel/cierres';
const RUTA_RECUPERABLES = 'GET /api/mi-panel/clases-recuperables';
const RUTA_RECUPERACIONES = 'GET /api/mi-panel/recuperaciones-agendadas';

// Spec 013: la sección «Mi progreso» del panel (su contenido lo prueban `evaluaciones/Evaluaciones.test.tsx`); aquí solo hace falta que la API responda.
const PROGRESO = {
  mesEnCurso: '2026-11',
  nivel: 'BASICO',
  estilos: { crol: null, espalda: null, pecho: null, mariposa: null },
  evaluaciones: [],
};

const CLASES = [
  { diaSemana: 2, horaInicio: '18:00', horaFin: '19:00' },
  { diaSemana: 4, horaInicio: '19:00', horaFin: '20:00' },
];

function mensualidad(mes: string, extra: Record<string, unknown> = {}) {
  return {
    mes,
    plan: { nombre: 'Plan 12 clases' },
    clases: CLASES,
    clasesUsadas: 5,
    clasesTotales: 12,
    clasesRestantes: 7,
    desde: `${mes}-01`,
    hasta: mes === '2026-11' ? '2026-11-30' : mes === '2026-12' ? '2026-12-31' : `${mes}-28`,
    ...extra,
  };
}

function panelDe(
  mensualidadDelPanel: Record<string, unknown>,
  alumno: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
) {
  return {
    hoy: '2026-11-26',
    mesEnCurso: '2026-11',
    alumno: {
      nombres: 'Lucía Fernanda',
      apellidos: 'Prado Quispe',
      dni: '45678912',
      nivel: 'BASICO',
      edad: 11,
      estado: 'ALUMNO_ACTIVO',
      ...alumno,
    },
    mensualidad: { pagadoHasta: null, proximoInicio: null, ...mensualidadDelPanel },
    mesesDeAsistencia: ['2026-11', '2026-10'],
    ...extra,
  };
}

const AL_DIA = panelDe({ estado: 'AL_DIA', actual: mensualidad('2026-11'), siguiente: null });

const CLASE = { horaInicio: '18:00', horaFin: '19:00' };
const NOVIEMBRE = {
  mes: '2026-11',
  matricula: { clasesTotales: 12, clasesUsadas: 5, clasesRestantes: 7 },
  registros: [
    {
      tipo: 'ASISTENCIA',
      fecha: '2026-11-03',
      clase: CLASE,
      horaLlegada: '18:02',
      estadoLlegada: 'PUNTUAL',
      metodo: 'QR',
      registroPosterior: false,
      faltaCubierta: false,
    },
    {
      tipo: 'ASISTENCIA',
      fecha: '2026-11-05',
      clase: CLASE,
      horaLlegada: '18:25',
      estadoLlegada: 'TARDE',
      metodo: 'MANUAL',
      registroPosterior: false,
      faltaCubierta: false,
    },
    { tipo: 'FALTA', fecha: '2026-11-10', clase: CLASE },
    {
      tipo: 'ASISTENCIA',
      fecha: '2026-11-12',
      clase: CLASE,
      horaLlegada: '18:05',
      estadoLlegada: 'PUNTUAL',
      metodo: 'MANUAL',
      registroPosterior: true,
      faltaCubierta: true,
    },
  ],
};
const OCTUBRE = { mes: '2026-10', matricula: null, registros: [{ tipo: 'FALTA', fecha: '2026-10-27', clase: CLASE }] };

function servidor(rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO', rutas: Parameters<typeof simularApi>[0] = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    [RUTA_PANEL]: () => ({ estado: 200, cuerpo: AL_DIA }),
    [RUTA_NOVIEMBRE]: () => ({ estado: 200, cuerpo: NOVIEMBRE }),
    [RUTA_OCTUBRE]: () => ({ estado: 200, cuerpo: OCTUBRE }),
    [RUTA_PROGRESO]: () => ({ estado: 200, cuerpo: PROGRESO }),
    // Spec 017b: «Cierres y recuperaciones» (su contenido lo prueba `cierres/Recuperaciones.test.tsx`); aquí no hay cierres.
    [RUTA_CIERRES]: () => ({ estado: 200, cuerpo: { hoy: '2026-11-26', cierres: [] } }),
    // Spec 018a: «Clases recuperables» (su contenido lo prueba `recuperables/Recuperables.test.tsx`); aquí no hay ninguna.
    [RUTA_RECUPERABLES]: () => ({ estado: 200, cuerpo: { hoy: '2026-11-26', claseRecuperables: [] } }),
    // Spec 018b: «Mis recuperaciones» (su contenido lo prueba `recuperables/Agenda.test.tsx`); aquí no hay ninguna.
    [RUTA_RECUPERACIONES]: () => ({ estado: 200, cuerpo: { hoy: '2026-11-26', recuperaciones: [] } }),
    // Spec 014a: la sección «Mis fotos» del panel (su contenido lo prueba `multimedia/Multimedia.test.tsx`); aquí solo hace falta que la API responda.
    [RUTA_MIS_FOTOS]: () => ({ estado: 200, cuerpo: misFotos({ multimedia: [] }) }),
    // Spec 041a: «Comentarios de los entrenadores» (su contenido lo prueba `comentarios/Comentarios.test.tsx`); aquí no hay ninguno.
    'GET /api/mi-panel/comentarios': () => ({ estado: 200, cuerpo: { comentarios: [], hayMas: false } }),
    ...rutas,
  });
}

function mensualidadMostrada() {
  return screen.getByRole('region', { name: 'Mi mensualidad' });
}

/** El recuadro de un total de «Mi asistencia» (el `dt` y su `dd`). */
function total(nombre: string) {
  return screen.getByText(nombre, { selector: 'dt' }).parentElement;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  // El reloj del navegador marca otro mes que el de la API: el panel debe usar el de la API (DT-7). Solo se finge la fecha.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-15T15:00:00.000Z') });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('/panel del alumno: sus datos y su mensualidad (criterio 18)', () => {
  it('muestra el nombre, el DNI, la edad y el nivel', async () => {
    servidor('ALUMNO');
    mostrar('/panel');
    const datos = await screen.findByRole('region', { name: 'Mis datos' });
    expect(datos).toHaveTextContent('Lucía Fernanda Prado Quispe');
    expect(datos).toHaveTextContent('DNI: 45678912');
    expect(datos).toHaveTextContent('11 años');
    expect(datos).toHaveTextContent('Nivel: Básico');
  });

  it('con la mensualidad al día muestra el plan, los días y horas, las clases y cuándo vence', async () => {
    servidor('ALUMNO');
    mostrar('/panel');
    await screen.findByRole('region', { name: 'Mis datos' });
    const seccion = mensualidadMostrada();
    expect(within(seccion).getByText('Al día')).toBeInTheDocument();
    expect(seccion).toHaveTextContent('Plan 12 clases');
    const horario = within(seccion).getByRole('list', { name: 'Días y horas de tus clases' });
    expect(
      within(horario)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Martes 18:00 a 19:00', 'Jueves 19:00 a 20:00']);
    expect(seccion).toHaveTextContent('Clases: 5 de 12 usadas · te quedan 7');
    expect(seccion).toHaveTextContent('Vence el 30/11/2026');
    expect(seccion).not.toHaveTextContent('acércate a recepción');
  });

  it('por vencer con diciembre pagado dice cuándo vence, el mes siguiente y que renueve en recepción', async () => {
    servidor('ALUMNO', {
      [RUTA_PANEL]: () => ({
        estado: 200,
        cuerpo: panelDe({
          estado: 'POR_VENCER',
          actual: mensualidad('2026-11'),
          siguiente: { ...mensualidad('2026-12'), estado: 'PAGADA' },
        }),
      }),
    });
    mostrar('/panel');
    await screen.findByRole('region', { name: 'Mis datos' });
    const seccion = mensualidadMostrada();
    expect(within(seccion).getByText('Por vencer')).toBeInTheDocument();
    expect(seccion).toHaveTextContent('Vence el 30/11/2026');
    expect(seccion).toHaveTextContent('Diciembre: pagada');
    expect(seccion).toHaveTextContent('Para renovar, acércate a recepción');
  });

  it('dice «Pagado hasta» y el próximo mes pagado con las fechas de la API (039, criterio 46)', async () => {
    servidor('ALUMNO', {
      [RUTA_PANEL]: () => ({
        estado: 200,
        cuerpo: panelDe({
          estado: 'AL_DIA',
          actual: mensualidad('2026-11'),
          siguiente: null,
          pagadoHasta: '2027-03-31',
          proximoInicio: '2027-05-01',
        }),
      }),
    });
    mostrar('/panel');
    await screen.findByRole('region', { name: 'Mis datos' });
    expect(mensualidadMostrada()).toHaveTextContent(
      'Pagado hasta el 31/03/2027. Tu próximo mes pagado empieza el 01/05/2027.',
    );
  });

  it('con el pago del mes siguiente en verificación lo dice', async () => {
    servidor('ALUMNO', {
      [RUTA_PANEL]: () => ({
        estado: 200,
        cuerpo: panelDe({
          estado: 'PENDIENTE_VERIFICACION',
          actual: mensualidad('2026-11'),
          siguiente: { ...mensualidad('2026-12', { clasesUsadas: 0, clasesRestantes: 12 }), estado: 'EN_VERIFICACION' },
        }),
      }),
    });
    mostrar('/panel');
    await screen.findByRole('region', { name: 'Mis datos' });
    const seccion = mensualidadMostrada();
    expect(within(seccion).getByText('Pendiente de verificación')).toBeInTheDocument();
    expect(seccion).toHaveTextContent('Diciembre: pago en verificación');
  });

  it('vencido muestra su última mensualidad, que venció, y que renueve en recepción', async () => {
    servidor('ALUMNO', {
      [RUTA_PANEL]: () => ({
        estado: 200,
        cuerpo: panelDe({ estado: 'VENCIDO', actual: mensualidad('2026-10'), siguiente: null }),
      }),
    });
    mostrar('/panel');
    await screen.findByRole('region', { name: 'Mis datos' });
    const seccion = mensualidadMostrada();
    expect(within(seccion).getByText('Vencido')).toBeInTheDocument();
    expect(seccion).toHaveTextContent('Venció el 28/10/2026');
    expect(seccion).toHaveTextContent('Para renovar, acércate a recepción');
  });

  it('inscrito para el mes siguiente dice cuándo empieza su mensualidad', async () => {
    servidor('ALUMNO', {
      [RUTA_PANEL]: () => ({
        estado: 200,
        cuerpo: panelDe({
          estado: null,
          actual: null,
          siguiente: { ...mensualidad('2026-12', { clasesUsadas: 0, clasesRestantes: 12 }), estado: 'PAGADA' },
        }),
      }),
    });
    mostrar('/panel');
    await screen.findByRole('region', { name: 'Mis datos' });
    const seccion = mensualidadMostrada();
    expect(seccion).toHaveTextContent('Tu mensualidad empieza el 01/12/2026');
    expect(seccion).toHaveTextContent('Diciembre: pagada');
    expect(seccion).not.toHaveTextContent('Vence el');
  });

  it('sin ninguna mensualidad lo dice y manda a recepción', async () => {
    servidor('ALUMNO', {
      [RUTA_PANEL]: () => ({ estado: 200, cuerpo: panelDe({ estado: null, actual: null, siguiente: null }) }),
    });
    mostrar('/panel');
    await screen.findByRole('region', { name: 'Mis datos' });
    expect(mensualidadMostrada()).toHaveTextContent('No tienes una mensualidad vigente. Acércate a recepción');
  });

  it('inactivo ve sus datos y el aviso, sin estado de mensualidad, y su historial de asistencia', async () => {
    servidor('ALUMNO', {
      [RUTA_PANEL]: () => ({
        estado: 200,
        cuerpo: panelDe({ estado: null, actual: null, siguiente: null }, { estado: 'INACTIVO' }),
      }),
    });
    mostrar('/panel');
    expect(await screen.findByRole('region', { name: 'Mis datos' })).toHaveTextContent('Lucía Fernanda');
    expect(mensualidadMostrada()).toHaveTextContent('Tu cuenta está inactiva en la academia. Acércate a recepción');
    expect(mensualidadMostrada()).not.toHaveTextContent('No tienes una mensualidad vigente');
    expect(await screen.findByRole('list', { name: 'Asistencia de noviembre de 2026' })).toBeInTheDocument();
  });

  it('la edad de un año va en singular', async () => {
    servidor('ALUMNO', { [RUTA_PANEL]: () => ({ estado: 200, cuerpo: panelDe(AL_DIA.mensualidad, { edad: 1 }) }) });
    mostrar('/panel');
    expect(await screen.findByRole('region', { name: 'Mis datos' })).toHaveTextContent('1 año');
  });
});

describe('/panel del alumno: «Mi asistencia» (criterio 18)', () => {
  it('abre en el mes en curso de la API, no en el del reloj del navegador, con los totales y cada día', async () => {
    const api = servidor('ALUMNO');
    mostrar('/panel');
    const seccion = await screen.findByRole('region', { name: 'Mi asistencia' });
    const lista = await within(seccion).findByRole('list', { name: 'Asistencia de noviembre de 2026' });
    const filas = within(lista).getAllByRole('listitem');
    expect(filas).toHaveLength(4);
    expect(filas[0]).toHaveTextContent('Martes 03/11/2026');
    expect(filas[0]).toHaveTextContent('Clase de 18:00 a 19:00');
    expect(filas[0]).toHaveTextContent('Puntual');
    expect(filas[0]).toHaveTextContent('Llegó a las 18:02');
    expect(filas[1]).toHaveTextContent('Tarde');
    expect(filas[1]).toHaveTextContent('Llegó a las 18:25');
    expect(filas[2]).toHaveTextContent('Falta');
    expect(filas[2]).not.toHaveTextContent('Llegó');
    // La familia no ve cómo se registró: ni «Manual» ni «Posterior».
    expect(seccion).not.toHaveTextContent(/Manual|Posterior/);

    expect(total('Puntual')).toHaveTextContent('2');
    expect(total('Tarde')).toHaveTextContent('1');
    expect(total('Faltas')).toHaveTextContent('1');
    expect(total('Clases restantes')).toHaveTextContent('7');
    expect(llamadas(api, RUTA_NOVIEMBRE)).toHaveLength(1);
    expect(llamadas(api, RUTA_OCTUBRE)).toHaveLength(0);
  });

  it('el selector ofrece los meses de la API y pide el mes elegido', async () => {
    const api = servidor('ALUMNO');
    mostrar('/panel');
    const selector = await screen.findByLabelText('Mes');
    expect(
      within(selector)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['noviembre de 2026', 'octubre de 2026']);
    expect(selector).toHaveValue('2026-11');
    await userEvent.setup().selectOptions(selector, 'octubre de 2026');
    expect(await screen.findByRole('list', { name: 'Asistencia de octubre de 2026' })).toHaveTextContent(
      'Martes 27/10/2026',
    );
    expect(llamadas(api, RUTA_OCTUBRE)).toHaveLength(1);
    expect(screen.getByText('No tuviste una mensualidad en octubre de 2026.')).toBeInTheDocument();
    expect(total('Clases restantes')).toHaveTextContent('—');
  });

  it('un mes sin registros lo dice', async () => {
    servidor('ALUMNO', {
      [RUTA_NOVIEMBRE]: () => ({ estado: 200, cuerpo: { mes: '2026-11', matricula: null, registros: [] } }),
    });
    mostrar('/panel');
    expect(await screen.findByText('No hay asistencias ni faltas en noviembre de 2026.')).toBeInTheDocument();
  });

  it('si la asistencia falla, el resto del panel sigue y se puede volver a intentar', async () => {
    let intentos = 0;
    servidor('ALUMNO', {
      [RUTA_NOVIEMBRE]: () => {
        intentos += 1;
        return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: NOVIEMBRE };
      },
    });
    mostrar('/panel');
    const seccion = await screen.findByRole('region', { name: 'Mi asistencia' });
    expect(await within(seccion).findByRole('alert')).toHaveTextContent('No se pudo contactar al servidor');
    expect(screen.getByRole('region', { name: 'Mis datos' })).toHaveTextContent('Lucía Fernanda');
    await userEvent.setup().click(within(seccion).getByRole('button', { name: 'Volver a intentar' }));
    expect(await within(seccion).findByRole('list', { name: 'Asistencia de noviembre de 2026' })).toBeInTheDocument();
  });
});

describe('/panel del alumno: errores del resumen (criterio 18)', () => {
  it('con un 404 dice que no encontramos su ficha, sin reintentar y sin pedir la asistencia', async () => {
    const api = servidor('ALUMNO', { [RUTA_PANEL]: () => error('NO_ENCONTRADO', 404) });
    mostrar('/panel');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No encontramos tu ficha de alumno. Acércate a recepción.',
    );
    expect(screen.queryByRole('button', { name: 'Volver a intentar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Mi asistencia' })).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_NOVIEMBRE)).toHaveLength(0);
    // «Mi carnet» sigue en el inicio.
    expect(screen.getByRole('link', { name: /Mi carnet/ })).toHaveAttribute('href', '/panel/mi-carnet');
  });

  it('con otro error ofrece «Volver a intentar»', async () => {
    let intentos = 0;
    servidor('ALUMNO', {
      [RUTA_PANEL]: () => {
        intentos += 1;
        return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: AL_DIA };
      },
    });
    mostrar('/panel');
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo contactar al servidor');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Volver a intentar' }));
    expect(await screen.findByRole('region', { name: 'Mis datos' })).toBeInTheDocument();
  });

  it('con un 401 lleva a pedir entrar por el enlace de la academia', async () => {
    let vencida = false;
    simularApi({
      'GET /api/sesion': () => (vencida ? error('NO_AUTENTICADO', 401) : { estado: 200, cuerpo: sesionDe('ALUMNO') }),
      [RUTA_PANEL]: () => {
        vencida = true;
        return error('NO_AUTENTICADO', 401);
      },
    });
    mostrar('/panel');
    expect(await screen.findByRole('heading', { name: 'Entra por el enlace de tu academia' })).toBeInTheDocument();
  });
});

describe('/panel del alumno: solo lectura (criterio 19)', () => {
  it('no tiene campos ni botones de edición: solo el selector, «Mi carnet», «Cambiar contraseña» y «Cerrar sesión»', async () => {
    servidor('ALUMNO');
    mostrar('/panel');
    await screen.findByRole('list', { name: 'Asistencia de noviembre de 2026' });
    // Spec 013, criterio 28: «Mi progreso» no suma campos ni botones.
    expect(await screen.findByText('Tu entrenador todavía no registró evaluaciones.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(document.querySelector('input, textarea, form')).toBeNull();
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
    expect(screen.getByLabelText('Mes')).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Cerrar sesión']);
    // Spec 021, criterio 47: el marco del panel suma «Saltar al contenido» y «Inicio», y «Mi carnet» pasa de la tarjeta al menú;
    // el panel sigue sin acciones de edición.
    // spec 021c, criterio 116: los `href` suman «Mi asistencia» y «Mi nivel» del menú (criterio 94) y el segundo enlace a `/panel/mi-carnet`
    // («Ver el carnet en grande», criterio 88); siguen siendo solo enlaces de lectura y la lista de botones de arriba no cambia.
    expect(
      screen
        .getAllByRole('link')
        .map((l) => l.getAttribute('href'))
        .sort(),
    ).toEqual(
      [
        '#contenido',
        '/cambiar-clave',
        '/panel',
        '/panel#mi-asistencia',
        '/panel#mi-nivel',
        '/panel/mi-carnet',
        '/panel/mi-carnet',
      ].sort(),
    );
    const prohibidos = /editar|subir foto|regenerar|renovar|pagar|cambiar (mi )?horario/i;
    expect(screen.queryByRole('button', { name: prohibidos })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: prohibidos })).not.toBeInTheDocument();
    expect(screen.getByText('Para corregir tus datos o cambiar tu horario, acércate a recepción.')).toBeInTheDocument();
  });
});

describe('/panel del alumno: quién lo ve', () => {
  it.each(['ADMIN', 'SECRETARIA', 'ENTRENADOR'] as const)(
    'el rol %s no ve estas secciones ni consulta el panel',
    async (rol) => {
      const api = servidor(rol);
      mostrar('/panel');
      expect(await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' })).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Mis datos' })).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Mi mensualidad' })).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Mi asistencia' })).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Mi progreso' })).not.toBeInTheDocument();
      expect(llamadas(api, RUTA_PROGRESO)).toHaveLength(0);
      expect(llamadas(api, RUTA_PANEL)).toHaveLength(0);
      expect(llamadas(api, RUTA_NOVIEMBRE)).toHaveLength(0);
    },
  );

  it('no manda ningún id: ni en la dirección ni en el cuerpo', async () => {
    const api = servidor('ALUMNO');
    mostrar('/panel');
    await screen.findByRole('list', { name: 'Asistencia de noviembre de 2026' });
    await screen.findByRole('region', { name: 'Mi progreso' });
    await screen.findByText('Todavía no hay fotos.');
    const direcciones = api.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/api/mi-panel'));
    expect(direcciones.sort()).toEqual([
      '/api/mi-panel',
      '/api/mi-panel/asistencias?mes=2026-11',
      // Spec 017b: «Cierres y recuperaciones» pide los cierres de la sesión, sin ningún id.
      '/api/mi-panel/cierres',
      // Spec 045b: el aviso de las clases por programar, sin ningún id.
      '/api/mi-panel/clases-por-programar',
      // Spec 018a: «Clases recuperables» pide las de la sesión, sin ningún id.
      '/api/mi-panel/clases-recuperables',
      // Spec 041a: «Comentarios de los entrenadores», sin ningún id.
      '/api/mi-panel/comentarios',
      // Spec 014a: «Mis fotos» pide la galería de la sesión, sin ningún id.
      '/api/mi-panel/multimedia',
      '/api/mi-panel/progreso',
      // Spec 018b: «Mis recuperaciones» pide las de la sesión, sin ningún id.
      '/api/mi-panel/recuperaciones-agendadas',
    ]);
  });
});

describe('/panel del alumno: «Cierres y recuperaciones» (017b, criterio 39)', () => {
  function panel(cierres: unknown[], hoy = '2026-11-26') {
    return servidor('ALUMNO', { [RUTA_CIERRES]: () => ({ estado: 200, cuerpo: { hoy, cierres } }) });
  }
  const DEL_ALUMNO = {
    fecha: '2026-12-07',
    todoElDia: true,
    horaInicio: null,
    horaFin: null,
    motivo: 'FERIADO',
    detalle: 'Feriado nacional',
    clase: { diaSemana: 1, horaInicio: '19:00', horaFin: '20:00', nivel: 'INTERMEDIO' },
    recuperacion: null,
  };

  it('dice «Recuperación por definir» y, con fecha, cuándo se recupera', async () => {
    panel([
      DEL_ALUMNO,
      {
        ...DEL_ALUMNO,
        fecha: '2026-12-09',
        motivo: 'MANTENIMIENTO',
        todoElDia: false,
        horaInicio: '10:00',
        horaFin: '12:00',
        detalle: null,
        recuperacion: { fecha: '2026-12-12', horaInicio: '19:00', horaFin: '20:00' },
      },
    ]);
    mostrar('/panel');
    const region = within(await screen.findByRole('region', { name: 'Cierres y recuperaciones' }));
    expect(region.getByText('Cerrado el 7/12 (feriado) · Recuperación por definir')).toBeInTheDocument();
    expect(
      region.getByText('Cerrado el 9/12 (mantenimiento) · se recupera el sábado 12/12 de 19:00 a 20:00'),
    ).toBeInTheDocument();
    expect(region.getByText(/La piscina estuvo cerrada de 10:00 a 12:00/)).toBeInTheDocument();
    expect(region.getByText('Feriado nacional')).toBeInTheDocument();
    expect(region.queryByRole('button')).not.toBeInTheDocument();
  });

  it('si la recuperación de esa clase no le toca, no dice que está por definir', async () => {
    panel([{ ...DEL_ALUMNO, recuperacionNoLeToca: true }]);
    mostrar('/panel');
    expect(await screen.findByText('Cerrado el 7/12 (feriado) · Ese día no hay clase.')).toBeInTheDocument();
    expect(screen.queryByText(/Recuperación por definir/)).not.toBeInTheDocument();
  });

  it('una recuperación que ya pasó se dice en pasado', async () => {
    panel(
      [{ ...DEL_ALUMNO, recuperacion: { fecha: '2026-12-12', horaInicio: '19:00', horaFin: '20:00' } }],
      '2026-12-13',
    );
    mostrar('/panel');
    expect(
      await screen.findByText('Cerrado el 7/12 (feriado) · se recuperó el sábado 12/12 de 19:00 a 20:00'),
    ).toBeInTheDocument();
  });

  it('sin cierres no muestra la sección', async () => {
    const api = panel([]);
    mostrar('/panel');
    await waitFor(() => expect(llamadas(api, RUTA_CIERRES)).toHaveLength(1));
    expect(screen.queryByRole('region', { name: 'Cierres y recuperaciones' })).not.toBeInTheDocument();
  });

  it('un error de carga lo dice y ofrece volver a intentar', async () => {
    servidor('ALUMNO', { [RUTA_CIERRES]: () => error('ERROR_INTERNO', 500) });
    mostrar('/panel');
    const region = within(await screen.findByRole('region', { name: 'Cierres y recuperaciones' }));
    expect(await region.findByRole('alert')).toHaveTextContent('No pudimos cargar los cierres de tus clases.');
    expect(region.getByRole('button', { name: 'Volver a intentar' })).toBeInTheDocument();
  });
});
