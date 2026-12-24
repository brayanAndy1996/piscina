import { screen, waitFor, within } from '@testing-library/react';
import { periodoDeMeses } from '@aquagestion/contratos';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Manejador, mostrar, sesionDe, simularApi } from '../../pruebas-api';

// spec 021b, criterio 84 (pruebas no protegidas): el `IconoResultado` aparece al aprobar un pago (criterio 68), al rechazarlo (67) y al cobrar en
// efectivo una solicitud (71), y no cambia el único `status` del resultado: el texto sigue en su `p role="status"`, el ícono es decorativo, está
// fuera del `p` y solo aparece cuando hay resultado. Los textos y los roles de cada flujo los fijan `Pagos.test.tsx` y `CobroEnEfectivo.test.tsx`.
// El ícono de éxito es el círculo con `animate-pop` y el check con `animate-trazo`; el de error, el contenedor con `animate-sacudir` (criterio 82).

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const P1 = 'a1111111-1111-4111-8111-111111111111';
const S1 = 'b1111111-1111-4111-8111-111111111111';
const PLAN = 'b2222222-2222-4222-8222-222222222222';
const CLASE = 'c1111111-1111-4111-8111-111111111111';
const ID_CAJA = 'c0000000-0000-4000-8000-000000000001';
const AHORA = new Date('2026-11-24T15:00:00.000Z');

const MI_ACADEMIA = {
  academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null },
};

const PENDIENTE = {
  id: P1,
  metodo: 'YAPE',
  monto: '88.00',
  numeroOperacion: '0001-2345',
  fechaOperacion: '2026-11-24',
  enviadoEn: '2026-11-24T14:30:00.000Z',
  solicitud: { id: S1, codigo: 'AQ-7F3K9X' },
  cliente: { nombres: 'Lucía Fernanda', apellidos: 'Prado Quispe', dni: '45678912' },
  periodo: periodoDeMeses('2026-11'),
  mesTerminado: false,
};

function pagoDelServidor(extra: Record<string, unknown> = {}) {
  return {
    id: P1,
    estado: 'CONFIRMADO',
    metodo: 'YAPE',
    concepto: 'INSCRIPCION',
    monto: '88.00',
    registradoEn: '2026-11-24T14:30:00.000Z',
    verificadoEn: '2026-11-24T15:00:00.000Z',
    numeroOperacion: '0001-2345',
    fechaOperacion: '2026-11-24',
    motivoRechazo: null,
    numeroTicket: 7,
    ...extra,
  };
}

function caja() {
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
  };
}

const PAGO_DEL_PANEL = {
  id: P1,
  metodo: 'EFECTIVO',
  estado: 'CONFIRMADO',
  monto: '88.00',
  registradoEn: '2026-11-24T15:00:00.000Z',
  verificadoEn: '2026-11-24T15:00:00.000Z',
  numeroOperacion: null,
  fechaOperacion: null,
  motivoRechazo: null,
  numeroTicket: 5,
};

function solicitud(extra: Record<string, unknown> = {}) {
  return {
    id: S1,
    codigo: 'AQ-7F3K9X',
    estado: 'PENDIENTE_PAGO',
    creadaEn: '2026-11-24T14:00:00.000Z',
    reservaVenceEn: '2026-11-25T14:00:00.000Z',
    nombres: 'Lucía Fernanda',
    apellidos: 'Prado Quispe',
    dni: '45678912',
    telefono: '987654321',
    menorDeEdad: false,
    plan: { id: PLAN, nombre: 'Plan 3 veces' },
    clases: [{ id: CLASE, nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
    periodo: periodoDeMeses('2026-11'),
    clasesTotales: 5,
    monto: '88.00',
    ajuste: null,
    pago: null,
    ...extra,
  };
}

function servidor(extra: Record<string, Manejador>) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA', { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({ estado: 200, cuerpo: MI_ACADEMIA }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: caja() } }),
    'GET /api/pagos/pendientes': () => ({ estado: 200, cuerpo: { pagos: [PENDIENTE] } }),
    'GET /api/solicitudes?estado=ACTIVAS': () => ({ estado: 200, cuerpo: { solicitudes: [solicitud()] } }),
    ...extra,
  });
}

/** El ícono de éxito: el círculo que rebota (`animate-pop`), decorativo, con el check que se dibuja. */
function iconoDeExito(dentroDe: HTMLElement) {
  return dentroDe.querySelector<HTMLElement>('span[aria-hidden="true"].animate-pop');
}

/** El ícono de error: el contenedor que se sacude (`animate-sacudir`), decorativo. */
function iconoDeError(dentroDe: HTMLElement) {
  return dentroDe.querySelector<HTMLElement>('span[aria-hidden="true"].animate-sacudir');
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

describe('aprobar un pago (criterio 68)', () => {
  it('el resultado trae el check de éxito al lado del único status, sin cambiar su texto, y solo después de aprobar', async () => {
    servidor({
      [`POST /api/pagos/${P1}/aprobacion`]: () => ({ estado: 200, cuerpo: { pago: pagoDelServidor() } }),
    });
    mostrar('/panel/pagos');
    const usuario = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const tarjeta = await screen.findByRole('article', { name: 'Pago de la solicitud AQ-7F3K9X' });
    await usuario.click(within(tarjeta).getByRole('button', { name: 'Aprobar el pago de la solicitud AQ-7F3K9X' }));

    // Antes de aprobar no hay ícono de resultado.
    const confirmacion = await screen.findByRole('dialog', { name: 'Aprobar el pago: AQ-7F3K9X' });
    expect(iconoDeExito(confirmacion)).toBeNull();
    expect(iconoDeError(confirmacion)).toBeNull();
    const aprobar = await within(confirmacion).findByRole('button', { name: 'Aprobar S/ 88.00' });
    await waitFor(() => expect(aprobar).toBeEnabled());
    await usuario.click(aprobar);

    const resultado = await screen.findByRole('dialog', { name: 'Pago aprobado: AQ-7F3K9X' });
    const estados = within(resultado).getAllByRole('status');
    expect(estados).toHaveLength(1);
    const estado = estados[0]!;
    expect(estado).toHaveTextContent('Se aprobó el pago de S/ 88.00 de Lucía Fernanda Prado Quispe. Ticket N.º 7.');

    const icono = iconoDeExito(resultado);
    expect(icono).not.toBeNull();
    // Decorativo: oculto para los lectores, con su check, y fuera del `p` del resultado (el texto del `status` no cambia).
    expect(icono).toHaveAttribute('aria-hidden', 'true');
    expect(icono!.querySelector('svg path.animate-trazo')).not.toBeNull();
    expect(icono!.textContent).toBe('');
    expect(estado.contains(icono)).toBe(false);
    expect(icono!.contains(estado)).toBe(false);
    expect(estado.querySelector('[aria-hidden]')).toBeNull();
    // Al lado: el ícono y el texto comparten el contenedor del resultado.
    expect(icono!.parentElement).toBe(estado.parentElement);
    // Ningún `status`, `alert` ni `img` más por el ícono.
    expect(within(resultado).queryAllByRole('img')).toEqual([]);
    expect(within(resultado).queryAllByRole('alert')).toEqual([]);
    expect(iconoDeError(resultado)).toBeNull();
  });
});

describe('rechazar un pago (criterio 67)', () => {
  it('el mensaje de lo hecho trae el aspa que se sacude al lado del único status, sin cambiar su texto, y solo después de rechazar', async () => {
    servidor({
      [`POST /api/pagos/${P1}/rechazo`]: () => ({
        estado: 200,
        cuerpo: {
          pago: pagoDelServidor({ estado: 'RECHAZADO', motivoRechazo: 'La imagen no se lee', numeroTicket: null }),
        },
      }),
    });
    mostrar('/panel/pagos');
    const usuario = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const tarjeta = await screen.findByRole('article', { name: 'Pago de la solicitud AQ-7F3K9X' });
    // Antes de rechazar, la página no tiene ícono de resultado.
    expect(iconoDeError(document.body)).toBeNull();
    expect(iconoDeExito(document.body)).toBeNull();
    await usuario.click(within(tarjeta).getByRole('button', { name: 'Rechazar el pago de la solicitud AQ-7F3K9X' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Rechazar el pago: AQ-7F3K9X' });
    expect(iconoDeError(dialogo)).toBeNull();
    await usuario.type(within(dialogo).getByLabelText('Motivo del rechazo'), 'La imagen no se lee');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Rechazar el pago' }));

    const mensaje = await screen.findByText(/rechazado\. El cliente verá el motivo en su seguimiento/);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const estados = screen.getAllByRole('status');
    expect(estados).toHaveLength(1);
    const estado = estados[0]!;
    expect(estado).toBe(mensaje);
    expect(estado).toHaveTextContent(
      'Pago de Lucía Fernanda Prado Quispe (AQ-7F3K9X) rechazado. El cliente verá el motivo en su seguimiento.',
    );

    const icono = iconoDeError(document.body);
    expect(icono).not.toBeNull();
    expect(icono).toHaveAttribute('aria-hidden', 'true');
    expect(icono!.textContent).toBe('');
    expect(estado.contains(icono)).toBe(false);
    expect(estado.querySelector('[aria-hidden]')).toBeNull();
    expect(icono!.parentElement).toBe(estado.parentElement);
    // Un rechazo no es una confirmación: no lleva el check de éxito.
    expect(iconoDeExito(document.body)).toBeNull();
    expect(screen.queryAllByRole('alert')).toEqual([]);
  });
});

describe('cobrar en efectivo una solicitud (criterio 71)', () => {
  it('el resultado confirmado trae el check de éxito al lado del único status, sin cambiar su texto, y solo después de cobrar', async () => {
    const confirmada = solicitud({ estado: 'CONFIRMADA', reservaVenceEn: null, pago: PAGO_DEL_PANEL });
    servidor({
      [`POST /api/solicitudes/${S1}/pago-efectivo`]: () => ({
        estado: 201,
        cuerpo: {
          pago: pagoDelServidor({ metodo: 'EFECTIVO', numeroOperacion: null, fechaOperacion: null, numeroTicket: 5 }),
          solicitud: confirmada,
        },
      }),
    });
    mostrar('/panel/solicitudes');
    const usuario = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await usuario.click(await screen.findByRole('button', { name: 'Cobrar en efectivo la solicitud AQ-7F3K9X' }));

    const confirmacion = await screen.findByRole('dialog', { name: 'Cobrar en efectivo: AQ-7F3K9X' });
    expect(iconoDeExito(confirmacion)).toBeNull();
    const cobrar = await within(confirmacion).findByRole('button', { name: 'Cobrar S/ 88.00' });
    await waitFor(() => expect(cobrar).toBeEnabled());
    await usuario.click(cobrar);

    const resultado = await screen.findByRole('dialog', { name: 'Cobro registrado: AQ-7F3K9X' });
    const estados = within(resultado).getAllByRole('status');
    expect(estados).toHaveLength(1);
    const estado = estados[0]!;
    expect(estado).toHaveTextContent('Se cobró S/ 88.00 en efectivo a Lucía Fernanda Prado Quispe. Ticket N.º 5.');

    const icono = iconoDeExito(resultado);
    expect(icono).not.toBeNull();
    expect(icono).toHaveAttribute('aria-hidden', 'true');
    expect(icono!.querySelector('svg path.animate-trazo')).not.toBeNull();
    expect(icono!.textContent).toBe('');
    expect(estado.contains(icono)).toBe(false);
    expect(estado.querySelector('[aria-hidden]')).toBeNull();
    expect(icono!.parentElement).toBe(estado.parentElement);
    expect(within(resultado).queryAllByRole('img')).toEqual([]);
    expect(within(resultado).queryAllByRole('alert')).toEqual([]);
    expect(iconoDeError(resultado)).toBeNull();
  });
});
