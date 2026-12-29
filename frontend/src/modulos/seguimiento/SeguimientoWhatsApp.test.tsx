import { screen, within } from '@testing-library/react';
import { periodoDeMeses } from '@aquagestion/contratos';
import { beforeEach, describe, expect, it } from 'vitest';
import { mostrar, simularApi } from '../../pruebas-api';

// Spec 023b, criterio 28 (pruebas no protegidas): el bloque de WhatsApp de la página de seguimiento. El mensaje y la dirección del enlace los fija
// `EnlaceWhatsApp.test.tsx` (protegida). La API se simula.
// Actualizada por el lote 037b (specs/037-ajustes-inscripcion-y-panel, cambio 5, criterio 5.3; D-43 P2 y P13): cambian los textos del bloque y del botón, y el caso sin
// WhatsApp usa un teléfono fijo (con un celular, el WhatsApp va al teléfono de la academia).

const TOKEN = 'dUg8U3s15Gr1QAQy0Rjl0cG5bd86JkGqUa__duZr1Ew';
const POST_CONSULTA = 'POST /api/a/delfines/solicitudes/consulta';
const BASE = {
  codigo: 'AQ-7F3K9X',
  creadaEn: '2026-11-20T15:00:00.000Z',
  nombres: 'Lucía',
  plan: { nombre: 'Plan 3 veces' },
  clases: [{ nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
  periodo: periodoDeMeses('2026-11'),
  clasesTotales: 5,
  monto: '88.00',
};
const PENDIENTE = {
  ...BASE,
  estado: 'PENDIENTE_PAGO',
  reservaVenceEn: '2026-11-25T14:00:00.000Z',
  fotoCargada: true,
};

function servidor(
  datosDePago: Record<string, string>,
  telefono = '987654321',
  solicitud: Record<string, unknown> = PENDIENTE,
) {
  return simularApi({
    'GET /api/a/delfines': () => ({
      estado: 200,
      cuerpo: { nombreCorto: 'delfines', nombre: 'Academia de Natación Los Delfines', telefono },
    }),
    [POST_CONSULTA]: () => ({
      estado: 200,
      cuerpo: {
        solicitud,
        academia: { nombre: 'Academia de Natación Los Delfines', telefono, datosDePago },
      },
    }),
  });
}

const vaAntes = (uno: Element, otro: Element) =>
  Boolean(uno.compareDocumentPosition(otro) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('Seguimiento: un solo WhatsApp, arriba de los datos de pago (037b, criterios 5.2 y 5.3)', () => {
  it('el orden es estado, WhatsApp, Yape, monto, reserva, código, plan y formulario, con un solo enlace de WhatsApp', async () => {
    servidor({ yapeNumero: '987654321', transferenciaBanco: 'BCP', whatsappComprobantes: '955512345' });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    const solicitud = await screen.findByRole('article', { name: 'Tu solicitud' });
    const titulo = screen.getByRole('heading', { name: '¿Dudas o ya pagaste? Escríbenos por WhatsApp' });
    const orden = [
      within(solicitud).getByText('Hola, Lucía'),
      within(solicitud).getByText(/Tu cupo está reservado/),
      titulo,
      screen.getByRole('region', { name: 'Datos para pagar con Yape' }),
      screen.getByRole('region', { name: 'Datos para pagar por transferencia' }),
      within(solicitud).getByText('Monto'),
      within(solicitud).getByText('Reserva hasta'),
      within(solicitud).getByText('Código de la solicitud'),
      within(solicitud).getByText('Plan'),
      screen.getByRole('region', { name: 'Pagar con Yape o transferencia' }),
    ];
    orden
      .slice(1)
      .forEach((elemento, i) => expect(vaAntes(orden[i] as Element, elemento), `posición ${i + 1}`).toBe(true));

    expect(screen.getAllByRole('link', { name: /WhatsApp/ })).toHaveLength(1);
    expect(screen.getByText('955512345')).toBeInTheDocument();
    const formulario = screen.getByRole('region', { name: 'Pagar con Yape o transferencia' });
    expect(within(formulario).queryByText(/WhatsApp/)).not.toBeInTheDocument();
    expect(within(formulario).getByRole('button', { name: 'Enviar comprobante' })).toBeInTheDocument();
  });

  it('con solo el WhatsApp (sin Yape ni transferencia) lo muestra junto al aviso de que faltan los datos', async () => {
    servidor({ whatsappComprobantes: '955512345' });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    expect(await screen.findByText(/todavía no publicó sus datos de pago/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Escribir por WhatsApp al 955512345/ })).toBeInTheDocument();
  });

  it('sin whatsappComprobantes y con un teléfono fijo no dice nada de WhatsApp', async () => {
    servidor({ yapeNumero: '987654321' }, '(01) 445-5667');
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    await screen.findByRole('region', { name: 'Pagar con Yape o transferencia' });
    expect(screen.queryByText(/WhatsApp/i)).not.toBeInTheDocument();
  });

  it('PAGO_RECHAZADO: el motivo va arriba y luego WhatsApp, Yape, cuenta, monto, código, plan y formulario', async () => {
    servidor({ yapeNumero: '987654321', transferenciaBanco: 'BCP', whatsappComprobantes: '955512345' }, undefined, {
      ...BASE,
      estado: 'PAGO_RECHAZADO',
      fotoCargada: true,
      rechazo: { motivo: 'La imagen no se lee', rechazadoEn: '2026-11-24T16:00:00.000Z' },
      pagableHasta: '2026-12-01T04:59:59.999Z',
    });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    const solicitud = await screen.findByRole('article', { name: 'Tu solicitud' });
    const orden = [
      within(solicitud).getByText('Hola, Lucía'),
      within(solicitud).getByText(/Motivo: La imagen no se lee/),
      screen.getByRole('heading', { name: '¿Dudas o ya pagaste? Escríbenos por WhatsApp' }),
      screen.getByRole('region', { name: 'Datos para pagar con Yape' }),
      screen.getByRole('region', { name: 'Datos para pagar por transferencia' }),
      within(solicitud).getByText('Monto'),
      within(solicitud).getByText('Código de la solicitud'),
      within(solicitud).getByText('Plan'),
      screen.getByRole('region', { name: 'Pagar con Yape o transferencia' }),
    ];
    orden
      .slice(1)
      .forEach((elemento, i) => expect(vaAntes(orden[i] as Element, elemento), `posición ${i + 1}`).toBe(true));
    expect(screen.getAllByRole('link', { name: /WhatsApp/ })).toHaveLength(1);
    expect(within(solicitud).queryByText('Reserva hasta')).not.toBeInTheDocument();
  });
});

describe('Seguimiento: sin solicitud por pagar no hay WhatsApp ni datos de pago (037b, criterio 5.2)', () => {
  const REDUCIDA = {
    codigo: BASE.codigo,
    creadaEn: BASE.creadaEn,
    plan: BASE.plan,
    clases: BASE.clases,
    periodo: BASE.periodo,
    clasesTotales: BASE.clasesTotales,
    monto: BASE.monto,
  };

  it.each([
    [
      'CONFIRMADA',
      {
        ...BASE,
        estado: 'CONFIRMADA',
        pago: { metodo: 'EFECTIVO', monto: '88.00', confirmadoEn: '2026-11-24T15:00:00.000Z', numeroTicket: 5 },
      },
    ],
    ['VENCIDA', { ...REDUCIDA, estado: 'VENCIDA' }],
    ['CANCELADA', { ...REDUCIDA, estado: 'CANCELADA' }],
  ])('%s, con un celular como teléfono de la academia', async (_estado, solicitud) => {
    // Aunque la respuesta trajera datos de pago, la página no los pinta en estos estados.
    servidor(
      { yapeNumero: '955500000', transferenciaBanco: 'BCP', whatsappComprobantes: '955512345' },
      '987654321',
      solicitud,
    );
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    await screen.findByRole('article', { name: 'Tu solicitud' });
    expect(screen.queryByText(/WhatsApp/i)).not.toBeInTheDocument();
    expect(document.querySelector('a[href*="wa.me"]')).toBeNull();
    expect(screen.queryByRole('region', { name: /Datos para pagar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Pagar con Yape o transferencia' })).not.toBeInTheDocument();
    expect(screen.queryByText(/955500000|955512345|todavía no publicó/)).not.toBeInTheDocument();
  });
});
