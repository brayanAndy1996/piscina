import type { DatoAnterior, DetalleDeAuditoria, FilaDeAuditoria } from '@aquagestion/contratos';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mostrar, sesionDe, simularApi, simularUrlLocal } from '../../pruebas-api';
import { Rutas } from '../../rutas/Rutas';

// Spec 036 (auditoría avanzada), entrega b, criterio 30: «Descargar Excel» y «Ver datos anteriores». Pruebas no protegidas.

/** 10/03/2027 a las 10:00 de Lima. */
const AHORA = new Date('2027-03-10T15:00:00Z');
const RANGO = 'desde=2027-03-01&hasta=2027-03-10';
const XLSX = '/api/auditoria/xlsx';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ALUMNO = { id: id(901), nombres: 'Camila', apellidos: 'Huaman', inactivo: false };
const ANTERIORES = `/api/auditoria/${id(1)}/datos-anteriores`;

const fila: FilaDeAuditoria = {
  id: id(1),
  fechaHora: '2027-03-08T22:20:00.000Z',
  quien: { nombre: 'Rosa Alvarez', rol: 'Secretaria', inactivo: false },
  tipo: 'Datos del alumno',
  operacion: 'Editó los datos de un alumno',
  sobre: null,
  alumno: ALUMNO,
};

const detalle = (extra: Partial<DetalleDeAuditoria> = {}): DetalleDeAuditoria => ({
  ...fila,
  ip: null,
  datos: [{ dato: 'Campos cambiados', despues: 'Celular del apoderado, Alergias' }],
  motivo: null,
  hayOtrosDatos: false,
  tieneDatosAnteriores: true,
  ...extra,
});

const DATOS: DatoAnterior[] = [
  { dato: 'Celular del apoderado', antes: '987 000 111', despues: '987 000 222' },
  { dato: 'Dirección', antes: null, despues: 'Av. Los Olivos 120' },
  { dato: 'Alergias', reservado: true },
];

const json = (cuerpo: unknown, estado = 200) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } });
const fallo = (estado: number, codigo: string, detalles?: unknown) =>
  json({ codigo, mensaje: `Mensaje de ${codigo}`, ...(detalles ? { detalles } : {}) }, estado);
const excel = (nombre = 'delfines-auditoria-2027-03-01-al-2027-03-10.xlsx') =>
  new Response('contenido', {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${nombre}"`,
    },
  });
const anteriores = (datos: DatoAnterior[] = DATOS) => json({ alumno: ALUMNO, datos });

interface Servidor {
  sesion?: () => Response;
  lista?: (url: string) => Response;
  detalle?: () => Response;
  archivo?: (url: string) => Response | Promise<Response>;
  datos?: () => Response | Promise<Response>;
}

function servidor(cfg: Servidor = {}) {
  const base = simularApi({
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: null } }),
    'GET /api/auditoria/opciones': () => ({
      estado: 200,
      cuerpo: { tipos: [{ valor: 'DATOS_DEL_ALUMNO', nombre: 'Datos del alumno' }], personas: [] },
    }),
    'DELETE /api/sesion': () => ({ estado: 204 }),
  });
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, opciones?: RequestInit) => {
      const metodo = opciones?.method ?? 'GET';
      if (metodo === 'GET' && url === '/api/sesion') {
        return Promise.resolve((cfg.sesion ?? (() => json(sesionDe('ADMIN'))))());
      }
      if (url.startsWith(XLSX)) return Promise.resolve((cfg.archivo ?? (() => excel()))(url));
      if (url === ANTERIORES) return Promise.resolve((cfg.datos ?? anteriores)());
      if (url === `/api/auditoria/${id(1)}`) return Promise.resolve((cfg.detalle ?? (() => json(detalle())))());
      if (url === '/api/auditoria' || url.startsWith('/api/auditoria?')) {
        const lista = () => json({ desde: '2027-03-01', hasta: '2027-03-10', operaciones: [fila], hayMas: false });
        return Promise.resolve((cfg.lista ?? lista)(url));
      }
      return base(url, opciones);
    }),
  );
}

const pedidos = () =>
  vi
    .mocked(fetch)
    .mock.calls.map(([url]) => url)
    .filter((url): url is string => typeof url === 'string');
const descargasPedidas = () => pedidos().filter((url) => url.startsWith(XLSX));
const anterioresPedidos = () => pedidos().filter((url) => url === ANTERIORES);

/** Una respuesta que no llega hasta que se la suelta. */
function lenta(porOmision: () => Response) {
  let soltar: (respuesta: Response) => void = () => undefined;
  const pedir = () =>
    new Promise<Response>((resolver) => {
      soltar = resolver;
    });
  return { pedir, soltar: (respuesta: Response = porOmision()) => soltar(respuesta) };
}

/** Hace algo que la pantalla atiende después (soltar una respuesta, volver a la ventana) y deja que React termine. */
const soltarYEsperar = (accion: () => unknown) =>
  act(async () => {
    accion();
    await Promise.resolve();
  });

const filas = () => screen.getByRole('list', { name: 'Operaciones' }).querySelectorAll('button');
const botonDeExcel = () => screen.getByRole('button', { name: 'Descargar Excel' });
const botonDeVer = () => screen.getByRole('button', { name: 'Ver datos anteriores' });

async function abrirLaPantalla(cfg: Servidor = {}) {
  servidor(cfg);
  mostrar('/panel/auditoria');
  await screen.findByRole('list', { name: 'Operaciones' });
}

async function abrirElDetalle(cfg: Servidor = {}) {
  await abrirLaPantalla(cfg);
  await userEvent.click(filas()[0]!);
  const dialogo = await screen.findByRole('dialog', { name: 'Editó los datos de un alumno' });
  await within(dialogo).findByText('Fecha y hora');
  return dialogo;
}

let entregados: string[];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
  simularUrlLocal();
  entregados = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    entregados.push(this.download);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('«Auditoría»: «Descargar Excel» (criterio 30)', () => {
  it('pide el archivo con los filtros aplicados, no con los que se están escribiendo, y con el nombre de la API', async () => {
    await abrirLaPantalla();
    await userEvent.selectOptions(screen.getByLabelText('Tipo'), 'DATOS_DEL_ALUMNO');
    await userEvent.click(screen.getByRole('button', { name: 'Ver operaciones' }));
    await screen.findByRole('list', { name: 'Operaciones' });
    // Ya se escribe otra cosa sin aplicarla.
    await userEvent.selectOptions(screen.getByLabelText('Tipo'), '');
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2027-02-01' } });
    await userEvent.click(botonDeExcel());
    await waitFor(() => expect(entregados).toEqual(['delfines-auditoria-2027-03-01-al-2027-03-10.xlsx']));
    expect(descargasPedidas()).toEqual([`${XLSX}?${RANGO}&tipo=DATOS_DEL_ALUMNO`]);
  });

  it('con las fechas vacías pide el rango que mostró la lista, y sin `despuesDe` aunque se haya usado «Ver más»', async () => {
    await abrirLaPantalla({
      lista: (url) =>
        json({
          desde: '2027-03-01',
          hasta: '2027-03-10',
          operaciones: [url.includes('despuesDe') ? { ...fila, id: id(2) } : fila],
          hayMas: !url.includes('despuesDe'),
        }),
    });
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '' } });
    await userEvent.click(screen.getByRole('button', { name: 'Ver operaciones' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Ver más' }));
    await waitFor(() => expect(filas()).toHaveLength(2));
    // El día cambia con la pantalla abierta: sigue siendo lo que se ve.
    vi.setSystemTime(new Date('2027-03-11T15:00:00Z'));
    await userEvent.click(botonDeExcel());
    await waitFor(() => expect(descargasPedidas()).toEqual([`${XLSX}?${RANGO}`]));
  });

  it('mientras se arma dice que está en camino y un segundo clic no pide otro', async () => {
    const lento = lenta(excel);
    await abrirLaPantalla({ archivo: lento.pedir });
    await userEvent.click(botonDeExcel());
    const boton = await screen.findByRole('button', { name: 'Preparando el archivo…' });
    expect(boton).toHaveAttribute('aria-disabled', 'true');
    expect(boton).toBeEnabled();
    expect(screen.getByText('Puede tardar unos segundos; no cierres la página.')).toBeInTheDocument();
    await userEvent.click(boton);
    await waitFor(() => expect(descargasPedidas()).toHaveLength(1));
    lento.soltar();
    await waitFor(() => expect(entregados).toHaveLength(1));
    expect(descargasPedidas()).toHaveLength(1);
    await waitFor(() => expect(botonDeExcel()).toHaveAttribute('aria-disabled', 'false'));
  });

  const ERRORES: [number, string, string][] = [
    [422, 'REPORTE_DEMASIADO_GRANDE', 'Son más de 5 000 operaciones. Elige menos días o un tipo.'],
    [429, 'DEMASIADAS_SOLICITUDES', 'Hay muchas descargas en curso. Intenta en unos segundos.'],
    [500, 'ERROR_INTERNO', 'No se pudo descargar el archivo'],
  ];
  for (const [estado, codigo, mensaje] of ERRORES) {
    it(`un ${estado} dice «${mensaje}», deja intentarlo otra vez y se quita al volver a ver`, async () => {
      await abrirLaPantalla({ archivo: () => fallo(estado, codigo) });
      await userEvent.click(botonDeExcel());
      expect(await screen.findByRole('alert')).toHaveTextContent(mensaje);
      expect(entregados).toEqual([]);
      expect(botonDeExcel()).toHaveAttribute('aria-disabled', 'false');
      await userEvent.click(screen.getByRole('button', { name: 'Ver operaciones' }));
      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    });
  }

  it('un 400 va junto a su campo', async () => {
    await abrirLaPantalla({
      archivo: () =>
        fallo(400, 'SOLICITUD_INVALIDA', { errores: [{ campo: 'desde', mensaje: 'Elige hasta 12 meses.' }] }),
    });
    await userEvent.click(botonDeExcel());
    expect(await screen.findByRole('alert')).toHaveTextContent('Elige hasta 12 meses.');
    expect(screen.getByLabelText('Desde')).toHaveAccessibleDescription('Elige hasta 12 meses.');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  for (const [estado, codigo] of [
    [401, 'NO_AUTENTICADO'],
    [403, 'SIN_PERMISO'],
  ] as const) {
    it(`un ${estado} no deja ningún dato a la vista`, async () => {
      await abrirLaPantalla({ archivo: () => fallo(estado, codigo) });
      await userEvent.click(botonDeExcel());
      await waitFor(() => expect(screen.queryByText(/Camila/)).not.toBeInTheDocument());
      expect(entregados).toEqual([]);
    });
  }

  it('no hay botón mientras la lista no llega, y sí aunque no encuentre nada', async () => {
    servidor({ lista: () => fallo(500, 'ERROR_INTERNO') });
    mostrar('/panel/auditoria');
    await screen.findByText(/No se pudieron cargar las operaciones/);
    expect(screen.queryByRole('button', { name: 'Descargar Excel' })).not.toBeInTheDocument();
  });

  it('sin operaciones se puede descargar igual (el archivo dice «Sin datos en el periodo»)', async () => {
    servidor({ lista: () => json({ desde: '2027-03-01', hasta: '2027-03-10', operaciones: [], hayMas: false }) });
    mostrar('/panel/auditoria');
    await screen.findByText('No hay operaciones con esos filtros');
    await userEvent.click(botonDeExcel());
    await waitFor(() => expect(entregados).toHaveLength(1));
  });
});

describe('«Auditoría»: «Ver datos anteriores» (criterios 23, 24 y 30)', () => {
  it('solo se ofrece si la operación tiene datos anteriores', async () => {
    const dialogo = await abrirElDetalle({ detalle: () => json(detalle({ tieneDatosAnteriores: false })) });
    expect(within(dialogo).queryByRole('button', { name: 'Ver datos anteriores' })).not.toBeInTheDocument();
    expect(dialogo).not.toHaveTextContent('Queda registrado que los viste.');
  });

  it('no se piden hasta pulsar; salen en palabras y de la salud solo que cambió; volver a la ventana no los repite', async () => {
    const dialogo = await abrirElDetalle();
    expect(dialogo).toHaveTextContent('Queda registrado que los viste.');
    expect(botonDeVer()).toHaveAccessibleDescription('Queda registrado que los viste.');
    expect(anterioresPedidos()).toHaveLength(0);
    await userEvent.click(botonDeVer());
    const tabla = await within(dialogo).findByRole('table', { name: 'Datos anteriores' });
    const celular = within(tabla).getByRole('row', { name: /Celular del apoderado/ });
    expect(celular).toHaveTextContent('987 000 111');
    expect(celular).toHaveTextContent('987 000 222');
    expect(within(tabla).getByRole('row', { name: /Dirección/ })).toHaveTextContent('Sin dato');
    expect(tabla).not.toHaveTextContent('Alergias');
    expect(within(dialogo).getByRole('listitem')).toHaveTextContent('Alergias: cambió. El valor no se muestra');
    expect(screen.queryByRole('button', { name: 'Ver datos anteriores' })).not.toBeInTheDocument();
    expect(within(dialogo).getByRole('heading', { name: 'Datos anteriores' })).toHaveFocus();
    // Lo que sigue al título no tiene controles: con Tab el foco vuelve al principio de la ventana, no a la página de atrás.
    await userEvent.keyboard('{Tab}');
    expect(within(dialogo).getByRole('button', { name: 'Cerrar' })).toHaveFocus();
    await soltarYEsperar(() => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(anterioresPedidos()).toHaveLength(1);
    expect(tabla).toBeInTheDocument();
  });

  it('un doble clic no los pide dos veces, tampoco en modo estricto', async () => {
    const lento = lenta(() => anteriores());
    servidor({ datos: lento.pedir });
    render(
      <StrictMode>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/panel/auditoria']}>
            <Rutas />
          </MemoryRouter>
        </QueryClientProvider>
      </StrictMode>,
    );
    await screen.findByRole('list', { name: 'Operaciones' });
    await userEvent.click(filas()[0]!);
    await userEvent.dblClick(await screen.findByRole('button', { name: 'Ver datos anteriores' }));
    const boton = await screen.findByRole('button', { name: 'Cargando los datos…' });
    expect(boton).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(boton);
    await waitFor(() => expect(anterioresPedidos()).toHaveLength(1));
    await soltarYEsperar(() => lento.soltar());
    expect(await screen.findByRole('table', { name: 'Datos anteriores' })).toBeInTheDocument();
    expect(anterioresPedidos()).toHaveLength(1);
  });

  it('al cerrar el detalle desaparecen y no quedan en ningún lado; al abrirlo otra vez hay que pulsar de nuevo', async () => {
    servidor();
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={cliente}>
        <MemoryRouter initialEntries={['/panel/auditoria']}>
          <Rutas />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByRole('list', { name: 'Operaciones' });
    await userEvent.click(filas()[0]!);
    await userEvent.click(await screen.findByRole('button', { name: 'Ver datos anteriores' }));
    await screen.findByText('987 000 111');
    const enMemoria = () =>
      JSON.stringify([
        cliente
          .getQueryCache()
          .getAll()
          .map((consulta) => consulta.state.data),
        cliente
          .getMutationCache()
          .getAll()
          .map((mutacion) => mutacion.state.data),
        window.history.state,
        { ...localStorage },
        { ...sessionStorage },
      ]);
    expect(enMemoria()).not.toContain('987 000');

    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cerrar' }));
    expect(document.body.textContent).not.toContain('987 000');
    await userEvent.click(filas()[0]!);
    expect(await screen.findByRole('button', { name: 'Ver datos anteriores' })).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('987 000');
    expect(anterioresPedidos()).toHaveLength(1);
  });

  it('una respuesta que llega con el detalle ya cerrado no aparece al abrirlo otra vez', async () => {
    const lento = lenta(() => anteriores());
    const dialogo = await abrirElDetalle({ datos: lento.pedir });
    await userEvent.click(botonDeVer());
    await waitFor(() => expect(anterioresPedidos()).toHaveLength(1));
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cerrar' }));
    await userEvent.click(filas()[0]!);
    await screen.findByRole('button', { name: 'Ver datos anteriores' });
    await soltarYEsperar(() => lento.soltar());
    expect(document.body.textContent).not.toContain('987 000');
    expect(botonDeVer()).toHaveAttribute('aria-disabled', 'false');
  });

  it('un fallo lo dice y deja pulsar otra vez', async () => {
    let veces = 0;
    const dialogo = await abrirElDetalle({
      datos: () => (++veces === 1 ? fallo(500, 'ERROR_INTERNO') : anteriores()),
    });
    await userEvent.click(botonDeVer());
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('No se pudieron cargar los datos anteriores.');
    expect(anterioresPedidos()).toHaveLength(1);
    await userEvent.click(botonDeVer());
    expect(await within(dialogo).findByRole('table', { name: 'Datos anteriores' })).toBeInTheDocument();
    expect(within(dialogo).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('un 404 lo dice y no ofrece repetir', async () => {
    const dialogo = await abrirElDetalle({ datos: () => fallo(404, 'NO_ENCONTRADO') });
    await userEvent.click(botonDeVer());
    expect(await within(dialogo).findByText('No encontramos esta operación.')).toBeInTheDocument();
    expect(within(dialogo).queryByRole('button', { name: 'Ver datos anteriores' })).not.toBeInTheDocument();
  });

  for (const [estado, codigo] of [
    [401, 'NO_AUTENTICADO'],
    [403, 'SIN_PERMISO'],
  ] as const) {
    it(`un ${estado} no deja ningún dato a la vista`, async () => {
      await abrirElDetalle({ datos: () => fallo(estado, codigo) });
      await userEvent.click(botonDeVer());
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(document.body.textContent).not.toContain('Camila');
    });
  }

  it('si la sesión pasa a ser de otra persona, desaparecen', async () => {
    let persona = id(701);
    await abrirElDetalle({ sesion: () => json(sesionDe('ADMIN', { id: persona })) });
    await userEvent.click(botonDeVer());
    await screen.findByText('987 000 111');
    persona = id(702);
    await soltarYEsperar(() => window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(document.body.textContent).not.toContain('987 000'));
    expect(anterioresPedidos()).toHaveLength(1);
  });

  it('si al pulsar la sesión ya es de otra persona, no se piden', async () => {
    let persona = id(701);
    await abrirElDetalle({ sesion: () => json(sesionDe('ADMIN', { id: persona })) });
    persona = id(702);
    await userEvent.click(botonDeVer());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(anterioresPedidos()).toHaveLength(0);
  });

  it('al cerrar sesión desaparecen', async () => {
    await abrirElDetalle();
    await userEvent.click(botonDeVer());
    await screen.findByText('987 000 111');
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
    await waitFor(() => expect(document.body.textContent).not.toContain('987 000'));
  });
});
