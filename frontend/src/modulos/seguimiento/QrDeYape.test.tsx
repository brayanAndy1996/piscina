import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mostrar, simularApi, simularUrlLocal } from '../../pruebas-api';

// Lote 037b, criterio 6.9 (specs/037-ajustes-inscripcion-y-panel): el QR de Yape en el seguimiento. La API se simula; que solo se sirva con el
// token de una solicitud que puede pagarse lo prueban las protegidas del backend. La confirmación usa el mismo bloque.

const TOKEN = 'dUg8U3s15Gr1QAQy0Rjl0cG5bd86JkGqUa__duZr1Ew';
const RUTA_QR = '/api/a/delfines/solicitudes/qr-yape';
const POST_CONSULTA = 'POST /api/a/delfines/solicitudes/consulta';
const ACADEMIA = 'Academia de Natación Los Delfines';
const ALT = `Código QR de Yape de ${ACADEMIA}`;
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

/** La API simulada más la imagen del QR, que no es JSON: `estadoDelQr` distinto de 200 responde un error de la API. */
function servidor(datosDePago: Record<string, unknown>, estadoDelQr = 200) {
  const api = simularApi({
    'GET /api/a/delfines': () => ({
      estado: 200,
      cuerpo: { nombreCorto: 'delfines', nombre: ACADEMIA, telefono: '987654321' },
    }),
    [POST_CONSULTA]: () => ({
      estado: 200,
      cuerpo: { solicitud: PENDIENTE, academia: { nombre: ACADEMIA, telefono: '987654321', datosDePago } },
    }),
  });
  const simulado = vi.fn((url: string, opciones?: RequestInit) => {
    if (url !== RUTA_QR) return api(url, opciones);
    return Promise.resolve(
      estadoDelQr === 200
        ? new Response('png', { status: 200, headers: { 'Content-Type': 'image/png' } })
        : new Response(JSON.stringify({ codigo: 'NO_ENCONTRADO', mensaje: 'x' }), { status: estadoDelQr }),
    );
  });
  vi.stubGlobal('fetch', simulado);
  return simulado;
}

const pedidosDelQr = (simulado: ReturnType<typeof servidor>) => simulado.mock.calls.filter(([url]) => url === RUTA_QR);

let urlLocal: ReturnType<typeof simularUrlLocal>;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  urlLocal = simularUrlLocal();
});

describe('Seguimiento: el QR de Yape (criterio 6.9)', () => {
  it('lo pide con el token en la cabecera, nunca en la dirección, y lo muestra con su botón de guardar y el aviso del titular', async () => {
    const api = servidor({ qrYape: true, yapeNumero: '987654321', yapeTitular: 'Delfines SAC' });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    const imagen = await screen.findByRole('img', { name: ALT });
    expect(imagen).toHaveAttribute('src', 'blob:prueba-1');
    const [llamada] = pedidosDelQr(api);
    expect(llamada?.[1]?.headers).toEqual({ 'X-Token-Solicitud': TOKEN });
    for (const [url] of api.mock.calls) expect(String(url)).not.toContain(TOKEN);
    const yape = screen.getByRole('region', { name: 'Datos para pagar con Yape' });
    expect(within(yape).getByText('987654321')).toBeInTheDocument();
    const guardar = within(yape).getByRole('link', { name: 'Guardar imagen del QR' });
    expect(guardar).toHaveAttribute('href', 'blob:prueba-1');
    expect(guardar).toHaveAttribute('download', 'qr-yape.png');
    expect(yape).toHaveTextContent('Al escanear, Yape te muestra a quién le pagas: comprueba que sea Delfines SAC.');
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('blob:');
  });

  it('sin titular no hay aviso', async () => {
    servidor({ qrYape: true, yapeNumero: '987654321' });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    await screen.findByRole('img', { name: ALT });
    expect(screen.queryByText(/Al escanear/)).not.toBeInTheDocument();
  });

  it('revoca la URL de la imagen al salir de la página', async () => {
    servidor({ qrYape: true, yapeNumero: '987654321' });
    const vista = mostrar(`/a/delfines/solicitud/${TOKEN}`);

    await screen.findByRole('img', { name: ALT });
    expect(urlLocal.liberar).not.toHaveBeenCalled();
    vista.unmount();
    expect(urlLocal.liberar).toHaveBeenCalledWith('blob:prueba-1');
  });

  it('sin QR no pide ninguna imagen', async () => {
    const api = servidor({ yapeNumero: '987654321' });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    await screen.findByRole('region', { name: 'Datos para pagar con Yape' });
    expect(pedidosDelQr(api)).toHaveLength(0);
    expect(screen.queryByRole('img', { name: ALT })).not.toBeInTheDocument();
  });

  it('si la imagen falla queda solo el número, sin ningún error', async () => {
    const api = servidor({ qrYape: true, yapeNumero: '987654321', yapeTitular: 'Delfines SAC' }, 404);
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    const yape = await screen.findByRole('region', { name: 'Datos para pagar con Yape' });
    await waitFor(() => expect(yape.querySelector('.esqueleto')).toBeNull());
    expect(pedidosDelQr(api)).toHaveLength(1);
    expect(within(yape).getByText('987654321')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: ALT })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Guardar imagen del QR' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Al escanear/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('con solo el QR como dato de pago muestra el bloque de Yape y no dice que faltan los datos', async () => {
    servidor({ qrYape: true });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    await screen.findByRole('img', { name: ALT });
    expect(screen.queryByText(/todavía no publicó/)).not.toBeInTheDocument();
  });

  it('con solo el QR y la imagen rota, dice que faltan los datos y no deja un bloque vacío', async () => {
    servidor({ qrYape: true }, 404);
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    expect(await screen.findByText(/todavía no publicó sus datos de pago/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Datos para pagar con Yape' })).not.toBeInTheDocument();
  });

  it('«Actualizar» no vuelve a pedir la imagen', async () => {
    const api = servidor({ qrYape: true, yapeNumero: '987654321' });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    await screen.findByRole('img', { name: ALT });
    await userEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Actualizar' })).toBeEnabled());
    expect(pedidosDelQr(api)).toHaveLength(1);
  });
});
