import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, mostrar, peticiones, sesionDe, simularApi, simularUrlLocal } from '../../pruebas-api';

// Spec 047b, criterio 41: «Descargar carnets». La API se simula; a quién trae el archivo, permisos y aislamiento los prueba el backend.

const RUTA_SESION = 'GET /api/sesion';
const RUTA_LISTA = 'POST /api/alumnos/lista';
const RUTA_RESUMEN = 'GET /api/carnets/resumen';
const RUTA_PARTE = (parte: number) => `GET /api/carnets/pdf?parte=${parte}`;

const AVISO =
  'Este archivo tiene DNI y fotos, también de menores de edad. No lo compartas. Queda registrado quién lo descarga.';

function resumen(extra: Record<string, unknown> = {}) {
  return {
    mes: '2027-01',
    alumnos: 3,
    entrenadores: 2,
    sinFoto: 1,
    sinQr: 0,
    conDorso: true,
    partes: [{ parte: 1, cantidad: 5 }],
    ...extra,
  };
}

const TRES_PARTES = [
  { parte: 1, cantidad: 180 },
  { parte: 2, cantidad: 180 },
  { parte: 3, cantidad: 1 },
];

const LISTA = {
  mes: '2027-01',
  pagina: 1,
  porPagina: 50,
  total: 1,
  clase: null,
  alumnos: [
    {
      id: '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f71',
      nombres: 'Ana',
      apellidos: 'Huamán Ríos',
      nivel: 'BASICO',
      estado: 'ALUMNO_ACTIVO',
      mensualidad: 'AL_DIA',
      tieneFoto: true,
      pagoPendiente: false,
    },
  ],
};

/** El archivo que responde la API, con su nombre. */
const archivo = (nombre: string) =>
  new Response('%PDF-1.4', {
    status: 200,
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${nombre}"` },
  });

/** Simula la API en JSON y, aparte, las partes del PDF, que no son JSON. */
function servidor(
  rol: 'ADMIN' | 'SECRETARIA',
  rutas: Parameters<typeof simularApi>[0] = {},
  partes: Record<number, () => Response | Promise<Response>> = {},
) {
  const simulado = simularApi({
    [RUTA_SESION]: () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    [RUTA_LISTA]: () => ({ estado: 200, cuerpo: LISTA }),
    [RUTA_RESUMEN]: () => ({ estado: 200, cuerpo: resumen() }),
    ...rutas,
  });
  const json = simulado.getMockImplementation()!;
  simulado.mockImplementation((url, opciones) => {
    const parte = /^\/api\/carnets\/pdf\?parte=(\d+)$/.exec(url)?.[1];
    const manejador = parte === undefined ? undefined : partes[Number(parte)];
    return manejador ? Promise.resolve(manejador()) : json(url, opciones);
  });
  return simulado;
}

async function abrir() {
  mostrar('/panel/alumnos');
  await userEvent.click(await screen.findByRole('button', { name: 'Descargar carnets' }));
  return screen.findByRole('dialog', { name: 'Descargar carnets' });
}

let nombres: string[] = [];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  simularUrlLocal();
  nombres = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    nombres.push(this.download);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('«Descargar carnets» (047b, criterio 41)', () => {
  it('pide el resumen al abrir y dice cuántos entran, qué falta, cómo imprimir y el aviso', async () => {
    const api = servidor('SECRETARIA');
    mostrar('/panel/alumnos');
    const boton = await screen.findByRole('button', { name: 'Descargar carnets' });
    expect(peticiones(api, RUTA_RESUMEN)).toHaveLength(0);

    await userEvent.click(boton);
    const dialogo = await screen.findByRole('dialog', { name: 'Descargar carnets' });
    expect(await within(dialogo).findByText('3 alumnos activos de enero de 2027')).toBeInTheDocument();
    expect(within(dialogo).getByText('2 entrenadores')).toBeInTheDocument();
    expect(dialogo).toHaveTextContent('1 sin foto: salen con «Foto pendiente»');
    expect(dialogo).toHaveTextContent('0 sin QR');
    expect(dialogo).toHaveTextContent('a doble cara por el borde largo y en tamaño real (100 %)');
    expect(dialogo).toHaveTextContent('La búsqueda y los filtros de la lista no cambian lo que se descarga.');
    expect(within(dialogo).getByText(AVISO)).toBeInTheDocument();
    expect(dialogo).not.toHaveTextContent('sin dorso');
    expect(within(dialogo).getByRole('button', { name: 'Descargar' })).toBeEnabled();
    expect(peticiones(api, RUTA_RESUMEN)).toHaveLength(1);
  });

  it.each([
    ['SECRETARIA', false],
    ['ADMIN', true],
  ] as const)('sin logo dice por qué no hay dorso; el enlace a Configuración es solo del %s', async (rol, enlaza) => {
    servidor(rol, { [RUTA_RESUMEN]: () => ({ estado: 200, cuerpo: resumen({ conDorso: false }) }) });
    const dialogo = await abrir();
    await within(dialogo).findByText(/salen sin dorso porque la academia no tiene logo/);
    expect(dialogo).toHaveTextContent('Sube el logo en Configuración');
    expect(dialogo).toHaveTextContent('a una sola cara');
    expect(dialogo).not.toHaveTextContent('doble cara');
    const enlace = within(dialogo).queryByRole('link', { name: 'Sube el logo en Configuración' });
    if (enlaza) expect(enlace).toHaveAttribute('href', '/panel/configuracion');
    else {
      expect(enlace).not.toBeInTheDocument();
      expect(dialogo).toHaveTextContent('solo lo puede hacer el administrador');
    }
  });

  it('con cero carnets el botón queda desactivado', async () => {
    servidor('ADMIN', {
      [RUTA_RESUMEN]: () => ({
        estado: 200,
        cuerpo: resumen({ alumnos: 0, entrenadores: 0, sinFoto: 0, partes: [] }),
      }),
    });
    const dialogo = await abrir();
    expect(await within(dialogo).findByText('No hay carnets que descargar.')).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Descargar' })).toBeDisabled();
  });

  it('descarga con el nombre que manda la API, una sola vez con doble clic, y vuelve a pedir el resumen', async () => {
    let responder: () => void = () => undefined;
    const api = servidor(
      'SECRETARIA',
      {},
      { 1: () => new Promise((resolver) => (responder = () => resolver(archivo('carnets.pdf')))) },
    );
    const dialogo = await abrir();
    await userEvent.dblClick(await within(dialogo).findByRole('button', { name: 'Descargar' }));
    expect(await within(dialogo).findByRole('button', { name: 'Preparando el PDF…' })).toBeDisabled();
    await waitFor(() => expect(peticiones(api, RUTA_PARTE(1))).toHaveLength(1));
    responder();
    await waitFor(() => expect(nombres).toEqual(['carnets.pdf']));
    await waitFor(() => expect(peticiones(api, RUTA_RESUMEN)).toHaveLength(2));
    expect(peticiones(api, RUTA_PARTE(1))).toHaveLength(1);
  });

  it('con varias partes hay un botón por cada una y solo se descarga una a la vez', async () => {
    let responder: () => void = () => undefined;
    const api = servidor(
      'ADMIN',
      { [RUTA_RESUMEN]: () => ({ estado: 200, cuerpo: resumen({ alumnos: 359, partes: TRES_PARTES }) }) },
      { 2: () => new Promise((resolver) => (responder = () => resolver(archivo('carnets-2-de-3.pdf')))) },
    );
    const dialogo = await abrir();
    const segunda = await within(dialogo).findByRole('button', { name: 'Parte 2 de 3 · 180 carnets' });
    expect(within(dialogo).getByRole('button', { name: 'Parte 1 de 3 · 180 carnets' })).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Parte 3 de 3 · 1 carnet' })).toBeInTheDocument();
    expect(within(dialogo).queryByRole('button', { name: 'Descargar' })).not.toBeInTheDocument();

    await userEvent.click(segunda);
    expect(await within(dialogo).findByRole('button', { name: 'Preparando la parte 2…' })).toBeDisabled();
    expect(within(dialogo).getByRole('button', { name: 'Parte 1 de 3 · 180 carnets' })).toBeDisabled();
    await waitFor(() => expect(peticiones(api, RUTA_PARTE(2))).toHaveLength(1));
    responder();
    await waitFor(() => expect(nombres).toEqual(['carnets-2-de-3.pdf']));
    expect(peticiones(api, RUTA_PARTE(1))).toHaveLength(0);
  });

  it('429: dice que ya hay una descarga en camino y deja reintentar', async () => {
    servidor(
      'SECRETARIA',
      {},
      { 1: () => new Response(JSON.stringify(error('DEMASIADAS_SOLICITUDES', 429).cuerpo), { status: 429 }) },
    );
    const dialogo = await abrir();
    await userEvent.click(await within(dialogo).findByRole('button', { name: 'Descargar' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('Ya se está preparando una descarga');
    expect(within(dialogo).getByRole('button', { name: 'Descargar' })).toBeEnabled();
    expect(nombres).toEqual([]);
  });

  it('404: avisa que la lista cambió y vuelve a pedir las cantidades', async () => {
    const api = servidor(
      'SECRETARIA',
      {},
      { 1: () => new Response(JSON.stringify(error('NO_ENCONTRADO', 404).cuerpo), { status: 404 }) },
    );
    const dialogo = await abrir();
    await userEvent.click(await within(dialogo).findByRole('button', { name: 'Descargar' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('No hay carnets en esa parte');
    await waitFor(() => expect(peticiones(api, RUTA_RESUMEN)).toHaveLength(2));
    expect(nombres).toEqual([]);
  });

  it('un 403 al descargar no deja nada a la vista: ni el diálogo ni la lista de atrás', async () => {
    let permitido = true;
    servidor(
      'SECRETARIA',
      {
        [RUTA_LISTA]: () => (permitido ? { estado: 200, cuerpo: LISTA } : error('SIN_PERMISO', 403)),
      },
      {
        1: () => {
          permitido = false;
          return new Response(JSON.stringify(error('SIN_PERMISO', 403).cuerpo), { status: 403 });
        },
      },
    );
    mostrar('/panel/alumnos');
    expect(await screen.findByText(/Huamán Ríos/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Descargar carnets' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Descargar' }));

    expect(await screen.findByText('No tienes permiso para ver la lista de alumnos.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(/Huamán Ríos/)).not.toBeInTheDocument();
    expect(nombres).toEqual([]);
  });

  it('un 403 del resumen tampoco deja nada a la vista, aunque la lista todavía respondiera', async () => {
    servidor('SECRETARIA', { [RUTA_RESUMEN]: () => error('SIN_PERMISO', 403) });
    mostrar('/panel/alumnos');
    expect(await screen.findByText(/Huamán Ríos/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Descargar carnets' }));
    expect(await screen.findByText('No tienes permiso para ver la lista de alumnos.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(/Huamán Ríos/)).not.toBeInTheDocument();
  });

  it('un 401 al descargar lleva al ingreso sin dejar la lista', async () => {
    let conSesion = true;
    servidor(
      'ADMIN',
      {
        [RUTA_SESION]: () => (conSesion ? { estado: 200, cuerpo: sesionDe('ADMIN') } : error('NO_AUTENTICADO', 401)),
      },
      {
        1: () => {
          conSesion = false;
          return new Response(JSON.stringify(error('NO_AUTENTICADO', 401).cuerpo), { status: 401 });
        },
      },
    );
    const dialogo = await abrir();
    await userEvent.click(await within(dialogo).findByRole('button', { name: 'Descargar' }));
    expect(await screen.findByRole('heading', { name: 'Entra por el enlace de tu academia' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(/Huamán Ríos/)).not.toBeInTheDocument();
  });
});
