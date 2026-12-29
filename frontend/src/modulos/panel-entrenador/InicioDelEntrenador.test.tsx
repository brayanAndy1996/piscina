import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, mostrar, sesionDe, simularApi } from '../../pruebas-api';

// spec 021c, criterios 95, 96 y 117 (pruebas no protegidas): «Tus clases de hoy» en el inicio del entrenador (`/panel`). La fecha y el día salen
// de la API, no del reloj del navegador; sin nombres de alumnos ni avisos médicos; sin `status` ni `alert` (la carga y el error son texto);
// y no suma encabezados ni enlaces que encajen con `/Mi horario/` o `/^Mis pagos/` fuera del menú. La API se simula.

const RUTA_HORARIO = 'GET /api/mi-horario';

const LUCIA = {
  id: '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70',
  nombres: 'Lucía Fernanda',
  apellidos: 'Prado Quispe',
  edad: 11,
  nivel: 'INTERMEDIO',
  avisoMedico: true,
};
const MARIO = {
  id: 'a2222222-2222-4222-8222-222222222222',
  nombres: 'Mario',
  apellidos: 'Rojas Díaz',
  edad: 1,
  nivel: 'BASICO',
  avisoMedico: false,
};

function clase(
  id: string,
  nivel: string,
  diaSemana: number,
  horaInicio: string,
  horaFin: string,
  alumnos: unknown[] = [],
) {
  return { id, nivel, diaSemana, horaInicio, horaFin, inscritos: alumnos.length, alumnos };
}

// Hoy es lunes 30/11/2026 en Lima (la API lo dice); el reloj del navegador marca otro día.
const HORARIO = {
  hoy: '2026-11-30',
  diaSemanaHoy: 1,
  mes: '2026-11',
  clases: [
    clase('c3333333-3333-4333-8333-333333333333', 'AVANZADO', 1, '19:00', '20:00', [MARIO]),
    clase('c1111111-1111-4111-8111-111111111111', 'INTERMEDIO', 1, '18:00', '19:00', [LUCIA, MARIO]),
    clase('c2222222-2222-4222-8222-222222222222', 'BASICO', 3, '17:00', '18:00', [MARIO]),
    clase('c4444444-4444-4444-8444-444444444444', 'BASICO', 1, '07:00', '08:00', []),
  ],
};

function servidor(rutas: Parameters<typeof simularApi>[0] = {}, rol: Parameters<typeof sesionDe>[0] = 'ENTRENADOR') {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    [RUTA_HORARIO]: () => ({ estado: 200, cuerpo: HORARIO }),
    ...rutas,
  });
}

/** La sección de «Tus clases de hoy» con la lista de clases ya dibujada. */
async function seccion() {
  await screen.findByRole('list', { name: 'Clases de hoy' });
  return screen.getByRole('region', { name: 'Tus clases de hoy' });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  // El reloj del navegador marca un miércoles: el inicio debe usar el día y la fecha de la API.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-09T15:00:00.000Z') });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('«Tus clases de hoy» (criterio 95)', () => {
  it('debajo de la sección de la cuenta, la fecha de la API con mayúscula inicial y sin «Hoy es»', async () => {
    servidor();
    mostrar('/panel');
    const region = await seccion();
    expect(within(region).getByRole('heading', { level: 2, name: 'Tus clases de hoy' })).toBeInTheDocument();
    expect(within(region).getByText('Lunes 30 de noviembre de 2026')).toBeInTheDocument();
    expect(screen.getByRole('main').textContent).not.toMatch(/Hoy es/);
    // Va después de la sección de la cuenta (la que tiene el h1).
    const cuenta = screen.getByRole('heading', { level: 1 }).closest('section')!;
    expect(cuenta.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('una tarjeta por clase de hoy, en el orden de la respuesta, con la hora, el nivel y los alumnos', async () => {
    servidor();
    mostrar('/panel');
    const region = await seccion();
    const tarjetas = within(within(region).getByRole('list', { name: 'Clases de hoy' })).getAllByRole('listitem');
    expect(tarjetas).toHaveLength(3);
    expect(tarjetas[0]).toHaveTextContent('19:00 a 20:00');
    expect(tarjetas[0]).toHaveTextContent('Avanzado');
    expect(tarjetas[0]).toHaveTextContent('1 alumno');
    expect(tarjetas[0]).not.toHaveTextContent('1 alumnos');
    expect(tarjetas[1]).toHaveTextContent('18:00 a 19:00');
    expect(tarjetas[1]).toHaveTextContent('Intermedio');
    expect(tarjetas[1]).toHaveTextContent('2 alumnos');
    expect(tarjetas[2]).toHaveTextContent('07:00 a 08:00');
    expect(tarjetas[2]).toHaveTextContent('0 alumnos');
    // La clase del miércoles no está en «hoy».
    expect(region).not.toHaveTextContent('17:00 a 18:00');
  });

  it('no muestra nombres de alumnos, edades ni avisos médicos, y no tiene botones', async () => {
    servidor();
    mostrar('/panel');
    const region = await seccion();
    expect(region.textContent).not.toMatch(/Lucía|Prado|Mario|Rojas|Aviso médico|11 años/);
    expect(within(region).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText(/Lucía|Mario/)).not.toBeInTheDocument();
  });

  it('«Ver el horario completo» lleva a /panel/mi-horario', async () => {
    servidor();
    mostrar('/panel');
    const region = await seccion();
    expect(within(region).getByRole('link', { name: 'Ver el horario completo' })).toHaveAttribute(
      'href',
      '/panel/mi-horario',
    );
  });

  it('sin clases hoy dice «Hoy no tienes clases», sin lista, y conserva el enlace', async () => {
    servidor({
      [RUTA_HORARIO]: () => ({
        estado: 200,
        cuerpo: { ...HORARIO, clases: [clase('c2222222-2222-4222-8222-222222222222', 'BASICO', 3, '17:00', '18:00')] },
      }),
    });
    mostrar('/panel');
    const region = await screen.findByRole('region', { name: 'Tus clases de hoy' });
    expect(await within(region).findByText('Hoy no tienes clases')).toBeInTheDocument();
    expect(within(region).queryByRole('list')).not.toBeInTheDocument();
    expect(within(region).getByText('Lunes 30 de noviembre de 2026')).toBeInTheDocument();
    expect(within(region).getByRole('link', { name: 'Ver el horario completo' })).toBeInTheDocument();
  });

  it('sin ninguna clase asignada dice «Todavía no tienes clases asignadas», sin lista', async () => {
    servidor({ [RUTA_HORARIO]: () => ({ estado: 200, cuerpo: { ...HORARIO, clases: [] } }) });
    mostrar('/panel');
    const region = await screen.findByRole('region', { name: 'Tus clases de hoy' });
    expect(await within(region).findByText('Todavía no tienes clases asignadas')).toBeInTheDocument();
    expect(region).not.toHaveTextContent('Hoy no tienes clases');
    expect(within(region).queryByRole('list')).not.toBeInTheDocument();
  });

  it('con muchas clases hoy la lista crece, una tarjeta por clase', async () => {
    const muchas = Array.from({ length: 9 }, (_, i) =>
      clase(
        `c${i}000000-0000-4000-8000-000000000000`,
        'BASICO',
        1,
        `${String(8 + i).padStart(2, '0')}:00`,
        `${String(9 + i).padStart(2, '0')}:00`,
      ),
    );
    servidor({ [RUTA_HORARIO]: () => ({ estado: 200, cuerpo: { ...HORARIO, clases: muchas } }) });
    mostrar('/panel');
    const region = await seccion();
    expect(within(within(region).getByRole('list', { name: 'Clases de hoy' })).getAllByRole('listitem')).toHaveLength(
      9,
    );
  });

  it.each(['ADMIN', 'SECRETARIA', 'ALUMNO'] as const)(
    'el rol %s no ve «Tus clases de hoy» ni pide el horario',
    async (rol) => {
      const api = servidor({}, rol);
      mostrar('/panel');
      await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' });
      await new Promise((resolver) => setTimeout(resolver, 30));
      expect(screen.queryByRole('region', { name: 'Tus clases de hoy' })).not.toBeInTheDocument();
      expect(llamadas(api, RUTA_HORARIO)).toHaveLength(0);
    },
  );
});

describe('peticiones, carga y error (criterio 96)', () => {
  it('el Entrenador pide GET /api/sesion, mi academia, su horario y su QR (035a), una vez cada una', async () => {
    const api = servidor({
      'GET /api/mi-academia': () => ({
        estado: 200,
        cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
      }),
    });
    mostrar('/panel');
    await seccion();
    await new Promise((resolver) => setTimeout(resolver, 100));
    const pedidas = api.mock.calls.map(([url, opciones]) => `${opciones?.method ?? 'GET'} ${url}`);
    const esperadas = ['GET /api/mi-academia', RUTA_HORARIO, 'GET /api/mi-horario/qr', 'GET /api/sesion'];
    expect([...new Set(pedidas)].sort()).toEqual([...esperadas].sort());
    for (const ruta of esperadas) {
      expect(
        pedidas.filter((p) => p === ruta),
        ruta,
      ).toHaveLength(1);
    }
  });

  it('mientras carga: «Cargando tus clases de hoy…» solo para lectores y sin role="status"', async () => {
    servidor({ [RUTA_HORARIO]: () => new Promise(() => undefined) });
    mostrar('/panel');
    const region = await screen.findByRole('region', { name: 'Tus clases de hoy' });
    const texto = within(region).getByText('Cargando tus clases de hoy…');
    expect(texto).toHaveClass('sr-only');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(region).getByRole('link', { name: 'Ver el horario completo' })).toBeInTheDocument();
  });

  it('si falla dice «No se pudo cargar.» como texto, sin alert ni status, y conserva el enlace', async () => {
    servidor({ [RUTA_HORARIO]: () => error('NO_ENCONTRADO', 404) });
    mostrar('/panel');
    const region = await screen.findByRole('region', { name: 'Tus clases de hoy' });
    expect(await within(region).findByText('No se pudo cargar.')).toBeInTheDocument();
    await new Promise((resolver) => setTimeout(resolver, 30));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(within(region).queryByRole('button')).not.toBeInTheDocument();
    expect(within(region).getByRole('link', { name: 'Ver el horario completo' })).toBeInTheDocument();
  });

  it('con un 401 lleva al ingreso', async () => {
    let vencida = false;
    servidor({
      'GET /api/sesion': () =>
        vencida ? error('NO_AUTENTICADO', 401) : { estado: 200, cuerpo: sesionDe('ENTRENADOR') },
      [RUTA_HORARIO]: () => {
        vencida = true;
        return error('NO_AUTENTICADO', 401);
      },
    });
    mostrar('/panel');
    expect(await screen.findByRole('heading', { name: 'Entra por el enlace de tu academia' })).toBeInTheDocument();
  });

  it('no agrega nav, ni encabezados ni enlaces que encajen con /Mi horario/ o /^Mis pagos/ fuera del menú', async () => {
    servidor();
    mostrar('/panel');
    await seccion();
    const menu = screen.getByRole('navigation', { name: 'Menú principal' });
    expect(screen.getAllByRole('navigation')).toHaveLength(2); // «Menú principal» y «Opciones», las del marco
    const principal = screen.getByRole('main');
    expect(within(principal).queryByRole('link', { name: /Mi horario/ })).not.toBeInTheDocument();
    expect(within(principal).queryByRole('link', { name: /^Mis pagos/ })).not.toBeInTheDocument();
    expect(within(principal).queryByRole('heading', { name: /Mi horario/ })).not.toBeInTheDocument();
    expect(within(principal).queryByRole('heading', { name: /^Mis pagos/ })).not.toBeInTheDocument();
    // En toda la pantalla, esos enlaces son únicos y son los del menú.
    expect(screen.getAllByRole('link', { name: /Mi horario/ })).toHaveLength(1);
    expect(menu).toContainElement(screen.getByRole('link', { name: /Mi horario/ }));
    expect(screen.getAllByRole('link', { name: /^Mis pagos/ })).toHaveLength(1);
  });

  it('tocar «Ver el horario completo» abre «Mi horario»', async () => {
    const usuario = userEvent.setup();
    servidor({
      'GET /api/mi-horario/clases-particulares': () => ({
        estado: 200,
        cuerpo: { hoy: '2026-11-30', clasesParticulares: [] },
      }),
    });
    mostrar('/panel');
    const region = await seccion();
    await usuario.click(within(region).getByRole('link', { name: 'Ver el horario completo' }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Mi horario' })).toBeInTheDocument());
  });
});
