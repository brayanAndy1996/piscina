import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, type Manejador, mostrar, rutaActual, sesionDe, simularApi } from '../../pruebas-api';

// Spec 019, criterios 23 y 24: `/panel/pagos-entrenadores` (lista con filtros, «Registrar pago» con el estado de la caja y el aviso de DR-6,
// «Anular») y `/panel/mis-pagos` (solo lectura). La API se simula; que haya caja abierta, que alcance el efectivo y que el periodo y la fecha
// valgan lo decide ella. Los montos se escriben y se comparan siempre como texto.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_MARIO = 'e1111111-1111-4111-8111-111111111111';
const ID_PAULA = 'e2222222-2222-4222-8222-222222222222';
const ID_LUIS = 'e3333333-3333-4333-8333-333333333333';
const ID_CAJA = 'c0000000-0000-4000-8000-000000000001';
const P1 = 'a1111111-1111-4111-8111-111111111111';
const P2 = 'a2222222-2222-4222-8222-222222222222';
const P3 = 'a3333333-3333-4333-8333-333333333333';
const P4 = 'a4444444-4444-4444-8444-444444444444';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
// 07/12/2026 10:00 en Lima.
const AHORA = new Date('2026-12-07T15:00:00.000Z');

const RUTA_LISTA = 'GET /api/pagos-entrenadores';
const RUTA_REGISTRAR = 'POST /api/pagos-entrenadores';
const RUTA_ANULAR = `POST /api/pagos-entrenadores/${P1}/anulacion`;
const RUTA_CAJA = 'GET /api/cajas/actual';
const RUTA_MIS_PAGOS = 'GET /api/mis-pagos';

function usuario(id: string, extra: Record<string, unknown>) {
  return {
    id,
    dni: '20000001',
    nombres: 'Mario',
    apellidos: 'Castro Vega',
    rol: 'ENTRENADOR',
    estado: 'ACTIVO',
    debeCambiarClave: false,
    bloqueado: false,
    ultimoAcceso: null,
    ...extra,
  };
}

const USUARIOS = [
  usuario(ID_YO, { dni: '10000001', nombres: 'Rosa', apellidos: 'Quispe Mamani', rol: 'ADMIN' }),
  usuario(ID_LUIS, { dni: '20000003', nombres: 'Luis', apellidos: 'Vega Díaz', estado: 'INACTIVO' }),
  usuario(ID_PAULA, { dni: '20000002', nombres: 'Paula', apellidos: 'Fuentes Ibarra' }),
  usuario(ID_MARIO, {}),
];

const MARIO = { id: ID_MARIO, nombres: 'Mario', apellidos: 'Castro Vega', activo: true };
const LUIS = { id: ID_LUIS, nombres: 'Luis', apellidos: 'Vega Díaz', activo: false };
const ROSA = { id: ID_YO, nombres: 'Rosa', apellidos: 'Quispe Mamani' };

function pago(extra: Record<string, unknown> = {}) {
  return {
    id: P1,
    entrenador: MARIO,
    periodo: '2026-11',
    monto: '1200.00',
    fechaPago: '2026-12-07',
    concepto: 'Sueldo de noviembre',
    origen: 'DESDE_CAJA',
    estado: 'CANCELADO',
    movimientoCaja: { cajaId: ID_CAJA, fecha: '2026-12-07', numero: 5 },
    registradoPor: ROSA,
    registradoEn: '2026-12-07T14:00:00.000Z',
    anulacion: null,
    ...extra,
  };
}

const DESDE_CAJA = pago();
const EXTERNO = pago({
  id: P2,
  periodo: '2026-10',
  monto: '800.50',
  fechaPago: '2026-11-05',
  concepto: 'Adelanto',
  origen: 'EXTERNO',
  movimientoCaja: null,
});
const ANULADO = pago({
  id: P3,
  entrenador: LUIS,
  periodo: '2026-09',
  monto: '300.00',
  concepto: 'Clases particulares',
  origen: 'EXTERNO',
  estado: 'ANULADO',
  movimientoCaja: null,
  anulacion: {
    anuladoPor: ROSA,
    anuladoEn: '2026-12-07T14:30:00.000Z',
    motivo: 'Monto equivocado',
  },
});

function lista(pagos: unknown[]) {
  return { desde: '2026-01', hasta: '2027-01', pagos };
}

function caja(extra: Record<string, unknown> = {}) {
  return {
    id: ID_CAJA,
    fecha: '2026-12-07',
    estado: 'ABIERTA',
    deOtroDia: false,
    montoInicial: '100.00',
    abiertaPor: ROSA,
    abiertaEn: '2026-12-07T13:00:00.000Z',
    resumen: {
      ingresos: { efectivo: '0.00', yape: '0.00', transferencia: '0.00' },
      egresos: { efectivo: '0.00' },
      esperado: { efectivo: '500.00', yape: '0.00', transferencia: '0.00' },
      ultimoMovimiento: 0,
    },
    movimientos: [],
    cierres: [],
    ...extra,
  };
}

interface Opciones {
  rol?: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR';
  pagos?: unknown[];
  caja?: unknown;
  extra?: Record<string, Manejador>;
}

function servidor({
  rol = 'ADMIN',
  pagos = [DESDE_CAJA, EXTERNO, ANULADO],
  caja: laCaja = caja(),
  extra = {},
}: Opciones = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol, { id: ID_YO }) }),
    'GET /api/usuarios': () => ({ estado: 200, cuerpo: { usuarios: USUARIOS } }),
    [RUTA_LISTA]: () => ({ estado: 200, cuerpo: lista(pagos) }),
    [RUTA_CAJA]: () => ({ estado: 200, cuerpo: { caja: laCaja } }),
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

describe('permisos y menú (criterios 23 y 24)', () => {
  it('el administrador ve «Pagos a entrenadores» en el inicio y llega a /panel/pagos-entrenadores', async () => {
    servidor();
    mostrar('/panel');
    const enlace = await screen.findByRole('link', { name: /^Pagos a entrenadores/ });
    expect(enlace).toHaveAttribute('href', '/panel/pagos-entrenadores');
    expect(screen.queryByRole('link', { name: /^Mis pagos/ })).not.toBeInTheDocument();
    await userEvent.setup().click(enlace);
    expect(await screen.findByRole('heading', { level: 1, name: 'Pagos a entrenadores' })).toBeInTheDocument();
    expect(rutaActual()).toBe('/panel/pagos-entrenadores');
  });

  it('el entrenador ve «Mis pagos» y no «Pagos a entrenadores»', async () => {
    simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ENTRENADOR') }),
      [RUTA_MIS_PAGOS]: () => ({ estado: 200, cuerpo: { pagos: [] } }),
    });
    mostrar('/panel');
    const enlace = await screen.findByRole('link', { name: /^Mis pagos/ });
    expect(enlace).toHaveAttribute('href', '/panel/mis-pagos');
    expect(screen.queryByRole('link', { name: /^Pagos a entrenadores/ })).not.toBeInTheDocument();
  });

  it.each(['SECRETARIA', 'ENTRENADOR', 'ALUMNO'] as const)(
    'el rol %s no ve «Pagos a entrenadores» y, si abre la dirección, ve «sin permiso» sin pedir nada',
    async (rol) => {
      const api = simularApi({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }) });
      mostrar('/panel');
      expect(await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /^Pagos a entrenadores/ })).not.toBeInTheDocument();
      mostrar('/panel/pagos-entrenadores');
      expect(await screen.findByText('No tienes permiso para ver esta página')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Registrar pago' })).not.toBeInTheDocument();
      expect(llamadas(api, RUTA_LISTA)).toHaveLength(0);
    },
  );

  it.each(['ADMIN', 'SECRETARIA', 'ALUMNO'] as const)(
    'el rol %s no ve «Mis pagos» y, si abre la dirección, ve «sin permiso» sin pedir nada',
    async (rol) => {
      const api = simularApi({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }) });
      mostrar('/panel');
      expect(await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /^Mis pagos/ })).not.toBeInTheDocument();
      mostrar('/panel/mis-pagos');
      expect(await screen.findByText('No tienes permiso para ver esta página')).toBeInTheDocument();
      expect(llamadas(api, RUTA_MIS_PAGOS)).toHaveLength(0);
    },
  );
});

describe('la lista de pagos (criterio 23 a y d)', () => {
  it('muestra cada pago con su entrenador, periodo, fecha, monto, concepto, origen y estado', async () => {
    servidor();
    mostrar('/panel/pagos-entrenadores');
    const [primero, segundo] = (await screen.findAllByRole('article')) as [HTMLElement, HTMLElement];
    const desdeCaja = within(primero);
    expect(desdeCaja.getByText('Cancelado')).toBeInTheDocument();
    expect(desdeCaja.getByText('S/ 1,200.00')).toBeInTheDocument();
    expect(desdeCaja.getByText(/Periodo noviembre 2026/)).toBeInTheDocument();
    expect(desdeCaja.getByText(/Pagado el 07\/12\/2026/)).toBeInTheDocument();
    expect(desdeCaja.getByText('Sueldo de noviembre')).toBeInTheDocument();
    expect(desdeCaja.getByText('Desde caja · caja del 07/12, N.º 5')).toBeInTheDocument();
    expect(desdeCaja.getByText(/Registró Rosa Quispe Mamani/)).toBeInTheDocument();
    expect(
      desdeCaja.getByRole('button', { name: 'Anular el pago de Mario Castro Vega del periodo noviembre 2026' }),
    ).toBeInTheDocument();

    const externo = segundo;
    expect(within(externo).getByText('Externo')).toBeInTheDocument();
    expect(within(externo).getByText('S/ 800.50')).toBeInTheDocument();
    expect(within(externo).getByText(/Periodo octubre 2026/)).toBeInTheDocument();
  });

  it('un pago anulado dice su motivo, tacha el monto, marca al entrenador inactivo y no se puede anular otra vez', async () => {
    servidor();
    mostrar('/panel/pagos-entrenadores');
    const anulado = within(await screen.findByRole('article', { name: 'Luis Vega Díaz (inactivo)' }));
    expect(anulado.getByText('Anulado')).toBeInTheDocument();
    expect(anulado.getByText(/Monto equivocado/)).toBeInTheDocument();
    expect(anulado.getByText('S/ 300.00')).toHaveClass('line-through');
    expect(anulado.queryByRole('button', { name: /Anular/ })).not.toBeInTheDocument();
  });

  it('sin pagos, lo dice', async () => {
    servidor({ pagos: [] });
    mostrar('/panel/pagos-entrenadores');
    expect(await screen.findByText(/Todavía no hay pagos en este rango/)).toBeInTheDocument();
  });

  it('filtra por entrenador y por periodo: solo viajan los filtros elegidos y los inactivos van al final con «(inactivo)»', async () => {
    const api = servidor();
    mostrar('/panel/pagos-entrenadores');
    await screen.findAllByRole('article');
    expect(llamadas(api, RUTA_LISTA)).toHaveLength(1);
    const filtros = within(screen.getByRole('form', { name: 'Filtros de los pagos' }));
    const opciones = within(filtros.getByLabelText('Entrenador'))
      .getAllByRole('option')
      .map((opcion) => opcion.textContent);
    expect(opciones).toEqual([
      'Todos los entrenadores',
      'Mario Castro Vega',
      'Paula Fuentes Ibarra',
      'Luis Vega Díaz (inactivo)',
    ]);

    await userEvent.setup().selectOptions(filtros.getByLabelText('Entrenador'), ID_MARIO);
    fireEvent.change(filtros.getByLabelText('Desde (periodo)'), { target: { value: '2026-10' } });
    await waitFor(() =>
      expect(api.mock.calls.map(([url]) => url)).toContain(
        `/api/pagos-entrenadores?entrenadorId=${ID_MARIO}&desde=2026-10`,
      ),
    );
  });

  it('un rango invertido se dice en «Desde» y no se pide a la API', async () => {
    const api = servidor();
    mostrar('/panel/pagos-entrenadores');
    await screen.findAllByRole('article');
    const filtros = within(screen.getByRole('form', { name: 'Filtros de los pagos' }));
    fireEvent.change(filtros.getByLabelText('Hasta (periodo)'), { target: { value: '2026-03' } });
    const pedidos = () => api.mock.calls.filter(([url]) => url.startsWith('/api/pagos-entrenadores'));
    await waitFor(() => expect(pedidos().length).toBeGreaterThan(1));
    const antes = pedidos().length;
    fireEvent.change(filtros.getByLabelText('Desde (periodo)'), { target: { value: '2026-09' } });
    expect(await screen.findByText('El mes "desde" no puede ser posterior a "hasta".')).toBeInTheDocument();
    expect(pedidos()).toHaveLength(antes);
  });
});

describe('«Registrar pago» (criterio 23 b y c)', () => {
  async function abrir() {
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Registrar pago' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Registrar pago' });
    return { usuario, dialogo };
  }

  async function llenar(
    usuario: ReturnType<typeof userEvent.setup>,
    dialogo: HTMLElement,
    { entrenador = ID_MARIO, monto = '1200', concepto = ' Sueldo de noviembre ' } = {},
  ) {
    await usuario.selectOptions(await within(dialogo).findByLabelText('Entrenador'), entrenador);
    fireEvent.change(within(dialogo).getByLabelText('Periodo (mes y año)'), { target: { value: '2026-11' } });
    await usuario.type(within(dialogo).getByLabelText('Monto (S/)'), monto);
    await usuario.type(within(dialogo).getByLabelText('Concepto'), concepto);
  }

  it('muestra la caja abierta con su efectivo disponible, el mes actual por omisión y los entrenadores con los inactivos marcados', async () => {
    servidor();
    mostrar('/panel/pagos-entrenadores');
    const { dialogo } = await abrir();
    expect(within(dialogo).getByLabelText('Periodo (mes y año)')).toHaveValue('2026-12');
    expect(within(dialogo).getByRole('radio', { name: /Desde caja/ })).toBeChecked();
    expect(await within(dialogo).findByText(/Caja del 07\/12 abierta · efectivo disponible/)).toBeInTheDocument();
    expect(within(dialogo).getByText('S/ 500.00')).toBeInTheDocument();
    expect(within(dialogo).getByRole('option', { name: 'Luis Vega Díaz (inactivo)' })).toBeInTheDocument();
    expect(within(dialogo).queryByLabelText('Fecha del pago')).not.toBeInTheDocument();
  });

  it.each([
    ['no hay caja', null, 'No hay caja abierta.'],
    ['la caja es de otro día', caja({ fecha: '2026-12-06', deOtroDia: true }), /Tu caja del 06\/12 sigue abierta,/],
    ['la caja está cerrada', caja({ estado: 'CERRADA' }), /Tu caja del 07\/12 está cerrada\./],
  ])('con «Desde caja», cuando %s, lo dice sin bloquear el envío', async (_caso, laCaja, texto) => {
    servidor({ caja: laCaja });
    mostrar('/panel/pagos-entrenadores');
    const { dialogo } = await abrir();
    expect(await within(dialogo).findByText(texto)).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Revisar el pago' })).toBeEnabled();
  });

  it('desde caja explica los S/ 0.10 y no pasa al resumen con céntimos sueltos; externo, sí (040, criterio 26)', async () => {
    servidor();
    mostrar('/panel/pagos-entrenadores');
    const { usuario, dialogo } = await abrir();
    const monto = within(dialogo).getByLabelText('Monto (S/)');
    expect(monto).toHaveAccessibleDescription('En efectivo no hay monedas de menos de S/ 0.10.');
    await llenar(usuario, dialogo, { monto: '12.35' });
    await usuario.click(within(dialogo).getByRole('button', { name: 'Revisar el pago' }));
    expect(monto).toHaveAttribute('aria-invalid', 'true');
    expect(monto).toHaveAccessibleDescription(/Escribe, por ejemplo, 12\.30\./);
    await usuario.click(within(dialogo).getByRole('radio', { name: /Externo/ }));
    expect(monto).not.toHaveAccessibleDescription(/monedas/);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Revisar el pago' }));
    expect(await screen.findByRole('dialog', { name: 'Confirmar el pago' })).toBeInTheDocument();
  });

  it('avisa sin impedir el envío si el monto supera el efectivo disponible, con la resta hecha sobre el texto', async () => {
    servidor();
    mostrar('/panel/pagos-entrenadores');
    const { usuario, dialogo } = await abrir();
    await within(dialogo).findByText(/efectivo disponible/);
    await usuario.type(within(dialogo).getByLabelText('Monto (S/)'), '500');
    expect(within(dialogo).queryByText(/es mayor que el efectivo disponible/)).not.toBeInTheDocument();
    await usuario.type(within(dialogo).getByLabelText('Monto (S/)'), '.01');
    expect(await within(dialogo).findByText(/es mayor que el efectivo disponible/)).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Revisar el pago' })).toBeEnabled();
  });

  it('con «Externo» pide la fecha (hoy por omisión, sin fechas futuras) y no muestra la caja', async () => {
    servidor();
    mostrar('/panel/pagos-entrenadores');
    const { usuario, dialogo } = await abrir();
    await usuario.click(within(dialogo).getByRole('radio', { name: /Externo/ }));
    const fecha = within(dialogo).getByLabelText('Fecha del pago');
    expect(fecha).toHaveValue('2026-12-07');
    expect(fecha).toHaveAttribute('max', '2026-12-07');
    expect(within(dialogo).queryByText(/efectivo disponible/)).not.toBeInTheDocument();
  });

  it('el concepto se llena con una sugerencia, pero también se puede escribir otro', async () => {
    servidor();
    mostrar('/panel/pagos-entrenadores');
    const { usuario, dialogo } = await abrir();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Adelanto' }));
    expect(within(dialogo).getByLabelText('Concepto')).toHaveValue('Adelanto');
    await usuario.clear(within(dialogo).getByLabelText('Concepto'));
    await usuario.type(within(dialogo).getByLabelText('Concepto'), 'Segunda quincena');
    expect(within(dialogo).getByLabelText('Concepto')).toHaveValue('Segunda quincena');
  });

  it('valida con el esquema compartido sin enviar nada', async () => {
    const api = servidor();
    mostrar('/panel/pagos-entrenadores');
    const { usuario, dialogo } = await abrir();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Revisar el pago' }));
    expect(within(dialogo).getByText('Elige el entrenador.')).toBeInTheDocument();
    expect(within(dialogo).getByText('Escribe el monto en soles.')).toBeInTheDocument();
    expect(within(dialogo).getByLabelText('Concepto')).toHaveAttribute('aria-invalid', 'true');
    await usuario.selectOptions(within(dialogo).getByLabelText('Entrenador'), ID_MARIO);
    await usuario.type(within(dialogo).getByLabelText('Monto (S/)'), '0');
    await usuario.type(within(dialogo).getByLabelText('Concepto'), 'Sueldo');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Revisar el pago' }));
    expect(within(dialogo).getByLabelText('Monto (S/)')).toHaveAttribute('aria-invalid', 'true');
    expect(llamadas(api, RUTA_REGISTRAR)).toHaveLength(0);
  });

  it('antes de enviar muestra un resumen; «Volver a editar» conserva lo escrito y no envía nada', async () => {
    const api = servidor();
    mostrar('/panel/pagos-entrenadores');
    const { usuario, dialogo } = await abrir();
    await llenar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Revisar el pago' }));
    const resumen = await screen.findByRole('dialog', { name: 'Confirmar el pago' });
    expect(within(resumen).getByText('Mario Castro Vega')).toBeInTheDocument();
    expect(within(resumen).getByText('noviembre 2026')).toBeInTheDocument();
    expect(within(resumen).getByText('S/ 1,200.00')).toBeInTheDocument();
    expect(within(resumen).getByText('Sueldo de noviembre')).toBeInTheDocument();
    expect(within(resumen).getByText('Desde caja')).toBeInTheDocument();
    expect(llamadas(api, RUTA_REGISTRAR)).toHaveLength(0);

    await usuario.click(within(resumen).getByRole('button', { name: 'Volver a editar' }));
    const otra = await screen.findByRole('dialog', { name: 'Registrar pago' });
    expect(within(otra).getByLabelText('Monto (S/)')).toHaveValue('1200');
    expect(llamadas(api, RUTA_REGISTRAR)).toHaveLength(0);
  });

  it('registra «Desde caja» sin fecha, con el monto como texto y una clave de envío; cierra, avisa y actualiza la lista', async () => {
    let pagos: unknown[] = [];
    const api = servidor({
      extra: {
        [RUTA_LISTA]: () => ({ estado: 200, cuerpo: lista(pagos) }),
        [RUTA_REGISTRAR]: () => {
          pagos = [DESDE_CAJA];
          return { estado: 201, cuerpo: { pagoEntrenador: DESDE_CAJA } };
        },
      },
    });
    mostrar('/panel/pagos-entrenadores');
    const { usuario, dialogo } = await abrir();
    await llenar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Revisar el pago' }));
    await usuario.click(await screen.findByRole('button', { name: 'Confirmar y registrar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(
      await screen.findByText('Pago registrado: S/ 1,200.00 a Mario Castro Vega (periodo noviembre 2026).'),
    ).toBeInTheDocument();
    const [cuerpo] = llamadas(api, RUTA_REGISTRAR) as Record<string, unknown>[];
    expect(cuerpo).toMatchObject({
      entrenadorId: ID_MARIO,
      periodo: '2026-11',
      monto: '1200',
      concepto: 'Sueldo de noviembre',
      origen: 'DESDE_CAJA',
    });
    expect(cuerpo?.['claveIdempotencia']).toMatch(UUID);
    // Nunca viaja la fecha, la academia, la caja, el método ni el estado: los fija la API.
    expect(Object.keys(cuerpo ?? {}).sort()).toEqual([
      'claveIdempotencia',
      'concepto',
      'entrenadorId',
      'monto',
      'origen',
      'periodo',
    ]);
    expect(await screen.findByRole('article', { name: 'Mario Castro Vega' })).toBeInTheDocument();
  });

  it('registra «Externo» con su fecha', async () => {
    const api = servidor({ extra: { [RUTA_REGISTRAR]: () => ({ estado: 201, cuerpo: { pagoEntrenador: EXTERNO } }) } });
    mostrar('/panel/pagos-entrenadores');
    const { usuario, dialogo } = await abrir();
    await llenar(usuario, dialogo, { monto: '800.5', concepto: 'Adelanto' });
    await usuario.click(within(dialogo).getByRole('radio', { name: /Externo/ }));
    fireEvent.change(within(dialogo).getByLabelText('Fecha del pago'), { target: { value: '2026-11-05' } });
    await usuario.click(within(dialogo).getByRole('button', { name: 'Revisar el pago' }));
    const resumen = await screen.findByRole('dialog', { name: 'Confirmar el pago' });
    expect(within(resumen).getByText('05/11/2026')).toBeInTheDocument();
    expect(within(resumen).getByText('Externo')).toBeInTheDocument();
    await usuario.click(within(resumen).getByRole('button', { name: 'Confirmar y registrar' }));
    await waitFor(() => expect(llamadas(api, RUTA_REGISTRAR)).toHaveLength(1));
    expect(llamadas(api, RUTA_REGISTRAR)[0]).toMatchObject({
      origen: 'EXTERNO',
      fechaPago: '2026-11-05',
      monto: '800.5',
    });
  });

  it('un doble clic en «Confirmar y registrar» envía una sola vez', async () => {
    let liberar: () => void = () => undefined;
    const espera = new Promise<void>((resolver) => {
      liberar = resolver;
    });
    const api = servidor({
      extra: {
        [RUTA_REGISTRAR]: async () => {
          await espera;
          return { estado: 201, cuerpo: { pagoEntrenador: DESDE_CAJA } };
        },
      },
    });
    mostrar('/panel/pagos-entrenadores');
    const { usuario, dialogo } = await abrir();
    await llenar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Revisar el pago' }));
    const confirmar = await screen.findByRole('button', { name: 'Confirmar y registrar' });
    await usuario.dblClick(confirmar);
    liberar();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(llamadas(api, RUTA_REGISTRAR)).toHaveLength(1);
  });

  it('avisa, sin impedir otro pago, si el entrenador ya tiene uno cancelado del mismo periodo (DR-6)', async () => {
    const api = servidor({
      extra: {
        [`${RUTA_LISTA}?entrenadorId=${ID_MARIO}&desde=2026-11&hasta=2026-11`]: () => ({
          estado: 200,
          cuerpo: {
            desde: '2026-11',
            hasta: '2026-11',
            pagos: [DESDE_CAJA, { ...DESDE_CAJA, id: P4, estado: 'ANULADO' }],
          },
        }),
      },
    });
    mostrar('/panel/pagos-entrenadores');
    const { usuario, dialogo } = await abrir();
    await usuario.selectOptions(await within(dialogo).findByLabelText('Entrenador'), ID_MARIO);
    expect(within(dialogo).queryByText(/ya tiene/)).not.toBeInTheDocument();
    fireEvent.change(within(dialogo).getByLabelText('Periodo (mes y año)'), { target: { value: '2026-11' } });
    expect(
      await within(dialogo).findByText(
        /Mario Castro Vega ya tiene 1 pago del periodo noviembre 2026 \(S\/ 1,200\.00\)/,
      ),
    ).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Revisar el pago' })).toBeEnabled();
    expect(llamadas(api, `${RUTA_LISTA}?entrenadorId=${ID_MARIO}&desde=2026-11&hasta=2026-11`)).toHaveLength(1);
  });

  it.each([
    [
      'SIN_CAJA_ABIERTA',
      error('SIN_CAJA_ABIERTA', 409),
      'No hay caja abierta. Abre tu caja para pagar desde caja o registra el pago como «Externo».',
    ],
    [
      'CAJA_DE_OTRO_DIA',
      error('CAJA_DE_OTRO_DIA', 409, { fecha: '2026-12-06' }),
      /Tu caja abierta es del 06\/12: solo se puede cerrar\./,
    ],
    [
      'EFECTIVO_INSUFICIENTE',
      error('EFECTIVO_INSUFICIENTE', 409, { disponible: '500.00' }),
      /No hay tanto efectivo en la caja: solo hay S\/ 500\.00\./,
    ],
    [
      'ENTRENADOR_NO_VALIDO',
      error('ENTRENADOR_NO_VALIDO', 409),
      'Ese usuario ya no es un entrenador de tu academia. Elige otro de la lista.',
    ],
  ])(
    'el error %s vuelve al formulario con un mensaje claro y no cierra el diálogo',
    async (_codigo, respuesta, mensaje) => {
      servidor({ extra: { [RUTA_REGISTRAR]: () => respuesta } });
      mostrar('/panel/pagos-entrenadores');
      const { usuario, dialogo } = await abrir();
      await llenar(usuario, dialogo);
      await usuario.click(within(dialogo).getByRole('button', { name: 'Revisar el pago' }));
      await usuario.click(await screen.findByRole('button', { name: 'Confirmar y registrar' }));
      const otra = await screen.findByRole('dialog', { name: 'Registrar pago' });
      expect(await within(otra).findByRole('alert')).toHaveTextContent(mensaje);
      expect(within(otra).getByLabelText('Monto (S/)')).toHaveValue('1200');
    },
  );

  it('un reintento reutiliza la clave del envío, aunque se cambie el origen', async () => {
    let intentos = 0;
    const api = servidor({
      extra: {
        [RUTA_REGISTRAR]: () => {
          intentos += 1;
          return intentos === 1 ? error('SIN_CAJA_ABIERTA', 409) : { estado: 201, cuerpo: { pagoEntrenador: EXTERNO } };
        },
      },
    });
    mostrar('/panel/pagos-entrenadores');
    const { usuario, dialogo } = await abrir();
    await llenar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Revisar el pago' }));
    await usuario.click(await screen.findByRole('button', { name: 'Confirmar y registrar' }));
    const otra = await screen.findByRole('dialog', { name: 'Registrar pago' });
    await within(otra).findByRole('alert');
    await usuario.click(within(otra).getByRole('radio', { name: /Externo/ }));
    // El mensaje del intento anterior ya no vale.
    expect(within(otra).queryByText(/No hay caja abierta\. Abre tu caja/)).not.toBeInTheDocument();
    await usuario.click(within(otra).getByRole('button', { name: 'Revisar el pago' }));
    await usuario.click(await screen.findByRole('button', { name: 'Confirmar y registrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const [primero, segundo] = llamadas(api, RUTA_REGISTRAR) as Record<string, unknown>[];
    expect(segundo?.['claveIdempotencia']).toBe(primero?.['claveIdempotencia']);
    expect(segundo).toMatchObject({ origen: 'EXTERNO', fechaPago: '2026-12-07' });
  });

  it('un 400 con campo se muestra en su campo', async () => {
    servidor({
      extra: {
        [RUTA_REGISTRAR]: () =>
          error('SOLICITUD_INVALIDA', 400, {
            errores: [{ campo: 'periodo', mensaje: 'El periodo no puede pasar del mes siguiente.' }],
          }),
      },
    });
    mostrar('/panel/pagos-entrenadores');
    const { usuario, dialogo } = await abrir();
    await llenar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Revisar el pago' }));
    await usuario.click(await screen.findByRole('button', { name: 'Confirmar y registrar' }));
    const otra = await screen.findByRole('dialog', { name: 'Registrar pago' });
    expect(await within(otra).findByText('El periodo no puede pasar del mes siguiente.')).toBeInTheDocument();
    expect(within(otra).getByLabelText('Periodo (mes y año)')).toHaveAttribute('aria-invalid', 'true');
  });

  it('CLAVE_YA_USADA cierra el diálogo, actualiza la lista y lo dice', async () => {
    const api = servidor({ extra: { [RUTA_REGISTRAR]: () => error('CLAVE_YA_USADA', 409) } });
    mostrar('/panel/pagos-entrenadores');
    const { usuario, dialogo } = await abrir();
    await llenar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Revisar el pago' }));
    await usuario.click(await screen.findByRole('button', { name: 'Confirmar y registrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(
      await screen.findByText(
        'Ese envío ya se había registrado con otros datos. Actualizamos la lista: revisa cómo quedó.',
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(llamadas(api, RUTA_LISTA).length).toBeGreaterThan(1));
  });
});

describe('«Anular» (criterio 23 d)', () => {
  async function abrir() {
    const usuario = userEvent.setup();
    await usuario.click(
      await screen.findByRole('button', { name: 'Anular el pago de Mario Castro Vega del periodo noviembre 2026' }),
    );
    const dialogo = await screen.findByRole('dialog', { name: 'Anular pago' });
    return { usuario, dialogo };
  }

  it('pide un motivo y no envía nada si falta', async () => {
    const api = servidor();
    mostrar('/panel/pagos-entrenadores');
    const { usuario, dialogo } = await abrir();
    expect(within(dialogo).getByText(/su egreso se queda en ella/)).toBeInTheDocument();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Confirmar anulación' }));
    expect(within(dialogo).getByLabelText('Motivo de la anulación')).toHaveAttribute('aria-invalid', 'true');
    expect(llamadas(api, RUTA_ANULAR)).toHaveLength(0);
  });

  it('anula con el motivo, cierra el diálogo, avisa y actualiza la lista', async () => {
    let estado = DESDE_CAJA;
    const api = servidor({
      extra: {
        [RUTA_LISTA]: () => ({ estado: 200, cuerpo: lista([estado]) }),
        [RUTA_ANULAR]: () => {
          estado = pago({
            estado: 'ANULADO',
            anulacion: { anuladoPor: ROSA, anuladoEn: '2026-12-07T15:00:00.000Z', motivo: 'Monto equivocado' },
          });
          return { estado: 200, cuerpo: { pagoEntrenador: estado } };
        },
      },
    });
    mostrar('/panel/pagos-entrenadores');
    const { usuario, dialogo } = await abrir();
    await usuario.type(within(dialogo).getByLabelText('Motivo de la anulación'), '  Monto equivocado ');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Confirmar anulación' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(
      await screen.findByText('Pago anulado: S/ 1,200.00 a Mario Castro Vega (periodo noviembre 2026).'),
    ).toBeInTheDocument();
    expect(llamadas(api, RUTA_ANULAR)).toEqual([{ motivo: 'Monto equivocado' }]);
    const articulo = within(await screen.findByRole('article', { name: 'Mario Castro Vega' }));
    expect(await articulo.findByText('Anulado')).toBeInTheDocument();
    expect(articulo.queryByRole('button', { name: /Anular/ })).not.toBeInTheDocument();
  });

  it('si el pago ya no existe (404) lo dice y no deja confirmar otra vez', async () => {
    servidor({ extra: { [RUTA_ANULAR]: () => error('NO_ENCONTRADO', 404) } });
    mostrar('/panel/pagos-entrenadores');
    const { usuario, dialogo } = await abrir();
    await usuario.type(within(dialogo).getByLabelText('Motivo de la anulación'), 'Monto equivocado');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Confirmar anulación' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(
      'Ese pago ya no existe o no es de tu academia. Actualizamos la lista.',
    );
    expect(within(dialogo).getByRole('button', { name: 'Confirmar anulación' })).toBeDisabled();
  });
});

describe('/panel/mis-pagos (criterio 24)', () => {
  const MIO = {
    id: P1,
    periodo: '2026-11',
    monto: '1200.00',
    fechaPago: '2026-12-07',
    concepto: 'Sueldo de noviembre',
    estado: 'CANCELADO',
  };
  const MIO_ANULADO = {
    id: P2,
    periodo: '2026-10',
    monto: '800.50',
    fechaPago: '2026-11-05',
    concepto: 'Adelanto',
    estado: 'ANULADO',
  };

  function servidorDelEntrenador(pagos: unknown[]) {
    return simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ENTRENADOR') }),
      [RUTA_MIS_PAGOS]: () => ({ estado: 200, cuerpo: { pagos } }),
    });
  }

  it('lista los pagos con periodo, fecha, concepto, monto y estado, en solo lectura', async () => {
    servidorDelEntrenador([MIO, MIO_ANULADO]);
    mostrar('/panel/mis-pagos');
    const lista = await screen.findByRole('list', { name: 'Mis pagos' });
    const [cancelado, anulado] = within(lista).getAllByRole('listitem') as [HTMLElement, HTMLElement];
    expect(within(cancelado).getByText('Sueldo de noviembre')).toBeInTheDocument();
    expect(within(cancelado).getByText(/Periodo noviembre 2026 · Pagado el 07\/12\/2026/)).toBeInTheDocument();
    expect(within(cancelado).getByText('Cancelado')).toBeInTheDocument();
    expect(within(cancelado).getByText('S/ 1,200.00')).not.toHaveClass('line-through');
    expect(within(anulado).getByText('Anulado')).toBeInTheDocument();
    expect(within(anulado).getByText('S/ 800.50')).toHaveClass('line-through');
    // Sin formularios ni botones de acción, y sin origen, quién lo registró ni motivo (DR-11).
    expect(within(screen.getByRole('main')).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(lista.textContent).not.toMatch(/caja|externo|registró|motivo/i);
  });

  it('sin pagos, lo dice', async () => {
    servidorDelEntrenador([]);
    mostrar('/panel/mis-pagos');
    expect(await screen.findByText('Todavía no tienes pagos registrados.')).toBeInTheDocument();
  });

  it('si no carga, lo dice y deja reintentar', async () => {
    let falla = true;
    simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ENTRENADOR') }),
      [RUTA_MIS_PAGOS]: () => (falla ? { estado: 500 } : { estado: 200, cuerpo: { pagos: [MIO] } }),
    });
    mostrar('/panel/mis-pagos');
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron cargar tus pagos.');
    falla = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Sueldo de noviembre')).toBeInTheDocument();
  });
});
