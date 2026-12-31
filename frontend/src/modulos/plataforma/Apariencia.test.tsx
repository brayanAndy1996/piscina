// spec: 048-apariencia-academia (criterio 18; pruebas de la implementación)
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { error, llamadas, mostrar, rutaActual, simularApi } from '../../pruebas-api';

const ID = '0b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const ID_SUSPENDIDA = '1c2d3e4f-5a6b-4b7c-9d8e-0f1a2b3c4d5e';
const RUTA = `/api/plataforma/academias/${ID}/apariencia`;
const PUT = `PUT ${RUTA}/colores`;
const NOMBRE = 'Academia Los Delfines';

function academia(id: string, nombre: string, estado: 'ACTIVA' | 'SUSPENDIDA') {
  const suspendida = estado === 'SUSPENDIDA';
  return {
    id,
    nombre,
    nombreCorto: suspendida ? 'tiburones' : 'delfines',
    estado,
    creadaEn: '2026-11-12T15:00:00.000Z',
    suspendidaEn: suspendida ? '2026-11-13T15:00:00.000Z' : null,
    motivoSuspension: suspendida ? 'Falta de pago' : null,
  };
}

const BASE = {
  'GET /api/plataforma/sesion': () => ({
    estado: 200,
    cuerpo: { superadmin: { id: '2d3e4f5a-6b7c-4c8d-8e9f-1a2b3c4d5e6f', correo: 'd@mybra.test', nombre: 'Dueño' } },
  }),
  'GET /api/plataforma/academias': () => ({
    estado: 200,
    cuerpo: { academias: [academia(ID, NOMBRE, 'ACTIVA'), academia(ID_SUSPENDIDA, 'Tiburones', 'SUSPENDIDA')] },
  }),
};

const SIN_COLORES = { colorBotones: null, colorEncabezados: null };

async function abrir(rutas: Parameters<typeof simularApi>[0] = {}) {
  const api = simularApi({ ...BASE, [`GET ${RUTA}`]: () => ({ estado: 200, cuerpo: SIN_COLORES }), ...rutas });
  const usuario = userEvent.setup();
  mostrar('/plataforma/academias');
  await usuario.click(await screen.findByRole('button', { name: `Apariencia de ${NOMBRE}` }));
  const dialogo = await screen.findByRole('dialog', { name: `Apariencia de ${NOMBRE}` });
  await within(dialogo).findByRole('group', { name: 'Color de los botones' });
  return { api, usuario, dialogo };
}

const campo = (dialogo: HTMLElement, de: string) => within(dialogo).getByLabelText(`Código de los ${de}`);
const guardar = (dialogo: HTMLElement) => within(dialogo).getByRole('button', { name: 'Guardar colores' });
const vista = (dialogo: HTMLElement) => within(dialogo).getByRole('region', { name: 'Vista previa' });
const variable = (dialogo: HTMLElement, nombre: string) => vista(dialogo).style.getPropertyValue(nombre);

beforeEach(() => {
  document.documentElement.removeAttribute('style');
});

describe('048 criterio 18: diálogo «Apariencia»', () => {
  it('solo las academias activas tienen el botón', async () => {
    simularApi(BASE);
    mostrar('/plataforma/academias');
    expect(await screen.findByRole('button', { name: `Apariencia de ${NOMBRE}` })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apariencia de Tiburones' })).not.toBeInTheDocument();
  });

  it('sin colores elegidos muestra «Por defecto» y la vista previa con el nombre de la academia, sin logo', async () => {
    const { dialogo } = await abrir();
    expect(within(dialogo).getAllByText('Por defecto')).toHaveLength(2);
    expect(campo(dialogo, 'botones')).toHaveValue('');
    expect(within(vista(dialogo)).getByText(NOMBRE)).toBeInTheDocument();
    expect(within(vista(dialogo)).getByText('Con el cursor encima')).toBeInTheDocument();
    expect(variable(dialogo, '--color-aqua-profundo')).toBe('#0b7a7e');
    expect(variable(dialogo, '--color-aqua-oscuro')).toBe('#08575a');
    expect([...dialogo.querySelectorAll('img')].filter((i) => i.src.includes('/api/'))).toEqual([]);
  });

  it('la vista previa cambia al escribir o al usar el selector, y el resto de la pantalla no', async () => {
    const { usuario, dialogo } = await abrir();
    await usuario.type(campo(dialogo, 'botones'), '#7A1F5C');
    expect(variable(dialogo, '--color-aqua-profundo')).toBe('#7a1f5c');
    expect(within(dialogo).getByLabelText('Selector del color de los botones')).toHaveValue('#7a1f5c');
    await usuario.type(campo(dialogo, 'encabezados'), '#1f3f7a');
    expect(variable(dialogo, '--color-encabezado')).toBe('#1f3f7a');
    expect(document.documentElement.getAttribute('style') ?? '').toBe('');
  });

  it('un color que no se lee avisa, impide guardar y ofrece el tono más oscuro', async () => {
    const { usuario, dialogo } = await abrir();
    await usuario.type(campo(dialogo, 'botones'), '#6f6f6f');
    expect(within(dialogo).getByRole('alert')).toHaveTextContent(
      'Con este color el texto no se lee. Elige uno más oscuro.',
    );
    expect(guardar(dialogo)).toBeDisabled();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Usar un tono más oscuro de los botones' }));
    expect(campo(dialogo, 'botones')).toHaveValue('#6e6e6e');
    expect(within(dialogo).queryByRole('alert')).not.toBeInTheDocument();
    expect(guardar(dialogo)).toBeEnabled();
  });

  it('el color de los encabezados usa su propia regla', async () => {
    const { usuario, dialogo } = await abrir();
    await usuario.type(campo(dialogo, 'encabezados'), '#777777');
    expect(guardar(dialogo)).toBeDisabled();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Usar un tono más oscuro de los encabezados' }));
    expect(campo(dialogo, 'encabezados')).toHaveValue('#767676');
    expect(guardar(dialogo)).toBeEnabled();
  });

  it('un código a medias impide guardar y avisa al salir del campo', async () => {
    const { usuario, dialogo } = await abrir();
    await usuario.type(campo(dialogo, 'botones'), '#12');
    expect(guardar(dialogo)).toBeDisabled();
    expect(within(dialogo).queryByRole('alert')).not.toBeInTheDocument();
    await usuario.tab();
    expect(within(dialogo).getByRole('alert')).toHaveTextContent('Escribe el color como #');
  });

  it('guarda los dos colores y lo dice', async () => {
    const elegidos = { colorBotones: '#7a1f5c', colorEncabezados: null };
    const { api, usuario, dialogo } = await abrir({ [PUT]: () => ({ estado: 200, cuerpo: elegidos }) });
    await usuario.type(campo(dialogo, 'botones'), '#7A1F5C');
    await usuario.click(guardar(dialogo));
    await waitFor(() => expect(within(dialogo).getByRole('status')).toHaveTextContent('Colores guardados.'));
    expect(llamadas(api, PUT)).toEqual([elegidos]);
  });

  it('«Restablecer» vuelve a «Por defecto» y se aplica al guardar', async () => {
    const { api, usuario, dialogo } = await abrir({
      [`GET ${RUTA}`]: () => ({ estado: 200, cuerpo: { colorBotones: '#7a1f5c', colorEncabezados: '#1f3f7a' } }),
      [PUT]: () => ({ estado: 200, cuerpo: SIN_COLORES }),
    });
    expect(campo(dialogo, 'botones')).toHaveValue('#7a1f5c');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Restablecer' }));
    expect(campo(dialogo, 'botones')).toHaveValue('');
    expect(variable(dialogo, '--color-encabezado')).toBe('#0b7a7e');
    expect(llamadas(api, PUT)).toEqual([]);
    await usuario.click(guardar(dialogo));
    await waitFor(() => expect(llamadas(api, PUT)).toEqual([SIN_COLORES]));
  });

  it('si falla muestra el error y no se pierde lo elegido', async () => {
    const { usuario, dialogo } = await abrir({ [PUT]: () => error('ACADEMIA_SUSPENDIDA', 403) });
    await usuario.type(campo(dialogo, 'botones'), '#7a1f5c');
    await usuario.click(guardar(dialogo));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('La academia está suspendida.');
    expect(campo(dialogo, 'botones')).toHaveValue('#7a1f5c');
  });

  it('sin sesión lleva al ingreso de la plataforma', async () => {
    simularApi({ ...BASE, [`GET ${RUTA}`]: () => error('NO_AUTENTICADO', 401) });
    const usuario = userEvent.setup();
    mostrar('/plataforma/academias');
    await usuario.click(await screen.findByRole('button', { name: `Apariencia de ${NOMBRE}` }));
    await waitFor(() => expect(rutaActual()).toBe('/plataforma/ingresar'));
  });
});
