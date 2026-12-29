import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { periodoDeMeses } from '@aquagestion/contratos';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, sesionDe, simularApi } from '../../pruebas-api';
import { ConfirmacionInscripcion, type EstadoDeLaFoto } from './ConfirmacionInscripcion';

// Spec 023b, criterio 29 (pruebas no protegidas): la confirmación de la inscripción pide la consulta del seguimiento con el token que ya tiene en memoria y muestra los
// datos de pago, el monto, el WhatsApp y el aviso de 24 horas o fin de mes. «Paga … en recepción» sigue una sola vez. El enlace a WhatsApp lo fija `EnlaceWhatsApp.test.tsx`.
// Actualizada por el lote 037b (specs/037-ajustes-inscripcion-y-panel, cambio 5, criterio 5.3; D-43 P2 y P13): cambian los textos del bloque y del botón, y el caso sin
// WhatsApp usa un teléfono fijo (con un celular, el WhatsApp va al teléfono de la academia).

const TOKEN = 'dUg8U3s15Gr1QAQy0Rjl0cG5bd86JkGqUa__duZr1Ew';
const POST_CONSULTA = 'POST /api/a/delfines/solicitudes/consulta';
const SOLICITUD = {
  codigo: 'AQ-7F3K9X',
  token: TOKEN,
  enlace: `/a/delfines/solicitud/${TOKEN}`,
  estado: 'PENDIENTE_PAGO' as const,
  reservaVenceEn: '2026-11-21T20:30:00.000Z',
  cotizacion: {
    periodo: periodoDeMeses('2026-11'),
    fechaInicio: '2026-11-18',
    fechaFin: '2026-11-30',
    clasesRestantes: 5,
    clasesTotales: 5,
    clasesPorMes: 12,
    precioPlan: '210.00',
    monto: '88.00',
  },
};
const VISTA = {
  codigo: 'AQ-7F3K9X',
  creadaEn: '2026-11-20T15:00:00.000Z',
  nombres: 'Lucía',
  plan: { nombre: 'Plan 3 veces' },
  clases: [{ nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
  periodo: periodoDeMeses('2026-11'),
  clasesTotales: 5,
  monto: '88.00',
  estado: 'PENDIENTE_PAGO',
  reservaVenceEn: '2026-11-21T20:30:00.000Z',
  fotoCargada: false,
};

function mostrarConfirmacion(telefono = '987654321', foto: EstadoDeLaFoto = null) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/a/delfines/inscripcion']}>
        <Routes>
          <Route
            path="/a/:nombreCorto/inscripcion"
            element={<ConfirmacionInscripcion solicitud={SOLICITUD} telefono={telefono} foto={foto} />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function servidor(datosDePago: Record<string, string> | null, telefono = '987654321') {
  return simularApi({
    'GET /api/sesion': () => error('NO_AUTENTICADO', 401),
    [POST_CONSULTA]: () => ({
      estado: 200,
      cuerpo: {
        solicitud: VISTA,
        academia: {
          nombre: 'Academia de Natación Los Delfines',
          telefono,
          ...(datosDePago ? { datosDePago } : {}),
        },
      },
    }),
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('Confirmación: datos de pago de la academia (criterio 29)', () => {
  it('consulta con el token en memoria y muestra el Yape, la transferencia, el monto y el WhatsApp, sin guardar el token', async () => {
    const api = servidor({
      yapeNumero: '987654321',
      yapeTitular: 'Academia Los Delfines SAC',
      transferenciaBanco: 'BCP',
      transferenciaCuenta: '19412345678901',
      transferenciaCci: '00219400123456789012',
      transferenciaTitular: 'Academia Los Delfines SAC',
      whatsappComprobantes: '955512345',
    });
    mostrarConfirmacion();

    const bloque = await screen.findByRole('region', { name: 'Cómo pagar' });
    expect(llamadas(api, POST_CONSULTA)).toEqual([{ token: TOKEN }]);
    const yape = within(bloque).getByRole('region', { name: 'Datos para pagar con Yape' });
    expect(within(yape).getByText('987654321')).toBeInTheDocument();
    expect(within(yape).getByText('Academia Los Delfines SAC')).toBeInTheDocument();
    const transferencia = within(bloque).getByRole('region', { name: 'Datos para pagar por transferencia' });
    expect(within(transferencia).getByText('BCP')).toBeInTheDocument();
    expect(within(transferencia).getByText('19412345678901')).toBeInTheDocument();
    expect(within(transferencia).getByText('00219400123456789012')).toBeInTheDocument();
    // Lote 037b, criterio 5.1: un solo WhatsApp, arriba de «Cómo pagar»; el monto y el código van después.
    const titulo = screen.getByRole('heading', { name: '¿Dudas o ya pagaste? Escríbenos por WhatsApp' });
    expect(bloque).not.toContainElement(titulo);
    expect(screen.getByText('955512345')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /WhatsApp/ })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Escribir por WhatsApp al 955512345/ })).toBeInTheDocument();
    const monto = screen.getByRole('region', { name: 'Monto a pagar' });
    expect(within(monto).getByText('S/ 88.00')).toBeInTheDocument();
    const orden = [
      titulo,
      bloque,
      monto,
      screen.getByText(/Tu cupo queda reservado/),
      screen.getByText(/Guarda tu código y tu enlace/),
      screen.getByRole('region', { name: 'Tu código' }),
      screen.getByRole('region', { name: 'Tu enlace' }),
    ];
    orden.slice(1).forEach((elemento, i) => {
      const anterior = orden[i] as Element;
      expect(Boolean(anterior.compareDocumentPosition(elemento) & Node.DOCUMENT_POSITION_FOLLOWING), `${i + 1}`).toBe(
        true,
      );
    });
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(TOKEN);
  });

  it('«Paga … en recepción o por Yape o transferencia» está una sola vez, en un solo elemento, y no suma otra región «Monto a pagar» ni otro «Descuento aplicado»', async () => {
    servidor({ yapeNumero: '987654321', whatsappComprobantes: '955512345' });
    mostrarConfirmacion();
    await screen.findByRole('region', { name: 'Cómo pagar' });

    const frase = screen.getAllByText(/Paga S\/ 88\.00 en recepción/);
    expect(frase).toHaveLength(1);
    expect(frase[0]).toHaveTextContent(/Paga S\/ 88\.00 en recepción o por Yape o transferencia antes de esa hora/);
    expect(screen.getAllByRole('region', { name: /Monto a pagar/ })).toHaveLength(1);
    expect(screen.queryAllByLabelText('Descuento aplicado')).toHaveLength(0);
  });

  it('el aviso dice 24 horas o fin de mes, con la fecha y hora exactas en Lima, aun sin datos de pago', async () => {
    servidor(null);
    mostrarConfirmacion();

    expect(
      await screen.findByText(
        'Tu cupo queda reservado 24 horas o hasta fin de mes, lo que ocurra primero: hasta el 21/11/2026 15:30 (hora de Lima).',
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('AQ-7F3K9X')).toBeInTheDocument());
    expect(screen.queryByRole('region', { name: 'Cómo pagar' })).not.toBeInTheDocument();
    // Sin datos de pago no aparece el aviso de «todavía no publicó…», que es del seguimiento.
    expect(screen.queryByText(/todavía no publicó/)).not.toBeInTheDocument();
  });

  it('sin WhatsApp y con un teléfono fijo muestra los datos de pago pero nada de WhatsApp', async () => {
    servidor({ yapeNumero: '987654321' }, '(01) 445-5667');
    mostrarConfirmacion('(01) 445-5667');

    await screen.findByRole('region', { name: 'Cómo pagar' });
    expect(screen.queryByText(/WhatsApp/i)).not.toBeInTheDocument();
  });

  it('si la consulta falla, la confirmación se ve como siempre y no suma ningún error', async () => {
    const api = simularApi({
      'GET /api/sesion': () => error('NO_AUTENTICADO', 401),
      [POST_CONSULTA]: () => error('ERROR_INTERNO', 500),
    });
    mostrarConfirmacion();

    await waitFor(() => expect(llamadas(api, POST_CONSULTA)).toHaveLength(1));
    await new Promise((resolver) => setTimeout(resolver, 50));
    expect(screen.getByText('AQ-7F3K9X')).toBeInTheDocument();
    expect(screen.getByText(/Paga S\/ 88\.00 en recepción/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Cómo pagar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('el estado de la foto y el enlace de recepción van antes del WhatsApp (037b, criterio 5.1)', async () => {
    simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA') }),
      [POST_CONSULTA]: () => ({
        estado: 200,
        cuerpo: {
          solicitud: VISTA,
          academia: {
            nombre: 'Academia de Natación Los Delfines',
            telefono: '987654321',
            datosDePago: { yapeNumero: '987654321' },
          },
        },
      }),
    });
    mostrarConfirmacion('987654321', 'cargada');

    const orden = [
      screen.getByRole('heading', { level: 1, name: 'Tu solicitud quedó registrada' }),
      screen.getByText('Foto cargada.'),
      await screen.findByRole('region', { name: 'Recepción' }),
      await screen.findByRole('heading', { name: '¿Dudas o ya pagaste? Escríbenos por WhatsApp' }),
      screen.getByRole('region', { name: 'Cómo pagar' }),
    ];
    orden.slice(1).forEach((elemento, i) => {
      const anterior = orden[i] as Element;
      expect(Boolean(anterior.compareDocumentPosition(elemento) & Node.DOCUMENT_POSITION_FOLLOWING), `${i + 1}`).toBe(
        true,
      );
    });
  });

  it.each([
    [
      '987654321',
      'No pudimos mostrar el QR de Yape. Ábrelo desde tu enlace de seguimiento o llama a la academia al 987654321.',
    ],
    [null, 'No pudimos mostrar el QR de Yape. Ábrelo desde tu enlace de seguimiento.'],
  ])('con solo el QR y la imagen rota lo dice y remite al seguimiento (teléfono %s)', async (telefono, mensaje) => {
    // La imagen no tiene manejador: responde 404.
    simularApi({
      'GET /api/sesion': () => error('NO_AUTENTICADO', 401),
      [POST_CONSULTA]: () => ({
        estado: 200,
        cuerpo: {
          solicitud: VISTA,
          academia: { nombre: 'Academia de Natación Los Delfines', telefono, datosDePago: { qrYape: true } },
        },
      }),
    });
    mostrarConfirmacion();

    expect(await screen.findByText(mensaje)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Cómo pagar' })).not.toBeInTheDocument();
    expect(screen.queryByText(/todavía no publicó/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('Datos de pago en grande (lote 046, criterio 4)', () => {
  const DATOS = {
    yapeNumero: '987654321',
    yapeTitular: 'Delfines SAC',
    transferenciaCuenta: '19412345678901',
    transferenciaCci: '00219400123456789012',
  };

  it('los números van a 24 px, cada uno con un «Copiar» que copia solo el número', async () => {
    servidor(DATOS);
    const usuario = userEvent.setup();
    const escribirTexto = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: escribirTexto }, configurable: true });
    mostrarConfirmacion();
    const bloque = within(await screen.findByRole('region', { name: 'Cómo pagar' }));
    for (const [boton, numero] of [
      ['Copiar número de Yape', DATOS.yapeNumero],
      ['Copiar número de cuenta', DATOS.transferenciaCuenta],
      ['Copiar CCI', DATOS.transferenciaCci],
    ] as const) {
      expect(bloque.getByText(numero)).toHaveClass('text-2xl', 'font-bold');
      await usuario.click(bloque.getByRole('button', { name: boton }));
      expect(escribirTexto).toHaveBeenLastCalledWith(numero);
    }
    expect(bloque.getByText('Delfines SAC')).toHaveClass('text-xl', 'font-bold');
    expect(bloque.getByText('A nombre de')).toHaveClass('text-lg');
  });

  it('si no se puede copiar, avisa', async () => {
    servidor(DATOS);
    const usuario = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('no')) },
      configurable: true,
    });
    mostrarConfirmacion();
    await usuario.click(await screen.findByRole('button', { name: 'Copiar CCI' }));
    expect(await screen.findByText('No se pudo copiar. Selecciona el texto y cópialo.')).toHaveAttribute(
      'role',
      'status',
    );
  });

  it('en recepción se ven como antes: sin «Copiar» por dato y con el tamaño de siempre', async () => {
    simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA') }),
      [POST_CONSULTA]: () => ({
        estado: 200,
        cuerpo: {
          solicitud: VISTA,
          academia: { nombre: 'Academia de Natación Los Delfines', telefono: null, datosDePago: DATOS },
        },
      }),
    });
    mostrarConfirmacion();
    await screen.findByRole('region', { name: 'Recepción' });
    const bloque = within(await screen.findByRole('region', { name: 'Cómo pagar' }));
    expect(bloque.getByText(DATOS.yapeNumero)).toHaveClass('text-lg');
    expect(bloque.queryByRole('button', { name: /Copiar/ })).not.toBeInTheDocument();
  });
});
