import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  error,
  llamadas,
  type Manejador,
  mostrar,
  rutaActual,
  sesionDe,
  simularApi,
  simularUrlLocal,
} from '../../pruebas-api';
import { Rutas } from '../../rutas/Rutas';

// Spec 006b, criterio 44 y PQ12: la opción "Historial de caja" del inicio, la lista con su filtro de fechas, el detalle de solo lectura
// con sus cierres y reaperturas, la descarga del PDF de cada cierre y el cierre del administrador sobre la caja abierta de otra persona (030). La API se simula; los criterios 40 a
// 43 los prueba el backend. Los montos se comparan siempre como texto.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_HOY = 'c0000000-0000-4000-8000-000000000001';
const ID_VIEJA = 'c0000000-0000-4000-8000-000000000002';
const ID_ABIERTA_VIEJA = 'c0000000-0000-4000-8000-000000000003';
const ID_LUCIA = 'd1111111-1111-4111-8111-111111111111';
const ID_ALUMNA = 'a1111111-1111-4111-8111-111111111111';
const CERO = '0.00';

const LUCIA = { id: ID_LUCIA, nombres: 'Lucía', apellidos: 'Benites Rojas' };
const ALUMNA = { id: ID_ALUMNA, nombres: 'Valeria', apellidos: 'Pinto Soto' };
const YO = { id: ID_YO, nombres: 'Rosa', apellidos: 'Quispe Mamani' };

/** Cuenta S/ 126.50 por monedas y billetes, declara el Yape esperado (S/ 88), transferencia en cero y escribe quién recibe (040). */
async function contarYDeclarar(usuario: ReturnType<typeof userEvent.setup>, dialogo: HTMLElement) {
  const conteo = {
    'billetes de S/ 100': '1',
    'billetes de S/ 20': '1',
    'monedas de S/ 5': '1',
    'monedas de S/ 1': '1',
    'monedas de S/ 0.50': '1',
  };
  for (const [denominacion, cantidad] of Object.entries(conteo)) {
    await usuario.type(within(dialogo).getByLabelText(`Cantidad de ${denominacion}`), cantidad);
  }
  await usuario.type(within(dialogo).getByLabelText('Yape declarado (S/)'), '88');
  await usuario.type(within(dialogo).getByLabelText('Transferencia declarada (S/)'), '0');
  await usuario.type(within(dialogo).getByLabelText('Nombre de quien recibe el efectivo'), 'Marta Salas');
}

const MI_ACADEMIA = {
  academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null },
};

// 22/11/2026 10:00 en Lima: "hoy" para la página. Solo se congela `Date`; los temporizadores siguen siendo reales.
const AHORA = new Date('2026-11-22T15:00:00.000Z');

function cierre(extra: Record<string, unknown> = {}) {
  return {
    numero: 1,
    cerradoPor: LUCIA,
    // 18:05 en Lima del 2 de noviembre.
    cerradoEn: '2026-11-02T23:05:00.000Z',
    montoInicial: '100.00',
    ingresos: { efectivo: '42.00', yape: '88.00', transferencia: CERO },
    egresos: { efectivo: '15.50' },
    esperado: { efectivo: '126.50', yape: '88.00', transferencia: CERO },
    desglose: {
      moneda010: 1,
      moneda020: 1,
      moneda050: 1,
      moneda1: 1,
      moneda2: 0,
      moneda5: 1,
      billete10: 0,
      billete20: 1,
      billete50: 0,
      billete100: 1,
      billete200: 0,
    },
    montoDeclarado: '126.80',
    diferencia: '0.30',
    declaradoYape: '0.00',
    declaradoTransferencia: '0.00',
    diferenciaYape: '0.00',
    diferenciaTransferencia: '0.00',
    diferenciaTotal: '0.30',
    recibidoPor: 'Marta Salas',
    resultado: 'SOBRANTE',
    observacion: 'Sobró un sol suelto',
    tardio: false,
    movimientosHasta: 2,
    reapertura: null,
    ...extra,
  };
}

const MOVIMIENTOS = [
  {
    id: 'e1111111-1111-4111-8111-111111111111',
    numero: 1,
    tipo: 'INGRESO',
    concepto: 'MENSUALIDAD',
    metodo: 'EFECTIVO',
    monto: '42.00',
    descripcion: null,
    comprobante: null,
    alumno: ALUMNA,
    registradoPor: LUCIA,
    registradoEn: '2026-11-02T13:45:00.000Z',
  },
  {
    id: 'e2222222-2222-4222-8222-222222222222',
    numero: 2,
    tipo: 'EGRESO',
    concepto: 'EGRESO_MENOR',
    metodo: 'EFECTIVO',
    monto: '15.50',
    descripcion: 'Compra de tizas',
    comprobante: null,
    alumno: null,
    registradoPor: LUCIA,
    registradoEn: '2026-11-02T14:15:00.000Z',
  },
];

const RESUMEN_VIEJA = {
  ingresos: { efectivo: '42.00', yape: '88.00', transferencia: CERO },
  egresos: { efectivo: '15.50' },
  esperado: { efectivo: '126.50', yape: '88.00', transferencia: CERO },
  ultimoMovimiento: 2,
};

function caja(extra: Record<string, unknown> = {}) {
  return {
    id: ID_VIEJA,
    fecha: '2026-11-02',
    estado: 'CERRADA',
    deOtroDia: true,
    montoInicial: '100.00',
    abiertaPor: LUCIA,
    abiertaEn: '2026-11-02T13:30:00.000Z',
    resumen: RESUMEN_VIEJA,
    movimientos: MOVIMIENTOS,
    cierres: [cierre()],
    ...extra,
  };
}

/** La caja de hoy, ya cerrada, con un cierre reabierto antes y otro vigente tardío. */
const CERRADA_CON_REAPERTURA = caja({
  cierres: [
    cierre({
      reapertura: {
        reabiertaPor: YO,
        reabiertaEn: '2026-11-03T15:00:00.000Z',
        motivo: 'Faltaba registrar un gasto',
      },
    }),
    cierre({
      numero: 2,
      cerradoEn: '2026-11-03T15:30:00.000Z',
      desglose: {
        moneda010: 0,
        moneda020: 0,
        moneda050: 1,
        moneda1: 1,
        moneda2: 0,
        moneda5: 1,
        billete10: 0,
        billete20: 1,
        billete50: 0,
        billete100: 1,
        billete200: 0,
      },
      montoDeclarado: '126.50',
      diferencia: '0.00',
      declaradoYape: '0.00',
      declaradoTransferencia: '0.00',
      diferenciaYape: '0.00',
      diferenciaTransferencia: '0.00',
      diferenciaTotal: '0.00',
      recibidoPor: 'Marta Salas',
      resultado: 'CUADRA',
      observacion: null,
      tardio: true,
      movimientosHasta: 2,
    }),
  ],
});

const ABIERTA_VIEJA = caja({
  id: ID_ABIERTA_VIEJA,
  fecha: '2026-11-20',
  estado: 'ABIERTA',
  movimientos: [],
  cierres: [],
  resumen: { ...RESUMEN_VIEJA, ingresos: { efectivo: CERO, yape: CERO, transferencia: CERO }, ultimoMovimiento: 0 },
});

function filaDeLista(extra: Record<string, unknown> = {}) {
  return {
    id: ID_VIEJA,
    fecha: '2026-11-02',
    estado: 'CERRADA',
    deOtroDia: true,
    montoInicial: '100.00',
    abiertaPor: LUCIA,
    totalIngresos: { efectivo: '42.00', yape: '88.00', transferencia: '1200.00' },
    totalEgresos: { efectivo: '15.50' },
    ultimoCierre: {
      numero: 1,
      montoDeclarado: '126.80',
      diferencia: '0.30',
      declaradoYape: '0.00',
      declaradoTransferencia: '0.00',
      diferenciaYape: '0.00',
      diferenciaTransferencia: '0.00',
      diferenciaTotal: '0.30',
      recibidoPor: 'Marta Salas',
      resultado: 'SOBRANTE',
      tardio: false,
      cerradoPor: LUCIA,
      cerradoEn: '2026-11-02T23:05:00.000Z',
    },
    ...extra,
  };
}

const FILA_HOY = filaDeLista({
  id: ID_HOY,
  fecha: '2026-11-22',
  estado: 'ABIERTA',
  deOtroDia: false,
  totalIngresos: { efectivo: CERO, yape: CERO, transferencia: CERO },
  totalEgresos: { efectivo: CERO },
  ultimoCierre: null,
});
const FILA_ABIERTA_VIEJA = filaDeLista({
  id: ID_ABIERTA_VIEJA,
  fecha: '2026-11-20',
  estado: 'ABIERTA',
  ultimoCierre: null,
});
const FILA_TARDIA = filaDeLista({
  id: 'c0000000-0000-4000-8000-000000000004',
  fecha: '2026-11-10',
  ultimoCierre: {
    numero: 2,
    montoDeclarado: '80.00',
    diferencia: '-4.50',
    declaradoYape: '0.00',
    declaradoTransferencia: '0.00',
    diferenciaYape: '0.00',
    diferenciaTransferencia: '0.00',
    diferenciaTotal: '-4.50',
    recibidoPor: 'Marta Salas',
    resultado: 'FALTANTE',
    tardio: true,
    cerradoPor: LUCIA,
    cerradoEn: '2026-11-11T15:00:00.000Z',
  },
});

const HISTORIAL = {
  desde: '2026-10-23',
  hasta: '2026-11-22',
  cajas: [FILA_HOY, FILA_ABIERTA_VIEJA, FILA_TARDIA, filaDeLista()],
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Rol = 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO';

function servidor(rol: Rol = 'ADMIN', extra: Record<string, Manejador> = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol, { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({ estado: 200, cuerpo: MI_ACADEMIA }),
    'GET /api/cajas': () => ({ estado: 200, cuerpo: HISTORIAL }),
    [`GET /api/cajas/${ID_VIEJA}`]: () => ({ estado: 200, cuerpo: { caja: CERRADA_CON_REAPERTURA } }),
    [`GET /api/cajas/${ID_ABIERTA_VIEJA}`]: () => ({ estado: 200, cuerpo: { caja: ABIERTA_VIEJA } }),
    ...extra,
  });
}

describe('inicio del panel: "Historial de caja" (criterio 44)', () => {
  it.each(['ADMIN', 'SECRETARIA'] as const)('%s lo ve y lleva a /panel/cajas', async (rol) => {
    servidor(rol);
    mostrar('/panel');
    expect(await screen.findByRole('link', { name: /^Historial de caja/ })).toHaveAttribute('href', '/panel/cajas');
  });

  it.each(['ENTRENADOR', 'ALUMNO'] as const)('%s no lo ve', async (rol) => {
    servidor(rol);
    mostrar('/panel');
    expect(await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Historial de caja/ })).not.toBeInTheDocument();
  });

  it.each(['/panel/cajas', `/panel/cajas/${ID_VIEJA}`])(
    '%s responde "sin permiso" a quien no ve reportes y no pide nada',
    async (ruta) => {
      const api = servidor('ENTRENADOR');
      mostrar(ruta);
      expect(await screen.findByText('No tienes permiso para ver esta página')).toBeInTheDocument();
      expect(api.mock.calls.filter(([url]) => String(url).startsWith('/api/cajas'))).toHaveLength(0);
    },
  );

  it('/panel/caja no cambia: "Caja" sigue llevando a la caja de quien entra', async () => {
    servidor('SECRETARIA');
    mostrar('/panel');
    expect(await screen.findByRole('link', { name: /^Caja$/ })).toHaveAttribute('href', '/panel/caja');
  });
});

describe('/panel/cajas: la lista', () => {
  it('al entrar pide sin parámetros y muestra el rango que devuelve la API', async () => {
    const api = servidor();
    mostrar('/panel/cajas');
    expect(await screen.findByText('Mostrando las cajas del 23/10/2026 al 22/11/2026.')).toBeInTheDocument();
    expect(api.mock.calls.filter(([url]) => String(url).startsWith('/api/cajas'))).toEqual([
      ['/api/cajas', expect.objectContaining({ method: 'GET' })],
    ]);
    expect(screen.getByLabelText('Desde')).toHaveValue('');
    expect(screen.getByLabelText('Hasta')).toHaveValue('');
  });

  it('cada fila muestra la fecha, el estado, quién abrió, los montos, el último cierre y "Tardío"', async () => {
    servidor();
    mostrar('/panel/cajas');
    const lista = await screen.findByRole('list', { name: 'Cajas' });
    const filas = within(lista).getAllByRole('listitem');
    expect(filas).toHaveLength(4);

    const hoy = filas[0] as HTMLElement;
    expect(within(hoy).getByRole('link', { name: 'Caja del 22/11/2026' })).toHaveAttribute(
      'href',
      `/panel/cajas/${ID_HOY}`,
    );
    expect(within(hoy).getByText('Abierta')).toBeInTheDocument();
    expect(within(hoy).getByText('Sin cerrar')).toBeInTheDocument();

    const vieja = filas[1] as HTMLElement;
    expect(within(vieja).getByText('Abierta de otro día')).toBeInTheDocument();

    const tardia = filas[2] as HTMLElement;
    expect(within(tardia).getByText('Cerrada')).toBeInTheDocument();
    expect(within(tardia).getByText('Tardío')).toBeInTheDocument();
    expect(within(tardia).getByText('Efectivo: faltante de S/ 4.50')).toBeInTheDocument();
    expect(within(tardia).getByText('S/ 80.00')).toBeInTheDocument();

    const cerrada = filas[3] as HTMLElement;
    expect(within(cerrada).getByText('Caja del 02/11/2026', { exact: false })).toBeInTheDocument();
    expect(within(cerrada).getByText('Abierta por Lucía Benites Rojas')).toBeInTheDocument();
    expect(within(cerrada).getByText('S/ 100.00')).toBeInTheDocument();
    expect(within(cerrada).getByText('S/ 42.00')).toBeInTheDocument();
    expect(within(cerrada).getByText('S/ 88.00')).toBeInTheDocument();
    expect(within(cerrada).getByText('S/ 1,200.00')).toBeInTheDocument();
    expect(within(cerrada).getByText('S/ 15.50')).toBeInTheDocument();
    expect(within(cerrada).getByText('S/ 126.80')).toBeInTheDocument();
    expect(within(cerrada).getByText('Efectivo: sobrante de S/ 0.30')).toBeInTheDocument();
    expect(within(cerrada).queryByText('Tardío')).not.toBeInTheDocument();
    // Nunca un DNI.
    expect(lista.textContent).not.toMatch(/dni/i);
  });

  it('una fila lleva al detalle de esa caja', async () => {
    servidor();
    mostrar('/panel/cajas');
    await userEvent.setup().click(await screen.findByRole('link', { name: 'Caja del 20/11/2026' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Detalle de la caja' })).toBeInTheDocument();
    expect(rutaActual()).toBe(`/panel/cajas/${ID_ABIERTA_VIEJA}`);
  });

  it('sin cajas, lo dice', async () => {
    servidor('ADMIN', { 'GET /api/cajas': () => ({ estado: 200, cuerpo: { ...HISTORIAL, cajas: [] } }) });
    mostrar('/panel/cajas');
    expect(await screen.findByText('No hay cajas en estas fechas')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Cajas' })).not.toBeInTheDocument();
  });

  it('el filtro envía solo las fechas escritas y muestra el rango nuevo', async () => {
    const respuestas: string[] = [];
    servidor('ADMIN', {
      'GET /api/cajas': () => ({ estado: 200, cuerpo: HISTORIAL }),
    });
    const base = vi.mocked(fetch);
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, opciones?: RequestInit) => {
        respuestas.push(url);
        if (url.startsWith('/api/cajas?')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ...HISTORIAL, desde: '2026-11-01', hasta: '2026-11-22' }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
        return base(url, opciones);
      }),
    );
    mostrar('/panel/cajas');
    const usuario = userEvent.setup();
    await screen.findByText('Mostrando las cajas del 23/10/2026 al 22/11/2026.');
    await usuario.type(screen.getByLabelText('Desde'), '2026-11-01');
    await usuario.click(screen.getByRole('button', { name: 'Filtrar' }));
    expect(await screen.findByText('Mostrando las cajas del 01/11/2026 al 22/11/2026.')).toBeInTheDocument();
    expect(respuestas).toContain('/api/cajas?desde=2026-11-01');
  });

  it.each([
    ['desde', '2026-11-10', '2026-11-01', 'desde', 'La fecha inicial no puede ser posterior a la final.'],
    ['rango de 367 días', '2025-11-10', '2026-11-11', 'desde', 'El rango puede ser de como mucho 366 días.'],
    ['solo "desde" posterior a hoy', '2026-11-23', '', 'desde', 'La fecha inicial no puede ser posterior a la final.'],
    ['solo "desde" a más de 366 días de hoy', '2025-11-10', '', 'desde', 'El rango puede ser de como mucho 366 días.'],
  ])('%s: lo explica junto a su campo y no llama a la API', async (_nombre, desde, hasta, campo, mensaje) => {
    const api = servidor();
    mostrar('/panel/cajas');
    const usuario = userEvent.setup();
    await screen.findByText(/Mostrando las cajas/);
    await usuario.type(screen.getByLabelText('Desde'), desde);
    if (hasta) await usuario.type(screen.getByLabelText('Hasta'), hasta);
    await usuario.click(screen.getByRole('button', { name: 'Filtrar' }));
    const entrada = screen.getByLabelText(campo === 'desde' ? 'Desde' : 'Hasta');
    expect(entrada).toHaveAttribute('aria-invalid', 'true');
    expect(await screen.findByText(mensaje)).toBeInTheDocument();
    expect(llamadas(api, 'GET /api/cajas')).toHaveLength(1);
  });

  it('"Filtrar" con el mismo filtro vuelve a pedir el historial', async () => {
    const api = servidor('ADMIN', {
      'GET /api/cajas?desde=2026-11-01': () => ({ estado: 200, cuerpo: { ...HISTORIAL, desde: '2026-11-01' } }),
    });
    mostrar('/panel/cajas');
    const usuario = userEvent.setup();
    await screen.findByText(/Mostrando las cajas/);
    expect(llamadas(api, 'GET /api/cajas')).toHaveLength(1);
    // Sin fechas, el filtro es el mismo que el de la entrada.
    await usuario.click(screen.getByRole('button', { name: 'Filtrar' }));
    await waitFor(() => expect(llamadas(api, 'GET /api/cajas')).toHaveLength(2));
    // Con una fecha nueva se pide una vez; repetirla vuelve a pedir.
    await usuario.type(screen.getByLabelText('Desde'), '2026-11-01');
    await usuario.click(screen.getByRole('button', { name: 'Filtrar' }));
    await waitFor(() => expect(llamadas(api, 'GET /api/cajas?desde=2026-11-01')).toHaveLength(1));
    await usuario.click(screen.getByRole('button', { name: 'Filtrar' }));
    await waitFor(() => expect(llamadas(api, 'GET /api/cajas?desde=2026-11-01')).toHaveLength(2));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('366 días exactos se aceptan', async () => {
    const api = servidor();
    mostrar('/panel/cajas');
    const usuario = userEvent.setup();
    await screen.findByText(/Mostrando las cajas/);
    await usuario.type(screen.getByLabelText('Desde'), '2025-11-11');
    await usuario.type(screen.getByLabelText('Hasta'), '2026-11-11');
    await usuario.click(screen.getByRole('button', { name: 'Filtrar' }));
    await waitFor(() =>
      expect(api.mock.calls.map(([url]) => String(url))).toContain('/api/cajas?desde=2025-11-11&hasta=2026-11-11'),
    );
  });

  it('si no carga, ofrece reintentar', async () => {
    let intentos = 0;
    servidor('ADMIN', {
      'GET /api/cajas': () => (++intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: HISTORIAL }),
    });
    mostrar('/panel/cajas');
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar el historial.');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('list', { name: 'Cajas' })).toBeInTheDocument();
  });

  it('las consultas llevan la academia y la identidad de la sesión (criterio 28 de 003)', async () => {
    servidor();
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={cliente}>
        <MemoryRouter initialEntries={['/panel/cajas']}>
          <Rutas />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByRole('list', { name: 'Cajas' });
    expect(
      cliente
        .getQueryCache()
        .findAll({ queryKey: ['cajas-historial'] })
        .map((q) => q.queryKey),
    ).toEqual([['cajas-historial', 'delfines', ID_YO, null, null]]);
  });
});

describe('/panel/cajas: qué método sobra y cuál falta (040, criterio 25)', () => {
  it('una caja MIXTA se describe por método y con sus declarados; no dice que cuadra', async () => {
    const mixta = {
      ...FILA_TARDIA,
      ultimoCierre: {
        ...FILA_TARDIA.ultimoCierre,
        montoDeclarado: '20.00',
        diferencia: '-80.00',
        declaradoYape: '168.00',
        diferenciaYape: '80.00',
        diferenciaTotal: CERO,
        resultado: 'MIXTO',
      },
    };
    servidor('ADMIN', { 'GET /api/cajas': () => ({ estado: 200, cuerpo: { ...HISTORIAL, cajas: [mixta] } }) });
    mostrar('/panel/cajas');
    const fila = within(await screen.findByRole('list', { name: 'Cajas' })).getByRole('listitem');
    expect(within(fila).getByText('Efectivo: faltante de S/ 80.00 · Yape: sobrante de S/ 80.00')).toBeInTheDocument();
    expect(within(fila).getByText('S/ 168.00')).toBeInTheDocument();
    expect(within(fila).queryByText('Cuadra')).not.toBeInTheDocument();
  });
});

describe('/panel/cajas/:id: el detalle de solo lectura', () => {
  it('muestra el resumen, cada cierre con su reapertura y los movimientos, sin egresos ni cierre', async () => {
    servidor('SECRETARIA');
    mostrar(`/panel/cajas/${ID_VIEJA}`);
    const resumen = await screen.findByRole('region', { name: 'Resumen de la caja' });
    expect(within(resumen).getByText('Caja del 02/11/2026')).toBeInTheDocument();
    expect(within(resumen).getByText('Abierta por Lucía Benites Rojas a las 08:30')).toBeInTheDocument();

    const primero = screen.getByRole('article', { name: 'Cierre 1' });
    expect(within(primero).getByText('Reabierto')).toBeInTheDocument();
    expect(within(primero).getByText('Sobrante de S/ 0.30')).toBeInTheDocument();
    expect(within(primero).getByText('Sobró un sol suelto')).toBeInTheDocument();
    expect(within(primero).getByText(/Reabierto por Rosa Quispe Mamani el 03\/11\/2026 10:00/)).toBeInTheDocument();
    expect(within(primero).getByText('Motivo: Faltaba registrar un gasto')).toBeInTheDocument();
    expect(within(primero).queryByText('Cierre tardío')).not.toBeInTheDocument();

    const segundo = screen.getByRole('article', { name: 'Cierre 2' });
    expect(within(segundo).getByText('Cierre tardío')).toBeInTheDocument();
    expect(within(segundo).getAllByText('Cuadra', { selector: 'dd' })).toHaveLength(3);
    expect(within(segundo).queryByText(/Motivo:/)).not.toBeInTheDocument();

    const movimientos = screen.getByRole('list', { name: 'Movimientos' });
    expect(within(movimientos).getByText('Mensualidad: Valeria Pinto Soto')).toBeInTheDocument();
    expect(within(movimientos).getByText('Egreso: Compra de tizas')).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'Registrar egreso' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cerrar caja' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reabrir caja' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Volver al historial de caja/ })).toHaveAttribute('href', '/panel/cajas');
  });

  it('una caja que nunca se cerró lo dice', async () => {
    servidor('ADMIN', {
      [`GET /api/cajas/${ID_VIEJA}`]: () => ({
        estado: 200,
        cuerpo: { caja: caja({ estado: 'ABIERTA', cierres: [] }) },
      }),
    });
    mostrar(`/panel/cajas/${ID_VIEJA}`);
    expect(await screen.findByText('Esta caja todavía no se cerró.')).toBeInTheDocument();
  });

  it('la caja abierta propia ofrece "Ir a tu caja" y avisa si es de otro día; sin egresos ni cierre aquí', async () => {
    servidor('SECRETARIA', {
      [`GET /api/cajas/${ID_ABIERTA_VIEJA}`]: () => ({
        estado: 200,
        cuerpo: { caja: { ...ABIERTA_VIEJA, abiertaPor: YO } },
      }),
    });
    mostrar(`/panel/cajas/${ID_ABIERTA_VIEJA}`);
    expect(await screen.findByRole('link', { name: 'Ir a tu caja' })).toHaveAttribute('href', '/panel/caja');
    expect(
      screen.getByText(/La caja del 20\/11\/2026 sigue abierta\. No admite egresos ni cobros/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Reabrir/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar egreso' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cerrar caja' })).not.toBeInTheDocument();
  });

  it('una caja que no existe o no se puede ver muestra un mensaje y el camino de vuelta', async () => {
    servidor('ADMIN', { [`GET /api/cajas/${ID_VIEJA}`]: () => error('NO_ENCONTRADO', 404) });
    mostrar(`/panel/cajas/${ID_VIEJA}`);
    expect(await screen.findByRole('alert')).toHaveTextContent('No se encontró la caja.');
    expect(screen.getByRole('link', { name: /Volver al historial de caja/ })).toBeInTheDocument();
  });

  it('las consultas llevan la academia, la identidad de la sesión y el id (criterio 28 de 003)', async () => {
    servidor();
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={cliente}>
        <MemoryRouter initialEntries={[`/panel/cajas/${ID_VIEJA}`]}>
          <Rutas />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByRole('region', { name: 'Resumen de la caja' });
    expect(
      cliente
        .getQueryCache()
        .findAll({ queryKey: ['caja'] })
        .map((q) => q.queryKey),
    ).toEqual([['caja', 'delfines', ID_YO, ID_VIEJA]]);
  });
});

describe('/panel/cajas/:id: cerrar la caja de otra persona y ajustes (030, criterio 32)', () => {
  const ABIERTA_PROPIA = caja({ ...ABIERTA_VIEJA, abiertaPor: YO });
  const CON_AJUSTE = caja({
    movimientos: [
      {
        id: 'e4444444-4444-4444-8444-444444444444',
        numero: 1,
        tipo: 'INGRESO',
        concepto: 'AJUSTE',
        metodo: 'EFECTIVO',
        monto: '20.00',
        descripcion: 'Faltó contar un sobre',
        comprobante: null,
        alumno: null,
        registradoPor: YO,
        registradoEn: '2026-11-22T14:00:00.000Z',
        cajaCorregida: { id: ID_ABIERTA_VIEJA, fecha: '2026-11-20', abiertaPor: LUCIA },
      },
    ],
  });

  it('una caja cerrada nunca ofrece "Reabrir caja", tampoco al administrador', async () => {
    servidor('ADMIN');
    mostrar(`/panel/cajas/${ID_VIEJA}`);
    await screen.findByRole('region', { name: 'Resumen de la caja' });
    expect(screen.queryByRole('button', { name: /Reabrir/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cerrar caja' })).not.toBeInTheDocument();
  });

  it('el movimiento de ajuste se lee como «Ajuste», con su motivo y la caja que corrige', async () => {
    servidor('ADMIN', { [`GET /api/cajas/${ID_VIEJA}`]: () => ({ estado: 200, cuerpo: { caja: CON_AJUSTE } }) });
    mostrar(`/panel/cajas/${ID_VIEJA}`);
    expect(await screen.findByText('Ajuste: Faltó contar un sobre')).toBeInTheDocument();
    expect(screen.getByText('Corrige la caja del 20/11/2026 de Lucía Benites Rojas')).toBeInTheDocument();
  });

  it('la caja abierta de otra persona: el administrador ve "Cerrar caja" y no "Ir a tu caja"', async () => {
    servidor('ADMIN');
    mostrar(`/panel/cajas/${ID_ABIERTA_VIEJA}`);
    expect(await screen.findByRole('button', { name: 'Cerrar caja' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ir a tu caja' })).not.toBeInTheDocument();
  });

  it('quien no ve todas las cajas (la secretaria) no ofrece "Cerrar caja" sobre la abierta de otra persona', async () => {
    servidor('SECRETARIA');
    mostrar(`/panel/cajas/${ID_ABIERTA_VIEJA}`);
    expect(await screen.findByRole('heading', { name: 'Detalle de la caja' })).toBeInTheDocument();
    await screen.findByText(/^Abierta por /);
    expect(screen.queryByRole('button', { name: 'Cerrar caja' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ir a tu caja' })).not.toBeInTheDocument();
  });

  it('el administrador cierra la caja de otra persona con el mismo diálogo y ve el cierre; su caja no cambia', async () => {
    let cerrada = false;
    const cerradaPorAdmin = caja({
      ...ABIERTA_VIEJA,
      estado: 'CERRADA',
      cierres: [cierre({ cerradoPor: YO })],
    });
    const api = servidor('ADMIN', {
      [`GET /api/cajas/${ID_ABIERTA_VIEJA}`]: () => ({
        estado: 200,
        cuerpo: { caja: cerrada ? cerradaPorAdmin : ABIERTA_VIEJA },
      }),
      [`POST /api/cajas/${ID_ABIERTA_VIEJA}/cierre`]: () => {
        cerrada = true;
        return { estado: 200, cuerpo: { caja: cerradaPorAdmin } };
      },
    });
    mostrar(`/panel/cajas/${ID_ABIERTA_VIEJA}`);
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Cerrar caja' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Cerrar caja' });
    await contarYDeclarar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cerrar caja' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(llamadas(api, `POST /api/cajas/${ID_ABIERTA_VIEJA}/cierre`)).toHaveLength(1);
    expect(await screen.findByText('Caja cerrada. Este es el resultado del cierre.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cerrar caja' })).not.toBeInTheDocument();
  });

  it('un 409 al cerrar se explica, cierra el diálogo y la caja se vuelve a pedir', async () => {
    const api = servidor('ADMIN', {
      [`POST /api/cajas/${ID_ABIERTA_VIEJA}/cierre`]: () => error('CAJA_CERRADA', 409),
    });
    mostrar(`/panel/cajas/${ID_ABIERTA_VIEJA}`);
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Cerrar caja' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Cerrar caja' });
    await contarYDeclarar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cerrar caja' }));
    expect(
      await screen.findByText(/La caja está cerrada\. Abre una caja nueva para seguir; si hay que corregir algo/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(llamadas(api, `GET /api/cajas/${ID_ABIERTA_VIEJA}`).length).toBeGreaterThanOrEqual(2));
  });

  it('quien abrió la caja la usa en «Tu caja»: ve "Ir a tu caja" y no "Cerrar caja" aquí', async () => {
    servidor('SECRETARIA', {
      [`GET /api/cajas/${ID_ABIERTA_VIEJA}`]: () => ({ estado: 200, cuerpo: { caja: ABIERTA_PROPIA } }),
    });
    mostrar(`/panel/cajas/${ID_ABIERTA_VIEJA}`);
    expect(await screen.findByRole('link', { name: 'Ir a tu caja' })).toHaveAttribute('href', '/panel/caja');
    expect(screen.queryByRole('button', { name: 'Cerrar caja' })).not.toBeInTheDocument();
  });
});

describe('/panel/cajas/:id: descargar el PDF de cada cierre (criterio 42 y 44)', () => {
  /** Una API que además sirve el PDF: la simulada solo responde JSON. */
  function conPdf(pdf: (numero: string) => Response | Promise<Response>) {
    const api = servidor('SECRETARIA');
    const pedidos: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, opciones?: RequestInit) => {
        const partes = /\/cierres\/([^/]+)\/pdf$/.exec(url);
        if (partes) {
          pedidos.push(url);
          return Promise.resolve(pdf(partes[1] as string));
        }
        return api(url, opciones);
      }),
    );
    return { api, pedidos };
  }

  // Con texto y no con un `Blob` de jsdom: la `Response` de Node no entiende el `Blob` de jsdom.
  const respuestaPdf = () =>
    new Response('%PDF-1.3 cierre', { status: 200, headers: { 'Content-Type': 'application/pdf' } });

  it('cada cierre tiene su botón; la descarga confirma la sesión, pide el PDF y lo entrega con su nombre', async () => {
    const { crear, liberar } = simularUrlLocal();
    const entregados: { descarga: string; direccion: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      entregados.push({ descarga: this.download, direccion: this.href });
    });
    const { api, pedidos } = conPdf(respuestaPdf);
    mostrar(`/panel/cajas/${ID_VIEJA}`);
    const usuario = userEvent.setup();
    const botones = await screen.findAllByRole('button', { name: /Descargar PDF/ });
    expect(botones).toHaveLength(2);
    expect(botones.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Descargar PDF del cierre 1',
      'Descargar PDF del cierre 2',
    ]);
    const sesiones = llamadas(api, 'GET /api/sesion').length;

    await usuario.click(botones[1] as HTMLElement);
    await waitFor(() => expect(entregados).toHaveLength(1));
    expect(pedidos).toEqual([`/api/cajas/${ID_VIEJA}/cierres/2/pdf`]);
    expect(entregados[0]?.descarga).toBe('cierre-caja-2026-11-02-2.pdf');
    expect(entregados[0]?.direccion).toBe('blob:prueba-1');
    expect(crear).toHaveBeenCalledTimes(1);
    expect(llamadas(api, 'GET /api/sesion').length).toBeGreaterThan(sesiones);
    // La dirección de objeto se libera al terminar.
    await waitFor(() => expect(liberar).toHaveBeenCalledWith('blob:prueba-1'), { timeout: 2000 });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  it('mientras prepara el PDF, los botones quedan desactivados', async () => {
    simularUrlLocal();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    let soltar: () => void = () => undefined;
    const espera = new Promise<void>((resolve) => {
      soltar = resolve;
    });
    conPdf(async () => {
      await espera;
      return respuestaPdf();
    });
    mostrar(`/panel/cajas/${ID_VIEJA}`);
    const usuario = userEvent.setup();
    await usuario.click((await screen.findAllByRole('button', { name: /Descargar PDF/ }))[0] as HTMLElement);
    expect(await screen.findByRole('button', { name: 'Descargar PDF del cierre 1' })).toHaveTextContent(
      'Preparando el PDF…',
    );
    for (const boton of screen.getAllByRole('button', { name: /Descargar PDF/ })) expect(boton).toBeDisabled();
    soltar();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Descargar PDF del cierre 1' })).toBeEnabled());
  });

  it('404: "No se encontró el cierre", solo en el cierre pedido', async () => {
    simularUrlLocal();
    conPdf(() => new Response(JSON.stringify({ codigo: 'NO_ENCONTRADO', mensaje: 'x' }), { status: 404 }));
    mostrar(`/panel/cajas/${ID_VIEJA}`);
    const usuario = userEvent.setup();
    await usuario.click((await screen.findAllByRole('button', { name: /Descargar PDF/ }))[0] as HTMLElement);
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('No se encontró el cierre');
    expect(within(screen.getByRole('article', { name: 'Cierre 1' })).getByRole('alert')).toBe(alerta);
    expect(within(screen.getByRole('article', { name: 'Cierre 2' })).queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    [
      'un 500 de la API',
      () => new Response(JSON.stringify({ codigo: 'ERROR_INTERNO', mensaje: 'x' }), { status: 500 }),
    ],
    [
      'un 403 sin permiso',
      () => new Response(JSON.stringify({ codigo: 'SIN_PERMISO', mensaje: 'x' }), { status: 403 }),
    ],
    ['una respuesta que no es JSON ni PDF', () => new Response('<html>', { status: 502 })],
    ['un 200 que no es un PDF', () => new Response('hola', { status: 200, headers: { 'Content-Type': 'text/html' } })],
  ])('%s: "No se pudo generar el PDF. Inténtalo de nuevo."', async (_nombre, respuesta) => {
    const { crear } = simularUrlLocal();
    conPdf(respuesta);
    mostrar(`/panel/cajas/${ID_VIEJA}`);
    await userEvent.setup().click((await screen.findAllByRole('button', { name: /Descargar PDF/ }))[0] as HTMLElement);
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo generar el PDF. Inténtalo de nuevo.');
    expect(crear).not.toHaveBeenCalled();
  });

  it('429: pide esperar un momento', async () => {
    const { crear } = simularUrlLocal();
    conPdf(() => new Response(JSON.stringify({ codigo: 'DEMASIADAS_SOLICITUDES', mensaje: 'x' }), { status: 429 }));
    mostrar(`/panel/cajas/${ID_VIEJA}`);
    await userEvent.setup().click((await screen.findAllByRole('button', { name: /Descargar PDF/ }))[0] as HTMLElement);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Hay muchas descargas de PDF en curso. Espera un momento e inténtalo de nuevo.',
    );
    expect(crear).not.toHaveBeenCalled();
  });

  it('dos clics en el mismo paso piden un solo PDF', async () => {
    simularUrlLocal();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const { pedidos } = conPdf(respuestaPdf);
    mostrar(`/panel/cajas/${ID_VIEJA}`);
    const botones = await screen.findAllByRole('button', { name: /Descargar PDF/ });
    act(() => {
      (botones[0] as HTMLElement).click();
      (botones[0] as HTMLElement).click();
      (botones[1] as HTMLElement).click();
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Descargar PDF del cierre 1' })).toBeEnabled());
    expect(pedidos).toEqual([`/api/cajas/${ID_VIEJA}/cierres/1/pdf`]);
    // Terminada la primera, otra descarga vuelve a ser posible.
    await userEvent.setup().click(screen.getByRole('button', { name: 'Descargar PDF del cierre 2' }));
    await waitFor(() => expect(pedidos).toHaveLength(2));
  });

  it('si no hay red, también dice que no se pudo generar el PDF', async () => {
    simularUrlLocal();
    conPdf(() => Promise.reject(new TypeError('red caída')));
    mostrar(`/panel/cajas/${ID_VIEJA}`);
    await userEvent.setup().click((await screen.findAllByRole('button', { name: /Descargar PDF/ }))[0] as HTMLElement);
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo generar el PDF. Inténtalo de nuevo.');
  });

  it('401: no muestra un mensaje de PDF y vuelve a pedir la sesión', async () => {
    simularUrlLocal();
    const { api } = conPdf(
      () => new Response(JSON.stringify({ codigo: 'NO_AUTENTICADO', mensaje: 'x' }), { status: 401 }),
    );
    mostrar(`/panel/cajas/${ID_VIEJA}`);
    const usuario = userEvent.setup();
    await usuario.click((await screen.findAllByRole('button', { name: /Descargar PDF/ }))[0] as HTMLElement);
    const antes = llamadas(api, 'GET /api/sesion').length;
    await waitFor(() => expect(llamadas(api, 'GET /api/sesion').length).toBeGreaterThan(antes - 1));
    expect(screen.queryByText(/No se pudo generar el PDF/)).not.toBeInTheDocument();
    expect(screen.queryByText('No se encontró el cierre')).not.toBeInTheDocument();
  });
});
