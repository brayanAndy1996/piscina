import { OPCIONES_QR } from '@aquagestion/contratos';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import QRCode from 'qrcode';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { archivoDePrueba, error, mostrar, peticiones, sesionDe, simularApi, simularUrlLocal } from '../../pruebas-api';

// Spec 047a, criterios 25 a 27: «Mi carnet» del entrenador, «Carnets de entrenadores» y el diálogo de la foto. La API se simula; permisos, aislamiento
// y lo que lleva cada respuesta los prueba el backend.

const ID = 'b4f0a1c2-3d4e-4f5a-8b6c-7d8e9f0a1b2c';
const TOKEN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ';
const CONTENIDO = `AQE1:${TOKEN}`;
const FOTO = 'data:image/jpeg;base64,/9j/4AAQ';
const RUTA_MIO = 'GET /api/mi-carnet-entrenador';
const RUTA_MI_FOTO = 'PUT /api/mi-carnet-entrenador/foto';
const RUTA_LISTA = 'GET /api/carnets/entrenadores';
const RUTA_UNO = `GET /api/carnets/entrenadores/${ID}`;
const RUTA_FOTO = `PUT /api/carnets/entrenadores/${ID}/foto`;

function carnet(extra: Record<string, unknown> = {}) {
  return {
    academia: { nombre: 'Academia de Natación Los Delfines' },
    entrenador: { id: ID, nombres: 'Mario', apellidos: 'Castro Vega', dni: '45678912' },
    foto: null,
    qr: { contenido: CONTENIDO, generadoEn: '2027-03-01T15:00:00.000Z' },
    ...extra,
  };
}

const enLista = (extra: Record<string, unknown> = {}) => ({
  id: ID,
  nombres: 'Mario',
  apellidos: 'Castro Vega',
  dni: '45678912',
  foto: null,
  tieneQr: true,
  ...extra,
});

function servidor(rol: Parameters<typeof sesionDe>[0], rutas: Parameters<typeof simularApi>[0] = {}) {
  return simularApi({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }), ...rutas });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  simularUrlLocal();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const nadaGuardado = () => JSON.stringify({ ...localStorage, ...sessionStorage });

describe('«Mi carnet» del entrenador (criterio 25)', () => {
  it('muestra la tarjeta con foto pendiente, el QR, el PDF y «Agregar foto», sin escribir el token ni datos del alumno', async () => {
    servidor('ENTRENADOR', { [RUTA_MIO]: () => ({ estado: 200, cuerpo: carnet() }) });
    mostrar('/panel/mi-carnet-de-entrenador');
    const tarjeta = await screen.findByRole('article', { name: 'Carnet de Mario Castro Vega' });
    expect(within(tarjeta).getByText('Carnet de entrenador')).toBeInTheDocument();
    expect(within(tarjeta).getByText('Academia de Natación Los Delfines')).toBeInTheDocument();
    expect(within(tarjeta).getByText('45678912')).toBeInTheDocument();
    expect(within(tarjeta).getByText('Entrenador')).toBeInTheDocument();
    expect(within(tarjeta).getByRole('img', { name: 'Foto pendiente' })).toBeInTheDocument();
    expect(within(tarjeta).getByText(/QR generado el 01\/03\/2027 10:00/)).toBeInTheDocument();
    expect(tarjeta).not.toHaveTextContent(/Nivel|Plan|Horario|Vigencia/);
    const imagen = await within(tarjeta).findByRole('img', { name: 'Código QR del carnet' });
    const esperado = await QRCode.toString(CONTENIDO, { ...OPCIONES_QR, type: 'svg' });
    expect(imagen).toHaveAttribute('src', `data:image/svg+xml;base64,${btoa(esperado)}`);
    expect(within(tarjeta).getByRole('button', { name: 'Descargar PDF' })).toBeInTheDocument();
    expect(within(tarjeta).getByRole('button', { name: 'Agregar foto' })).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(nadaGuardado()).not.toMatch(/AQE1|45678912/);
  });

  it('con foto la muestra y ofrece «Cambiar foto»; sin QR avisa que se pida en recepción', async () => {
    servidor('ENTRENADOR', { [RUTA_MIO]: () => ({ estado: 200, cuerpo: carnet({ foto: FOTO, qr: null }) }) });
    mostrar('/panel/mi-carnet-de-entrenador');
    expect(await screen.findByRole('img', { name: 'Foto de Mario Castro Vega' })).toHaveAttribute('src', FOTO);
    expect(screen.getByRole('button', { name: 'Cambiar foto' })).toBeInTheDocument();
    expect(screen.getByText('QR sin generar: pide en recepción que lo generen')).toBeInTheDocument();
  });

  it('se abre con «Ver mi carnet» desde «Mi QR», y el menú sigue sin esa opción', async () => {
    servidor('ENTRENADOR', {
      'GET /api/mi-horario/qr': () => ({
        estado: 200,
        cuerpo: { entrenador: { nombres: 'Mario', apellidos: 'Castro Vega' }, qr: null },
      }),
    });
    mostrar('/panel');
    const miQr = await screen.findByRole('region', { name: 'Mi QR' });
    expect(within(miQr).getByRole('link', { name: 'Ver mi carnet' })).toHaveAttribute(
      'href',
      '/panel/mi-carnet-de-entrenador',
    );
    const menu = screen.getByRole('navigation', { name: 'Menú principal' });
    expect(within(menu).queryByRole('link', { name: /carnet/i })).not.toBeInTheDocument();
  });

  it.each(['ADMIN', 'SECRETARIA', 'ALUMNO'] as const)('el rol %s no puede y no se pide', async (rol) => {
    const api = servidor(rol, { [RUTA_MIO]: () => ({ estado: 200, cuerpo: carnet() }) });
    mostrar('/panel/mi-carnet-de-entrenador');
    expect(await screen.findByRole('heading', { name: 'No tienes permiso para ver esta página' })).toBeInTheDocument();
    expect(peticiones(api, RUTA_MIO)).toHaveLength(0);
  });

  it('sube la foto una sola vez, dice «Entrenador:» y con el 204 refresca el carnet', async () => {
    let conFoto = false;
    let responder: () => void = () => undefined;
    const api = servidor('ENTRENADOR', {
      [RUTA_MIO]: () => ({ estado: 200, cuerpo: carnet(conFoto ? { foto: FOTO } : {}) }),
      [RUTA_MI_FOTO]: () =>
        new Promise((resolver) => {
          responder = () => {
            conFoto = true;
            resolver({ estado: 204 });
          };
        }),
    });
    mostrar('/panel/mi-carnet-de-entrenador');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Agregar foto' }));
    const dialogo = screen.getByRole('dialog', { name: 'Agregar foto' });
    expect(within(dialogo).getByText(/Entrenador:/)).toHaveTextContent('Entrenador: Mario Castro Vega');
    await usuario.upload(within(dialogo).getByLabelText('Elegir una foto'), archivoDePrueba('a.jpg', 'image/jpeg'));
    const guardar = within(dialogo).getByRole('button', { name: 'Guardar foto' });
    await usuario.click(guardar);
    await usuario.click(guardar);
    await waitFor(() => expect(peticiones(api, RUTA_MI_FOTO)).toHaveLength(1));
    responder();
    expect(await screen.findByRole('img', { name: 'Foto de Mario Castro Vega' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Se guardó tu foto.');
    expect(peticiones(api, RUTA_MI_FOTO)).toHaveLength(1);
  });

  it('descarga su PDF sin ningún id en la dirección', async () => {
    const api = servidor('ENTRENADOR', { [RUTA_MIO]: () => ({ estado: 200, cuerpo: carnet() }) });
    mostrar('/panel/mi-carnet-de-entrenador');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Descargar PDF' }));
    await waitFor(() => expect(peticiones(api, 'GET /api/mi-carnet-entrenador/pdf')).toHaveLength(1));
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos descargar el PDF.');
  });

  it('ante un 403 no queda ningún dato a la vista', async () => {
    servidor('ENTRENADOR', { [RUTA_MIO]: () => error('SIN_PERMISO', 403) });
    mostrar('/panel/mi-carnet-de-entrenador');
    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes permiso para ver este carnet.');
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });
});

describe('«Carnets de entrenadores» (criterios 26 y 27)', () => {
  it('se abre con un enlace desde «Alumnos»', async () => {
    servidor('SECRETARIA');
    mostrar('/panel/alumnos');
    expect(await screen.findByRole('link', { name: 'Carnets de entrenadores' })).toHaveAttribute(
      'href',
      '/panel/carnets-de-entrenadores',
    );
  });

  it('lista foto o «Foto pendiente», nombre, DNI y «QR sin generar»', async () => {
    servidor('SECRETARIA', {
      [RUTA_LISTA]: () => ({
        estado: 200,
        cuerpo: {
          entrenadores: [
            enLista({ tieneQr: false }),
            enLista({ id: 'c4f0a1c2-3d4e-4f5a-8b6c-7d8e9f0a1b2c', nombres: 'Lucía', apellidos: 'Ríos', foto: FOTO }),
          ],
        },
      }),
    });
    mostrar('/panel/carnets-de-entrenadores');
    const [mario, lucia] = within(await screen.findByRole('list', { name: 'Entrenadores' })).getAllByRole('listitem');
    expect(within(mario!).getByRole('img', { name: 'Foto pendiente' })).toBeInTheDocument();
    expect(within(mario!).getByText('45678912')).toBeInTheDocument();
    expect(within(mario!).getByText('QR sin generar')).toBeInTheDocument();
    expect(within(lucia!).getByRole('img', { name: 'Foto de Lucía Ríos' })).toHaveAttribute('src', FOTO);
    expect(within(lucia!).queryByText('QR sin generar')).not.toBeInTheDocument();
  });

  it('sin entrenadores lo dice', async () => {
    servidor('ADMIN', { [RUTA_LISTA]: () => ({ estado: 200, cuerpo: { entrenadores: [] } }) });
    mostrar('/panel/carnets-de-entrenadores');
    expect(await screen.findByText('Todavía no hay entrenadores')).toBeInTheDocument();
  });

  it.each(['ENTRENADOR', 'ALUMNO'] as const)('el rol %s no puede y no se pide', async (rol) => {
    const api = servidor(rol);
    mostrar('/panel/carnets-de-entrenadores');
    expect(await screen.findByRole('heading', { name: 'No tienes permiso para ver esta página' })).toBeInTheDocument();
    expect(peticiones(api, RUTA_LISTA)).toHaveLength(0);
  });

  it('«Ver carnet» ofrece PDF, foto y QR; la foto va al entrenador elegido y refresca el carnet y la lista', async () => {
    let conFoto = false;
    const api = servidor('SECRETARIA', {
      [RUTA_LISTA]: () => ({
        estado: 200,
        cuerpo: { entrenadores: [enLista(conFoto ? { foto: FOTO } : {})] },
      }),
      [RUTA_UNO]: () => ({ estado: 200, cuerpo: carnet(conFoto ? { foto: FOTO } : {}) }),
      [RUTA_FOTO]: () => {
        conFoto = true;
        return { estado: 204 };
      },
    });
    mostrar('/panel/carnets-de-entrenadores');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Ver carnet de Mario Castro Vega' }));
    const ver = await screen.findByRole('dialog', { name: 'Carnet de Mario Castro Vega' });
    expect(await within(ver).findByRole('button', { name: 'Descargar PDF' })).toBeInTheDocument();
    expect(within(ver).getByRole('button', { name: 'Cambiar su QR' })).toBeInTheDocument();
    await usuario.click(within(ver).getByRole('button', { name: 'Agregar foto' }));
    const dialogo = screen.getByRole('dialog', { name: 'Agregar foto' });
    expect(within(dialogo).getByText(/Entrenador:/)).toHaveTextContent('Entrenador: Mario Castro Vega');
    await usuario.upload(within(dialogo).getByLabelText('Elegir una foto'), archivoDePrueba('a.png', 'image/png'));
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar foto' }));

    const actualizado = await screen.findByRole('dialog', { name: 'Carnet de Mario Castro Vega' });
    expect(await within(actualizado).findByRole('button', { name: 'Cambiar foto' })).toBeInTheDocument();
    expect(within(actualizado).getByRole('status')).toHaveTextContent('Se guardó la foto de Mario Castro Vega.');
    expect(peticiones(api, RUTA_FOTO)).toHaveLength(1);
    await usuario.click(within(actualizado).getByRole('button', { name: 'Cerrar' }));
    expect(within(screen.getByRole('list', { name: 'Entrenadores' })).getByRole('img')).toHaveAttribute('src', FOTO);
    expect(screen.getByRole('button', { name: 'Ver carnet de Mario Castro Vega' })).toHaveFocus();
    expect(nadaGuardado()).not.toMatch(/AQE1|45678912/);
  });

  it('«Cambiar su QR» usa el diálogo de la 035 y vuelve al carnet con el aviso', async () => {
    const ruta = `POST /api/asistencias-entrenadores/entrenadores/${ID}/qr`;
    const api = servidor('ADMIN', {
      [RUTA_LISTA]: () => ({ estado: 200, cuerpo: { entrenadores: [enLista()] } }),
      [RUTA_UNO]: () => ({ estado: 200, cuerpo: carnet() }),
      [ruta]: () => ({ estado: 200, cuerpo: { generadoEn: '2027-03-02T15:00:00.000Z' } }),
    });
    mostrar('/panel/carnets-de-entrenadores');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Ver carnet de Mario Castro Vega' }));
    await usuario.click(await screen.findByRole('button', { name: 'Cambiar su QR' }));
    const dialogo = screen.getByRole('dialog', { name: 'Cambiar su QR' });
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Compartió una foto');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar QR' }));
    expect(await screen.findByText(/Se cambió el QR de Mario Castro Vega\./)).toBeInTheDocument();
    expect(peticiones(api, ruta)).toHaveLength(1);
  });

  it('un 403 al abrir un carnet deja la pantalla sin ningún dato', async () => {
    let permitido = true;
    servidor('SECRETARIA', {
      [RUTA_LISTA]: () =>
        permitido ? { estado: 200, cuerpo: { entrenadores: [enLista()] } } : error('SIN_PERMISO', 403),
      [RUTA_UNO]: () => {
        permitido = false;
        return error('SIN_PERMISO', 403);
      },
    });
    mostrar('/panel/carnets-de-entrenadores');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Ver carnet de Mario Castro Vega' }));
    expect(await screen.findByText('No tienes permiso para ver los carnets de entrenadores.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('45678912');
  });

  it('un 403 al cambiar su QR deja la pantalla sin ningún dato', async () => {
    let permitido = true;
    servidor('ADMIN', {
      [RUTA_LISTA]: () =>
        permitido ? { estado: 200, cuerpo: { entrenadores: [enLista()] } } : error('SIN_PERMISO', 403),
      [RUTA_UNO]: () => ({ estado: 200, cuerpo: carnet() }),
      [`POST /api/asistencias-entrenadores/entrenadores/${ID}/qr`]: () => {
        permitido = false;
        return error('SIN_PERMISO', 403);
      },
    });
    mostrar('/panel/carnets-de-entrenadores');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Ver carnet de Mario Castro Vega' }));
    await usuario.click(await screen.findByRole('button', { name: 'Cambiar su QR' }));
    const dialogo = screen.getByRole('dialog', { name: 'Cambiar su QR' });
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Compartió una foto');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar QR' }));
    expect(await screen.findByText('No tienes permiso para ver los carnets de entrenadores.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('45678912');
  });
});
