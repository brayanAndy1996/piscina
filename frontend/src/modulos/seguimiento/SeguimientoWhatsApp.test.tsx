import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { mostrar, simularApi } from '../../pruebas-api';

// Spec 023b, criterio 28 (pruebas no protegidas): el bloque de WhatsApp de la página de seguimiento, junto a los datos de pago. El mensaje y la dirección del enlace los fija
// `EnlaceWhatsApp.test.tsx` (protegida). La API se simula.

const TOKEN = 'dUg8U3s15Gr1QAQy0Rjl0cG5bd86JkGqUa__duZr1Ew';
const POST_CONSULTA = 'POST /api/a/delfines/solicitudes/consulta';
const PENDIENTE = {
  codigo: 'AQ-7F3K9X',
  creadaEn: '2026-11-20T15:00:00.000Z',
  nombres: 'Lucía',
  plan: { nombre: 'Plan 3 veces' },
  clases: [{ nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
  mes: '2026-11',
  clasesTotales: 5,
  monto: '88.00',
  esProporcional: false,
  estado: 'PENDIENTE_PAGO',
  reservaVenceEn: '2026-11-25T14:00:00.000Z',
  fotoCargada: true,
};

function servidor(datosDePago: Record<string, string>) {
  return simularApi({
    'GET /api/a/delfines': () => ({
      estado: 200,
      cuerpo: { nombreCorto: 'delfines', nombre: 'Academia de Natación Los Delfines', telefono: '987654321' },
    }),
    [POST_CONSULTA]: () => ({
      estado: 200,
      cuerpo: {
        solicitud: PENDIENTE,
        academia: { nombre: 'Academia de Natación Los Delfines', telefono: '987654321', datosDePago },
      },
    }),
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('Seguimiento: WhatsApp junto a los datos de pago (criterio 28)', () => {
  it('con whatsappComprobantes muestra «¿Prefieres enviarlo por WhatsApp?», el número y el enlace, dentro de «Pagar con Yape o transferencia»', async () => {
    servidor({ yapeNumero: '987654321', whatsappComprobantes: '955512345' });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    const seccion = await screen.findByRole('region', { name: 'Pagar con Yape o transferencia' });
    expect(within(seccion).getByRole('heading', { name: '¿Prefieres enviarlo por WhatsApp?' })).toBeInTheDocument();
    expect(within(seccion).getByText('955512345')).toBeInTheDocument();
    expect(within(seccion).getByRole('link', { name: /Enviar comprobante por WhatsApp/ })).toBeInTheDocument();
    // El formulario para subir el comprobante desde la página sigue igual.
    expect(within(seccion).getByRole('button', { name: 'Enviar comprobante' })).toBeInTheDocument();
  });

  it('con solo el WhatsApp (sin Yape ni transferencia) lo muestra junto al aviso de que faltan los datos', async () => {
    servidor({ whatsappComprobantes: '955512345' });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    const seccion = await screen.findByRole('region', { name: 'Pagar con Yape o transferencia' });
    expect(within(seccion).getByText(/todavía no publicó sus datos de pago/)).toBeInTheDocument();
    expect(within(seccion).getByRole('link', { name: /Enviar comprobante por WhatsApp/ })).toBeInTheDocument();
  });

  it('sin whatsappComprobantes no dice nada de WhatsApp', async () => {
    servidor({ yapeNumero: '987654321' });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    await screen.findByRole('region', { name: 'Pagar con Yape o transferencia' });
    expect(screen.queryByText(/WhatsApp/i)).not.toBeInTheDocument();
  });
});
