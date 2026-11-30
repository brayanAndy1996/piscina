import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { mostrar, simularApi } from '../../pruebas-api';

// Spec 015, criterios 31 y 34: el seguimiento muestra las líneas «Precio · Descuento · Total» cuando la solicitud tiene un código aplicado, y nada
// nuevo cuando no lo tiene. La API se simula.

const TOKEN = 'dUg8U3s15Gr1QAQy0Rjl0cG5bd86JkGqUa__duZr1Ew';

const BASE = {
  codigo: 'AQ-7F3K9X',
  creadaEn: '2026-11-20T15:00:00.000Z',
  nombres: 'Lucía',
  plan: { nombre: 'Plan 3 veces' },
  clases: [{ nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
  mes: '2026-11',
  clasesTotales: 5,
  esProporcional: true,
};

const DESCUENTO = {
  codigo: 'VERANO10',
  tipo: 'PORCENTAJE',
  valor: '10.00',
  totalSinDescuento: '42.00',
  montoDescontado: '4.00',
  total: '38.00',
};

const PENDIENTE = {
  ...BASE,
  estado: 'PENDIENTE_PAGO',
  reservaVenceEn: '2026-11-21T20:30:00.000Z',
  fotoCargada: true,
  monto: '38.00',
  descuento: DESCUENTO,
};

function servidor(solicitud: Record<string, unknown>) {
  simularApi({
    'GET /api/a/delfines': () => ({
      estado: 200,
      cuerpo: { nombreCorto: 'delfines', nombre: 'Academia de Natación Los Delfines', telefono: '987654321' },
    }),
    'POST /api/a/delfines/solicitudes/consulta': () => ({
      estado: 200,
      cuerpo: { solicitud, academia: { nombre: 'Academia de Natación Los Delfines', telefono: '987654321' } },
    }),
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('seguimiento con un código de descuento (criterios 31 y 34)', () => {
  it('muestra precio, descuento y total, y pide pagar el total con descuento', async () => {
    servidor(PENDIENTE);
    mostrar(`/a/delfines/solicitud/${TOKEN}`);
    const solicitud = await screen.findByRole('article', { name: 'Tu solicitud' });
    const lineas = within(within(solicitud).getByLabelText('Descuento aplicado'));
    expect(lineas.getByText('Precio').nextElementSibling).toHaveTextContent('S/ 42.00');
    expect(lineas.getByText('Descuento VERANO10 (10 %)').nextElementSibling).toHaveTextContent('−S/ 4.00');
    expect(lineas.getByText('Total').nextElementSibling).toHaveTextContent('S/ 38.00');
    expect(within(solicitud).getByText(/Paga S\/ 38\.00 en recepción/)).toBeInTheDocument();
  });

  it('un descuento de monto fijo se muestra en soles', async () => {
    servidor({
      ...PENDIENTE,
      descuento: {
        ...DESCUENTO,
        codigo: 'BECA20',
        tipo: 'MONTO_FIJO',
        valor: '20.00',
        totalSinDescuento: '58.00',
        montoDescontado: '20.00',
        total: '38.00',
      },
    });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);
    const solicitud = await screen.findByRole('article', { name: 'Tu solicitud' });
    expect(within(solicitud).getByText('Descuento BECA20 (S/ 20.00)')).toBeInTheDocument();
  });

  it('sin descuento no aparece ninguna línea nueva', async () => {
    servidor({ ...PENDIENTE, descuento: undefined, monto: '42.00' });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);
    const solicitud = await screen.findByRole('article', { name: 'Tu solicitud' });
    expect(within(solicitud).queryByLabelText('Descuento aplicado')).not.toBeInTheDocument();
    expect(within(solicitud).getByText(/Paga S\/ 42\.00 en recepción/)).toBeInTheDocument();
  });

  it('se ve también con el pago confirmado', async () => {
    servidor({
      ...BASE,
      estado: 'CONFIRMADA',
      monto: '38.00',
      descuento: DESCUENTO,
      pago: { metodo: 'EFECTIVO', monto: '38.00', confirmadoEn: '2026-11-24T15:00:00.000Z', numeroTicket: 5 },
    });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);
    const solicitud = await screen.findByRole('article', { name: 'Tu solicitud' });
    expect(within(solicitud).getByLabelText('Descuento aplicado')).toBeInTheDocument();
  });
});
