import { screen, waitFor, within } from '@testing-library/react';
import { periodoDeMeses } from '@aquagestion/contratos';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, mostrar, sesionDe, simularApi, simularUrlLocal } from '../../pruebas-api';

// Spec 016a, criterios 22, 23, 27 y 39: la bandeja de pagos muestra «Clase particular · fecha y hora» en esos pagos, aprobar y rechazar dicen lo que
// pasa con una clase (sin usuario ni carnet; vuelve a «Por cobrar») y el ticket imprime «Clase particular» con su horario y su entrenador.
// La API se simula; lo que decide cada pago lo prueba el backend.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const P1 = 'a1111111-1111-4111-8111-111111111111';
const CLASE = 'b1111111-1111-4111-8111-111111111111';
const ID_CAJA = 'c0000000-0000-4000-8000-000000000001';
// 24/11/2026 10:00 en Lima.
const AHORA = new Date('2026-11-24T15:00:00.000Z');

const PENDIENTE_DE_CLASE = {
  id: P1,
  metodo: 'YAPE',
  monto: '50.00',
  numeroOperacion: 'YP-778899',
  fechaOperacion: '2026-11-24',
  enviadoEn: '2026-11-24T14:30:00.000Z',
  solicitud: null,
  cliente: { nombres: 'Valeria Andrea', apellidos: 'Mendoza Salas', dni: '20000001' },
  periodo: periodoDeMeses('2026-12'),
  mesTerminado: false,
  claseParticular: {
    id: CLASE,
    fecha: '2026-12-15',
    horaInicio: '10:00',
    horaFin: '11:00',
    entrenador: { nombres: 'Mario', apellidos: 'Castro Vega' },
  },
};

const RENOVACION = {
  ...PENDIENTE_DE_CLASE,
  id: 'a2222222-2222-4222-8222-222222222222',
  numeroOperacion: 'AB991',
  cliente: { nombres: 'Mario', apellidos: 'Rojas Díaz', dni: '71234567' },
  periodo: periodoDeMeses('2026-11'),
};
// Una renovación no lleva la clave `claseParticular`.
delete (RENOVACION as { claseParticular?: unknown }).claseParticular;

function pagoConfirmado() {
  return {
    id: P1,
    estado: 'CONFIRMADO',
    metodo: 'YAPE',
    concepto: 'CLASE_PARTICULAR',
    monto: '50.00',
    registradoEn: '2026-11-24T14:30:00.000Z',
    verificadoEn: '2026-11-24T15:00:00.000Z',
    numeroOperacion: 'YP-778899',
    fechaOperacion: '2026-11-24',
    motivoRechazo: null,
    numeroTicket: 12,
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

const MI_ACADEMIA = {
  academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null },
};

function servidor(extra: Record<string, () => { estado: number; cuerpo?: unknown }> = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA', { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({ estado: 200, cuerpo: MI_ACADEMIA }),
    'GET /api/pagos/pendientes': () => ({ estado: 200, cuerpo: { pagos: [PENDIENTE_DE_CLASE, RENOVACION] } }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: caja() } }),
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

const NOMBRE_TARJETA = 'Pago de la clase particular del 15/12/2026 de Valeria Andrea Mendoza Salas';

describe('la bandeja con una clase particular (criterios 22 y 39)', () => {
  it('muestra «Clase particular · fecha y hora» con el entrenador, sin mes ni «Mes terminado»', async () => {
    servidor();
    mostrar('/panel/pagos');
    const tarjeta = within(await screen.findByRole('article', { name: NOMBRE_TARJETA }));
    expect(tarjeta.getByText('Clase particular · 15/12/2026, 10:00 a 11:00')).toBeInTheDocument();
    expect(tarjeta.getByText('Valeria Andrea Mendoza Salas')).toBeInTheDocument();
    expect(tarjeta.getByText('S/ 50.00')).toBeInTheDocument();
    expect(tarjeta.getByText('YP-778899')).toBeInTheDocument();
    expect(tarjeta.getByText('Mario Castro Vega')).toBeInTheDocument();
    expect(tarjeta.queryByText('Mes')).not.toBeInTheDocument();
    expect(tarjeta.queryByText('Mes terminado')).not.toBeInTheDocument();
  });

  it('una renovación en la misma bandeja sigue diciendo su mes y no la clase', async () => {
    servidor();
    mostrar('/panel/pagos');
    const renovacion = within(
      await screen.findByRole('article', { name: 'Pago de la renovación de noviembre de 2026 de Mario Rojas Díaz' }),
    );
    expect(renovacion.getByText('Renovación de noviembre de 2026')).toBeInTheDocument();
    expect(renovacion.getByText('Mes')).toBeInTheDocument();
    expect(renovacion.queryByText('Entrenador')).not.toBeInTheDocument();
  });

  it('aprobar dice que la clase queda pagada, que no se crea usuario, y ofrece el ticket', async () => {
    const api = servidor({
      [`POST /api/pagos/${P1}/aprobacion`]: () => ({ estado: 200, cuerpo: { pago: pagoConfirmado() } }),
    });
    mostrar('/panel/pagos');
    const usuario = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await usuario.click(
      within(await screen.findByRole('article', { name: NOMBRE_TARJETA })).getByRole('button', {
        name: 'Aprobar el pago de la clase particular del 15/12/2026 de Valeria Andrea Mendoza Salas',
      }),
    );
    const dialogo = await screen.findByRole('dialog', {
      name: 'Aprobar el pago: Clase particular · 15/12/2026, 10:00 a 11:00',
    });
    expect(within(dialogo).getByText(/Persona:/)).toBeInTheDocument();
    expect(
      within(dialogo).getByText(/la clase particular queda pagada\. No se crea ningún usuario/),
    ).toBeInTheDocument();
    const confirmar = await within(dialogo).findByRole('button', { name: 'Aprobar S/ 50.00' });
    await waitFor(() => expect(confirmar).toBeEnabled());
    await usuario.click(confirmar);
    const resultado = await screen.findByRole('dialog', {
      name: 'Pago aprobado: Clase particular · 15/12/2026, 10:00 a 11:00',
    });
    expect(within(resultado).getByText(/Ticket N\.º 12/)).toBeInTheDocument();
    expect(
      within(resultado).getByText(/La clase quedó pagada y el ingreso quedó en tu caja de hoy/),
    ).toBeInTheDocument();
    expect(within(resultado).queryByText(/Ya es alumno/)).not.toBeInTheDocument();
    expect(within(resultado).getByRole('link', { name: 'Imprimir ticket' })).toHaveAttribute(
      'href',
      `/panel/pagos/${P1}/ticket`,
    );
    expect(llamadas(api, `POST /api/pagos/${P1}/aprobacion`)).toEqual([{}]);
  });

  it('rechazar dice que la clase vuelve a «Por cobrar» y que no se envía correo', async () => {
    const api = servidor({
      [`POST /api/pagos/${P1}/rechazo`]: () => ({
        estado: 200,
        cuerpo: { pago: { ...pagoConfirmado(), estado: 'RECHAZADO', motivoRechazo: 'La imagen no se lee' } },
      }),
    });
    mostrar('/panel/pagos');
    const usuario = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await usuario.click(
      within(await screen.findByRole('article', { name: NOMBRE_TARJETA })).getByRole('button', {
        name: 'Rechazar el pago de la clase particular del 15/12/2026 de Valeria Andrea Mendoza Salas',
      }),
    );
    const dialogo = await screen.findByRole('dialog', {
      name: 'Rechazar el pago: Clase particular · 15/12/2026, 10:00 a 11:00',
    });
    expect(within(dialogo).getByText(/La clase vuelve a «Por cobrar» con este motivo/)).toBeInTheDocument();
    expect(within(dialogo).getByText(/No se envía ningún correo/)).toBeInTheDocument();
    await usuario.type(within(dialogo).getByLabelText('Motivo del rechazo'), 'La imagen no se lee');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Rechazar el pago' }));
    expect(await screen.findByText(/La clase vuelve a «Por cobrar» con el motivo\./)).toBeInTheDocument();
    expect(llamadas(api, `POST /api/pagos/${P1}/rechazo`)).toEqual([{ motivo: 'La imagen no se lee' }]);
  });

  it('el visor del comprobante dice de qué clase es', async () => {
    servidor();
    mostrar('/panel/pagos');
    const usuario = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await usuario.click(
      within(await screen.findByRole('article', { name: NOMBRE_TARJETA })).getByRole('button', {
        name: 'Ver el comprobante de la clase particular del 15/12/2026 de Valeria Andrea Mendoza Salas',
      }),
    );
    expect(
      await screen.findByRole('dialog', { name: 'Comprobante de Clase particular · 15/12/2026, 10:00 a 11:00' }),
    ).toBeInTheDocument();
  });

  it('una aprobación sin caja abierta avisa y no deja confirmar', async () => {
    servidor({ 'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: null } }) });
    mostrar('/panel/pagos');
    const usuario = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await usuario.click(
      within(await screen.findByRole('article', { name: NOMBRE_TARJETA })).getByRole('button', {
        name: /^Aprobar el pago de la clase particular/,
      }),
    );
    const dialogo = await screen.findByRole('dialog', { name: /^Aprobar el pago: Clase particular/ });
    expect(await within(dialogo).findByText('Abre tu caja antes de aprobar el pago.')).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Aprobar S/ 50.00' })).toBeDisabled();
  });
});

describe('el ticket de una clase particular (criterios 27 y 39)', () => {
  function ticketDeClase(extra: Record<string, unknown> = {}) {
    return {
      academia: { nombre: 'Academia de Natación Los Delfines', telefono: '987654321' },
      numero: 12,
      fechaHora: '2026-11-24T15:00:00.000Z',
      alumno: { nombres: 'Valeria Andrea', apellidos: 'Mendoza Salas' },
      concepto: 'CLASE_PARTICULAR',
      claseParticular: {
        fecha: '2026-12-15',
        horaInicio: '10:00',
        horaFin: '11:00',
        entrenador: { nombres: 'Mario', apellidos: 'Castro Vega' },
      },
      metodo: 'YAPE',
      numeroOperacion: 'YP-778899',
      monto: '50.00',
      cobradoPor: { nombres: 'Rosa', apellidos: 'Quispe Mamani' },
      leyenda: 'Comprobante interno de pago. No es un comprobante electrónico SUNAT',
      ...extra,
    };
  }

  it('dice «Clase particular», su fecha, su hora y su entrenador, sin plan ni mes', async () => {
    servidor({ [`GET /api/pagos/${P1}/ticket`]: () => ({ estado: 200, cuerpo: { ticket: ticketDeClase() } }) });
    mostrar(`/panel/pagos/${P1}/ticket`);
    const impreso = await screen.findByRole('article', { name: 'Ticket de pago' });
    expect(
      within(impreso).getByText('Clase particular · 15/12/2026, 10:00 a 11:00 · Entrenador Mario Castro Vega'),
    ).toBeInTheDocument();
    expect(within(impreso).getByText('Valeria Andrea Mendoza Salas')).toBeInTheDocument();
    expect(within(impreso).getByText('S/ 50.00')).toBeInTheDocument();
    expect(within(impreso).getByText('YP-778899')).toBeInTheDocument();
    expect(within(impreso.querySelector('dl') as HTMLElement).queryByText('Plan')).not.toBeInTheDocument();
    expect(within(impreso.querySelector('dl') as HTMLElement).queryByText('Mes')).not.toBeInTheDocument();
    expect(impreso.textContent).not.toMatch(/DNI/);
    expect(screen.getByRole('link', { name: '← Volver a las clases particulares' })).toHaveAttribute(
      'href',
      '/panel/clases-particulares',
    );
  });

  it('un ticket que no existe sigue diciendo que no se encontró', async () => {
    servidor({ [`GET /api/pagos/${P1}/ticket`]: () => error('NO_ENCONTRADO', 404) });
    mostrar(`/panel/pagos/${P1}/ticket`);
    expect(await screen.findByRole('alert')).toHaveTextContent('No encontramos ese ticket');
  });
});
