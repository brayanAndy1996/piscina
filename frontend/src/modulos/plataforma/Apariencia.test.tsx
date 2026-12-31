// spec: 048-apariencia-academia (criterios 18 y 39; pruebas de la implementación)
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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

const SIN_FONDOS = { escritorio: null, celular: null };
const SIN_COLORES = { colorBotones: null, colorEncabezados: null };
/** La respuesta del `GET` y del `PUT`: los colores dados y ninguna imagen de fondo (048b). */
const apariencia = (colores: { colorBotones: string | null; colorEncabezados: string | null }) => ({
  ...colores,
  fondos: SIN_FONDOS,
});

async function abrir(rutas: Parameters<typeof simularApi>[0] = {}) {
  const api = simularApi({
    ...BASE,
    [`GET ${RUTA}`]: () => ({ estado: 200, cuerpo: apariencia(SIN_COLORES) }),
    ...rutas,
  });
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
    const { api, usuario, dialogo } = await abrir({ [PUT]: () => ({ estado: 200, cuerpo: apariencia(elegidos) }) });
    await usuario.type(campo(dialogo, 'botones'), '#7A1F5C');
    await usuario.click(guardar(dialogo));
    await waitFor(() => expect(within(dialogo).getByRole('status')).toHaveTextContent('Colores guardados.'));
    expect(llamadas(api, PUT)).toEqual([elegidos]);
  });

  it('«Restablecer» vuelve a «Por defecto» y se aplica al guardar', async () => {
    const { api, usuario, dialogo } = await abrir({
      [`GET ${RUTA}`]: () => ({
        estado: 200,
        cuerpo: apariencia({ colorBotones: '#7a1f5c', colorEncabezados: '#1f3f7a' }),
      }),
      [PUT]: () => ({ estado: 200, cuerpo: apariencia(SIN_COLORES) }),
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

const VERSION = '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d';
const FONDO = { ancho: 1920, alto: 1080, version: VERSION, actualizadoEn: '2026-12-30T15:00:00.000Z' };
const conFondos = (escritorio: typeof FONDO | null, celular: typeof FONDO | null) => ({
  ...SIN_COLORES,
  fondos: { escritorio, celular },
});
const FONDO_PUT = `PUT ${RUTA}/fondos/escritorio`;
const FONDO_DELETE = `DELETE ${RUTA}/fondos/escritorio`;

const seccion = (dialogo: HTMLElement, para: 'escritorio' | 'celular') =>
  within(dialogo).getByRole('region', { name: `Fondo para ${para}` });
const entrada = (dialogo: HTMLElement, para: 'escritorio' | 'celular') =>
  within(dialogo).getByLabelText<HTMLInputElement>(`Imagen para ${para}`);

/** La vista previa «carga» con esas medidas (jsdom no decodifica imágenes). */
function cargar(imagen: HTMLElement, ancho: number, alto: number) {
  Object.defineProperty(imagen, 'naturalWidth', { value: ancho, configurable: true });
  Object.defineProperty(imagen, 'naturalHeight', { value: alto, configurable: true });
  fireEvent.load(imagen);
}

describe('048 criterio 39: las imágenes de fondo en «Apariencia»', () => {
  beforeEach(() => {
    let cuenta = 0;
    URL.createObjectURL = vi.fn(() => `blob:vista-${(cuenta += 1)}`);
    URL.revokeObjectURL = vi.fn();
  });

  it('sin imágenes dice «Sin imagen» y las medidas sugeridas, sin pedir ninguna', async () => {
    const { dialogo } = await abrir();
    expect(within(seccion(dialogo, 'escritorio')).getByText('Sin imagen')).toBeInTheDocument();
    expect(within(seccion(dialogo, 'celular')).getByText('Sin imagen')).toBeInTheDocument();
    expect(seccion(dialogo, 'escritorio')).toHaveTextContent('Sugerida: 1920 × 1080');
    expect(seccion(dialogo, 'celular')).toHaveTextContent('Sugerida: 1080 × 1920');
    expect(within(dialogo).queryByRole('button', { name: /Quitar/ })).not.toBeInTheDocument();
    expect(within(dialogo).queryByText(/Se usará también/)).not.toBeInTheDocument();
  });

  it('muestra la vigente desde la dirección pública y, con una sola, dice que vale para las dos', async () => {
    const { dialogo } = await abrir({ [`GET ${RUTA}`]: () => ({ estado: 200, cuerpo: conFondos(FONDO, null) }) });
    const escritorio = seccion(dialogo, 'escritorio');
    expect(within(escritorio).getByRole('img', { name: 'Imagen actual para escritorio' })).toHaveAttribute(
      'src',
      `/api/a/delfines/fondo/escritorio?v=${VERSION}`,
    );
    expect(escritorio).toHaveTextContent('Tarjeta de ejemplo');
    expect(escritorio).toHaveTextContent('Se usará también en el celular.');
  });

  it('con solo la de celular dice que se usará también en el escritorio', async () => {
    const { dialogo } = await abrir({ [`GET ${RUTA}`]: () => ({ estado: 200, cuerpo: conFondos(null, FONDO) }) });
    expect(seccion(dialogo, 'celular')).toHaveTextContent('Se usará también en el escritorio.');
  });

  it.each([
    ['otro tipo', new File(['x'], 'fondo.gif', { type: 'image/gif' }), 'Elige una imagen JPG o PNG.'],
    [
      'más de 5 MB',
      new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'grande.jpg', { type: 'image/jpeg' }),
      'La imagen pesa más de 5 MB.',
    ],
  ])('rechaza %s antes de enviar', async (_, archivo, mensaje) => {
    const { dialogo } = await abrir();
    await userEvent.setup({ applyAccept: false }).upload(entrada(dialogo, 'escritorio'), archivo);
    expect(within(seccion(dialogo, 'escritorio')).getByRole('alert')).toHaveTextContent(mensaje);
    expect(within(dialogo).queryByRole('button', { name: 'Guardar imagen' })).not.toBeInTheDocument();
  });

  it.each([
    ['escritorio', 1080, 1920, true],
    ['escritorio', 1279, 720, true],
    ['escritorio', 1280, 720, false],
    ['escritorio', 1500, 1500, false],
    ['celular', 1920, 1080, true],
    ['celular', 1080, 1920, false],
  ] as const)('en %s una imagen de %i × %i avisa: %s, y se puede guardar', async (para, ancho, alto, avisa) => {
    const { usuario, dialogo } = await abrir();
    await usuario.upload(entrada(dialogo, para), new File(['x'], 'f.jpg', { type: 'image/jpeg' }));
    const region = seccion(dialogo, para);
    cargar(within(region).getByRole('img', { name: `Vista previa de la imagen elegida para ${para}` }), ancho, alto);
    const aviso = within(region).queryByText('Esta imagen puede verse borrosa o muy recortada.');
    expect(aviso !== null).toBe(avisa);
    expect(within(region).getByRole('button', { name: 'Guardar imagen' })).toBeEnabled();
  });

  it('guarda la imagen como cuerpo binario, aparte de los colores', async () => {
    const { api, usuario, dialogo } = await abrir({
      [FONDO_PUT]: () => ({ estado: 200, cuerpo: conFondos(FONDO, null) }),
    });
    const archivo = new File(['x'], 'playa.jpg', { type: 'image/jpeg' });
    await usuario.upload(entrada(dialogo, 'escritorio'), archivo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar imagen' }));
    const region = seccion(dialogo, 'escritorio');
    expect(await within(region).findByText('Imagen guardada.')).toBeInTheDocument();
    expect(within(region).getByRole('img', { name: 'Imagen actual para escritorio' })).toBeInTheDocument();
    const [, opciones] = api.mock.calls.find(([, o]) => o?.method === 'PUT')!;
    expect(opciones!.body).toBe(archivo);
    expect(opciones!.headers).toMatchObject({ 'Content-Type': 'image/jpeg' });
    expect(llamadas(api, PUT)).toEqual([]);
  });

  it('si la API la rechaza, lo dice y conserva lo elegido', async () => {
    const { usuario, dialogo } = await abrir({ [FONDO_PUT]: () => error('IMAGEN_NO_VALIDA', 400) });
    await usuario.upload(entrada(dialogo, 'escritorio'), new File(['x'], 'mala.png', { type: 'image/png' }));
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar imagen' }));
    expect(await within(seccion(dialogo, 'escritorio')).findByRole('alert')).toHaveTextContent(
      'La imagen no es válida.',
    );
    expect(within(dialogo).getByRole('button', { name: 'Guardar imagen' })).toBeEnabled();
  });

  it('«Quitar» pide confirmación y solo entonces borra', async () => {
    const { api, usuario, dialogo } = await abrir({
      [`GET ${RUTA}`]: () => ({ estado: 200, cuerpo: conFondos(FONDO, null) }),
      [FONDO_DELETE]: () => ({ estado: 204 }),
    });
    const region = seccion(dialogo, 'escritorio');
    await usuario.click(within(region).getByRole('button', { name: 'Quitar el fondo para escritorio' }));
    expect(within(region).getByRole('button', { name: 'No, dejarla' })).toHaveFocus();
    await usuario.click(within(region).getByRole('button', { name: 'No, dejarla' }));
    expect(llamadas(api, FONDO_DELETE)).toEqual([]);
    await usuario.click(within(region).getByRole('button', { name: 'Quitar el fondo para escritorio' }));
    await usuario.click(within(region).getByRole('button', { name: 'Sí, quitar' }));
    expect(await within(region).findByText('Imagen quitada.')).toBeInTheDocument();
    expect(within(region).getByText('Sin imagen')).toBeInTheDocument();
    expect(llamadas(api, FONDO_DELETE)).toHaveLength(1);
  });

  it('la lista de academias no pide ninguna imagen', async () => {
    const api = simularApi(BASE);
    mostrar('/plataforma/academias');
    await screen.findByRole('button', { name: `Apariencia de ${NOMBRE}` });
    expect(document.querySelectorAll('img[src*="/api/"]')).toHaveLength(0);
    expect(api.mock.calls.filter(([url]) => url.includes('apariencia') || url.startsWith('/api/a/'))).toEqual([]);
  });
});
