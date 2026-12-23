import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, type Manejador, mostrar, sesionDe, simularApi } from '../../pruebas-api';
import { Rutas } from '../../rutas/Rutas';
import {
  describirCierre,
  describirDiferencia,
  diferenciaDeclarada,
  resultadoDeDiferencia,
  resultadoDeDiferencias,
} from './montos';

// Spec 006a, criterios 37 a 39, 030a, criterio 31, y 040 (conteo por denominación): el inicio del panel ("Caja"), la página /panel/caja («Tu caja») con sus cuatro estados, la apertura, el egreso, el
// cierre con la diferencia en vivo, el ajuste del administrador y los mensajes de los 409. La API se simula; los criterios 1 a 36 los
// prueba el backend. Los montos se escriben y se comparan siempre como texto.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_CAJA = 'c0000000-0000-4000-8000-000000000001';
const ID_OTRA = 'c0000000-0000-4000-8000-000000000002';
const ID_LUCIA = 'd1111111-1111-4111-8111-111111111111';
const ID_ALUMNA = 'a1111111-1111-4111-8111-111111111111';
const ID_MOV1 = 'e1111111-1111-4111-8111-111111111111';
const ID_MOV2 = 'e2222222-2222-4222-8222-222222222222';
const ID_MOV3 = 'e3333333-3333-4333-8333-333333333333';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const MI_ACADEMIA = {
  academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null },
};

const LUCIA = { id: ID_LUCIA, nombres: 'Lucía', apellidos: 'Benites Rojas' };
const ALUMNA = { id: ID_ALUMNA, nombres: 'Valeria', apellidos: 'Pinto Soto' };

const CERO = '0.00';
// 22/11/2026 08:30 en Lima.
const ABIERTA_EN = '2026-11-22T13:30:00.000Z';

function resumen(extra: Record<string, unknown> = {}) {
  return {
    ingresos: { efectivo: CERO, yape: CERO, transferencia: CERO },
    egresos: { efectivo: CERO },
    esperado: { efectivo: '100.00', yape: CERO, transferencia: CERO },
    ultimoMovimiento: 0,
    ...extra,
  };
}

function caja(extra: Record<string, unknown> = {}) {
  return {
    id: ID_CAJA,
    fecha: '2026-11-22',
    estado: 'ABIERTA',
    deOtroDia: false,
    montoInicial: '100.00',
    abiertaPor: LUCIA,
    abiertaEn: ABIERTA_EN,
    resumen: resumen(),
    movimientos: [],
    cierres: [],
    ...extra,
  };
}

const EGRESO = {
  id: ID_MOV1,
  numero: 1,
  tipo: 'EGRESO',
  concepto: 'EGRESO_MENOR',
  metodo: 'EFECTIVO',
  monto: '15.50',
  descripcion: 'Compra de tizas',
  comprobante: 'Boleta B001-123',
  alumno: null,
  registradoPor: LUCIA,
  // 09:15 en Lima.
  registradoEn: '2026-11-22T14:15:00.000Z',
};

const CON_EGRESO = caja({
  resumen: resumen({
    egresos: { efectivo: '15.50' },
    esperado: { efectivo: '84.50', yape: CERO, transferencia: CERO },
    ultimoMovimiento: 1,
  }),
  movimientos: [EGRESO],
});

const CON_MOVIMIENTOS = caja({
  resumen: resumen({
    ingresos: { efectivo: '42.00', yape: '88.00', transferencia: '120.00' },
    egresos: { efectivo: '15.50' },
    esperado: { efectivo: '126.50', yape: '88.00', transferencia: '120.00' },
    ultimoMovimiento: 4,
  }),
  movimientos: [
    {
      id: ID_MOV2,
      numero: 1,
      tipo: 'INGRESO',
      concepto: 'MENSUALIDAD',
      metodo: 'EFECTIVO',
      monto: '42.00',
      descripcion: null,
      comprobante: null,
      alumno: ALUMNA,
      registradoPor: LUCIA,
      registradoEn: '2026-11-22T13:45:00.000Z',
    },
    {
      id: ID_MOV3,
      numero: 2,
      tipo: 'INGRESO',
      concepto: 'INSCRIPCION',
      metodo: 'YAPE',
      monto: '88.00',
      descripcion: null,
      comprobante: null,
      alumno: ALUMNA,
      registradoPor: LUCIA,
      registradoEn: '2026-11-22T13:50:00.000Z',
    },
    {
      id: 'e4444444-4444-4444-8444-444444444444',
      numero: 3,
      tipo: 'INGRESO',
      concepto: 'CLASE_PARTICULAR',
      metodo: 'TRANSFERENCIA',
      monto: '120.00',
      descripcion: null,
      comprobante: null,
      alumno: ALUMNA,
      registradoPor: LUCIA,
      registradoEn: '2026-11-22T13:55:00.000Z',
    },
    { ...EGRESO, numero: 4 },
  ],
});

function desglose(cantidades: Record<string, number> = {}) {
  return {
    moneda010: 0,
    moneda020: 0,
    moneda050: 0,
    moneda1: 0,
    moneda2: 0,
    moneda5: 0,
    billete10: 0,
    billete20: 0,
    billete50: 0,
    billete100: 0,
    billete200: 0,
    ...cantidades,
  };
}

function cierreFaltante(extra: Record<string, unknown> = {}) {
  return {
    numero: 1,
    cerradoPor: LUCIA,
    // 18:05 en Lima.
    cerradoEn: '2026-11-22T23:05:00.000Z',
    montoInicial: '100.00',
    ingresos: { efectivo: CERO, yape: CERO, transferencia: CERO },
    egresos: { efectivo: '15.50' },
    esperado: { efectivo: '84.50', yape: CERO, transferencia: CERO },
    desglose: desglose({ billete50: 1, billete20: 1, billete10: 1 }),
    montoDeclarado: '80.00',
    diferencia: '-4.50',
    declaradoYape: CERO,
    declaradoTransferencia: CERO,
    diferenciaYape: CERO,
    diferenciaTransferencia: CERO,
    diferenciaTotal: '-4.50',
    recibidoPor: 'Marta Salas',
    resultado: 'FALTANTE',
    observacion: 'Faltó el vuelto de la compra',
    tardio: false,
    movimientosHasta: 1,
    reapertura: null,
    ...extra,
  };
}

const CERRADA = caja({
  estado: 'CERRADA',
  resumen: CON_EGRESO.resumen,
  movimientos: [EGRESO],
  cierres: [cierreFaltante()],
});

const DE_OTRO_DIA = caja({ id: ID_OTRA, fecha: '2026-11-20', deOtroDia: true });

// 22/11/2026 10:00 en Lima: "hoy" para la página. Solo se congela `Date`; los temporizadores siguen siendo reales.
const AHORA = new Date('2026-11-22T15:00:00.000Z');

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
});

afterEach(() => {
  vi.useRealTimers();
});

type CajaApi = Record<string, unknown> | null;

/** Un servidor con estado: lo que devuelve `GET /api/cajas/actual` cambia con cada escritura, como en la API. */
function servidor(inicial: CajaApi, rol: 'ADMIN' | 'SECRETARIA' = 'SECRETARIA', extra: Record<string, Manejador> = {}) {
  const estado: { caja: CajaApi } = { caja: inicial };
  const api = simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol, { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({ estado: 200, cuerpo: MI_ACADEMIA }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: estado.caja } }),
    'POST /api/cajas': (cuerpo) => {
      const { montoInicial } = cuerpo as { montoInicial: string };
      estado.caja = caja({ montoInicial: `${montoInicial}.00`, resumen: resumen() });
      return { estado: 201, cuerpo: { caja: estado.caja } };
    },
    [`POST /api/cajas/${ID_CAJA}/egresos`]: () => {
      estado.caja = CON_EGRESO;
      return { estado: 201, cuerpo: { movimiento: EGRESO, caja: estado.caja } };
    },
    [`POST /api/cajas/${ID_CAJA}/cierre`]: () => {
      estado.caja = CERRADA;
      return { estado: 200, cuerpo: { caja: estado.caja } };
    },
    ...extra,
  });
  return { api, estado };
}

const REAPERTURA = {
  reabiertaPor: { id: ID_YO, nombres: 'Rosa', apellidos: 'Quispe Mamani' },
  reabiertaEn: '2026-11-22T23:30:00.000Z',
  motivo: 'Faltaba registrar un cobro',
};

function diferido() {
  let resolver: () => void = () => undefined;
  const promesa = new Promise<void>((resolve) => {
    resolver = resolve;
  });
  return { promesa, resolver };
}

const estaPagina = () => screen.findByRole('heading', { level: 1, name: 'Tu caja' });

describe('inicio del panel (criterio 37)', () => {
  it.each(['ADMIN', 'SECRETARIA'] as const)('%s ve "Caja", que lleva a /panel/caja', async (rol) => {
    simularApi({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }) });
    mostrar('/panel');
    const enlace = await screen.findByRole('link', { name: /^Caja$/ });
    expect(enlace).toHaveAttribute('href', '/panel/caja');
  });

  it.each(['ENTRENADOR', 'ALUMNO'] as const)('%s no ve "Caja"', async (rol) => {
    simularApi({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }) });
    mostrar('/panel');
    expect(await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Caja$/ })).not.toBeInTheDocument();
  });

  it('desde el inicio se llega a la caja', async () => {
    servidor(null);
    mostrar('/panel');
    await userEvent.setup().click(await screen.findByRole('link', { name: /^Caja$/ }));
    expect(await estaPagina()).toBeInTheDocument();
  });
});

describe('/panel/caja: permiso (criterio 37)', () => {
  it.each(['ENTRENADOR', 'ALUMNO'] as const)('%s ve "sin permiso" y no se pide la caja', async (rol) => {
    const api = simularApi({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }) });
    mostrar('/panel/caja');
    expect(await screen.findByText('No tienes permiso para ver esta página')).toBeInTheDocument();
    expect(api.mock.calls.filter(([url]) => String(url).startsWith('/api/cajas'))).toHaveLength(0);
  });
});

describe('/panel/caja: sin caja, apertura (criterio 38 a)', () => {
  it('muestra el formulario "Abrir caja" con su ayuda y ningún otro botón de la caja', async () => {
    servidor(null);
    mostrar('/panel/caja');
    const formulario = await screen.findByRole('region', { name: 'Abrir caja' });
    expect(within(formulario).getByLabelText('Monto inicial (S/)')).toBeInTheDocument();
    expect(within(formulario).getByText(/El efectivo con el que empiezas el día/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cerrar caja' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar egreso' })).not.toBeInTheDocument();
  });

  it('un monto inválido se explica junto al campo y no se envía', async () => {
    const { api } = servidor(null);
    mostrar('/panel/caja');
    const usuario = userEvent.setup();
    const campo = await screen.findByLabelText('Monto inicial (S/)');
    await usuario.click(screen.getByRole('button', { name: 'Abrir caja' }));
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    await usuario.clear(campo);
    await usuario.type(campo, '150,50');
    await usuario.click(screen.getByRole('button', { name: 'Abrir caja' }));
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(llamadas(api, 'POST /api/cajas')).toHaveLength(0);
  });

  it('abre la caja con el monto como texto y una clave de idempotencia, y muestra la caja abierta', async () => {
    const { api } = servidor(null);
    mostrar('/panel/caja');
    const usuario = userEvent.setup();
    await usuario.type(await screen.findByLabelText('Monto inicial (S/)'), '100');
    await usuario.click(screen.getByRole('button', { name: 'Abrir caja' }));

    expect(await screen.findByText('Caja abierta con S/ 100.00.')).toBeInTheDocument();
    const [cuerpo] = llamadas(api, 'POST /api/cajas') as { claveIdempotencia: string; montoInicial: string }[];
    expect(cuerpo?.montoInicial).toBe('100');
    expect(cuerpo?.claveIdempotencia).toMatch(UUID);
    expect(Object.keys(cuerpo ?? {}).sort()).toEqual(['claveIdempotencia', 'montoInicial']);
    expect(screen.getByRole('button', { name: 'Registrar egreso' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cerrar caja' })).toBeInTheDocument();
  });

  it('el cero es un monto inicial válido (DR-6)', async () => {
    const { api } = servidor(null);
    mostrar('/panel/caja');
    const usuario = userEvent.setup();
    await usuario.type(await screen.findByLabelText('Monto inicial (S/)'), '0');
    await usuario.click(screen.getByRole('button', { name: 'Abrir caja' }));
    await screen.findByText('Caja abierta con S/ 0.00.');
    expect(llamadas(api, 'POST /api/cajas')).toHaveLength(1);
  });

  it('mientras guarda, el campo y el botón quedan desactivados y un segundo clic no envía otra apertura', async () => {
    const espera = diferido();
    const { api } = servidor(null, 'SECRETARIA', {
      'POST /api/cajas': async () => {
        await espera.promesa;
        return { estado: 201, cuerpo: { caja: caja() } };
      },
    });
    mostrar('/panel/caja');
    const usuario = userEvent.setup();
    await usuario.type(await screen.findByLabelText('Monto inicial (S/)'), '100');
    await usuario.click(screen.getByRole('button', { name: 'Abrir caja' }));
    const boton = await screen.findByRole('button', { name: 'Abriendo…' });
    expect(boton).toBeDisabled();
    expect(screen.getByLabelText('Monto inicial (S/)')).toBeDisabled();
    await usuario.click(boton);
    espera.resolver();
    await screen.findByText('Caja abierta con S/ 100.00.');
    expect(llamadas(api, 'POST /api/cajas')).toHaveLength(1);
  });

  it('si la caja ya estaba abierta (409), avisa y muestra la caja que hay', async () => {
    let abierta = false;
    servidor(null, 'SECRETARIA', {
      'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: abierta ? caja() : null } }),
      'POST /api/cajas': () => {
        abierta = true;
        return error('CAJA_YA_ABIERTA', 409, { cajaId: ID_CAJA, fecha: '2026-11-22' });
      },
    });
    mostrar('/panel/caja');
    const usuario = userEvent.setup();
    await usuario.type(await screen.findByLabelText('Monto inicial (S/)'), '100');
    await usuario.click(screen.getByRole('button', { name: 'Abrir caja' }));
    expect(
      await screen.findByText('Ya tienes una caja abierta. Úsala o ciérrala antes de abrir otra.'),
    ).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Cerrar caja' })).toBeInTheDocument();
  });

  it('una caja de ayer sin cerrar impide abrir la de hoy y se explica con su fecha (409)', async () => {
    let pendiente = false;
    servidor(null, 'SECRETARIA', {
      'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: pendiente ? DE_OTRO_DIA : null } }),
      'POST /api/cajas': () => {
        pendiente = true;
        return error('CAJA_PENDIENTE_DE_CIERRE', 409, { cajaId: ID_OTRA, fecha: '2026-11-20' });
      },
    });
    mostrar('/panel/caja');
    const usuario = userEvent.setup();
    await usuario.type(await screen.findByLabelText('Monto inicial (S/)'), '100');
    await usuario.click(screen.getByRole('button', { name: 'Abrir caja' }));
    expect(
      await screen.findAllByText('Tu caja del 20/11/2026 sigue abierta. Ciérrala antes de abrir la de hoy.', {
        exact: false,
      }),
    ).not.toHaveLength(0);
    expect(await screen.findByRole('button', { name: 'Cerrar caja' })).toBeInTheDocument();
  });
});

describe('/panel/caja: caja abierta de hoy (criterio 38 b)', () => {
  it('muestra la fecha, quién la abrió y a qué hora (Lima), el monto inicial y el resumen por método', async () => {
    servidor(CON_MOVIMIENTOS);
    mostrar('/panel/caja');
    const resumen = await screen.findByRole('region', { name: 'Resumen de la caja' });
    expect(within(resumen).getByText('Caja del 22/11/2026')).toBeInTheDocument();
    expect(within(resumen).getByText('Abierta por Lucía Benites Rojas a las 08:30')).toBeInTheDocument();
    expect(within(resumen).getByText('Abierta')).toBeInTheDocument();
    const efectivo = within(resumen).getByRole('heading', { name: 'Efectivo esperado' }).closest('li');
    expect(efectivo).not.toBeNull();
    expect(within(efectivo as HTMLElement).getByText('S/ 126.50')).toBeInTheDocument();
    expect(within(efectivo as HTMLElement).getByText('S/ 100.00')).toBeInTheDocument();
    expect(within(efectivo as HTMLElement).getByText('S/ 42.00')).toBeInTheDocument();
    expect(within(efectivo as HTMLElement).getByText('S/ 15.50')).toBeInTheDocument();
    const yape = within(resumen).getByRole('heading', { name: 'Yape esperado' }).closest('li');
    expect(within(yape as HTMLElement).getAllByText('S/ 88.00')).toHaveLength(2);
    const transferencia = within(resumen).getByRole('heading', { name: 'Transferencia esperada' }).closest('li');
    expect(within(transferencia as HTMLElement).getAllByText('S/ 120.00')).toHaveLength(2);
    expect(within(resumen).getByText(/no suman al efectivo/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Registrar egreso' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cerrar caja' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reabrir caja' })).not.toBeInTheDocument();
  });

  it('lista los movimientos con la hora, el concepto o la descripción, el método, el alumno y el monto', async () => {
    servidor(CON_MOVIMIENTOS);
    mostrar('/panel/caja');
    const lista = await screen.findByRole('list', { name: 'Movimientos' });
    const filas = within(lista).getAllByRole('listitem');
    expect(filas).toHaveLength(4);
    expect(within(filas[0] as HTMLElement).getByText('Mensualidad: Valeria Pinto Soto')).toBeInTheDocument();
    expect(within(filas[0] as HTMLElement).getByText(/08:45/)).toBeInTheDocument();
    expect(within(filas[0] as HTMLElement).getByText('Efectivo')).toBeInTheDocument();
    expect(within(filas[0] as HTMLElement).getByText('S/ 42.00')).toBeInTheDocument();
    expect(within(filas[1] as HTMLElement).getByText('Inscripción: Valeria Pinto Soto')).toBeInTheDocument();
    expect(within(filas[1] as HTMLElement).getByText('Yape')).toBeInTheDocument();
    expect(within(filas[2] as HTMLElement).getByText('Clase particular: Valeria Pinto Soto')).toBeInTheDocument();
    expect(within(filas[2] as HTMLElement).getByText('Transferencia')).toBeInTheDocument();
    const egreso = filas[3] as HTMLElement;
    expect(within(egreso).getByText('Egreso: Compra de tizas')).toBeInTheDocument();
    expect(within(egreso).getByText(/09:15/)).toBeInTheDocument();
    expect(within(egreso).getByText(/Comprobante: Boleta B001-123/)).toBeInTheDocument();
    expect(within(egreso).getByText('S/ 15.50')).toBeInTheDocument();
    expect(within(egreso).getByText('Egreso de', { exact: false })).toBeInTheDocument();
    // Nunca se muestra un DNI.
    expect(lista.textContent).not.toMatch(/dni/i);
  });

  it('un pago a un entrenador se lee con su descripción, sin repetir el concepto, y en rojo como egreso (019, criterio 25)', async () => {
    const pagoAEntrenador = {
      ...EGRESO,
      id: ID_MOV3,
      numero: 2,
      concepto: 'PAGO_ENTRENADOR',
      monto: '1200.00',
      descripcion: 'Pago a entrenador: Mario Castro Vega (11/2026)',
      comprobante: null,
    };
    servidor(caja({ movimientos: [pagoAEntrenador] }));
    mostrar('/panel/caja');
    const lista = await screen.findByRole('list', { name: 'Movimientos' });
    const fila = within(within(lista).getByRole('listitem'));
    expect(fila.getByText('Pago a entrenador: Mario Castro Vega (11/2026)')).toBeInTheDocument();
    expect(lista.textContent).not.toMatch(/Pago a entrenador: Pago a entrenador/);
    expect(fila.getByText('Egreso de', { exact: false })).toBeInTheDocument();
    // spec 021b, criterio 83: el monto del egreso en el color de error, ahora con el token (DT-25).
    expect(fila.getByText('S/ 1,200.00').closest('p')).toHaveClass('text-error');
  });

  it('un pago a un entrenador sin descripción se llama «Pago a entrenador»', async () => {
    const sinDescripcion = { ...EGRESO, id: ID_MOV3, numero: 2, concepto: 'PAGO_ENTRENADOR', descripcion: null };
    servidor(caja({ movimientos: [sinDescripcion] }));
    mostrar('/panel/caja');
    const lista = await screen.findByRole('list', { name: 'Movimientos' });
    expect(within(lista).getByText('Pago a entrenador')).toBeInTheDocument();
  });

  it('sin movimientos, lo dice', async () => {
    servidor(caja());
    mostrar('/panel/caja');
    expect(await screen.findByText('Todavía no hay movimientos en esta caja.')).toBeInTheDocument();
  });

  it('las consultas llevan la academia y la identidad de la sesión (criterio 28 de 003)', async () => {
    servidor(caja());
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={cliente}>
        <MemoryRouter initialEntries={['/panel/caja']}>
          <Rutas />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByRole('button', { name: 'Cerrar caja' });
    expect(
      cliente
        .getQueryCache()
        .findAll({ queryKey: ['caja-actual'] })
        .map((q) => q.queryKey),
    ).toEqual([['caja-actual', 'delfines', ID_YO]]);
  });

  it('si la caja no carga, ofrece reintentar', async () => {
    let intentos = 0;
    servidor(caja(), 'SECRETARIA', {
      'GET /api/cajas/actual': () =>
        ++intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: { caja: caja() } },
    });
    mostrar('/panel/caja');
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar la caja.');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('button', { name: 'Cerrar caja' })).toBeInTheDocument();
  });
});

describe('/panel/caja: caja abierta de otro día (criterio 38 c)', () => {
  it('avisa que sigue abierta, ofrece "Cerrar caja" y no ofrece "Registrar egreso"', async () => {
    servidor(DE_OTRO_DIA);
    mostrar('/panel/caja');
    expect(
      await screen.findByText(/Tu caja del 20\/11\/2026 sigue abierta\. Ciérrala antes de abrir la de hoy\./),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cerrar caja' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar egreso' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Abrir caja' })).not.toBeInTheDocument();
  });
});

describe('/panel/caja: la caja de ayer nunca se llama "de hoy" (criterio 38 c y d, medianoche)', () => {
  const CERRADA_AYER = caja({ ...CERRADA, id: ID_OTRA, fecha: '2026-11-21' });

  it('una caja cerrada de ayer ofrece abrir la de hoy y no dice "de hoy ya está cerrada" ni ofrece abrir otra', async () => {
    servidor(CERRADA_AYER, 'ADMIN');
    mostrar('/panel/caja');
    expect(await screen.findByRole('region', { name: 'Abrir caja' })).toBeInTheDocument();
    expect(screen.getByText(/Tu caja del 21\/11\/2026 ya está cerrada/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Resultado del cierre' })).toBeInTheDocument();
    expect(screen.queryByText(/Tu caja de hoy ya está cerrada/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Abrir otra caja' })).not.toBeInTheDocument();
  });

  it('una caja abierta con una fecha anterior a hoy no admite egresos aunque la API no la marque como de otro día', async () => {
    servidor(caja({ id: ID_OTRA, fecha: '2026-11-21', deOtroDia: false }));
    mostrar('/panel/caja');
    expect(await screen.findByText(/Tu caja del 21\/11\/2026 sigue abierta/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cerrar caja' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar egreso' })).not.toBeInTheDocument();
  });

  it('al volver a la ventana pasada la medianoche, vuelve a pedir la caja y ofrece abrir la de hoy', async () => {
    const { estado, api } = servidor(CERRADA, 'ADMIN');
    mostrar('/panel/caja');
    expect(await screen.findByRole('button', { name: 'Abrir otra caja' })).toBeInTheDocument();
    expect(llamadas(api, 'GET /api/cajas/actual')).toHaveLength(1);

    // Pasa la medianoche de Lima (23/11 00:30) y la API ya no devuelve una caja de hoy.
    vi.setSystemTime(new Date('2026-11-23T05:30:00.000Z'));
    estado.caja = null;
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));

    expect(await screen.findByRole('region', { name: 'Abrir caja' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Abrir otra caja' })).not.toBeInTheDocument();
    await waitFor(() => expect(llamadas(api, 'GET /api/cajas/actual')).toHaveLength(2));
  });

  it('pasada la medianoche, la pantalla se corrige aunque la API siga devolviendo la misma caja', async () => {
    servidor(CERRADA, 'ADMIN');
    mostrar('/panel/caja');
    expect(await screen.findByRole('button', { name: 'Abrir otra caja' })).toBeInTheDocument();
    vi.setSystemTime(new Date('2026-11-23T05:30:00.000Z'));
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    expect(await screen.findByRole('region', { name: 'Abrir caja' })).toBeInTheDocument();
    expect(screen.queryByText(/Tu caja de hoy ya está cerrada/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Abrir otra caja' })).not.toBeInTheDocument();
  });
});

describe('/panel/caja: caja de hoy cerrada (criterio 38 d)', () => {
  it('muestra el resultado del cierre con su diferencia en palabras y su observación', async () => {
    servidor(CERRADA);
    mostrar('/panel/caja');
    const resultado = await screen.findByRole('region', { name: 'Resultado del cierre' });
    expect(within(resultado).getByText('Faltante')).toBeInTheDocument();
    expect(within(resultado).getByText('Faltante de S/ 4.50')).toBeInTheDocument();
    expect(within(resultado).getByText('S/ 84.50')).toBeInTheDocument();
    expect(within(resultado).getByText('S/ 80.00')).toBeInTheDocument();
    expect(within(resultado).getByText('Faltó el vuelto de la compra')).toBeInTheDocument();
    expect(within(resultado).getByText(/Lucía Benites Rojas, 22\/11\/2026 18:05/)).toBeInTheDocument();
    expect(within(resultado).queryByText('Cierre tardío')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cerrar caja' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar egreso' })).not.toBeInTheDocument();
  });

  it('el cierre tardío y el que cuadra se marcan', async () => {
    servidor(
      caja({
        estado: 'CERRADA',
        cierres: [
          cierreFaltante({
            tardio: true,
            diferencia: CERO,
            diferenciaTotal: CERO,
            resultado: 'CUADRA',
            montoDeclarado: '84.50',
          }),
        ],
      }),
    );
    mostrar('/panel/caja');
    const resultado = await screen.findByRole('region', { name: 'Resultado del cierre' });
    expect(within(resultado).getByText('Cierre tardío')).toBeInTheDocument();
    expect(within(resultado).getAllByText('Cuadra')).not.toHaveLength(0);
  });

  it.each(['ADMIN', 'SECRETARIA'] as const)(
    '%s ve "Abrir otra caja" y nunca "Reabrir caja": una caja cerrada no se reabre (D-39)',
    async (rol) => {
      servidor(CERRADA, rol);
      mostrar('/panel/caja');
      await screen.findByRole('region', { name: 'Resultado del cierre' });
      expect(screen.getByRole('button', { name: 'Abrir otra caja' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Reabrir/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Registrar ajuste' })).not.toBeInTheDocument();
      expect(screen.getByText(/no se reabre/)).toBeInTheDocument();
    },
  );

  it('"Abrir otra caja" muestra el formulario y abre una caja nueva con una clave de idempotencia', async () => {
    const { api } = servidor(CERRADA, 'SECRETARIA');
    mostrar('/panel/caja');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Abrir otra caja' }));
    expect(screen.getByRole('heading', { name: 'Abrir otra caja' })).toBeInTheDocument();
    await usuario.type(screen.getByLabelText('Monto inicial (S/)'), '50');
    await usuario.click(screen.getByRole('button', { name: 'Abrir caja' }));
    expect(await screen.findByText('Caja abierta con S/ 50.00.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Cerrar caja' })).toBeInTheDocument();
    const [cuerpo] = llamadas(api, 'POST /api/cajas') as { montoInicial: string; claveIdempotencia: string }[];
    expect(cuerpo?.montoInicial).toBe('50');
    expect(cuerpo?.claveIdempotencia).toMatch(UUID);
  });

  it('un cierre anterior reabierto se ve con quién lo reabrió y el motivo', async () => {
    servidor(
      caja({
        estado: 'CERRADA',
        cierres: [
          cierreFaltante({ reapertura: REAPERTURA }),
          cierreFaltante({
            numero: 2,
            diferencia: CERO,
            diferenciaTotal: CERO,
            resultado: 'CUADRA',
            montoDeclarado: '84.50',
          }),
        ],
      }),
    );
    mostrar('/panel/caja');
    const resultado = await screen.findByRole('region', { name: 'Resultado del cierre' });
    expect(within(resultado).getByText(/Cierre 1: Efectivo: faltante de S\/ 4\.50/)).toHaveTextContent(
      'Reabierto por Rosa Quispe Mamani el 22/11/2026 18:30: Faltaba registrar un cobro',
    );
  });
});

describe('/panel/caja: registrar un egreso (criterios 17 a 22)', () => {
  async function abrirEgreso() {
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Registrar egreso' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Registrar egreso' });
    return { usuario, dialogo };
  }

  it('muestra el efectivo disponible y valida con el esquema compartido sin enviar nada', async () => {
    const { api } = servidor(caja());
    mostrar('/panel/caja');
    const { usuario, dialogo } = await abrirEgreso();
    expect(within(dialogo).getByText('S/ 100.00')).toBeInTheDocument();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar egreso' }));
    expect(within(dialogo).getByLabelText('Descripción')).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialogo).getByLabelText('Monto (S/)')).toHaveAttribute('aria-invalid', 'true');

    await usuario.type(within(dialogo).getByLabelText('Descripción'), 'Compra de tizas');
    await usuario.type(within(dialogo).getByLabelText('Monto (S/)'), '0');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar egreso' }));
    expect(within(dialogo).getByLabelText('Monto (S/)')).toHaveAttribute('aria-invalid', 'true');
    expect(llamadas(api, `POST /api/cajas/${ID_CAJA}/egresos`)).toHaveLength(0);
  });

  it('registra el egreso con el monto como texto, cierra el diálogo, avisa y actualiza la lista', async () => {
    const { api } = servidor(caja());
    mostrar('/panel/caja');
    const { usuario, dialogo } = await abrirEgreso();
    await usuario.type(within(dialogo).getByLabelText('Descripción'), '  Compra de tizas ');
    await usuario.type(within(dialogo).getByLabelText('Monto (S/)'), '15.50');
    await usuario.type(within(dialogo).getByLabelText('Comprobante (opcional)'), 'Boleta B001-123');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar egreso' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('Egreso registrado: S/ 15.50.')).toBeInTheDocument();
    const [cuerpo] = llamadas(api, `POST /api/cajas/${ID_CAJA}/egresos`) as Record<string, unknown>[];
    expect(cuerpo).toMatchObject({ descripcion: 'Compra de tizas', monto: '15.50', comprobante: 'Boleta B001-123' });
    expect(cuerpo?.['claveIdempotencia']).toMatch(UUID);
    // Nunca viaja el método, el concepto ni el tipo: los fija la API (DR-3).
    expect(Object.keys(cuerpo ?? {}).sort()).toEqual(['claveIdempotencia', 'comprobante', 'descripcion', 'monto']);
    expect(await screen.findByText('Egreso: Compra de tizas')).toBeInTheDocument();
    expect(screen.getByText('S/ 84.50')).toBeInTheDocument();
  });

  it('el comprobante vacío se envía como nulo', async () => {
    const { api } = servidor(caja());
    mostrar('/panel/caja');
    const { usuario, dialogo } = await abrirEgreso();
    await usuario.type(within(dialogo).getByLabelText('Descripción'), 'Compra de tizas');
    await usuario.type(within(dialogo).getByLabelText('Monto (S/)'), '15.5');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar egreso' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(llamadas(api, `POST /api/cajas/${ID_CAJA}/egresos`)[0]).toMatchObject({ comprobante: null, monto: '15.5' });
  });

  it('un egreso mayor que el efectivo (409) muestra el disponible, deja el diálogo abierto y reutiliza la clave al reintentar', async () => {
    let intentos = 0;
    const { api } = servidor(caja(), 'SECRETARIA', {
      [`POST /api/cajas/${ID_CAJA}/egresos`]: () =>
        ++intentos === 1
          ? error('EFECTIVO_INSUFICIENTE', 409, { disponible: '100.00' })
          : { estado: 201, cuerpo: { movimiento: EGRESO, caja: CON_EGRESO } },
    });
    mostrar('/panel/caja');
    const { usuario, dialogo } = await abrirEgreso();
    await usuario.type(within(dialogo).getByLabelText('Descripción'), 'Compra grande');
    await usuario.type(within(dialogo).getByLabelText('Monto (S/)'), '100.10');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar egreso' }));

    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(
      'No hay tanto efectivo en la caja: solo hay S/ 100.00.',
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    const monto = within(dialogo).getByLabelText('Monto (S/)');
    await usuario.clear(monto);
    await usuario.type(monto, '50');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar egreso' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const [primero, segundo] = llamadas(api, `POST /api/cajas/${ID_CAJA}/egresos`) as { claveIdempotencia: string }[];
    expect(primero?.claveIdempotencia).toMatch(UUID);
    expect(segundo?.claveIdempotencia).toBe(primero?.claveIdempotencia);
  });

  it('un diálogo nuevo usa una clave nueva', async () => {
    const { api } = servidor(caja(), 'SECRETARIA', {
      [`POST /api/cajas/${ID_CAJA}/egresos`]: () => error('EFECTIVO_INSUFICIENTE', 409, { disponible: '100.00' }),
    });
    mostrar('/panel/caja');
    const claves: string[] = [];
    for (let vez = 0; vez < 2; vez += 1) {
      const { usuario, dialogo } = await abrirEgreso();
      await usuario.type(within(dialogo).getByLabelText('Descripción'), 'Compra de tizas');
      await usuario.type(within(dialogo).getByLabelText('Monto (S/)'), '150');
      await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar egreso' }));
      await within(dialogo).findByRole('alert');
      await usuario.click(within(dialogo).getByRole('button', { name: 'Volver' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    }
    for (const cuerpo of llamadas(api, `POST /api/cajas/${ID_CAJA}/egresos`) as { claveIdempotencia: string }[]) {
      claves.push(cuerpo.claveIdempotencia);
    }
    expect(claves).toHaveLength(2);
    expect(claves[0]).not.toBe(claves[1]);
  });

  it('mientras guarda, los campos y los botones quedan desactivados y un segundo clic no envía otro egreso', async () => {
    const espera = diferido();
    const { api } = servidor(caja(), 'SECRETARIA', {
      [`POST /api/cajas/${ID_CAJA}/egresos`]: async () => {
        await espera.promesa;
        return { estado: 201, cuerpo: { movimiento: EGRESO, caja: CON_EGRESO } };
      },
    });
    mostrar('/panel/caja');
    const { usuario, dialogo } = await abrirEgreso();
    await usuario.type(within(dialogo).getByLabelText('Descripción'), 'Compra de tizas');
    await usuario.type(within(dialogo).getByLabelText('Monto (S/)'), '15.50');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar egreso' }));
    const boton = await within(dialogo).findByRole('button', { name: 'Registrando…' });
    expect(boton).toBeDisabled();
    expect(within(dialogo).getByLabelText('Descripción')).toBeDisabled();
    expect(within(dialogo).getByLabelText('Monto (S/)')).toBeDisabled();
    expect(within(dialogo).getByRole('button', { name: 'Volver' })).toBeDisabled();
    await usuario.click(boton);
    espera.resolver();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(llamadas(api, `POST /api/cajas/${ID_CAJA}/egresos`)).toHaveLength(1);
  });

  it('si otra persona cerró la caja mientras tanto (409 CAJA_CERRADA), cierra el diálogo, avisa y muestra el cierre', async () => {
    let cerrada = false;
    servidor(caja(), 'SECRETARIA', {
      'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: cerrada ? CERRADA : caja() } }),
      [`POST /api/cajas/${ID_CAJA}/egresos`]: () => {
        cerrada = true;
        return error('CAJA_CERRADA', 409);
      },
    });
    mostrar('/panel/caja');
    const { usuario, dialogo } = await abrirEgreso();
    await usuario.type(within(dialogo).getByLabelText('Descripción'), 'Compra de tizas');
    await usuario.type(within(dialogo).getByLabelText('Monto (S/)'), '5');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar egreso' }));
    expect(
      await screen.findByText(
        'La caja está cerrada. Abre una caja nueva para seguir; si hay que corregir algo, el administrador registra un ajuste.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Resultado del cierre' })).toBeInTheDocument();
  });

  it('un 400 del servidor se muestra junto al campo', async () => {
    servidor(caja(), 'SECRETARIA', {
      [`POST /api/cajas/${ID_CAJA}/egresos`]: () =>
        error('SOLICITUD_INVALIDA', 400, { errores: [{ campo: 'comprobante', mensaje: 'Comprobante no válido.' }] }),
    });
    mostrar('/panel/caja');
    const { usuario, dialogo } = await abrirEgreso();
    await usuario.type(within(dialogo).getByLabelText('Descripción'), 'Compra de tizas');
    await usuario.type(within(dialogo).getByLabelText('Monto (S/)'), '5');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar egreso' }));
    expect(await within(dialogo).findByText('Comprobante no válido.')).toBeInTheDocument();
    expect(within(dialogo).getByLabelText('Comprobante (opcional)')).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('/panel/caja: cerrar la caja (criterios 29 a 34 y 38)', () => {
  async function abrirCierre() {
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Cerrar caja' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Cerrar caja' });
    return { usuario, dialogo };
  }

  type Usuario = ReturnType<typeof userEvent.setup>;
  const campo = (dialogo: HTMLElement, nombre: string) => within(dialogo).getByLabelText(nombre);

  /** Cuenta por monedas y billetes: reemplaza todo lo que hubiera en el conteo. */
  async function contar(usuario: Usuario, dialogo: HTMLElement, cantidades: Record<string, string>) {
    for (const entrada of within(dialogo).getAllByLabelText(/^Cantidad de /)) await usuario.clear(entrada);
    for (const [denominacion, cantidad] of Object.entries(cantidades)) {
      await usuario.type(campo(dialogo, `Cantidad de ${denominacion}`), cantidad);
    }
  }

  /** Lo demás que pide el cierre: Yape, transferencia y quién recibe. */
  async function declarar(usuario: Usuario, dialogo: HTMLElement, yape = '0', transferencia = '0') {
    await usuario.type(campo(dialogo, 'Yape declarado (S/)'), yape);
    await usuario.type(campo(dialogo, 'Transferencia declarada (S/)'), transferencia);
    await usuario.type(campo(dialogo, 'Nombre de quien recibe el efectivo'), 'Marta Salas');
  }

  const OCHENTA = { 'billetes de S/ 20': '4' };
  const OCHENTA_Y_CUATRO_CINCUENTA = { 'billetes de S/ 20': '4', 'monedas de S/ 2': '2', 'monedas de S/ 0.50': '1' };
  const NOVENTA_Y_CUATRO_CINCUENTA = {
    'billetes de S/ 20': '4',
    'monedas de S/ 5': '2',
    'monedas de S/ 2': '2',
    'monedas de S/ 0.50': '1',
  };

  it('muestra el esperado por método antes de contar (conteo no ciego)', async () => {
    servidor(CON_MOVIMIENTOS);
    mostrar('/panel/caja');
    const { dialogo } = await abrirCierre();
    expect(within(dialogo).getByText('S/ 126.50')).toBeInTheDocument();
    expect(
      within(dialogo).getByText(/Yape esperado: S\/ 88\.00\. Transferencia esperada: S\/ 120\.00\./),
    ).toBeInTheDocument();
    expect(within(dialogo).getByText(/No suman al efectivo/)).toBeInTheDocument();
    // Todavía no hay conteo: tampoco hay diferencia.
    expect(within(dialogo).queryByText(/^Diferencia/)).not.toBeInTheDocument();
  });

  it('muestra la diferencia mientras se escribe, en céntimos y con palabras', async () => {
    servidor(CON_EGRESO);
    mostrar('/panel/caja');
    const { usuario, dialogo } = await abrirCierre();
    await contar(usuario, dialogo, OCHENTA);
    expect(within(dialogo).getByText('Diferencia en efectivo: Faltante de S/ 4.50')).toBeInTheDocument();
    await contar(usuario, dialogo, OCHENTA_Y_CUATRO_CINCUENTA);
    expect(within(dialogo).getByText('Diferencia en efectivo: Cuadra')).toBeInTheDocument();
    await usuario.type(campo(dialogo, 'Cantidad de monedas de S/ 0.10'), '1');
    expect(within(dialogo).getByText('Diferencia en efectivo: Sobrante de S/ 0.10')).toBeInTheDocument();
    // Yape y transferencia se pueden declarar con céntimos.
    const yape = campo(dialogo, 'Yape declarado (S/)');
    await usuario.type(yape, '0.01');
    expect(within(dialogo).getByText('Diferencia de Yape: Sobrante de S/ 0.01')).toBeInTheDocument();
    // Lo que no es un monto ni una cantidad no inventa una diferencia.
    await usuario.clear(yape);
    await usuario.type(yape, '8,5');
    expect(within(dialogo).queryByText(/^Diferencia de Yape/)).not.toBeInTheDocument();
    await usuario.type(campo(dialogo, 'Cantidad de monedas de S/ 1'), '1.5');
    expect(within(dialogo).queryByText(/^Diferencia en efectivo/)).not.toBeInTheDocument();
    expect(campo(dialogo, 'Cantidad de monedas de S/ 1')).toHaveAttribute('aria-invalid', 'true');
  });

  it('con diferencia exige la observación y no envía nada sin ella; con cuadre, la observación es opcional', async () => {
    const { api } = servidor(CON_EGRESO);
    mostrar('/panel/caja');
    const { usuario, dialogo } = await abrirCierre();
    await contar(usuario, dialogo, OCHENTA);
    await declarar(usuario, dialogo);
    expect(campo(dialogo, 'Observación (obligatoria)')).toBeInTheDocument();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cerrar caja' }));
    expect(within(dialogo).getByText('Explica la diferencia (sobrante o faltante)')).toBeInTheDocument();
    expect(campo(dialogo, 'Observación (obligatoria)')).toHaveAttribute('aria-invalid', 'true');
    // Solo espacios tampoco explica nada.
    await usuario.type(campo(dialogo, 'Observación (obligatoria)'), '   ');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cerrar caja' }));
    expect(within(dialogo).getByText('Explica la diferencia (sobrante o faltante)')).toBeInTheDocument();
    expect(llamadas(api, `POST /api/cajas/${ID_CAJA}/cierre`)).toHaveLength(0);

    await contar(usuario, dialogo, OCHENTA_Y_CUATRO_CINCUENTA);
    expect(campo(dialogo, 'Observación (opcional)')).toBeInTheDocument();
  });

  it('cierra con faltante: envía las cantidades, el último movimiento visto y la observación, y muestra el resultado', async () => {
    const { api } = servidor(CON_EGRESO);
    mostrar('/panel/caja');
    const { usuario, dialogo } = await abrirCierre();
    await contar(usuario, dialogo, OCHENTA);
    await declarar(usuario, dialogo);
    await usuario.type(campo(dialogo, 'Observación (obligatoria)'), '  Faltó el vuelto de la compra ');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cerrar caja' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const [cuerpo] = llamadas(api, `POST /api/cajas/${ID_CAJA}/cierre`) as Record<string, unknown>[];
    expect(cuerpo).toMatchObject({
      desglose: desglose({ billete20: 4 }),
      declaradoYape: '0',
      declaradoTransferencia: '0',
      recibidoPor: 'Marta Salas',
      ultimoMovimientoVisto: 1,
      observacion: 'Faltó el vuelto de la compra',
    });
    expect(cuerpo?.['claveIdempotencia']).toMatch(UUID);
    expect(await screen.findByText('Caja cerrada. Este es el resultado del cierre.')).toBeInTheDocument();
    const resultado = await screen.findByRole('region', { name: 'Resultado del cierre' });
    expect(within(resultado).getByText('Faltante de S/ 4.50')).toBeInTheDocument();
    expect(within(resultado).getByText('Faltó el vuelto de la compra')).toBeInTheDocument();
  });

  it('cuadrado y sin observación: no envía el campo observación ni el total del efectivo', async () => {
    const { api } = servidor(CON_EGRESO);
    mostrar('/panel/caja');
    const { usuario, dialogo } = await abrirCierre();
    await contar(usuario, dialogo, OCHENTA_Y_CUATRO_CINCUENTA);
    await declarar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cerrar caja' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const [cuerpo] = llamadas(api, `POST /api/cajas/${ID_CAJA}/cierre`) as Record<string, unknown>[];
    expect(Object.keys(cuerpo ?? {}).sort()).toEqual([
      'claveIdempotencia',
      'declaradoTransferencia',
      'declaradoYape',
      'desglose',
      'recibidoPor',
      'ultimoMovimientoVisto',
    ]);
  });

  it('el cero es un conteo válido: con los campos del conteo vacíos, falta todo el efectivo', async () => {
    const { api } = servidor(caja());
    mostrar('/panel/caja');
    const { usuario, dialogo } = await abrirCierre();
    await declarar(usuario, dialogo);
    expect(within(dialogo).getByText('Diferencia en efectivo: Faltante de S/ 100.00')).toBeInTheDocument();
    await usuario.type(campo(dialogo, 'Observación (obligatoria)'), 'Se llevaron todo el efectivo');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cerrar caja' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(llamadas(api, `POST /api/cajas/${ID_CAJA}/cierre`)[0]).toMatchObject({
      desglose: desglose(),
      ultimoMovimientoVisto: 0,
    });
  });

  it('si entró un movimiento (409 CAJA_CAMBIO), avisa, muestra el esperado nuevo y reintenta con la misma clave y el último movimiento nuevo', async () => {
    let intentos = 0;
    const { estado, api } = servidor(CON_EGRESO, 'SECRETARIA', {
      [`POST /api/cajas/${ID_CAJA}/cierre`]: () => {
        intentos += 1;
        if (intentos === 1) {
          // Entró un cobro en efectivo de S/ 10.00 después de que se cargó la pantalla.
          estado.caja = caja({
            resumen: resumen({
              ingresos: { efectivo: '10.00', yape: CERO, transferencia: CERO },
              egresos: { efectivo: '15.50' },
              esperado: { efectivo: '94.50', yape: CERO, transferencia: CERO },
              ultimoMovimiento: 2,
            }),
            movimientos: [EGRESO],
          });
          return error('CAJA_CAMBIO', 409, { ultimoMovimiento: 2 });
        }
        estado.caja = CERRADA;
        return { estado: 200, cuerpo: { caja: CERRADA } };
      },
    });
    mostrar('/panel/caja');
    const { usuario, dialogo } = await abrirCierre();
    expect(within(dialogo).getByText('S/ 84.50')).toBeInTheDocument();
    await contar(usuario, dialogo, OCHENTA_Y_CUATRO_CINCUENTA);
    await declarar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cerrar caja' }));

    expect(await within(dialogo).findByText('Entró un movimiento nuevo: revisa el conteo.')).toBeInTheDocument();
    expect(await within(dialogo).findByText('S/ 94.50')).toBeInTheDocument();
    // El conteo sigue escrito y la diferencia se recalcula contra el esperado nuevo.
    expect(campo(dialogo, 'Cantidad de billetes de S/ 20')).toHaveValue('4');
    expect(campo(dialogo, 'Nombre de quien recibe el efectivo')).toHaveValue('Marta Salas');
    expect(await within(dialogo).findByText('Diferencia en efectivo: Faltante de S/ 10.00')).toBeInTheDocument();

    await contar(usuario, dialogo, NOVENTA_Y_CUATRO_CINCUENTA);
    await waitFor(() => expect(within(dialogo).getByRole('button', { name: 'Cerrar caja' })).toBeEnabled());
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cerrar caja' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const [primero, segundo] = llamadas(api, `POST /api/cajas/${ID_CAJA}/cierre`) as {
      claveIdempotencia: string;
      ultimoMovimientoVisto: number;
    }[];
    expect(primero?.ultimoMovimientoVisto).toBe(1);
    expect(segundo?.ultimoMovimientoVisto).toBe(2);
    expect(segundo?.claveIdempotencia).toBe(primero?.claveIdempotencia);
  });

  it('si tras un CAJA_CAMBIO no se pudo actualizar la caja, lo avisa y no reintenta con la vista vieja', async () => {
    let recargas = 0;
    const { api } = servidor(CON_EGRESO, 'SECRETARIA', {
      // Entró un cobro, pero la caja que devuelve la API sigue con el mismo último movimiento (la recarga no trajo nada nuevo).
      [`POST /api/cajas/${ID_CAJA}/cierre`]: () => error('CAJA_CAMBIO', 409, { ultimoMovimiento: 2 }),
      'GET /api/cajas/actual': () => {
        recargas += 1;
        return { estado: 200, cuerpo: { caja: CON_EGRESO } };
      },
    });
    mostrar('/panel/caja');
    const { usuario, dialogo } = await abrirCierre();
    await contar(usuario, dialogo, OCHENTA_Y_CUATRO_CINCUENTA);
    await declarar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cerrar caja' }));

    expect(await within(dialogo).findByText('No se pudo actualizar la caja. Vuelve a intentarlo.')).toBeInTheDocument();
    expect(llamadas(api, `POST /api/cajas/${ID_CAJA}/cierre`)).toHaveLength(1);

    // Reintentar solo vuelve a pedir la caja: no envía otro cierre con el movimiento viejo.
    const antes = recargas;
    await usuario.click(within(dialogo).getByRole('button', { name: 'Actualizar caja' }));
    await waitFor(() => expect(recargas).toBeGreaterThan(antes));
    expect(await within(dialogo).findByText('No se pudo actualizar la caja. Vuelve a intentarlo.')).toBeInTheDocument();
    expect(llamadas(api, `POST /api/cajas/${ID_CAJA}/cierre`)).toHaveLength(1);
  });

  it('si la recarga falla tras un CAJA_CAMBIO, también avisa y no envía otro cierre', async () => {
    let caida = false;
    const { api } = servidor(CON_EGRESO, 'SECRETARIA', {
      [`POST /api/cajas/${ID_CAJA}/cierre`]: () => {
        caida = true;
        return error('CAJA_CAMBIO', 409, { ultimoMovimiento: 2 });
      },
      'GET /api/cajas/actual': () =>
        caida ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: { caja: CON_EGRESO } },
    });
    mostrar('/panel/caja');
    const { usuario, dialogo } = await abrirCierre();
    await contar(usuario, dialogo, OCHENTA_Y_CUATRO_CINCUENTA);
    await declarar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cerrar caja' }));
    expect(await within(dialogo).findByText('No se pudo actualizar la caja. Vuelve a intentarlo.')).toBeInTheDocument();
    expect(llamadas(api, `POST /api/cajas/${ID_CAJA}/cierre`)).toHaveLength(1);
  });

  it('una caja de otro día se cierra igual', async () => {
    const { api, estado } = servidor(DE_OTRO_DIA, 'SECRETARIA', {
      [`POST /api/cajas/${ID_OTRA}/cierre`]: () => {
        estado.caja = caja({
          id: ID_OTRA,
          fecha: '2026-11-20',
          estado: 'CERRADA',
          cierres: [cierreFaltante({ tardio: true })],
        });
        return { estado: 200, cuerpo: { caja: estado.caja } };
      },
    });
    mostrar('/panel/caja');
    const { usuario, dialogo } = await abrirCierre();
    await contar(usuario, dialogo, { 'billetes de S/ 100': '1' });
    await declarar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cerrar caja' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(llamadas(api, `POST /api/cajas/${ID_OTRA}/cierre`)).toHaveLength(1);
    expect(await screen.findByText('Cierre tardío')).toBeInTheDocument();
  });

  it('mientras guarda, los campos y los botones quedan desactivados y un segundo clic no envía otro cierre', async () => {
    const espera = diferido();
    const { api } = servidor(CON_EGRESO, 'SECRETARIA', {
      [`POST /api/cajas/${ID_CAJA}/cierre`]: async () => {
        await espera.promesa;
        return { estado: 200, cuerpo: { caja: CERRADA } };
      },
    });
    mostrar('/panel/caja');
    const { usuario, dialogo } = await abrirCierre();
    await contar(usuario, dialogo, OCHENTA_Y_CUATRO_CINCUENTA);
    await declarar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cerrar caja' }));
    const boton = await within(dialogo).findByRole('button', { name: 'Cerrando…' });
    expect(boton).toBeDisabled();
    expect(campo(dialogo, 'Cantidad de billetes de S/ 20')).toBeDisabled();
    expect(campo(dialogo, 'Yape declarado (S/)')).toBeDisabled();
    expect(campo(dialogo, 'Nombre de quien recibe el efectivo')).toBeDisabled();
    expect(within(dialogo).getByRole('button', { name: 'Volver' })).toBeDisabled();
    await usuario.click(boton);
    espera.resolver();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(llamadas(api, `POST /api/cajas/${ID_CAJA}/cierre`)).toHaveLength(1);
  });
});

const ID_CERRADA_AYER = 'c0000000-0000-4000-8000-000000000003';
const ID_CERRADA_ANTES = 'c0000000-0000-4000-8000-000000000004';

function cajaDelHistorial(id: string, fecha: string, estado: 'ABIERTA' | 'CERRADA') {
  return {
    id,
    fecha,
    estado,
    deOtroDia: fecha !== '2026-11-22',
    montoInicial: '100.00',
    abiertaPor: LUCIA,
    totalIngresos: { efectivo: CERO, yape: CERO, transferencia: CERO },
    totalEgresos: { efectivo: CERO },
    ultimoCierre: null,
  };
}

const HISTORIAL = {
  desde: '2026-10-23',
  hasta: '2026-11-22',
  cajas: [
    cajaDelHistorial(ID_CAJA, '2026-11-22', 'ABIERTA'),
    cajaDelHistorial(ID_CERRADA_AYER, '2026-11-21', 'CERRADA'),
    cajaDelHistorial(ID_CERRADA_ANTES, '2026-11-18', 'CERRADA'),
  ],
};

const AJUSTE = {
  id: 'e4444444-4444-4444-8444-444444444444',
  numero: 1,
  tipo: 'INGRESO',
  concepto: 'AJUSTE',
  metodo: 'EFECTIVO',
  monto: '20.00',
  descripcion: 'Faltó contar un sobre',
  comprobante: null,
  alumno: null,
  registradoPor: LUCIA,
  registradoEn: '2026-11-22T14:00:00.000Z',
  cajaCorregida: { id: ID_CERRADA_AYER, fecha: '2026-11-21', abiertaPor: LUCIA },
};

describe('/panel/caja: registrar un ajuste, solo el administrador (030, criterio 31)', () => {
  const rutaAjuste = `POST /api/cajas/${ID_CAJA}/ajustes`;

  async function abrirAjuste(historial: Record<string, unknown> = HISTORIAL, ajuste?: Manejador) {
    const { api, estado } = servidor(caja(), 'ADMIN', {
      'GET /api/cajas': () => ({ estado: 200, cuerpo: historial }),
      [rutaAjuste]:
        ajuste ??
        (() => {
          estado.caja = caja({
            movimientos: [AJUSTE],
            resumen: resumen({ esperado: { efectivo: '120.00', yape: CERO, transferencia: CERO } }),
          });
          return { estado: 201, cuerpo: { movimiento: AJUSTE, caja: estado.caja } };
        }),
    });
    mostrar('/panel/caja');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Registrar ajuste' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Registrar ajuste' });
    return { api, estado, usuario, dialogo };
  }

  it('la secretaria no ve "Registrar ajuste"; el administrador sí, y solo en una caja abierta de hoy', async () => {
    servidor(caja(), 'SECRETARIA');
    mostrar('/panel/caja');
    expect(await screen.findByRole('button', { name: 'Registrar egreso' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar ajuste' })).not.toBeInTheDocument();
  });

  it('el administrador no ve "Registrar ajuste" con la caja de otro día', async () => {
    servidor(DE_OTRO_DIA, 'ADMIN');
    mostrar('/panel/caja');
    expect(await screen.findByRole('button', { name: 'Cerrar caja' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar ajuste' })).not.toBeInTheDocument();
  });

  it('ofrece solo las cajas cerradas de la lista, con su fecha y su persona, y valida sin enviar nada', async () => {
    const { api, usuario, dialogo } = await abrirAjuste();
    const opciones = await within(dialogo).findAllByRole('option');
    expect(opciones.map((opcion) => opcion.textContent)).toEqual([
      'Elige una caja cerrada',
      '21/11/2026 · Lucía Benites Rojas',
      '18/11/2026 · Lucía Benites Rojas',
    ]);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar ajuste' }));
    expect(within(dialogo).getByLabelText('Monto (S/)')).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialogo).getByLabelText('Motivo')).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialogo).getByLabelText('Caja que corriges')).toHaveAttribute('aria-invalid', 'true');
    expect(llamadas(api, rutaAjuste)).toHaveLength(0);
  });

  it('el ajuste explica junto al campo que el monto va de diez en diez céntimos y no envía uno con céntimos sueltos (040, criterio 26)', async () => {
    const { api, usuario, dialogo } = await abrirAjuste();
    expect(within(dialogo).getByText('En efectivo no hay monedas de menos de S/ 0.10.')).toBeInTheDocument();
    await usuario.type(within(dialogo).getByLabelText('Monto (S/)'), '12.35');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar ajuste' }));
    expect(
      await within(dialogo).findByText('En efectivo no hay monedas de menos de S/ 0.10. Escribe, por ejemplo, 12.30.'),
    ).toBeInTheDocument();
    expect(llamadas(api, rutaAjuste)).toHaveLength(0);
  });

  it('registra el ajuste con el tipo, el monto como texto, el motivo recortado, la caja y una clave; avisa y lo lista como «Ajuste»', async () => {
    const { api, usuario, dialogo } = await abrirAjuste();
    await within(dialogo).findAllByRole('option');
    await usuario.type(within(dialogo).getByLabelText('Monto (S/)'), '20');
    await usuario.type(within(dialogo).getByLabelText('Motivo'), '  Faltó contar un sobre ');
    await usuario.selectOptions(within(dialogo).getByLabelText('Caja que corriges'), ID_CERRADA_AYER);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar ajuste' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const [cuerpo] = llamadas(api, rutaAjuste) as Record<string, unknown>[];
    expect(cuerpo).toMatchObject({
      tipo: 'INGRESO',
      monto: '20',
      motivo: 'Faltó contar un sobre',
      cajaCorregidaId: ID_CERRADA_AYER,
    });
    expect(cuerpo?.['claveIdempotencia']).toMatch(UUID);
    // Nunca viaja el método ni el concepto: los fija la API.
    expect(Object.keys(cuerpo ?? {}).sort()).toEqual([
      'cajaCorregidaId',
      'claveIdempotencia',
      'monto',
      'motivo',
      'tipo',
    ]);
    expect(await screen.findByText('Ajuste registrado: entran S/ 20.00.')).toBeInTheDocument();
    expect(await screen.findByText('Ajuste: Faltó contar un sobre')).toBeInTheDocument();
    expect(screen.getByText('Corrige la caja del 21/11/2026 de Lucía Benites Rojas')).toBeInTheDocument();
  });

  it('«Sale dinero» envía el tipo EGRESO', async () => {
    const { api, usuario, dialogo } = await abrirAjuste();
    await within(dialogo).findAllByRole('option');
    await usuario.click(within(dialogo).getByRole('radio', { name: /Sale dinero/ }));
    await usuario.type(within(dialogo).getByLabelText('Monto (S/)'), '5.50');
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Se registró de más');
    await usuario.selectOptions(within(dialogo).getByLabelText('Caja que corriges'), ID_CERRADA_ANTES);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar ajuste' }));
    await waitFor(() => expect(llamadas(api, rutaAjuste)).toHaveLength(1));
    expect(llamadas(api, rutaAjuste)[0]).toMatchObject({ tipo: 'EGRESO', monto: '5.50' });
  });

  it('sin cajas cerradas en los últimos 31 días, lo dice y no deja enviar', async () => {
    const { dialogo } = await abrirAjuste({
      ...HISTORIAL,
      cajas: [cajaDelHistorial(ID_CAJA, '2026-11-22', 'ABIERTA')],
    });
    expect(await within(dialogo).findByText(/No hay cajas cerradas en los últimos 31 días/)).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Registrar ajuste' })).toBeDisabled();
  });

  async function llenarYEnviar(usuario: ReturnType<typeof userEvent.setup>, dialogo: HTMLElement, monto = '20') {
    await within(dialogo).findAllByRole('option');
    await usuario.type(within(dialogo).getByLabelText('Monto (S/)'), monto);
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Faltó contar un sobre');
    await usuario.selectOptions(within(dialogo).getByLabelText('Caja que corriges'), ID_CERRADA_AYER);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar ajuste' }));
  }

  it('CAJA_CORREGIDA_NO_VALIDA (409) se explica en el diálogo, que sigue abierto', async () => {
    const { usuario, dialogo } = await abrirAjuste(HISTORIAL, () => error('CAJA_CORREGIDA_NO_VALIDA', 409));
    await llenarYEnviar(usuario, dialogo);
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(
      'La caja que quieres corregir no es válida: elige una caja cerrada, distinta de la tuya.',
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('un egreso mayor que el efectivo (409 EFECTIVO_INSUFICIENTE) muestra el disponible y reutiliza la clave al reintentar', async () => {
    let intentos = 0;
    const { api, usuario, dialogo } = await abrirAjuste(HISTORIAL, () =>
      ++intentos === 1
        ? error('EFECTIVO_INSUFICIENTE', 409, { disponible: '100.00' })
        : { estado: 201, cuerpo: { movimiento: AJUSTE, caja: caja() } },
    );
    await llenarYEnviar(usuario, dialogo, '500');
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(
      'No hay tanto efectivo en la caja: solo hay S/ 100.00.',
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const monto = within(dialogo).getByLabelText('Monto (S/)');
    await usuario.clear(monto);
    await usuario.type(monto, '50');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar ajuste' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const [primero, segundo] = llamadas(api, rutaAjuste) as { claveIdempotencia: string }[];
    expect(primero?.claveIdempotencia).toMatch(UUID);
    expect(segundo?.claveIdempotencia).toBe(primero?.claveIdempotencia);
  });
});

describe('montos de la caja sin coma flotante (criterio 39)', () => {
  it('la diferencia se calcula en céntimos sobre el texto', () => {
    expect(diferenciaDeclarada('126.50', '126.50')).toBe('0.00');
    expect(diferenciaDeclarada('126.49', '126.50')).toBe('-0.01');
    expect(diferenciaDeclarada('126.50', '126.49')).toBe('0.01');
    expect(diferenciaDeclarada('0', '0.00')).toBe('0.00');
    expect(diferenciaDeclarada(' 0.3 ', '0.10')).toBe('0.20');
    expect(diferenciaDeclarada('80', '84.50')).toBe('-4.50');
    expect(diferenciaDeclarada('9999999.99', '0.00')).toBe('9999999.99');
  });

  it('un texto que no es un monto no tiene diferencia', () => {
    for (const texto of ['', ' ', '-1', '1e2', '84,5', '84.505', '10000000', 'abc']) {
      expect(diferenciaDeclarada(texto, '84.50')).toBeNull();
    }
  });

  it('el resultado y la descripción salen del texto, sin signos sueltos ni "-0.00"', () => {
    expect(resultadoDeDiferencia('0.00')).toBe('CUADRA');
    expect(resultadoDeDiferencia('0.01')).toBe('SOBRANTE');
    expect(resultadoDeDiferencia('-0.01')).toBe('FALTANTE');
    expect(describirDiferencia('0.00')).toBe('Cuadra');
    expect(describirDiferencia('1200.00')).toBe('Sobrante de S/ 1,200.00');
    expect(describirDiferencia('-4.50')).toBe('Faltante de S/ 4.50');
  });

  it('el resultado de los tres métodos es MIXTO si sobra en uno y falta en otro, aunque sumen cero', () => {
    expect(resultadoDeDiferencias(['0.00', '0.00', '0.00'])).toBe('CUADRA');
    expect(resultadoDeDiferencias(['-4.50', '0.00', '-10.00'])).toBe('FALTANTE');
    expect(resultadoDeDiferencias(['0.00', '0.01', '0.00'])).toBe('SOBRANTE');
    expect(resultadoDeDiferencias(['-80.00', '80.00', '0.00'])).toBe('MIXTO');
    const mixto = {
      resultado: 'MIXTO',
      diferencia: '-80.00',
      diferenciaYape: '80.00',
      diferenciaTransferencia: '0.00',
    } as const;
    expect(describirCierre(mixto)).toBe('Efectivo: faltante de S/ 80.00 · Yape: sobrante de S/ 80.00');
  });
});
