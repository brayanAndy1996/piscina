import { renderHook, screen, waitFor, within } from '@testing-library/react';
import { periodoDeMeses } from '@aquagestion/contratos';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mostrar, simularApi, simularUrlLocal } from '../../pruebas-api';
import { useImagenDeObjeto } from '../qr-yape/hooks';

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
  periodo: periodoDeMeses('2026-11'),
  clasesTotales: 5,
  monto: '88.00',
  estado: 'PENDIENTE_PAGO',
  reservaVenceEn: '2026-11-25T14:00:00.000Z',
  fotoCargada: true,
};

/** Lo que responde cada petición de la imagen: un estado HTTP, la red caída o una imagen que llega cuando se resuelve la promesa. */
type Imagen = number | 'red' | Promise<void>;

/**
 * La API simulada más la imagen del QR, que no es JSON. `datos` e `imagenes` van en el orden de las peticiones y la última se repite; una
 * imagen con estado distinto de 200 responde un error de la API.
 */
function servidor({
  datos,
  imagenes = [200],
  telefono = '987654321',
}: {
  datos: Record<string, unknown> | Record<string, unknown>[];
  imagenes?: Imagen[];
  telefono?: string | null;
}) {
  let consultas = 0;
  let pedidas = 0;
  const lista = Array.isArray(datos) ? datos : [datos];
  const api = simularApi({
    'GET /api/a/delfines': () => ({
      estado: 200,
      cuerpo: { nombreCorto: 'delfines', nombre: ACADEMIA, telefono },
    }),
    [POST_CONSULTA]: () => ({
      estado: 200,
      cuerpo: {
        solicitud: PENDIENTE,
        academia: { nombre: ACADEMIA, telefono, datosDePago: lista[Math.min(consultas++, lista.length - 1)] },
      },
    }),
  });
  const simulado = vi.fn((url: string, opciones?: RequestInit) => {
    if (url !== RUTA_QR) return api(url, opciones);
    const imagen = imagenes[Math.min(pedidas++, imagenes.length - 1)] ?? 200;
    const png = () => new Response('png', { status: 200, headers: { 'Content-Type': 'image/png' } });
    if (imagen === 'red') return Promise.reject(new TypeError('Failed to fetch'));
    if (typeof imagen !== 'number') return imagen.then(png);
    return Promise.resolve(
      imagen === 200
        ? png()
        : new Response(JSON.stringify({ codigo: 'NO_ENCONTRADO', mensaje: 'x' }), { status: imagen }),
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
    const api = servidor({ datos: { qrYape: true, yapeNumero: '987654321', yapeTitular: 'Delfines SAC' } });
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
    servidor({ datos: { qrYape: true, yapeNumero: '987654321' } });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    await screen.findByRole('img', { name: ALT });
    expect(screen.queryByText(/Al escanear/)).not.toBeInTheDocument();
  });

  it('revoca la URL de la imagen al salir de la página', async () => {
    servidor({ datos: { qrYape: true, yapeNumero: '987654321' } });
    const vista = mostrar(`/a/delfines/solicitud/${TOKEN}`);

    await screen.findByRole('img', { name: ALT });
    expect(urlLocal.liberar).not.toHaveBeenCalled();
    vista.unmount();
    expect(urlLocal.liberar).toHaveBeenCalledWith('blob:prueba-1');
  });

  it('sin QR no pide ninguna imagen', async () => {
    const api = servidor({ datos: { yapeNumero: '987654321' } });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    await screen.findByRole('region', { name: 'Datos para pagar con Yape' });
    expect(pedidosDelQr(api)).toHaveLength(0);
    expect(screen.queryByRole('img', { name: ALT })).not.toBeInTheDocument();
  });

  it('si la imagen falla queda solo el número, sin ningún error', async () => {
    const api = servidor({
      datos: { qrYape: true, yapeNumero: '987654321', yapeTitular: 'Delfines SAC' },
      imagenes: [404],
    });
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
    servidor({ datos: { qrYape: true } });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);

    await screen.findByRole('img', { name: ALT });
    expect(screen.queryByText(/todavía no publicó/)).not.toBeInTheDocument();
  });

  it.each([
    ['987654321', 'No pudimos mostrar el QR de Yape. Pulsa «Actualizar» o llama a la academia al 987654321.'],
    [null, 'No pudimos mostrar el QR de Yape. Pulsa «Actualizar».'],
  ])(
    'con solo el QR y la imagen rota no dice que faltan los datos ni deja un bloque vacío (teléfono %s)',
    async (telefono, mensaje) => {
      servidor({ datos: { qrYape: true }, imagenes: [404], telefono });
      mostrar(`/a/delfines/solicitud/${TOKEN}`);

      expect(await screen.findByText(mensaje)).toBeInTheDocument();
      expect(screen.queryByText(/todavía no publicó/)).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Datos para pagar con Yape' })).not.toBeInTheDocument();
    },
  );

  it('«Actualizar» vuelve a pedir la imagen y, mientras llega, no muestra la anterior junto al número y titular nuevos', async () => {
    let soltar: () => void = () => undefined;
    const demora = new Promise<void>((resolver) => {
      soltar = resolver;
    });
    const api = servidor({
      datos: [
        { qrYape: true, yapeNumero: '987654321', yapeTitular: 'Delfines SAC' },
        { qrYape: true, yapeNumero: '955500000', yapeTitular: 'Otra cuenta SAC' },
      ],
      imagenes: [200, demora],
    });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);
    expect(await screen.findByRole('img', { name: ALT })).toHaveAttribute('src', 'blob:prueba-1');

    await userEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    expect(await screen.findByText('955500000')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: ALT })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Guardar imagen del QR' })).not.toBeInTheDocument();
    expect(urlLocal.liberar).toHaveBeenCalledWith('blob:prueba-1');

    soltar();
    expect(await screen.findByRole('img', { name: ALT })).toHaveAttribute('src', 'blob:prueba-2');
    expect(pedidosDelQr(api)).toHaveLength(2);
  });

  it.each([
    ['un 429', 429],
    ['un 404', 404],
    ['la red caída', 'red'],
  ] as const)('tras %s, «Actualizar» recupera la imagen', async (_caso, fallo) => {
    servidor({ datos: { qrYape: true }, imagenes: [fallo, 200] });
    mostrar(`/a/delfines/solicitud/${TOKEN}`);
    await screen.findByText(/No pudimos mostrar el QR de Yape/);

    await userEvent.click(screen.getByRole('button', { name: 'Actualizar' }));

    expect(await screen.findByRole('img', { name: ALT })).toHaveAttribute('src', 'blob:prueba-1');
    expect(screen.queryByText(/No pudimos mostrar el QR de Yape/)).not.toBeInTheDocument();
  });
});

describe('useImagenDeObjeto', () => {
  it('al dejar de pedir revoca la URL y, al volver a pedir lo mismo, no la entrega mientras carga', async () => {
    const pedir = vi.fn(() => Promise.resolve(new Blob(['png'])));
    const { result, rerender } = renderHook(({ activo }) => useImagenDeObjeto(activo ? pedir : null), {
      initialProps: { activo: true },
    });
    await waitFor(() => expect(result.current.imagen).toEqual({ estado: 'lista', url: 'blob:prueba-1' }));

    pedir.mockImplementation(() => new Promise<Blob>(() => undefined));
    rerender({ activo: false });
    expect(urlLocal.liberar).toHaveBeenCalledWith('blob:prueba-1');
    rerender({ activo: true });

    expect(result.current.imagen).toEqual({ estado: 'cargando' });
  });
});
