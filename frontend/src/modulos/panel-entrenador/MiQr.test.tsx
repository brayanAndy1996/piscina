import { OPCIONES_QR } from '@aquagestion/contratos';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import QRCode from 'qrcode';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, mostrar, sesionDe, simularApi } from '../../pruebas-api';

// Spec 035a, criterio 22 c: «Mi QR» en el inicio del entrenador, grande y para imprimir. El contenido solo se dibuja: no se escribe ni se guarda.

const CONTENIDO = 'AQE1:Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmdoaWo';
const RUTA_QR = 'GET /api/mi-horario/qr';

function servidor(
  respuesta: () => { estado: number; cuerpo?: unknown },
  rol: Parameters<typeof sesionDe>[0] = 'ENTRENADOR',
) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    [RUTA_QR]: respuesta,
  });
}

const conQr = () => ({
  estado: 200,
  cuerpo: {
    entrenador: { nombres: 'Mario', apellidos: 'Castro Vega' },
    qr: { contenido: CONTENIDO, generadoEn: '2027-03-01T15:00:00.000Z' },
  },
});

afterEach(() => {
  delete document.documentElement.dataset['imprimir'];
});

describe('«Mi QR» (criterio 22 c)', () => {
  it('dibuja el QR con las opciones del carnet, con su nombre, sin escribir el contenido', async () => {
    servidor(conQr);
    mostrar('/panel');
    const region = await screen.findByRole('region', { name: 'Mi QR' });
    const imagen = await within(region).findByRole('img', { name: 'Mi código QR de entrenador' });
    const esperado = await QRCode.toString(CONTENIDO, { ...OPCIONES_QR, type: 'svg' });
    expect(imagen).toHaveAttribute('src', `data:image/svg+xml;base64,${btoa(esperado)}`);
    expect(within(region).getByText('Mario Castro Vega')).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(CONTENIDO);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('AQE1');
  });

  it('«Imprimir» deja en la hoja solo el QR y la marca se quita al terminar', async () => {
    servidor(conQr);
    const imprimir = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    mostrar('/panel');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Imprimir' }));
    expect(imprimir).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset['imprimir']).toBe('mi-qr');
    window.dispatchEvent(new Event('afterprint'));
    expect(document.documentElement.dataset['imprimir']).toBeUndefined();
    imprimir.mockRestore();
  });

  it('sin QR todavía dice que se pida en recepción', async () => {
    servidor(() => ({
      estado: 200,
      cuerpo: { entrenador: { nombres: 'Mario', apellidos: 'Castro Vega' }, qr: null },
    }));
    mostrar('/panel');
    expect(await screen.findByText('Todavía no tienes un QR. Pídelo en recepción.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Imprimir' })).not.toBeInTheDocument();
  });

  it('si falla lo dice como texto, sin alert ni status', async () => {
    servidor(() => error('NO_ENCONTRADO', 404));
    mostrar('/panel');
    expect(await screen.findByText('No se pudo cargar tu QR.')).toBeInTheDocument();
    await new Promise((resolver) => setTimeout(resolver, 30));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('el menú del entrenador no suma ninguna opción', async () => {
    servidor(conQr);
    mostrar('/panel');
    await screen.findByRole('region', { name: 'Mi QR' });
    const menu = screen.getByRole('navigation', { name: 'Menú principal' });
    expect(within(menu).queryByRole('link', { name: /QR/ })).not.toBeInTheDocument();
  });

  it.each(['ADMIN', 'SECRETARIA', 'ALUMNO'] as const)('el rol %s no lo ve ni lo pide', async (rol) => {
    const api = servidor(conQr, rol);
    mostrar('/panel');
    await screen.findByRole('heading', { level: 1 });
    await new Promise((resolver) => setTimeout(resolver, 30));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Mi QR' })).not.toBeInTheDocument());
    expect(llamadas(api, RUTA_QR)).toHaveLength(0);
  });
});
