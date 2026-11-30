import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mostrar, sesionDe, simularApi, simularUrlLocal } from '../../pruebas-api';

// Spec 015, criterios 31 y 35: la bandeja de pagos y el diálogo de aprobar muestran el descuento aplicado (su `monto` es el total a cobrar), y el
// ticket imprime «Precio · Descuento · Total». Sin descuento no aparece nada nuevo. La API se simula.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const P1 = 'a1111111-1111-4111-8111-111111111111';
const P2 = 'a2222222-2222-4222-8222-222222222222';
const S1 = 'b1111111-1111-4111-8111-111111111111';
const ID_CAJA = 'c0000000-0000-4000-8000-000000000001';
// 26/11/2026 10:00 en Lima.
const AHORA = new Date('2026-11-26T15:00:00.000Z');

const DESCUENTO = {
  codigo: 'VERANO10',
  tipo: 'PORCENTAJE',
  valor: '10.00',
  totalSinDescuento: '88.00',
  montoDescontado: '9.00',
  total: '79.00',
};

function pagoPendiente(extra: Record<string, unknown> = {}) {
  return {
    id: P1,
    metodo: 'YAPE',
    monto: '79.00',
    numeroOperacion: 'YP-778899',
    fechaOperacion: '2026-11-26',
    enviadoEn: '2026-11-26T14:30:00.000Z',
    solicitud: { id: S1, codigo: 'AQ-7F3K9X' },
    cliente: { nombres: 'Mario', apellidos: 'Rojas Díaz', dni: '71234567' },
    mes: '2026-11',
    mesTerminado: false,
    ...extra,
  };
}

const CON_DESCUENTO = pagoPendiente({ descuento: DESCUENTO });
const SIN_DESCUENTO = pagoPendiente({
  id: P2,
  monto: '88.00',
  solicitud: { id: 'b2222222-2222-4222-8222-222222222222', codigo: 'AQ-2B4C6D' },
  cliente: { nombres: 'Ana', apellidos: 'Gómez Díaz', dni: '40123456' },
});

function caja() {
  const cero = '0.00';
  return {
    id: ID_CAJA,
    fecha: '2026-11-26',
    estado: 'ABIERTA',
    deOtroDia: false,
    montoInicial: '100.00',
    abiertaPor: { id: ID_YO, nombres: 'Rosa', apellidos: 'Quispe Mamani' },
    abiertaEn: '2026-11-26T13:00:00.000Z',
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

describe('la bandeja de pagos con descuento (criterios 31 y 35)', () => {
  function servidor() {
    simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA', { id: ID_YO }) }),
      'GET /api/mi-academia': () => ({ estado: 200, cuerpo: MI_ACADEMIA }),
      'GET /api/pagos/pendientes': () => ({ estado: 200, cuerpo: { pagos: [CON_DESCUENTO, SIN_DESCUENTO] } }),
      'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: caja() } }),
    });
  }

  it('muestra el total con descuento y las líneas solo en el pago que tiene un código', async () => {
    servidor();
    mostrar('/panel/pagos');
    const conCodigo = await screen.findByRole('article', { name: /Pago de la solicitud AQ-7F3K9X/ });
    expect(within(conCodigo).getByText('Monto').nextElementSibling).toHaveTextContent('S/ 79.00');
    const lineas = within(within(conCodigo).getByLabelText('Descuento aplicado'));
    expect(lineas.getByText('Precio').nextElementSibling).toHaveTextContent('S/ 88.00');
    expect(lineas.getByText('Descuento VERANO10 (10 %)').nextElementSibling).toHaveTextContent('−S/ 9.00');
    expect(lineas.getByText('Total').nextElementSibling).toHaveTextContent('S/ 79.00');

    const sinCodigo = await screen.findByRole('article', { name: /Pago de la solicitud AQ-2B4C6D/ });
    expect(within(sinCodigo).queryByLabelText('Descuento aplicado')).not.toBeInTheDocument();
    expect(within(sinCodigo).getByText('Monto').nextElementSibling).toHaveTextContent('S/ 88.00');
  });

  it('el diálogo de aprobar muestra el monto a confirmar con el descuento', async () => {
    servidor();
    mostrar('/panel/pagos');
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: /Aprobar el pago de la solicitud AQ-7F3K9X/ }));
    const dialogo = await screen.findByRole('dialog');
    expect(within(dialogo).getByText('Monto a confirmar')).toBeInTheDocument();
    expect(within(dialogo).getByText('S/ 79.00', { selector: 'span' })).toBeInTheDocument();
    expect(within(dialogo).getByLabelText('Descuento aplicado')).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Aprobar S/ 79.00' })).toBeInTheDocument();
  });
});

describe('el ticket con descuento (criterios 31 y 35)', () => {
  function ticket(extra: Record<string, unknown> = {}) {
    return {
      academia: { nombre: 'Academia de Natación Los Delfines', telefono: '987654321' },
      numero: 5,
      fechaHora: '2026-11-24T15:00:00.000Z',
      alumno: { nombres: 'Lucía Fernanda', apellidos: 'Prado Quispe' },
      concepto: 'INSCRIPCION',
      plan: { nombre: 'Plan 3 veces' },
      mes: '2026-11',
      metodo: 'EFECTIVO',
      numeroOperacion: null,
      monto: '79.00',
      cobradoPor: { nombres: 'Rosa', apellidos: 'Quispe Mamani' },
      leyenda: 'Comprobante interno de pago. No es un comprobante electrónico SUNAT',
      ...extra,
    };
  }

  function servidor(cuerpo: unknown) {
    simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA') }),
      'GET /api/mi-academia': () => ({ estado: 200, cuerpo: MI_ACADEMIA }),
      [`GET /api/pagos/${P1}/ticket`]: () => ({ estado: 200, cuerpo: { ticket: cuerpo } }),
    });
  }

  it('imprime el precio, el descuento con su código y el total', async () => {
    servidor(ticket({ descuento: DESCUENTO }));
    mostrar(`/panel/pagos/${P1}/ticket`);
    const impreso = await screen.findByRole('article', { name: 'Ticket de pago' });
    const lineas = within(within(impreso).getByLabelText('Descuento aplicado'));
    expect(lineas.getByText('Precio').nextElementSibling).toHaveTextContent('S/ 88.00');
    expect(lineas.getByText('Descuento VERANO10 (10 %)').nextElementSibling).toHaveTextContent('−S/ 9.00');
    expect(within(impreso).getByText('Total').nextElementSibling).toHaveTextContent('S/ 79.00');
  });

  it('un descuento de monto fijo se imprime en soles', async () => {
    servidor(
      ticket({
        monto: '68.00',
        descuento: {
          ...DESCUENTO,
          codigo: 'BECA20',
          tipo: 'MONTO_FIJO',
          valor: '20.00',
          montoDescontado: '20.00',
          total: '68.00',
        },
      }),
    );
    mostrar(`/panel/pagos/${P1}/ticket`);
    const impreso = await screen.findByRole('article', { name: 'Ticket de pago' });
    expect(within(impreso).getByText('Descuento BECA20 (S/ 20.00)')).toBeInTheDocument();
  });

  it('sin descuento, el ticket no cambia', async () => {
    servidor(ticket({ monto: '88.00' }));
    mostrar(`/panel/pagos/${P1}/ticket`);
    const impreso = await screen.findByRole('article', { name: 'Ticket de pago' });
    expect(within(impreso).queryByLabelText('Descuento aplicado')).not.toBeInTheDocument();
    expect(within(impreso).queryByText('Precio')).not.toBeInTheDocument();
    expect(within(impreso).getByText('Total').nextElementSibling).toHaveTextContent('S/ 88.00');
  });
});
