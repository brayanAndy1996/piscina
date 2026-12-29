import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, type Manejador, mostrar, rutaActual, sesionDe, simularApi } from '../../pruebas-api';

// Spec 030b, criterio 37 (de componentes): «Cajas del día» (`/panel/cajas/dia`), con su opción del menú, la fecha, una fila por caja, la fila de totales
// y el filtro por persona del historial, que trabaja sobre la lista ya cargada. La API se simula; el cálculo y el alcance (criterios 34 a 36) los prueba el
// backend. Los montos se comparan siempre como texto.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_LUCIA = 'd1111111-1111-4111-8111-111111111111';
const ID_ROSA = ID_YO;
const ID_CAJA_ABIERTA = 'c0000000-0000-4000-8000-000000000001';
const ID_CAJA_CUADRA = 'c0000000-0000-4000-8000-000000000002';
const ID_CAJA_FALTANTE = 'c0000000-0000-4000-8000-000000000003';
const CERO = '0.00';

const LUCIA = { id: ID_LUCIA, nombres: 'Lucía', apellidos: 'Benites Rojas' };
const ROSA = { id: ID_ROSA, nombres: 'Rosa', apellidos: 'Quispe Mamani' };

const MI_ACADEMIA = {
  academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null },
};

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
  vi.restoreAllMocks();
});

type Rol = 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO';

// ---------------------------------------------------------------------------------------------------------------------
// Datos del resumen del día
// ---------------------------------------------------------------------------------------------------------------------

function cierre(extra: Record<string, unknown> = {}) {
  return {
    numero: 1,
    montoDeclarado: '126.50',
    diferencia: CERO,
    declaradoYape: '88.00',
    declaradoTransferencia: CERO,
    diferenciaYape: CERO,
    diferenciaTransferencia: CERO,
    diferenciaTotal: CERO,
    recibidoPor: 'Marta Salas',
    resultado: 'CUADRA',
    tardio: false,
    cerradoPor: LUCIA,
    // 18:10 en Lima del 22 de noviembre.
    cerradoEn: '2026-11-22T23:10:00.000Z',
    ...extra,
  };
}

function cajaDelDia(extra: Record<string, unknown> = {}) {
  return {
    id: ID_CAJA_CUADRA,
    estado: 'CERRADA',
    deOtroDia: false,
    abiertaPor: LUCIA,
    // 08:30 en Lima.
    abiertaEn: '2026-11-22T13:30:00.000Z',
    montoInicial: '100.00',
    ingresos: { efectivo: '42.00', yape: '88.00', transferencia: CERO },
    egresos: { efectivo: '15.50' },
    esperado: { efectivo: '126.50', yape: '88.00', transferencia: CERO },
    cierre: cierre(),
    ...extra,
  };
}

const CAJA_ABIERTA = cajaDelDia({
  id: ID_CAJA_ABIERTA,
  estado: 'ABIERTA',
  abiertaPor: ROSA,
  // 09:05 en Lima.
  abiertaEn: '2026-11-22T14:05:00.000Z',
  montoInicial: '50.00',
  ingresos: { efectivo: '10.00', yape: CERO, transferencia: '1200.00' },
  egresos: { efectivo: CERO },
  esperado: { efectivo: '60.00', yape: CERO, transferencia: '1200.00' },
  cierre: null,
});
const CAJA_CUADRA = cajaDelDia();
const CAJA_FALTANTE = cajaDelDia({
  id: ID_CAJA_FALTANTE,
  abiertaEn: '2026-11-22T15:00:00.000Z',
  esperado: { efectivo: '84.50', yape: '10.00', transferencia: CERO },
  cierre: cierre({
    numero: 2,
    montoDeclarado: '80.00',
    diferencia: '-4.50',
    declaradoYape: '10.00',
    diferenciaTotal: '-4.50',
    resultado: 'FALTANTE',
    tardio: true,
    cerradoPor: ROSA,
    // 08:00 en Lima del día siguiente: una caja tardía.
    cerradoEn: '2026-11-23T13:00:00.000Z',
  }),
});

const RESUMEN = {
  fecha: '2026-11-22',
  cajas: [CAJA_CUADRA, CAJA_ABIERTA, CAJA_FALTANTE],
  totales: {
    montoInicial: '250.00',
    ingresos: { efectivo: '94.00', yape: '176.00', transferencia: '1200.00' },
    egresos: { efectivo: '31.00' },
    esperado: { efectivo: '271.00', yape: '186.00', transferencia: '1200.00' },
    declarado: '206.50',
    diferencia: '-4.50',
    declaradoYape: '98.00',
    declaradoTransferencia: CERO,
    diferenciaYape: CERO,
    diferenciaTransferencia: CERO,
    diferenciaTotal: '-4.50',
    cajasConDiferencia: 1,
    cajasAbiertas: 1,
    cajasCerradas: 2,
  },
};

const VACIO = {
  fecha: '2026-11-22',
  cajas: [],
  totales: {
    montoInicial: CERO,
    ingresos: { efectivo: CERO, yape: CERO, transferencia: CERO },
    egresos: { efectivo: CERO },
    esperado: { efectivo: CERO, yape: CERO, transferencia: CERO },
    declarado: CERO,
    diferencia: CERO,
    declaradoYape: CERO,
    declaradoTransferencia: CERO,
    diferenciaYape: CERO,
    diferenciaTransferencia: CERO,
    diferenciaTotal: CERO,
    cajasConDiferencia: 0,
    cajasAbiertas: 0,
    cajasCerradas: 0,
  },
};

function servidor(rol: Rol = 'ADMIN', extra: Record<string, Manejador> = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol, { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({ estado: 200, cuerpo: MI_ACADEMIA }),
    'GET /api/cajas/resumen-del-dia?fecha=2026-11-22': () => ({ estado: 200, cuerpo: RESUMEN }),
    ...extra,
  });
}

/** El valor de una cifra con título (`<dt>` y su `<dd>`). */
function dato(region: HTMLElement, titulo: string): string {
  const valor = within(region).getByText(titulo, { selector: 'dt' }).nextElementSibling?.textContent ?? '';
  return valor.replace(/\s+/g, ' ');
}

function pedidosAlResumen(api: ReturnType<typeof simularApi>): string[] {
  return api.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('/api/cajas/resumen-del-dia'));
}

// ---------------------------------------------------------------------------------------------------------------------
// El menú y el permiso
// ---------------------------------------------------------------------------------------------------------------------

describe('«Cajas del día»: el menú y el permiso', () => {
  it.each(['ADMIN', 'SECRETARIA'] as const)('%s ve la opción y lleva a /panel/cajas/dia', async (rol) => {
    servidor(rol);
    mostrar('/panel');
    expect(await screen.findByRole('link', { name: 'Cajas del día' })).toHaveAttribute('href', '/panel/cajas/dia');
  });

  it.each(['ENTRENADOR', 'ALUMNO'] as const)('%s no ve la opción', async (rol) => {
    servidor(rol);
    mostrar('/panel');
    expect(await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Cajas del día' })).not.toBeInTheDocument();
  });

  it('la opción convive con «Caja» y «Historial de caja»: cada una lleva a su página', async () => {
    servidor();
    mostrar('/panel');
    expect(await screen.findByRole('link', { name: 'Caja' })).toHaveAttribute('href', '/panel/caja');
    expect(screen.getByRole('link', { name: 'Historial de caja' })).toHaveAttribute('href', '/panel/cajas');
  });

  it.each(['ENTRENADOR', 'ALUMNO'] as const)(
    '%s que escribe la dirección ve "sin permiso" y no se pide nada',
    async (rol) => {
      const api = servidor(rol);
      mostrar('/panel/cajas/dia');
      expect(await screen.findByText('No tienes permiso para ver esta página')).toBeInTheDocument();
      expect(api.mock.calls.filter(([url]) => String(url).startsWith('/api/cajas'))).toHaveLength(0);
    },
  );

  it('/panel/cajas/dia no se confunde con el detalle de una caja', async () => {
    const api = servidor();
    mostrar('/panel/cajas/dia');
    expect(await screen.findByRole('heading', { level: 1, name: 'Cajas del día' })).toBeInTheDocument();
    expect(api.mock.calls.map(([url]) => String(url))).not.toContain('/api/cajas/dia');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// La página
// ---------------------------------------------------------------------------------------------------------------------

describe('/panel/cajas/dia: la lista', () => {
  it('al entrar pide el día de hoy en Lima y lo muestra en el campo y en el aviso', async () => {
    const api = servidor();
    mostrar('/panel/cajas/dia');
    expect(await screen.findByText('Mostrando las cajas del 22/11/2026.')).toBeInTheDocument();
    expect(screen.getByLabelText('Fecha')).toHaveValue('2026-11-22');
    expect(screen.getByLabelText('Fecha')).toHaveAttribute('max', '2026-11-22');
    expect(pedidosAlResumen(api)).toEqual(['/api/cajas/resumen-del-dia?fecha=2026-11-22']);
  });

  it('cada fila muestra la persona, el estado, la apertura, el cierre, lo esperado por método, lo contado y la diferencia', async () => {
    servidor();
    mostrar('/panel/cajas/dia');
    const lista = await screen.findByRole('list', { name: 'Cajas' });
    const filas = within(lista).getAllByRole('listitem');
    expect(filas).toHaveLength(3);

    const cuadra = filas[0] as HTMLElement;
    expect(within(cuadra).getByRole('link', { name: 'Caja de Lucía Benites Rojas' })).toHaveAttribute(
      'href',
      `/panel/cajas/${ID_CAJA_CUADRA}`,
    );
    expect(within(cuadra).getByText('Cerrada')).toBeInTheDocument();
    expect(within(cuadra).getByText('08:30')).toBeInTheDocument();
    expect(within(cuadra).getByText('18:10')).toBeInTheDocument();
    // Lo esperado en efectivo y lo contado son el mismo monto en esta caja.
    expect(within(cuadra).getAllByText('S/ 126.50')).toHaveLength(2);
    // El Yape esperado y el declarado.
    expect(within(cuadra).getAllByText('S/ 88.00')).toHaveLength(2);
    // La transferencia esperada y la declarada.
    expect(within(cuadra).getAllByText('S/ 0.00', { selector: 'dd' })).toHaveLength(2);
    expect(within(cuadra).getByText('Cuadra')).toBeInTheDocument();
    expect(within(cuadra).queryByText('Tardío')).not.toBeInTheDocument();
    expect(within(cuadra).queryByText(/^Cerrada por/)).not.toBeInTheDocument();

    const abierta = filas[1] as HTMLElement;
    expect(within(abierta).getByRole('link', { name: 'Caja de Rosa Quispe Mamani' })).toHaveAttribute(
      'href',
      `/panel/cajas/${ID_CAJA_ABIERTA}`,
    );
    expect(within(abierta).getByText('Abierta')).toBeInTheDocument();
    expect(within(abierta).getByText('09:05')).toBeInTheDocument();
    expect(within(abierta).getByText('Sin cerrar')).toBeInTheDocument();
    expect(within(abierta).getByText('S/ 1,200.00')).toBeInTheDocument();
    // Una caja abierta no tiene efectivo contado, Yape ni transferencia declarados, ni diferencia.
    expect(within(abierta).getAllByText('—')).toHaveLength(4);

    const tardia = filas[2] as HTMLElement;
    expect(within(tardia).getByText('Tardío')).toBeInTheDocument();
    expect(within(tardia).getByText('Cerrada por Rosa Quispe Mamani')).toBeInTheDocument();
    // Se cerró otro día: lleva la fecha y la hora.
    expect(within(tardia).getByText('23/11/2026 08:00')).toBeInTheDocument();
    expect(within(tardia).getByText('S/ 80.00')).toBeInTheDocument();
    expect(within(tardia).getByText('Efectivo: faltante de S/ 4.50')).toBeInTheDocument();

    // Nunca un DNI.
    expect(lista.textContent).not.toMatch(/dni/i);
  });

  it('una caja abierta de un día anterior se avisa', async () => {
    servidor('ADMIN', {
      'GET /api/cajas/resumen-del-dia?fecha=2026-11-22': () => ({
        estado: 200,
        cuerpo: { ...RESUMEN, cajas: [{ ...CAJA_ABIERTA, deOtroDia: true }] },
      }),
    });
    mostrar('/panel/cajas/dia');
    expect(await screen.findByText('Abierta de otro día')).toBeInTheDocument();
  });

  it('una fila lleva al detalle de esa caja', async () => {
    servidor('ADMIN', {
      [`GET /api/cajas/${ID_CAJA_ABIERTA}`]: () => error('NO_ENCONTRADO', 404),
    });
    mostrar('/panel/cajas/dia');
    await userEvent.setup().click(await screen.findByRole('link', { name: 'Caja de Rosa Quispe Mamani' }));
    expect(rutaActual()).toBe(`/panel/cajas/${ID_CAJA_ABIERTA}`);
  });

  it('la fila de totales trae lo que calculó la API, sin recalcular nada en la web', async () => {
    servidor();
    mostrar('/panel/cajas/dia');
    const totales = await screen.findByRole('region', { name: 'Totales del día' });
    expect(within(totales).getByText('1 abierta y 2 cerradas')).toBeInTheDocument();
    expect(within(totales).getByText('S/ 250.00')).toBeInTheDocument();
    expect(within(totales).getByText('S/ 271.00')).toBeInTheDocument();
    expect(within(totales).getByText('S/ 186.00')).toBeInTheDocument();
    expect(within(totales).getByText('S/ 1,200.00')).toBeInTheDocument();
    expect(within(totales).getByText('S/ 206.50')).toBeInTheDocument();
    expect(dato(totales, 'Yape declarado')).toBe('S/ 98.00');
    expect(dato(totales, 'Transferencia declarada')).toBe('S/ 0.00');
    expect(dato(totales, 'Diferencia en efectivo')).toBe('Faltante de S/ 4.50');
    expect(dato(totales, 'Diferencia total')).toBe('Faltante de S/ 4.50');
    expect(dato(totales, 'Cajas que no cuadran')).toBe('1');
    expect(within(totales).getByText(/suman solo las cajas ya cerradas/)).toBeInTheDocument();
  });

  it('con una caja abierta y una cerrada, el recuento va en singular', async () => {
    servidor('ADMIN', {
      'GET /api/cajas/resumen-del-dia?fecha=2026-11-22': () => ({
        estado: 200,
        cuerpo: { ...RESUMEN, totales: { ...RESUMEN.totales, cajasAbiertas: 1, cajasCerradas: 1 } },
      }),
    });
    mostrar('/panel/cajas/dia');
    const totales = await screen.findByRole('region', { name: 'Totales del día' });
    expect(within(totales).getByText('1 abierta y 1 cerrada')).toBeInTheDocument();
  });

  it('sin cajas, lo dice y no muestra totales', async () => {
    servidor('ADMIN', { 'GET /api/cajas/resumen-del-dia?fecha=2026-11-22': () => ({ estado: 200, cuerpo: VACIO }) });
    mostrar('/panel/cajas/dia');
    expect(await screen.findByText('No hay cajas en esta fecha')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Cajas' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Totales del día' })).not.toBeInTheDocument();
  });

  it('el administrador no lee el aviso de "solo las tuyas"; la secretaria sí', async () => {
    servidor('ADMIN');
    const { unmount } = mostrar('/panel/cajas/dia');
    await screen.findByRole('list', { name: 'Cajas' });
    expect(screen.queryByText(/Ves las cajas que abriste o cerraste tú/)).not.toBeInTheDocument();
    unmount();

    servidor('SECRETARIA');
    mostrar('/panel/cajas/dia');
    await screen.findByRole('list', { name: 'Cajas' });
    expect(screen.getByText(/Ves las cajas que abriste o cerraste tú/)).toBeInTheDocument();
  });

  it('mientras carga, lo dice con un estado de carga', async () => {
    servidor('ADMIN', {
      'GET /api/cajas/resumen-del-dia?fecha=2026-11-22': () => new Promise(() => undefined),
    });
    mostrar('/panel/cajas/dia');
    expect(await screen.findByText('Cargando las cajas del día…')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Cajas' })).not.toBeInTheDocument();
  });

  it('si no carga, ofrece reintentar', async () => {
    let intentos = 0;
    servidor('ADMIN', {
      'GET /api/cajas/resumen-del-dia?fecha=2026-11-22': () =>
        ++intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: RESUMEN },
    });
    mostrar('/panel/cajas/dia');
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron cargar las cajas.');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('list', { name: 'Cajas' })).toBeInTheDocument();
  });
});

describe('/panel/cajas/dia: la fecha', () => {
  it('elegir otra fecha pide ese día y lo muestra', async () => {
    const api = servidor('ADMIN', {
      'GET /api/cajas/resumen-del-dia?fecha=2026-11-20': () => ({
        estado: 200,
        cuerpo: { ...VACIO, fecha: '2026-11-20', cajas: [CAJA_CUADRA], totales: RESUMEN.totales },
      }),
    });
    mostrar('/panel/cajas/dia');
    await screen.findByText('Mostrando las cajas del 22/11/2026.');
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-11-20' } });
    expect(await screen.findByText('Mostrando las cajas del 20/11/2026.')).toBeInTheDocument();
    expect(pedidosAlResumen(api)).toEqual([
      '/api/cajas/resumen-del-dia?fecha=2026-11-22',
      '/api/cajas/resumen-del-dia?fecha=2026-11-20',
    ]);
  });

  it('una fecha posterior a hoy se explica junto al campo y no llama a la API', async () => {
    const api = servidor();
    mostrar('/panel/cajas/dia');
    await screen.findByRole('list', { name: 'Cajas' });
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-11-23' } });
    expect(await screen.findByText('La fecha no puede ser posterior a hoy.')).toBeInTheDocument();
    expect(screen.getByLabelText('Fecha')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('list', { name: 'Cajas' })).not.toBeInTheDocument();
    expect(pedidosAlResumen(api)).toHaveLength(1);
  });

  it('un campo vacío pide elegir una fecha y no llama a la API', async () => {
    const api = servidor();
    mostrar('/panel/cajas/dia');
    await screen.findByRole('list', { name: 'Cajas' });
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '' } });
    expect(await screen.findByText('Elige una fecha.')).toBeInTheDocument();
    expect(pedidosAlResumen(api)).toHaveLength(1);
  });

  it('volver a una fecha válida vuelve a mostrar las cajas', async () => {
    servidor();
    mostrar('/panel/cajas/dia');
    await screen.findByRole('list', { name: 'Cajas' });
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '' } });
    await screen.findByText('Elige una fecha.');
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-11-22' } });
    expect(await screen.findByRole('list', { name: 'Cajas' })).toBeInTheDocument();
    expect(screen.queryByText('Elige una fecha.')).not.toBeInTheDocument();
  });

  it('un 400 del servidor en `fecha` (el reloj de la PC atrasado) se muestra junto al campo', async () => {
    servidor('ADMIN', {
      'GET /api/cajas/resumen-del-dia?fecha=2026-11-22': () =>
        error('SOLICITUD_INVALIDA', 400, {
          errores: [{ campo: 'fecha', mensaje: 'La fecha no puede ser posterior a hoy.' }],
        }),
    });
    mostrar('/panel/cajas/dia');
    expect(await screen.findByText('La fecha no puede ser posterior a hoy.')).toBeInTheDocument();
    expect(screen.queryByText(/No se pudieron cargar las cajas/)).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// El filtro por persona del historial
// ---------------------------------------------------------------------------------------------------------------------

function filaDeLista(id: string, fecha: string, abiertaPor: typeof LUCIA) {
  return {
    id,
    fecha,
    estado: 'CERRADA',
    deOtroDia: true,
    montoInicial: '100.00',
    abiertaPor,
    totalIngresos: { efectivo: '42.00', yape: '88.00', transferencia: CERO },
    totalEgresos: { efectivo: CERO },
    ultimoCierre: {
      numero: 1,
      montoDeclarado: '142.00',
      diferencia: CERO,
      declaradoYape: CERO,
      declaradoTransferencia: CERO,
      diferenciaYape: CERO,
      diferenciaTransferencia: CERO,
      diferenciaTotal: CERO,
      recibidoPor: 'Marta Salas',
      resultado: 'CUADRA',
      tardio: false,
      cerradoPor: abiertaPor,
      cerradoEn: `${fecha}T23:05:00.000Z`,
    },
  };
}

const HISTORIAL = {
  desde: '2026-10-23',
  hasta: '2026-11-22',
  cajas: [
    filaDeLista('c1000000-0000-4000-8000-000000000001', '2026-11-20', ROSA),
    filaDeLista('c1000000-0000-4000-8000-000000000002', '2026-11-12', LUCIA),
    filaDeLista('c1000000-0000-4000-8000-000000000003', '2026-11-05', ROSA),
    filaDeLista('c1000000-0000-4000-8000-000000000004', '2026-11-02', LUCIA),
  ],
};

function servidorDelHistorial(rol: Rol = 'ADMIN', extra: Record<string, Manejador> = {}) {
  return servidor(rol, { 'GET /api/cajas': () => ({ estado: 200, cuerpo: HISTORIAL }), ...extra });
}

describe('/panel/cajas: el filtro por persona (030b, criterio 37)', () => {
  it('cada fila dice quién abrió la caja y el filtro ofrece a las personas de la lista, sin repetir y ordenadas', async () => {
    servidorDelHistorial();
    mostrar('/panel/cajas');
    const lista = await screen.findByRole('list', { name: 'Cajas' });
    expect(within(lista).getAllByText('Abierta por Lucía Benites Rojas')).toHaveLength(2);
    expect(within(lista).getAllByText('Abierta por Rosa Quispe Mamani')).toHaveLength(2);

    const filtro = screen.getByLabelText('Abierta por');
    const opciones = within(filtro)
      .getAllByRole('option')
      .map((opcion) => opcion.textContent);
    expect(opciones).toEqual(['Todas las personas', 'Lucía Benites Rojas', 'Rosa Quispe Mamani']);
    expect(filtro).toHaveValue('');
  });

  it('elegir una persona deja solo sus cajas, lo cuenta y no pide nada a la API', async () => {
    const api = servidorDelHistorial();
    mostrar('/panel/cajas');
    const usuario = userEvent.setup();
    await screen.findByRole('list', { name: 'Cajas' });

    await usuario.selectOptions(screen.getByLabelText('Abierta por'), 'Lucía Benites Rojas');
    const filas = within(screen.getByRole('list', { name: 'Cajas' })).getAllByRole('listitem');
    expect(filas).toHaveLength(2);
    for (const fila of filas) expect(within(fila).getByText('Abierta por Lucía Benites Rojas')).toBeInTheDocument();
    expect(screen.getByText('2 cajas de Lucía Benites Rojas.')).toBeInTheDocument();
    // El rango sigue siendo el mismo.
    expect(screen.getByText('Mostrando las cajas del 23/10/2026 al 22/11/2026.')).toBeInTheDocument();
    expect(llamadas(api, 'GET /api/cajas')).toHaveLength(1);
  });

  it('"Todas las personas" vuelve a mostrar la lista completa', async () => {
    servidorDelHistorial();
    mostrar('/panel/cajas');
    const usuario = userEvent.setup();
    await screen.findByRole('list', { name: 'Cajas' });
    await usuario.selectOptions(screen.getByLabelText('Abierta por'), 'Rosa Quispe Mamani');
    expect(within(screen.getByRole('list', { name: 'Cajas' })).getAllByRole('listitem')).toHaveLength(2);

    await usuario.selectOptions(screen.getByLabelText('Abierta por'), 'Todas las personas');
    expect(within(screen.getByRole('list', { name: 'Cajas' })).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.queryByText(/cajas de Rosa/)).not.toBeInTheDocument();
  });

  it('con una sola caja de la persona, el recuento va en singular', async () => {
    servidorDelHistorial('ADMIN', {
      'GET /api/cajas': () => ({
        estado: 200,
        cuerpo: { ...HISTORIAL, cajas: HISTORIAL.cajas.slice(0, 2) },
      }),
    });
    mostrar('/panel/cajas');
    await screen.findByRole('list', { name: 'Cajas' });
    await userEvent.setup().selectOptions(screen.getByLabelText('Abierta por'), 'Lucía Benites Rojas');
    expect(screen.getByText('1 caja de Lucía Benites Rojas.')).toBeInTheDocument();
  });

  it('con otro rango de fechas, una persona que ya no aparece deja de filtrar', async () => {
    servidorDelHistorial('ADMIN', {
      'GET /api/cajas?desde=2026-11-10': () => ({
        estado: 200,
        cuerpo: { ...HISTORIAL, desde: '2026-11-10', cajas: [HISTORIAL.cajas[0]] },
      }),
    });
    mostrar('/panel/cajas');
    const usuario = userEvent.setup();
    await screen.findByRole('list', { name: 'Cajas' });
    await usuario.selectOptions(screen.getByLabelText('Abierta por'), 'Lucía Benites Rojas');
    await usuario.type(screen.getByLabelText('Desde'), '2026-11-10');
    await usuario.click(screen.getByRole('button', { name: 'Filtrar' }));
    expect(await screen.findByText('Mostrando las cajas del 10/11/2026 al 22/11/2026.')).toBeInTheDocument();
    // Lucía no tiene cajas en este rango: se ven todas las del rango, no una lista vacía.
    expect(within(screen.getByRole('list', { name: 'Cajas' })).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByLabelText('Abierta por')).toHaveValue('');
  });

  it('la lista sin cajas no muestra el filtro', async () => {
    servidorDelHistorial('ADMIN', {
      'GET /api/cajas': () => ({ estado: 200, cuerpo: { ...HISTORIAL, cajas: [] } }),
    });
    mostrar('/panel/cajas');
    expect(await screen.findByText('No hay cajas en estas fechas')).toBeInTheDocument();
    expect(screen.queryByLabelText('Abierta por')).not.toBeInTheDocument();
  });

  it('la secretaria también filtra la lista que la API le dio, sin pedir otra', async () => {
    const api = servidorDelHistorial('SECRETARIA');
    mostrar('/panel/cajas');
    await screen.findByRole('list', { name: 'Cajas' });
    await userEvent.setup().selectOptions(screen.getByLabelText('Abierta por'), 'Rosa Quispe Mamani');
    await waitFor(() =>
      expect(within(screen.getByRole('list', { name: 'Cajas' })).getAllByRole('listitem')).toHaveLength(2),
    );
    expect(llamadas(api, 'GET /api/cajas')).toHaveLength(1);
  });
});

describe('«Cajas del día»: una suma en cero no es «Cuadra» (040, criterio 25)', () => {
  it('con dos cajas que no cuadran y se compensan, muestra S/ 0.00 y cuántas no cuadran', async () => {
    servidor('ADMIN', {
      'GET /api/cajas/resumen-del-dia?fecha=2026-11-22': () => ({
        estado: 200,
        cuerpo: {
          ...RESUMEN,
          totales: { ...RESUMEN.totales, diferencia: CERO, diferenciaTotal: CERO, cajasConDiferencia: 2 },
        },
      }),
    });
    mostrar('/panel/cajas/dia');
    const totales = await screen.findByRole('region', { name: 'Totales del día' });
    expect(dato(totales, 'Diferencia en efectivo')).toBe('S/ 0.00');
    expect(dato(totales, 'Diferencia total')).toBe('S/ 0.00');
    expect(dato(totales, 'Cajas que no cuadran')).toBe('2');
    expect(within(totales).queryByText('Cuadra')).not.toBeInTheDocument();
  });
});
