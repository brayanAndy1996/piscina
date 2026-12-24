import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { llamadas, type Manejador, mostrar, sesionDe, simularApi } from '../../pruebas-api';
import { cuposAbiertos, RUTA_CUPOS } from './pruebas-cupos';

// Spec 007b, criterio 53: los datos de pago de la academia (Yape y transferencia) en la pantalla de configuración. La API se simula.

const POR_DEFECTO = {
  toleranciaTardanzaMinutos: 10,
  diasPorVencer: 5,
  diasPrioridadRenovacion: 5,
  intentosInicioSesion: 5,
  minutosBloqueo: 15,
  telefono: null,
};
const MI_ACADEMIA = {
  academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null },
};
const GUARDAR = { name: 'Guardar cambios' };

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

function comoAdmin(extra: Record<string, Manejador> = {}, configuracion: Record<string, unknown> = POR_DEFECTO) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ADMIN') }),
    'GET /api/mi-academia': () => ({ estado: 200, cuerpo: MI_ACADEMIA }),
    [RUTA_CUPOS]: cuposAbiertos,
    'GET /api/configuracion': () => ({ estado: 200, cuerpo: { configuracion } }),
    ...extra,
  });
}

describe('datos de pago de la academia (criterio 53)', () => {
  it('muestra el grupo con los seis datos, vacíos si la API no trae ninguno', async () => {
    comoAdmin();
    mostrar('/panel/configuracion');
    expect(await screen.findByRole('heading', { level: 2, name: 'Datos de pago' })).toBeInTheDocument();
    for (const etiqueta of [
      'Número de Yape',
      'Titular del Yape',
      'Banco de la transferencia',
      'Número de cuenta',
      'CCI',
      'Titular de la cuenta',
    ]) {
      expect(screen.getByLabelText(etiqueta)).toHaveValue('');
    }
    expect(screen.getByRole('button', GUARDAR)).toBeDisabled();
  });

  it('se llena con lo que trae la API y guarda solo lo que cambió', async () => {
    const api = comoAdmin(
      {
        'PATCH /api/configuracion': (cuerpo) => ({
          estado: 200,
          cuerpo: {
            configuracion: {
              ...POR_DEFECTO,
              yapeNumero: '987654321',
              yapeTitular: 'Los Delfines SAC',
              ...(cuerpo as object),
            },
          },
        }),
      },
      { ...POR_DEFECTO, yapeNumero: '987654321', yapeTitular: 'Los Delfines SAC' },
    );
    mostrar('/panel/configuracion');
    const usuario = userEvent.setup();
    expect(await screen.findByLabelText('Número de Yape')).toHaveValue('987654321');
    expect(screen.getByLabelText('Titular del Yape')).toHaveValue('Los Delfines SAC');
    await usuario.type(screen.getByLabelText('Banco de la transferencia'), '  Banco Pichincha ');
    await usuario.type(screen.getByLabelText('CCI'), '00219100123456701234');
    await usuario.click(screen.getByRole('button', GUARDAR));
    expect(await screen.findByText('Configuración guardada.')).toBeInTheDocument();
    expect(llamadas(api, 'PATCH /api/configuracion')).toEqual([
      { transferenciaBanco: 'Banco Pichincha', transferenciaCci: '00219100123456701234' },
    ]);
    expect(screen.getByRole('button', GUARDAR)).toBeDisabled();
  });

  it('«Quitar este dato» y vaciar el campo envían null', async () => {
    const api = comoAdmin(
      {
        'PATCH /api/configuracion': () => ({ estado: 200, cuerpo: { configuracion: POR_DEFECTO } }),
      },
      { ...POR_DEFECTO, yapeNumero: '987654321', yapeTitular: 'Los Delfines SAC' },
    );
    mostrar('/panel/configuracion');
    const usuario = userEvent.setup();
    await screen.findByLabelText('Número de Yape');
    await usuario.click(screen.getByRole('button', { name: /Quitar este dato de Número de Yape/ }));
    await usuario.clear(screen.getByLabelText('Titular del Yape'));
    await usuario.click(screen.getByRole('button', GUARDAR));
    await waitFor(() => expect(llamadas(api, 'PATCH /api/configuracion')).toHaveLength(1));
    expect(llamadas(api, 'PATCH /api/configuracion')[0]).toEqual({ yapeNumero: null, yapeTitular: null });
  });

  it('valida el celular con el esquema compartido antes de enviar', async () => {
    const api = comoAdmin();
    mostrar('/panel/configuracion');
    const usuario = userEvent.setup();
    const yape = await screen.findByLabelText('Número de Yape');
    await usuario.type(yape, '12345');
    await usuario.click(screen.getByRole('button', GUARDAR));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(yape).toHaveAttribute('aria-invalid', 'true');
    expect(llamadas(api, 'PATCH /api/configuracion')).toHaveLength(0);
  });
});

// Spec 023b, criterio 25: el WhatsApp de la academia para enviar comprobantes, en la sección «Datos de pago».
describe('WhatsApp de la academia para enviar comprobantes (023b, criterio 25)', () => {
  const ETIQUETA = 'WhatsApp de la academia para enviar comprobantes';

  it('muestra el campo vacío con su ayuda dentro de «Datos de pago», como celular', async () => {
    comoAdmin();
    mostrar('/panel/configuracion');
    const campo = await screen.findByLabelText(ETIQUETA);
    expect(campo).toHaveValue('');
    expect(campo).toHaveAttribute('inputmode', 'tel');
    expect(
      screen.getByText('Celular al que la persona envía la foto del comprobante. Déjalo vacío para no mostrarlo.'),
    ).toBeInTheDocument();
    const seccion = screen.getByRole('heading', { level: 2, name: 'Datos de pago' }).closest('fieldset');
    expect(seccion).toContainElement(campo);
  });

  it('se llena con lo que trae la API, guarda solo ese cambio y lo quita con null', async () => {
    const api = comoAdmin(
      {
        'PATCH /api/configuracion': (cuerpo) => ({
          estado: 200,
          cuerpo: { configuracion: { ...POR_DEFECTO, ...(cuerpo as object) } },
        }),
      },
      { ...POR_DEFECTO, whatsappComprobantes: '955512345' },
    );
    mostrar('/panel/configuracion');
    const usuario = userEvent.setup();
    const campo = await screen.findByLabelText(ETIQUETA);
    expect(campo).toHaveValue('955512345');

    await usuario.clear(campo);
    await usuario.type(campo, '966698765');
    await usuario.click(screen.getByRole('button', GUARDAR));
    expect(await screen.findByText('Configuración guardada.')).toBeInTheDocument();
    expect(llamadas(api, 'PATCH /api/configuracion')).toEqual([{ whatsappComprobantes: '966698765' }]);

    await usuario.click(screen.getByRole('button', { name: /Quitar este dato de WhatsApp de la academia/ }));
    await usuario.click(screen.getByRole('button', GUARDAR));
    await waitFor(() => expect(llamadas(api, 'PATCH /api/configuracion')).toHaveLength(2));
    expect(llamadas(api, 'PATCH /api/configuracion')[1]).toEqual({ whatsappComprobantes: null });
  });

  it('rechaza un celular que no empieza con 9 antes de enviar', async () => {
    const api = comoAdmin();
    mostrar('/panel/configuracion');
    const usuario = userEvent.setup();
    const campo = await screen.findByLabelText(ETIQUETA);
    await usuario.type(campo, '855512345');
    await usuario.click(screen.getByRole('button', GUARDAR));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(llamadas(api, 'PATCH /api/configuracion')).toHaveLength(0);
  });
});
