import { act, screen, waitFor, within } from '@testing-library/react';
import { periodoDeMeses } from '@aquagestion/contratos';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, type Manejador, mostrar, rutaActual, sesionDe, simularApi } from '../../pruebas-api';

// spec 021b, criterio 84 (pruebas no protegidas): el inicio de recepción de `/panel` (criterios 51 a 59). Quién lo ve, las peticiones exactas,
// los cuatro estados de la caja, las sumas en céntimos, los topes de 200, el desglose de las solicitudes, los errores por bloque y que no
// muestre datos personales ni repita el nombre. jsdom no aplica CSS: el ancho amplio, la entrada y el desborde se prueban en
// `e2e/pruebas/diseno.spec.ts`. La API se simula.

type Rol = 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO';

const NOMBRE_ACADEMIA = 'Academia de Natación Los Delfines';
const MI_ACADEMIA = { academia: { nombre: NOMBRE_ACADEMIA, nombreCorto: 'delfines', telefono: null } };
const ID_CAJA = 'c0000000-0000-4000-8000-000000000001';
const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const PLAN = 'b1111111-1111-4111-8111-111111111111';
const CLASE = 'c1111111-1111-4111-8111-111111111111';

// Lunes 7/12/2026 10:00 en Lima.
const AHORA = new Date('2026-12-07T15:00:00.000Z');
// 7/12/2026 08:02 en Lima.
const ABIERTA_EN = '2026-12-07T13:02:00.000Z';

const RUTA_CAJA = 'GET /api/cajas/actual';
const RUTA_PAGOS = 'GET /api/pagos/pendientes';
const RUTA_SOLICITUDES = 'GET /api/solicitudes?estado=ACTIVAS';

/** Un uuid válido para el contrato, distinto por número. */
function uuid(n: number): string {
  return `${n.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
}

const CERO = '0.00';
const LUCIA = { id: ID_YO, nombres: 'Rosa', apellidos: 'Quispe Mamani' };

function resumenDe(ingresos: { efectivo?: string; yape?: string; transferencia?: string } = {}) {
  const todos = { efectivo: CERO, yape: CERO, transferencia: CERO, ...ingresos };
  return {
    ingresos: todos,
    egresos: { efectivo: CERO },
    esperado: { ...todos },
    ultimoMovimiento: 0,
  };
}

function movimiento(numero: number, tipo: 'INGRESO' | 'EGRESO', metodo = 'EFECTIVO') {
  return {
    id: uuid(1000 + numero),
    numero,
    tipo,
    concepto: tipo === 'INGRESO' ? 'MENSUALIDAD' : 'EGRESO_MENOR',
    metodo,
    monto: '10.00',
    descripcion: tipo === 'EGRESO' ? 'Compra de tizas' : null,
    comprobante: null,
    alumno: tipo === 'INGRESO' ? { id: uuid(2000), nombres: 'Valeria', apellidos: 'Pinto Soto' } : null,
    registradoPor: LUCIA,
    registradoEn: '2026-12-07T14:00:00.000Z',
  };
}

function caja(extra: Record<string, unknown> = {}) {
  return {
    id: ID_CAJA,
    fecha: '2026-12-07',
    estado: 'ABIERTA',
    deOtroDia: false,
    montoInicial: '100.00',
    abiertaPor: LUCIA,
    abiertaEn: ABIERTA_EN,
    resumen: resumenDe(),
    movimientos: [],
    cierres: [],
    ...extra,
  };
}

/** Una caja abierta de hoy con estos ingresos por método y tantos movimientos de ingreso como se pidan. */
function cajaConIngresos(
  ingresos: { efectivo?: string; yape?: string; transferencia?: string },
  cantidad = 0,
  extra: Record<string, unknown> = {},
) {
  return caja({
    resumen: resumenDe(ingresos),
    movimientos: Array.from({ length: cantidad }, (_, i) => movimiento(i + 1, 'INGRESO')),
    ...extra,
  });
}

function pendiente(n = 1, extra: Record<string, unknown> = {}) {
  return {
    id: uuid(3000 + n),
    metodo: 'YAPE',
    monto: '88.00',
    numeroOperacion: `OP-${n}-9988`,
    fechaOperacion: '2026-12-07',
    enviadoEn: '2026-12-07T14:30:00.000Z',
    solicitud: { id: uuid(4000 + n), codigo: `AQ-${n}F3K9X` },
    cliente: { nombres: `Persona${n}`, apellidos: `Apellido${n} Segundo`, dni: '45678912' },
    periodo: periodoDeMeses('2026-12'),
    mesTerminado: false,
    ...extra,
  };
}

function solicitud(n = 1, estado = 'PENDIENTE_PAGO') {
  return {
    id: uuid(5000 + n),
    codigo: `AQ-${n}7F3K9`,
    estado,
    creadaEn: '2026-12-06T15:00:00.000Z',
    reservaVenceEn: estado === 'PENDIENTE_PAGO' ? '2026-12-08T20:30:00.000Z' : null,
    nombres: `Solicitante${n}`,
    apellidos: 'Prado Quispe',
    dni: '71234567',
    telefono: '987654321',
    menorDeEdad: false,
    plan: { id: PLAN, nombre: 'Plan 3 veces' },
    clases: [{ id: CLASE, nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
    periodo: periodoDeMeses('2026-12'),
    clasesTotales: 5,
    monto: '88.00',
    ajuste: null,
    pago: null,
  };
}

interface Opciones {
  rol?: Rol;
  caja?: unknown;
  pagos?: unknown[];
  solicitudes?: unknown[];
  extra?: Record<string, Manejador>;
}

function servidor({
  rol = 'SECRETARIA',
  caja: cajaActual = caja(),
  pagos = [],
  solicitudes = [],
  extra = {},
}: Opciones = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol, { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({ estado: 200, cuerpo: MI_ACADEMIA }),
    [RUTA_CAJA]: () => ({ estado: 200, cuerpo: { caja: cajaActual } }),
    [RUTA_PAGOS]: () => ({ estado: 200, cuerpo: { pagos } }),
    [RUTA_SOLICITUDES]: () => ({ estado: 200, cuerpo: { solicitudes } }),
    ...extra,
  });
}

/** El bloque con ese nombre, ya sin su texto de carga (al terminar de cargar el bloque se vuelve a dibujar, así que se pide otra vez). */
async function bloque(nombre: string | RegExp) {
  await screen.findByRole('region', { name: nombre });
  await waitFor(() => expect(screen.getByRole('region', { name: nombre }).textContent).not.toMatch(/Cargando/));
  return screen.getByRole('region', { name: nombre });
}

/** Espera a que los tres bloques hayan terminado de cargar. */
async function bloquesCargados() {
  const caja = await bloque(/^Caja (de hoy|del )/);
  const comprobantes = await bloque('Comprobantes por verificar');
  const solicitudes = await bloque('Solicitudes activas');
  await waitFor(() => expect(screen.queryByText(/^Cargando/)).not.toBeInTheDocument());
  return { caja, comprobantes, solicitudes };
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

describe('quién lo ve (criterio 51)', () => {
  it.each(['ADMIN', 'SECRETARIA'] as const)(
    '%s ve los tres bloques, cada uno con su encabezado de segundo nivel, debajo de la sección de la cuenta',
    async (rol) => {
      servidor({ rol });
      mostrar('/panel');
      const { caja: bloqueCaja, comprobantes, solicitudes } = await bloquesCargados();
      for (const [region, titulo] of [
        [bloqueCaja, 'Caja de hoy'],
        [comprobantes, 'Comprobantes por verificar'],
        [solicitudes, 'Solicitudes activas'],
      ] as const) {
        expect(within(region).getByRole('heading', { level: 2, name: titulo })).toBeInTheDocument();
      }
      // El `h1` de la cuenta va antes que los bloques.
      const h1 = screen.getByRole('heading', { level: 1 });
      expect(h1.compareDocumentPosition(bloqueCaja) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    },
  );

  it.each(['ENTRENADOR', 'ALUMNO'] as const)(
    '%s no ve ningún bloque del resumen, ni la línea de la fecha, y no pide nada de la caja, los pagos ni las solicitudes',
    async (rol) => {
      const api = servidor({ rol });
      mostrar('/panel');
      await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' });
      await new Promise((resolver) => setTimeout(resolver, 50));
      expect(screen.queryByRole('region', { name: 'Caja de hoy' })).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Comprobantes por verificar' })).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Solicitudes activas' })).not.toBeInTheDocument();
      expect(screen.queryByText(/^Hoy es /)).not.toBeInTheDocument();
      for (const ruta of [RUTA_CAJA, RUTA_PAGOS, RUTA_SOLICITUDES]) {
        expect(llamadas(api, ruta), ruta).toHaveLength(0);
      }
    },
  );

  it('conserva la sección de la cuenta: el nombre en el h1, «Rol», «Academia» y «Cambiar contraseña»', async () => {
    servidor({ rol: 'ADMIN' });
    mostrar('/panel');
    await bloquesCargados();
    const principal = within(screen.getByRole('main'));
    expect(principal.getByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' })).toBeInTheDocument();
    expect(principal.getByText('Rol').nextElementSibling).toHaveTextContent('Administrador');
    expect(principal.getByText('Academia').nextElementSibling).toHaveTextContent(NOMBRE_ACADEMIA);
    expect(principal.getByRole('link', { name: 'Cambiar contraseña' })).toBeInTheDocument();
  });
});

describe('peticiones del inicio (criterio 57)', () => {
  it.each(['ADMIN', 'SECRETARIA'] as const)(
    '%s en /panel pide la sesión, mi academia, la caja actual, los pagos pendientes y las solicitudes activas, una vez cada una (el administrador suma los indicadores de la 032)',
    async (rol) => {
      const api = servidor({ rol });
      mostrar('/panel');
      await bloquesCargados();
      // Se deja pasar el tiempo para que cualquier consulta periódica o repetida tuviera ocasión de salir.
      await new Promise((resolver) => setTimeout(resolver, 50));
      const pedidas = api.mock.calls.map(([url, opciones]) => `${opciones?.method ?? 'GET'} ${url}`);
      // spec 032, criterio 16: el administrador pide además `GET /api/dashboard`, una sola vez; la secretaria no.
      expect([...new Set(pedidas)].sort()).toEqual(
        [
          'GET /api/cajas/actual',
          ...(rol === 'ADMIN' ? ['GET /api/dashboard'] : []),
          // spec 049, criterio 20: el consumo del límite de alumnos, para los dos.
          'GET /api/limite-alumnos',
          'GET /api/mi-academia',
          'GET /api/pagos/pendientes',
          'GET /api/sesion',
          'GET /api/solicitudes?estado=ACTIVAS',
        ].sort(),
      );
      if (rol === 'ADMIN') expect(llamadas(api, 'GET /api/dashboard')).toHaveLength(1);
      for (const ruta of [RUTA_CAJA, RUTA_PAGOS, RUTA_SOLICITUDES, 'GET /api/mi-academia']) {
        expect(llamadas(api, ruta), ruta).toHaveLength(1);
      }
    },
  );

  // spec 021c, criterio 116 (criterio 96): el inicio del Entrenador suma `GET /api/mi-horario` («Tus clases de hoy»); sigue sin pedir nada de
  // recepción (caja, pagos ni solicitudes). Se amplía lo esperado y se conserva la comprobación de que no pide las rutas de recepción.
  it('el Entrenador en /panel pide la sesión, mi academia y su horario, y nada de recepción', async () => {
    const api = servidor({ rol: 'ENTRENADOR' });
    mostrar('/panel');
    await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' });
    await new Promise((resolver) => setTimeout(resolver, 50));
    const pedidas = new Set(api.mock.calls.map(([url, opciones]) => `${opciones?.method ?? 'GET'} ${url}`));
    // spec 035a, criterio 22 c: el inicio del entrenador suma «Mi QR».
    expect([...pedidas].sort()).toEqual([
      'GET /api/mi-academia',
      'GET /api/mi-horario',
      'GET /api/mi-horario/qr',
      'GET /api/sesion',
    ]);
    for (const ruta of [RUTA_CAJA, RUTA_PAGOS, RUTA_SOLICITUDES]) expect(pedidas.has(ruta), ruta).toBe(false);
  });
});

describe('la sección de la cuenta con el resumen (criterio 52)', () => {
  it('suma la fecha de hoy en Lima, en español y sin saludo; el nombre solo está en el h1', async () => {
    servidor({ rol: 'SECRETARIA', pagos: [pendiente(1)], solicitudes: [solicitud(1)] });
    mostrar('/panel');
    await bloquesCargados();
    const principal = screen.getByRole('main');
    expect(within(principal).getByText('Hoy es lunes 7 de diciembre de 2026')).toBeInTheDocument();
    expect(principal.textContent).not.toMatch(/Buenos|Buenas|Hola|Bienvenid/i);
    // Ningún texto con el nombre del usuario fuera del h1.
    const h1 = within(principal).getByRole('heading', { level: 1 });
    const fueraDelH1 = principal.textContent.replace(h1.textContent, '');
    expect(fueraDelH1).not.toMatch(/Rosa|Quispe|Mamani/);
    // Ni el nombre de la academia se repite: solo está en «Academia».
    expect(within(principal).getAllByText(NOMBRE_ACADEMIA)).toHaveLength(1);
  });

  it('la fecha cambia sola a medianoche y la caja de ayer, que la API aún marca de hoy, pasa a «Caja del 07/12/2026»', async () => {
    vi.setSystemTime(new Date('2026-12-08T04:59:00.000Z')); // 7/12/2026 23:59 en Lima
    servidor({ caja: cajaConIngresos({ efectivo: '10.00' }, 1) });
    mostrar('/panel');
    expect(await bloque('Caja de hoy')).toBeInTheDocument();
    expect(screen.getByText('Hoy es lunes 7 de diciembre de 2026')).toBeInTheDocument();

    vi.setSystemTime(new Date('2026-12-08T05:01:00.000Z')); // 8/12/2026 00:01 en Lima
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(await bloque('Caja del 07/12/2026')).toBeInTheDocument();
    expect(screen.getByText('Hoy es martes 8 de diciembre de 2026')).toBeInTheDocument();
    expect(screen.getByText('Sigue abierta: ciérrala antes de abrir la de hoy.')).toBeInTheDocument();
  });
});

describe('bloque de la caja (criterio 54)', () => {
  it('con la caja abierta de hoy: insignia «Abierta», hora de apertura en Lima, ingresos sumados, su cantidad y una barra por método', async () => {
    servidor({
      caja: caja({
        resumen: resumenDe({ efectivo: '42.00', yape: '88.00', transferencia: '120.00' }),
        // Tres ingresos y un egreso: el egreso no cuenta en «ingresos».
        movimientos: [
          movimiento(1, 'INGRESO'),
          movimiento(2, 'INGRESO', 'YAPE'),
          movimiento(3, 'INGRESO', 'TRANSFERENCIA'),
          movimiento(4, 'EGRESO'),
        ],
      }),
    });
    mostrar('/panel');
    const region = within(await bloque('Caja de hoy'));
    expect(region.getByText('Abierta')).toBeInTheDocument();
    expect(region.queryByText('Cerrada')).not.toBeInTheDocument();
    expect(region.getByText('desde las 08:02')).toBeInTheDocument();
    expect(region.getByText('Ingresos')).toBeInTheDocument();
    expect(region.getByText('S/ 250.00')).toBeInTheDocument();
    expect(region.getByText('3 ingresos')).toBeInTheDocument();

    // Efectivo, Yape y Transferencia, en ese orden; el monto en texto y el relleno igual a su parte del total.
    const barras = region.getAllByRole('progressbar');
    expect(barras.map((b) => b.getAttribute('aria-label'))).toEqual(['Efectivo', 'Yape', 'Transferencia']);
    expect(barras.map((b) => b.getAttribute('aria-valuenow'))).toEqual(['17', '35', '48']);
    for (const monto of ['S/ 42.00', 'S/ 88.00', 'S/ 120.00']) expect(region.getByText(monto)).toBeInTheDocument();
    expect(region.getByRole('link', { name: 'Ver la caja' })).toHaveAttribute('href', '/panel/caja');
  });

  it('«1 ingreso» en singular', async () => {
    servidor({ caja: cajaConIngresos({ efectivo: '15.00' }, 1) });
    mostrar('/panel');
    const region = within(await bloque('Caja de hoy'));
    expect(region.getByText('1 ingreso')).toBeInTheDocument();
    expect(region.getAllByText('S/ 15.00')).toHaveLength(2); // el total y la barra de efectivo
  });

  it('con ingresos solo en efectivo, Yape y transferencia quedan en 0 % con «S/ 0.00»', async () => {
    servidor({ caja: cajaConIngresos({ efectivo: '60.00' }, 2) });
    mostrar('/panel');
    const region = within(await bloque('Caja de hoy'));
    expect(region.getAllByRole('progressbar').map((b) => b.getAttribute('aria-valuenow'))).toEqual(['100', '0', '0']);
    expect(region.getAllByText('S/ 0.00')).toHaveLength(2);
    expect(region.getByText('2 ingresos')).toBeInTheDocument();
  });

  it('recién abierta y sin movimientos: total «S/ 0.00», «0 ingresos» y las tres barras en 0 %', async () => {
    servidor({ caja: caja() });
    mostrar('/panel');
    const region = within(await bloque('Caja de hoy'));
    expect(region.getByText('0 ingresos')).toBeInTheDocument();
    // El total y las tres barras.
    expect(region.getAllByText('S/ 0.00')).toHaveLength(4);
    expect(region.getAllByRole('progressbar').map((b) => b.getAttribute('aria-valuenow'))).toEqual(['0', '0', '0']);
  });

  it('suma en céntimos: 0.10 + 0.20 es S/ 0.30, sin coma flotante, y las partes son 0, 33 y 67', async () => {
    servidor({ caja: cajaConIngresos({ efectivo: '0.00', yape: '0.10', transferencia: '0.20' }, 2) });
    mostrar('/panel');
    const region = within(await bloque('Caja de hoy'));
    expect(region.getByText('S/ 0.30')).toBeInTheDocument();
    expect(region.queryByText(/0\.30000/)).not.toBeInTheDocument();
    expect(region.getAllByRole('progressbar').map((b) => b.getAttribute('aria-valuenow'))).toEqual(['0', '33', '67']);
  });

  it('montos de más de 99 999: la suma conserva los céntimos y se escribe con separador de miles', async () => {
    servidor({ caja: cajaConIngresos({ efectivo: '123456.78', yape: '99999.99', transferencia: '0.03' }, 3) });
    mostrar('/panel');
    const region = within(await bloque('Caja de hoy'));
    expect(region.getByText('S/ 223,456.80')).toBeInTheDocument();
    expect(region.getByText('S/ 123,456.78')).toBeInTheDocument();
    expect(region.getByText('S/ 99,999.99')).toBeInTheDocument();
    expect(region.getByText('S/ 0.03')).toBeInTheDocument();
    expect(region.getAllByRole('progressbar').map((b) => b.getAttribute('aria-valuenow'))).toEqual(['55', '45', '0']);
  });

  it('con la caja cerrada de hoy: insignia «Cerrada», la frase y sus ingresos, con «Ver la caja»', async () => {
    servidor({ caja: cajaConIngresos({ efectivo: '30.00', yape: '20.00' }, 2, { estado: 'CERRADA' }) });
    mostrar('/panel');
    const region = within(await bloque('Caja de hoy'));
    expect(region.getByText('Cerrada')).toBeInTheDocument();
    expect(region.queryByText('Abierta')).not.toBeInTheDocument();
    expect(region.getByText('Tu caja de hoy ya está cerrada.')).toBeInTheDocument();
    expect(region.getByText('S/ 50.00')).toBeInTheDocument();
    expect(region.getAllByRole('progressbar')).toHaveLength(3);
    expect(region.getByRole('link', { name: 'Ver la caja' })).toHaveAttribute('href', '/panel/caja');
  });

  it('con la caja abierta de otro día: «Caja del DD/MM/AAAA», la frase de atención, sus ingresos y «Ver la caja»', async () => {
    servidor({
      caja: cajaConIngresos({ efectivo: '10.00', yape: '5.00' }, 2, {
        fecha: '2026-12-05',
        deOtroDia: true,
        abiertaEn: '2026-12-05T13:00:00.000Z',
      }),
    });
    mostrar('/panel');
    const region = within(await bloque('Caja del 05/12/2026'));
    expect(screen.queryByRole('region', { name: 'Caja de hoy' })).not.toBeInTheDocument();
    expect(region.getByText('Sigue abierta: ciérrala antes de abrir la de hoy.')).toBeInTheDocument();
    expect(region.getByText('S/ 15.00')).toBeInTheDocument();
    expect(region.getAllByRole('progressbar')).toHaveLength(3);
    expect(region.getByRole('link', { name: 'Ver la caja' })).toHaveAttribute('href', '/panel/caja');
    expect(region.queryByRole('link', { name: 'Abrir tu caja' })).not.toBeInTheDocument();
  });

  it('una caja de un día anterior que la API aún no marca «deOtroDia» se trata como de otro día', async () => {
    servidor({ caja: cajaConIngresos({ efectivo: '10.00' }, 1, { fecha: '2026-12-04', deOtroDia: false }) });
    mostrar('/panel');
    const region = within(await bloque('Caja del 04/12/2026'));
    expect(region.getByText('Sigue abierta: ciérrala antes de abrir la de hoy.')).toBeInTheDocument();
  });

  it('sin caja: «Todavía no abriste tu caja de hoy.» y «Abrir tu caja», sin barras ni ingresos', async () => {
    servidor({ caja: null });
    mostrar('/panel');
    const region = within(await bloque('Caja de hoy'));
    expect(region.getByText('Todavía no abriste tu caja de hoy.')).toBeInTheDocument();
    expect(region.getByRole('link', { name: 'Abrir tu caja' })).toHaveAttribute('href', '/panel/caja');
    expect(region.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(region.queryByText('Ingresos')).not.toBeInTheDocument();
    expect(region.queryByRole('link', { name: 'Ver la caja' })).not.toBeInTheDocument();
  });

  it('la caja de otro día ya cerrada cuenta como «sin caja de hoy»', async () => {
    servidor({
      caja: cajaConIngresos({ efectivo: '10.00' }, 1, { fecha: '2026-12-06', deOtroDia: true, estado: 'CERRADA' }),
    });
    mostrar('/panel');
    const region = within(await bloque('Caja de hoy'));
    expect(region.getByText('Todavía no abriste tu caja de hoy.')).toBeInTheDocument();
    expect(region.getByRole('link', { name: 'Abrir tu caja' })).toHaveAttribute('href', '/panel/caja');
    expect(screen.queryByRole('region', { name: /^Caja del / })).not.toBeInTheDocument();
  });
});

describe('bloque de comprobantes (criterio 55)', () => {
  it('sin comprobantes: «Ninguno por verificar», sin lista y con «Ir a la bandeja»', async () => {
    servidor({ pagos: [] });
    mostrar('/panel');
    const region = within(await bloque('Comprobantes por verificar'));
    expect(await region.findByText('Ninguno por verificar')).toBeInTheDocument();
    expect(region.queryByRole('list')).not.toBeInTheDocument();
    expect(region.getByRole('link', { name: 'Ir a la bandeja' })).toHaveAttribute('href', '/panel/pagos');
  });

  it('con uno: «1 por verificar» y su persona, su rótulo, su método y su monto', async () => {
    servidor({ pagos: [pendiente(1)] });
    mostrar('/panel');
    const region = within(await bloque('Comprobantes por verificar'));
    expect(await region.findByText('1 por verificar')).toBeInTheDocument();
    const lista = region.getByRole('list', { name: 'Comprobantes más antiguos' });
    const fila = within(within(lista).getByRole('listitem'));
    expect(fila.getByText('Persona1 Apellido1 Segundo')).toBeInTheDocument();
    expect(fila.getByText('AQ-1F3K9X')).toBeInTheDocument();
    expect(fila.getByText('Yape')).toBeInTheDocument();
    expect(fila.getByText('S/ 88.00')).toBeInTheDocument();
  });

  it('con siete: «7 por verificar» y solo los cinco primeros de la respuesta, en su orden', async () => {
    servidor({ pagos: [1, 2, 3, 4, 5, 6, 7].map((n) => pendiente(n)) });
    mostrar('/panel');
    const region = within(await bloque('Comprobantes por verificar'));
    expect(await region.findByText('7 por verificar')).toBeInTheDocument();
    const filas = within(region.getByRole('list', { name: 'Comprobantes más antiguos' })).getAllByRole('listitem');
    expect(filas).toHaveLength(5);
    expect(filas.map((fila) => within(fila).getAllByText(/^Persona\d/)[0]!.textContent)).toEqual([
      'Persona1 Apellido1 Segundo',
      'Persona2 Apellido2 Segundo',
      'Persona3 Apellido3 Segundo',
      'Persona4 Apellido4 Segundo',
      'Persona5 Apellido5 Segundo',
    ]);
    expect(region.queryByText(/Persona6/)).not.toBeInTheDocument();
    expect(region.queryByText(/Persona7/)).not.toBeInTheDocument();
  });

  it('con 200 (el tope de la bandeja) dice «200 o más por verificar» y sigue listando solo cinco', async () => {
    servidor({ pagos: Array.from({ length: 200 }, (_, i) => pendiente(i + 1)) });
    mostrar('/panel');
    const region = within(await bloque('Comprobantes por verificar'));
    expect(await region.findByText('200 o más por verificar')).toBeInTheDocument();
    expect(within(region.getByRole('list')).getAllByRole('listitem')).toHaveLength(5);
  });

  it('con 199 todavía dice el número exacto', async () => {
    servidor({ pagos: Array.from({ length: 199 }, (_, i) => pendiente(i + 1)) });
    mostrar('/panel');
    expect(
      await within(await bloque('Comprobantes por verificar')).findByText('199 por verificar'),
    ).toBeInTheDocument();
  });

  it('el rótulo es el mismo de la bandeja: código de la solicitud, renovación o clase particular, sin código', async () => {
    const renovacion = pendiente(2, {
      solicitud: null,
      periodo: periodoDeMeses('2026-11'),
      cliente: { nombres: 'Mario', apellidos: 'Rojas Díaz', dni: '71234567' },
    });
    const clase = pendiente(3, {
      solicitud: null,
      periodo: periodoDeMeses('2026-12'),
      cliente: { nombres: 'Valeria', apellidos: 'Mendoza Salas', dni: '20000001' },
      claseParticular: {
        id: uuid(6000),
        fecha: '2026-12-15',
        horaInicio: '10:00',
        horaFin: '11:00',
        entrenador: { nombres: 'Mario', apellidos: 'Castro Vega' },
      },
    });
    servidor({ pagos: [pendiente(1), renovacion, clase] });
    mostrar('/panel');
    const region = within(await bloque('Comprobantes por verificar'));
    expect(await region.findByText('3 por verificar')).toBeInTheDocument();
    expect(region.getByText('AQ-1F3K9X')).toBeInTheDocument();
    expect(region.getByText('Renovación de noviembre de 2026')).toBeInTheDocument();
    expect(region.getByText('Clase particular · 15/12/2026, 10:00 a 11:00')).toBeInTheDocument();
  });

  it('no muestra el DNI, el número de operación ni la imagen, y no tiene botones de aprobar o rechazar', async () => {
    servidor({ pagos: [pendiente(1), pendiente(2)] });
    mostrar('/panel');
    const region = within(await bloque('Comprobantes por verificar'));
    await region.findByText('2 por verificar');
    const texto = (await bloque('Comprobantes por verificar')).textContent ?? '';
    expect(texto).not.toContain('45678912');
    expect(texto).not.toContain('OP-1-9988');
    expect(texto).not.toContain('OP-2-9988');
    expect(region.queryByRole('img')).not.toBeInTheDocument();
    expect(region.queryAllByRole('button')).toEqual([]);
    expect(region.queryByRole('link', { name: /Aprobar|Rechazar|Ver el comprobante/ })).not.toBeInTheDocument();
  });
});

describe('bloque de solicitudes (criterio 56)', () => {
  it('sin solicitudes activas: «Ninguna activa», sin desglose y con «Ir a las solicitudes»', async () => {
    servidor({ solicitudes: [] });
    mostrar('/panel');
    const region = within(await bloque('Solicitudes activas'));
    expect(await region.findByText('Ninguna activa')).toBeInTheDocument();
    expect(region.queryByText(/por cobrar|en verificación|con pago rechazado/)).not.toBeInTheDocument();
    expect(region.getByRole('link', { name: 'Ir a las solicitudes' })).toHaveAttribute('href', '/panel/solicitudes');
  });

  it('con una: «1 activa»', async () => {
    servidor({ solicitudes: [solicitud(1)] });
    mostrar('/panel');
    const region = within(await bloque('Solicitudes activas'));
    expect(await region.findByText('1 activa')).toBeInTheDocument();
    expect(region.getByText('1 por cobrar')).toBeInTheDocument();
  });

  it('con cinco: «5 activas»', async () => {
    servidor({ solicitudes: [1, 2, 3, 4, 5].map((n) => solicitud(n)) });
    mostrar('/panel');
    expect(await within(await bloque('Solicitudes activas')).findByText('5 activas')).toBeInTheDocument();
  });

  it('con 200 (el tope de la lista) dice «200 o más activas»; con 199, el número exacto', async () => {
    servidor({ solicitudes: Array.from({ length: 200 }, (_, i) => solicitud(i + 1)) });
    const { unmount } = mostrar('/panel');
    expect(await within(await bloque('Solicitudes activas')).findByText('200 o más activas')).toBeInTheDocument();
    unmount();

    servidor({ solicitudes: Array.from({ length: 199 }, (_, i) => solicitud(i + 1)) });
    mostrar('/panel');
    expect(await within(await bloque('Solicitudes activas')).findByText('199 activas')).toBeInTheDocument();
  });

  it('el desglose va en el orden por cobrar, en verificación y con pago rechazado, y solo con los estados que tienen alguna', async () => {
    servidor({
      solicitudes: [
        solicitud(1, 'PAGO_RECHAZADO'),
        solicitud(2, 'EN_VERIFICACION'),
        solicitud(3, 'PENDIENTE_PAGO'),
        solicitud(4, 'PENDIENTE_PAGO'),
        solicitud(5, 'PENDIENTE_PAGO'),
        solicitud(6, 'EN_VERIFICACION'),
      ],
    });
    mostrar('/panel');
    const region = await bloque('Solicitudes activas');
    expect(await within(region).findByText('6 activas')).toBeInTheDocument();
    const texto = region.textContent ?? '';
    const posiciones = ['3 por cobrar', '2 en verificación', '1 con pago rechazado'].map((frase) =>
      texto.indexOf(frase),
    );
    expect(posiciones.every((p) => p >= 0)).toBe(true);
    expect([...posiciones].sort((a, b) => a - b)).toEqual(posiciones);
  });

  it('omite del desglose el estado que no tiene ninguna', async () => {
    servidor({ solicitudes: [solicitud(1, 'EN_VERIFICACION'), solicitud(2, 'EN_VERIFICACION')] });
    mostrar('/panel');
    const region = within(await bloque('Solicitudes activas'));
    expect(await region.findByText('2 en verificación')).toBeInTheDocument();
    expect(region.queryByText(/por cobrar/)).not.toBeInTheDocument();
    expect(region.queryByText(/con pago rechazado/)).not.toBeInTheDocument();
  });

  it('no muestra datos personales: ni nombres, ni DNI, ni teléfono, ni códigos', async () => {
    servidor({ solicitudes: [solicitud(1), solicitud(2, 'EN_VERIFICACION')] });
    mostrar('/panel');
    const region = await bloque('Solicitudes activas');
    await within(region).findByText('2 activas');
    const texto = region.textContent ?? '';
    for (const privado of [
      'Solicitante1',
      'Solicitante2',
      'Prado',
      '71234567',
      '987654321',
      'AQ-17F3K9',
      'AQ-27F3K9',
    ]) {
      expect(texto, privado).not.toContain(privado);
    }
    expect(within(region).queryByRole('list')).not.toBeInTheDocument();
  });
});

describe('carga, errores y sesión (criterio 58)', () => {
  it('mientras carga, cada bloque muestra su texto solo para lectores, sin role="status"', async () => {
    let liberar: () => void = () => undefined;
    const espera = new Promise<void>((resolver) => {
      liberar = resolver;
    });
    servidor({
      extra: {
        [RUTA_CAJA]: async () => {
          await espera;
          return { estado: 200, cuerpo: { caja: caja() } };
        },
        [RUTA_PAGOS]: async () => {
          await espera;
          return { estado: 200, cuerpo: { pagos: [] } };
        },
        [RUTA_SOLICITUDES]: async () => {
          await espera;
          return { estado: 200, cuerpo: { solicitudes: [] } };
        },
      },
    });
    mostrar('/panel');
    for (const texto of [
      'Cargando el resumen de la caja…',
      'Cargando los comprobantes…',
      'Cargando las solicitudes…',
    ]) {
      expect(await screen.findByText(texto)).toHaveClass('sr-only');
    }
    expect(screen.queryAllByRole('status')).toEqual([]);
    expect(screen.queryAllByRole('alert')).toEqual([]);
    // Los encabezados de los tres bloques ya están.
    expect(screen.getByRole('heading', { level: 2, name: 'Caja de hoy' })).toBeInTheDocument();
    liberar();
    await bloquesCargados();
    expect(screen.queryByText(/^Cargando/)).not.toBeInTheDocument();
  });

  it('al volver al inicio con la caché llena, cada bloque sigue en carga y nunca muestra un instante los datos viejos', async () => {
    // Un `fetch` que se puede retener: la primera visita responde de inmediato y la segunda espera a que se la libere.
    let retener: Promise<void> | null = null;
    let version = 1;
    servidor({
      extra: {
        [RUTA_CAJA]: async () => {
          await retener;
          return { estado: 200, cuerpo: { caja: cajaConIngresos({ efectivo: version === 1 ? '10.00' : '99.00' }, 1) } };
        },
        [RUTA_PAGOS]: async () => {
          await retener;
          return { estado: 200, cuerpo: { pagos: version === 1 ? [pendiente(1)] : [pendiente(1), pendiente(2)] } };
        },
        [RUTA_SOLICITUDES]: async () => {
          await retener;
          return {
            estado: 200,
            cuerpo: { solicitudes: version === 1 ? [solicitud(1)] : [solicitud(1), solicitud(2)] },
          };
        },
      },
    });
    const usuario = userEvent.setup();
    mostrar('/panel');
    const primera = await bloquesCargados();
    expect(within(primera.caja).getAllByText('S/ 10.00')).toHaveLength(2);
    expect(within(primera.comprobantes).getByText('1 por verificar')).toBeInTheDocument();
    expect(within(primera.solicitudes).getByText('1 activa')).toBeInTheDocument();

    // Se sale del inicio a la caja (que comparte la caché de la caja) y se vuelve con los datos ya cambiados y la respuesta retenida.
    await usuario.click(within(primera.caja).getByRole('link', { name: 'Ver la caja' }));
    await screen.findByRole('heading', { level: 1, name: 'Tu caja' });
    version = 2;
    let liberar: () => void = () => undefined;
    retener = new Promise<void>((resolver) => {
      liberar = resolver;
    });
    await usuario.click(screen.getByRole('link', { name: '← Volver al inicio' }));

    for (const texto of [
      'Cargando el resumen de la caja…',
      'Cargando los comprobantes…',
      'Cargando las solicitudes…',
    ]) {
      expect(await screen.findByText(texto)).toBeInTheDocument();
    }
    expect(screen.queryByText('S/ 10.00')).not.toBeInTheDocument();
    expect(screen.queryByText('1 por verificar')).not.toBeInTheDocument();
    expect(screen.queryByText('1 activa')).not.toBeInTheDocument();

    liberar();
    const segunda = await bloquesCargados();
    expect(within(segunda.caja).getAllByText('S/ 99.00')).toHaveLength(2);
    expect(within(segunda.comprobantes).getByText('2 por verificar')).toBeInTheDocument();
    expect(within(segunda.solicitudes).getByText('2 activas')).toBeInTheDocument();
  });

  it.each([
    [RUTA_CAJA, 'Caja de hoy', 'Ver la caja', '/panel/caja'],
    [RUTA_PAGOS, 'Comprobantes por verificar', 'Ir a la bandeja', '/panel/pagos'],
    [RUTA_SOLICITUDES, 'Solicitudes activas', 'Ir a las solicitudes', '/panel/solicitudes'],
  ])(
    'si %s falla, ese bloque dice «No se pudo cargar.» sin alerta, conserva su enlace y no oculta a los otros',
    async (ruta, titulo, enlace, direccion) => {
      servidor({
        caja: cajaConIngresos({ efectivo: '25.00' }, 1),
        pagos: [pendiente(1)],
        solicitudes: [solicitud(1)],
        extra: { [ruta]: () => error('ERROR_INTERNO', 500) },
      });
      mostrar('/panel');
      const fallido = within(await bloque(titulo));
      expect(await fallido.findByText('No se pudo cargar.')).toBeInTheDocument();
      expect(fallido.getByRole('link', { name: enlace })).toHaveAttribute('href', direccion);
      expect(screen.queryAllByRole('alert')).toEqual([]);
      expect(screen.queryAllByRole('status')).toEqual([]);
      expect(screen.getAllByText('No se pudo cargar.')).toHaveLength(1);
      // Los otros dos bloques sí cargaron.
      if (ruta !== RUTA_CAJA) expect(within(await bloque('Caja de hoy')).getAllByText('S/ 25.00')).toHaveLength(2);
      if (ruta !== RUTA_PAGOS)
        expect(
          await within(await bloque('Comprobantes por verificar')).findByText('1 por verificar'),
        ).toBeInTheDocument();
      if (ruta !== RUTA_SOLICITUDES)
        expect(await within(await bloque('Solicitudes activas')).findByText('1 activa')).toBeInTheDocument();
    },
  );

  it('si una consulta responde 401, lleva al ingreso como las demás páginas', async () => {
    let vencida = false;
    servidor({
      extra: {
        'GET /api/sesion': () =>
          vencida ? error('NO_AUTENTICADO', 401) : { estado: 200, cuerpo: sesionDe('SECRETARIA') },
        [RUTA_CAJA]: () => {
          vencida = true;
          return error('NO_AUTENTICADO', 401);
        },
      },
    });
    mostrar('/panel');
    expect(await screen.findByRole('heading', { name: 'Entra por el enlace de tu academia' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Caja de hoy' })).not.toBeInTheDocument();
  });
});

describe('sin acciones y sin choques de nombres (criterio 59)', () => {
  it('solo tiene enlaces: ningún botón de abrir, cerrar, cobrar, aprobar ni rechazar, ni nav, status o alert nuevos', async () => {
    servidor({
      caja: cajaConIngresos({ efectivo: '10.00', yape: '20.00' }, 2),
      pagos: [pendiente(1)],
      solicitudes: [solicitud(1)],
    });
    mostrar('/panel');
    await bloquesCargados();
    const principal = within(screen.getByRole('main'));
    expect(principal.queryAllByRole('button')).toEqual([]);
    expect(principal.queryAllByRole('navigation')).toEqual([]);
    expect(principal.queryAllByRole('status')).toEqual([]);
    expect(principal.queryAllByRole('alert')).toEqual([]);
    expect(principal.getAllByRole('link').map((e) => e.textContent)).toEqual([
      'Cambiar contraseña',
      'Ver la caja',
      'Ir a la bandeja',
      'Ir a las solicitudes',
    ]);
  });

  it('con datos vacíos no dibuja listas', async () => {
    servidor({ caja: null, pagos: [], solicitudes: [] });
    mostrar('/panel');
    await bloquesCargados();
    const principal = within(screen.getByRole('main'));
    expect(principal.queryAllByRole('list')).toEqual([]);
    expect(principal.queryAllByRole('listitem')).toEqual([]);
  });

  it('ningún enlace ni encabezado nuevo choca con las opciones del menú ni con las expresiones de las pruebas de /panel', async () => {
    servidor({ caja: caja(), pagos: [pendiente(1)], solicitudes: [solicitud(1)] });
    mostrar('/panel');
    await bloquesCargados();
    const expresiones = [
      /^Caja/,
      /Pagos por verificar/,
      /Solicitudes de inscripción/,
      /Asistencia/,
      /^Mensualidades/,
      /^Historial de caja/,
      /Alumnos y carnets/,
      /Clases particulares/,
      /Nueva inscripción/,
      /Aprobaciones/,
      /Días de cierre/,
      /Pagos a entrenadores/,
      /Restablecer contraseña/,
      /Configuración/,
      /^Planes/,
      /Clases y horarios/,
      /^Usuarios/,
    ];
    const principal = within(screen.getByRole('main'));
    // Los enlaces nuevos no encajan con ninguna de las expresiones que usan las pruebas de hoy sobre `/panel`.
    const enlaces = principal.getAllByRole('link').map((e) => e.textContent ?? '');
    for (const nombre of enlaces.filter((texto) => texto !== 'Cambiar contraseña')) {
      for (const expresion of expresiones) expect(nombre, `${nombre} ~ ${expresion}`).not.toMatch(expresion);
    }
    // Los encabezados nuevos no se llaman igual que una opción del menú.
    const opciones = screen.getAllByRole('link', { name: /./ }).map((e) => e.textContent ?? '');
    for (const encabezado of principal.getAllByRole('heading', { level: 2 })) {
      expect(opciones).not.toContain(encabezado.textContent);
    }
    // Los enlaces del menú siguen únicos por su nombre exacto.
    expect(screen.getAllByRole('link', { name: 'Caja' })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'Pagos por verificar' })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'Solicitudes de inscripción' })).toHaveLength(1);
  });

  it('al montar no hace ninguna petición de escritura y se queda en /panel', async () => {
    const api = servidor({ caja: null, pagos: [pendiente(1)], solicitudes: [solicitud(1)] });
    mostrar('/panel');
    await bloquesCargados();
    await new Promise((resolver) => setTimeout(resolver, 30));
    const escrituras = api.mock.calls.filter(([, opciones]) => (opciones?.method ?? 'GET') !== 'GET');
    expect(escrituras).toEqual([]);
    expect(rutaActual()).toBe('/panel');
  });
});
