import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { archivoDePrueba, mostrar, peticiones, sesionDe, simularApi, simularUrlLocal } from '../../pruebas-api';
import { cuposAbiertos, RUTA_CUPOS } from './pruebas-cupos';

// Lote 037b, criterio 6.8 (specs/037-ajustes-inscripcion-y-panel): la sección «QR de Yape» de la configuración. La API se simula; los permisos,
// la validación y el recodificado los prueban las protegidas del backend.

const CONFIGURACION = {
  toleranciaTardanzaMinutos: 10,
  diasPorVencer: 5,
  diasPrioridadRenovacion: 5,
  intentosInicioSesion: 5,
  minutosBloqueo: 15,
  telefono: null,
};
const VIGENTE = { ancho: 900, alto: 900, actualizadoEn: '2026-12-22T09:00:00.000Z' };
const NUEVO = { ancho: 1200, alto: 1600, actualizadoEn: '2026-12-22T10:00:00.000Z' };

/** La API simulada más la imagen (`GET /api/qr-yape`), que no es JSON. `subida` es la respuesta del `PUT`. */
function servidor(qrYape: typeof VIGENTE | null, subida = { estado: 200, cuerpo: { qrYape: NUEVO } as unknown }) {
  const api = simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ADMIN') }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    [RUTA_CUPOS]: cuposAbiertos,
    'GET /api/configuracion': () => ({ estado: 200, cuerpo: { configuracion: CONFIGURACION } }),
    'GET /api/configuracion/logo': () => ({ estado: 200, cuerpo: { logo: null } }),
    'GET /api/configuracion/qr-yape': () => ({ estado: 200, cuerpo: { qrYape } }),
    'PUT /api/configuracion/qr-yape': () => subida,
    'DELETE /api/configuracion/qr-yape': () => ({ estado: 204 }),
  });
  const simulado = vi.fn((url: string, opciones?: RequestInit) => {
    if (url !== '/api/qr-yape') return api(url, opciones);
    return Promise.resolve(new Response('png', { status: 200, headers: { 'Content-Type': 'image/png' } }));
  });
  vi.stubGlobal('fetch', simulado);
  return simulado;
}

async function abrir() {
  const usuario = userEvent.setup({ applyAccept: false });
  mostrar('/panel/configuracion');
  const titulo = await screen.findByRole('heading', { level: 2, name: 'QR de Yape' });
  return { usuario, seccion: titulo.closest('section') as HTMLElement };
}

const PNG = () => archivoDePrueba('mi-qr.png', 'image/png', 2000);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  simularUrlLocal();
});

describe('la sección «QR de Yape» (criterio 6.8)', () => {
  it('es una sección propia, fuera del formulario, con su ayuda', async () => {
    servidor(null);
    const { seccion } = await abrir();

    expect(seccion.closest('form')).toBeNull();
    expect(seccion).toHaveTextContent(
      'Sube el QR que te da Yape para la cuenta de la academia. Es el que verán quienes paguen.',
    );
    expect(await within(seccion).findByText('Tu academia todavía no tiene QR de Yape.')).toBeInTheDocument();
    expect(within(seccion).queryByRole('button', { name: 'Quitar QR' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
  });

  it('sin QR no pide la imagen', async () => {
    const api = servidor(null);
    const { seccion } = await abrir();

    await within(seccion).findByText('Tu academia todavía no tiene QR de Yape.');
    expect(api.mock.calls.filter(([url]) => url === '/api/qr-yape')).toHaveLength(0);
  });

  it('con QR muestra la imagen guardada y sus medidas', async () => {
    servidor(VIGENTE);
    const { seccion } = await abrir();

    expect(await within(seccion).findByRole('img', { name: 'QR de Yape guardado' })).toBeInTheDocument();
    expect(within(seccion).getByText('QR actual: 900 × 900 píxeles.')).toBeInTheDocument();
  });

  it('elegir muestra la vista previa local sin enviar nada; «Guardar QR» manda la imagen y pide de nuevo la vista', async () => {
    const api = servidor(VIGENTE);
    const { usuario, seccion } = await abrir();
    await within(seccion).findByRole('img', { name: 'QR de Yape guardado' });

    await usuario.upload(within(seccion).getByLabelText('Cambiar el QR'), PNG());
    expect(within(seccion).getByRole('img', { name: 'Vista previa del QR elegido' })).toBeInTheDocument();
    expect(peticiones(api, 'PUT /api/configuracion/qr-yape')).toHaveLength(0);

    await usuario.click(within(seccion).getByRole('button', { name: 'Guardar QR' }));
    expect(await within(seccion).findByText('QR guardado.')).toBeInTheDocument();
    const [envio] = peticiones(api, 'PUT /api/configuracion/qr-yape');
    expect((envio?.headers as Record<string, string>)['Content-Type']).toBe('image/png');
    expect(within(seccion).getByText('QR actual: 1200 × 1600 píxeles.')).toBeInTheDocument();
    await waitFor(() => expect(api.mock.calls.filter(([url]) => url === '/api/qr-yape')).toHaveLength(2));
    expect(within(seccion).getByLabelText('Cambiar el QR')).toHaveFocus();
  });

  it('«Cancelar» descarta la imagen elegida y lleva el foco al selector de archivo', async () => {
    servidor(null);
    const { usuario, seccion } = await abrir();
    await usuario.upload(await within(seccion).findByLabelText('Imagen del QR'), PNG());

    await usuario.click(within(seccion).getByRole('button', { name: 'Cancelar' }));

    expect(within(seccion).queryByRole('img', { name: 'Vista previa del QR elegido' })).not.toBeInTheDocument();
    expect(within(seccion).getByLabelText('Imagen del QR')).toHaveFocus();
  });

  it('un archivo que no es JPG ni PNG se avisa sin enviarlo', async () => {
    const api = servidor(null);
    const { usuario, seccion } = await abrir();

    await usuario.upload(
      await within(seccion).findByLabelText('Imagen del QR'),
      archivoDePrueba('qr.gif', 'image/gif', 200),
    );
    expect(within(seccion).getByRole('alert')).toHaveTextContent('Elige una imagen JPG o PNG.');
    expect(within(seccion).queryByRole('button', { name: 'Guardar QR' })).not.toBeInTheDocument();
    expect(peticiones(api, 'PUT /api/configuracion/qr-yape')).toHaveLength(0);
  });

  it('si la API dice que la imagen no vale, lo explica', async () => {
    servidor(null, { estado: 400, cuerpo: { codigo: 'IMAGEN_NO_VALIDA', mensaje: 'x' } });
    const { usuario, seccion } = await abrir();

    await usuario.upload(await within(seccion).findByLabelText('Imagen del QR'), PNG());
    await usuario.click(within(seccion).getByRole('button', { name: 'Guardar QR' }));
    expect(await within(seccion).findByRole('alert')).toHaveTextContent('La imagen no es válida.');
  });

  it('«Quitar QR» pide confirmación antes de quitarlo', async () => {
    const api = servidor(VIGENTE);
    const { usuario, seccion } = await abrir();

    await usuario.click(await within(seccion).findByRole('button', { name: 'Quitar QR' }));
    const dialogo = screen.getByRole('dialog', { name: '¿Quitar el QR de Yape?' });
    expect(peticiones(api, 'DELETE /api/configuracion/qr-yape')).toHaveLength(0);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Quitar' }));

    expect(await within(seccion).findByText('QR quitado.')).toBeInTheDocument();
    expect(within(seccion).getByText('Tu academia todavía no tiene QR de Yape.')).toBeInTheDocument();
    expect(peticiones(api, 'DELETE /api/configuracion/qr-yape')).toHaveLength(1);
    await waitFor(() => expect(within(seccion).getByLabelText('Imagen del QR')).toHaveFocus());
  });
});
