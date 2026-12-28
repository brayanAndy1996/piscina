import type { DetalleDeAuditoria, FilaDeAuditoria } from '@aquagestion/contratos';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, mostrar, type Respuesta, sesionDe, simularApi } from '../../pruebas-api';
import { Rutas } from '../../rutas/Rutas';

// Spec 036 (auditoría avanzada), entrega a, criterio 19: la pantalla «Auditoría» (filtros, lista con «Ver más», detalle y sin acceso). Pruebas no protegidas.

/** 10/03/2027 a las 10:00 de Lima. */
const AHORA = new Date('2027-03-10T15:00:00Z');
const BASE = 'GET /api/auditoria?desde=2027-03-01&hasta=2027-03-10';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ALUMNO = { id: id(901), nombres: 'Camila', apellidos: 'Huaman', inactivo: false };
const PERSONA = id(801);

const fila = (n: number, extra: Partial<FilaDeAuditoria> = {}): FilaDeAuditoria => ({
  id: id(n),
  // 08/03/2027 17:20 de Lima.
  fechaHora: '2027-03-08T22:20:00.000Z',
  quien: { nombre: 'Rosa Alvarez', rol: 'Secretaria', inactivo: false },
  tipo: 'Pagos',
  operacion: 'Aprobó un pago',
  sobre: 'Pago de marzo de 2027',
  alumno: ALUMNO,
  ...extra,
});

const lista = (operaciones: FilaDeAuditoria[], hayMas = false): Respuesta => ({
  estado: 200,
  cuerpo: { desde: '2027-03-01', hasta: '2027-03-10', operaciones, hayMas },
});

const detalle = (extra: Partial<DetalleDeAuditoria> = {}): Respuesta => ({
  estado: 200,
  cuerpo: {
    ...fila(1),
    ip: '190.1.2.3',
    datos: [],
    motivo: null,
    hayOtrosDatos: false,
    tieneDatosAnteriores: false,
    ...extra,
  },
});

const opciones: Respuesta = {
  estado: 200,
  cuerpo: {
    tipos: [
      { valor: 'PAGOS', nombre: 'Pagos' },
      { valor: 'OTRAS', nombre: 'Otras' },
    ],
    personas: [{ id: PERSONA, nombres: 'Rosa', apellidos: 'Alvarez', rol: 'Secretaria', activo: false }],
  },
};

const sesion =
  (rol: 'ADMIN' | 'SECRETARIA' = 'ADMIN') =>
  () => ({ estado: 200, cuerpo: sesionDe(rol) });

function api(rutas: Parameters<typeof simularApi>[0] = {}) {
  return simularApi({
    'GET /api/sesion': sesion(),
    'GET /api/auditoria/opciones': () => opciones,
    [BASE]: () => lista([fila(1)]),
    ...rutas,
  });
}

const pedidos = (simulado: ReturnType<typeof simularApi>) =>
  simulado.mock.calls.map(([url]) => url).filter((url) => url.startsWith('/api/auditoria'));

const operaciones = () => screen.findByRole('list', { name: 'Operaciones' });
const filas = () => screen.getByRole('list', { name: 'Operaciones' }).querySelectorAll('button');
const ver = () => screen.getByRole('button', { name: 'Ver operaciones' });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
});
afterEach(() => vi.useRealTimers());

describe('«Auditoría»: la lista (criterios 6 y 19 b)', () => {
  it('pide del día 1 a hoy y muestra cada operación en palabras, con la hora de Lima y sin botones de editar ni borrar', async () => {
    api({
      [BASE]: () =>
        lista([
          fila(1),
          fila(2, {
            quien: { nombre: 'AquaGestión', rol: null, inactivo: false },
            operacion: 'Creó una cuenta',
            sobre: null,
            alumno: null,
          }),
          fila(3, {
            quien: { nombre: 'Luis Paz', rol: 'Administrador', inactivo: true },
            alumno: { ...ALUMNO, inactivo: true },
          }),
        ]),
    });
    mostrar('/panel/auditoria');
    const primera = within(await operaciones()).getAllByRole('button')[0]!;
    for (const texto of [
      '08/03/2027 17:20',
      'Aprobó un pago',
      'Pagos',
      'Rosa Alvarez, Secretaria',
      'Pago de marzo de 2027',
      'Alumno: Camila Huaman',
    ]) {
      expect(primera).toHaveTextContent(texto);
    }
    expect(filas()[1]).toHaveTextContent('AquaGestión');
    expect(filas()[1]).not.toHaveTextContent('Alumno:');
    expect(filas()[2]).toHaveTextContent('Luis Paz, Administrador (inactivo)');
    expect(filas()[2]).toHaveTextContent('Camila Huaman (inactivo)');
    expect(screen.getByText('Del 01/03/2027 al 10/03/2027.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /editar|borrar|eliminar/i })).not.toBeInTheDocument();
    expect(screen.getByRole('main').textContent).not.toContain(id(1));
  });

  it('dice «No hay operaciones con esos filtros»', async () => {
    api({ [BASE]: () => lista([]) });
    mostrar('/panel/auditoria');
    expect(await screen.findByText('No hay operaciones con esos filtros')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ver más' })).not.toBeInTheDocument();
  });

  it('ante un error ofrece «Reintentar»', async () => {
    let veces = 0;
    api({ [BASE]: () => (++veces === 1 ? error('ERROR_INTERNO', 500) : lista([fila(1)])) });
    mostrar('/panel/auditoria');
    expect(await screen.findByText(/No se pudieron cargar las operaciones/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await operaciones()).toBeInTheDocument();
  });

  it('la secretaria que escribe la dirección ve «sin permiso» y no se pide nada (criterio 19 h)', async () => {
    const simulado = api({ 'GET /api/sesion': sesion('SECRETARIA') });
    mostrar('/panel/auditoria');
    expect(await screen.findByRole('heading', { name: 'No tienes permiso para ver esta página' })).toBeInTheDocument();
    expect(pedidos(simulado)).toEqual([]);
    expect(screen.queryByRole('link', { name: 'Auditoría' })).not.toBeInTheDocument();
  });
});

describe('«Auditoría»: los filtros (criterio 19 a)', () => {
  it('ofrece los tipos, las personas (también las inactivas), la web, AquaGestión y el sistema', async () => {
    api();
    mostrar('/panel/auditoria');
    const quien = await screen.findByRole('combobox', { name: 'Quién' });
    await within(quien).findByRole('option', { name: 'Rosa Alvarez · Secretaria (inactivo)' });
    for (const nombre of ['Todos', 'Persona desde la web', 'AquaGestión', 'Sistema']) {
      expect(within(quien).getByRole('option', { name: nombre })).toBeInTheDocument();
    }
    expect(
      within(screen.getByRole('combobox', { name: 'Tipo' })).getByRole('option', { name: 'Otras' }),
    ).toBeInTheDocument();
  });

  it('aplica fechas, tipo, quién y alumno solo al pulsar «Ver operaciones»; «Limpiar» vuelve a lo de siempre', async () => {
    const filtrada = `GET /api/auditoria?desde=2027-02-01&hasta=2027-03-10&tipo=PAGOS&quien=WEB&alumnoId=${ALUMNO.id}`;
    const simulado = api({
      [filtrada]: () => lista([fila(2)]),
      'POST /api/alumnos/buscar': () => ({
        estado: 200,
        cuerpo: {
          alumnos: [
            {
              ...ALUMNO,
              inactivo: undefined,
              dni: '70000001',
              estado: 'ALUMNO_ACTIVO',
              nivel: 'BASICO',
              tieneFoto: false,
            },
          ],
          hayMas: false,
        },
      }),
    });
    const usuario = userEvent.setup();
    mostrar('/panel/auditoria');
    await operaciones();
    await usuario.clear(screen.getByLabelText('Desde'));
    await usuario.type(screen.getByLabelText('Desde'), '2027-02-01');
    await usuario.selectOptions(screen.getByLabelText('Tipo'), 'PAGOS');
    await usuario.selectOptions(screen.getByLabelText('Quién'), 'WEB');
    await usuario.type(screen.getByLabelText('Buscar por DNI o nombre'), 'Camila');
    await usuario.click(screen.getByRole('button', { name: 'Buscar' }));
    await usuario.click(await screen.findByRole('button', { name: /Camila Huaman.*Nivel/ }));
    expect(pedidos(simulado).filter((url) => url.includes('tipo='))).toEqual([]);

    await usuario.click(ver());
    await waitFor(() => expect(pedidos(simulado)).toContain(filtrada.slice(4)));
    // El DNI escrito va en el cuerpo de la búsqueda, nunca en la dirección.
    expect(llamadas(simulado, 'POST /api/alumnos/buscar')).toEqual([{ texto: 'Camila' }]);

    await usuario.click(screen.getByRole('button', { name: 'Limpiar' }));
    expect(screen.getByLabelText('Desde')).toHaveValue('2027-03-01');
    expect(screen.getByLabelText('Tipo')).toHaveValue('');
    expect(screen.getByLabelText('Quién')).toHaveValue('');
    expect(screen.getByLabelText('Buscar por DNI o nombre')).toBeInTheDocument();
    await waitFor(() => expect(pedidos(simulado).filter((url) => url === BASE.slice(4))).toHaveLength(2));
  });

  it('no pide un rango con futuro ni de más de 12 meses, y lo dice junto al campo', async () => {
    const simulado = api();
    const usuario = userEvent.setup();
    mostrar('/panel/auditoria');
    await operaciones();
    const antes = pedidos(simulado).length;
    await usuario.clear(screen.getByLabelText('Hasta'));
    await usuario.type(screen.getByLabelText('Hasta'), '2027-03-11');
    await usuario.click(ver());
    expect(await screen.findByText('La fecha no puede ser posterior a hoy.')).toBeInTheDocument();
    await usuario.clear(screen.getByLabelText('Hasta'));
    await usuario.type(screen.getByLabelText('Hasta'), '2027-03-10');
    await usuario.clear(screen.getByLabelText('Desde'));
    await usuario.type(screen.getByLabelText('Desde'), '2026-03-10');
    await usuario.click(ver());
    expect(await screen.findByText(/El periodo no puede pasar de 12 meses/)).toBeInTheDocument();
    expect(pedidos(simulado)).toHaveLength(antes);
  });

  it('un 400 de la API se muestra junto a su campo', async () => {
    api({
      [BASE]: () =>
        error('SOLICITUD_INVALIDA', 400, { errores: [{ campo: 'desde', mensaje: 'Revisa la fecha inicial.' }] }),
    });
    mostrar('/panel/auditoria');
    expect(await screen.findByText('Revisa la fecha inicial.')).toBeInTheDocument();
  });

  it('una respuesta que llega tarde, de los filtros anteriores, no se muestra', async () => {
    let responder: (respuesta: Respuesta) => void = () => undefined;
    api({
      [BASE]: () => new Promise<Respuesta>((resolver) => (responder = resolver)),
      [`${BASE}&tipo=PAGOS`]: () => lista([fila(2, { operacion: 'La nueva' })]),
    });
    const usuario = userEvent.setup();
    mostrar('/panel/auditoria');
    await usuario.selectOptions(await screen.findByLabelText('Tipo'), 'PAGOS');
    await usuario.click(ver());
    expect(await screen.findByText('La nueva')).toBeInTheDocument();
    responder(lista([fila(1, { operacion: 'La vieja' })]));
    await new Promise((resolver) => setTimeout(resolver, 20));
    expect(screen.queryByText('La vieja')).not.toBeInTheDocument();
    expect(screen.getByText('La nueva')).toBeInTheDocument();
  });
});

describe('«Auditoría»: «Ver más» (criterio 19 b)', () => {
  const siguiente = `${BASE}&despuesDe=${id(2)}`;

  it('pide desde la última fila, una sola vez con doble clic, y no repite filas', async () => {
    let responder: (respuesta: Respuesta) => void = () => undefined;
    const simulado = api({
      [BASE]: () => lista([fila(1), fila(2)], true),
      [siguiente]: () => new Promise<Respuesta>((resolver) => (responder = resolver)),
    });
    const usuario = userEvent.setup();
    mostrar('/panel/auditoria');
    await operaciones();
    const boton = screen.getByRole('button', { name: 'Ver más' });
    await usuario.dblClick(boton);
    await waitFor(() => expect(boton).toHaveAttribute('aria-disabled', 'true'));
    expect(pedidos(simulado).filter((url) => url === siguiente.slice(4))).toHaveLength(1);
    responder(lista([fila(2), fila(3)]));
    await waitFor(() => expect(filas()).toHaveLength(3));
    expect(screen.queryByRole('button', { name: 'Ver más' })).not.toBeInTheDocument();
    expect(screen.getByText('Se muestran 3 operaciones.')).toBeInTheDocument();
    // El botón desapareció: el foco del teclado pasa a la primera fila nueva.
    await waitFor(() => expect(filas()[2]).toHaveFocus());
  });

  it('si la página siguiente falla, lo dice, conserva las filas y deja reintentar', async () => {
    let veces = 0;
    api({
      [BASE]: () => lista([fila(1), fila(2)], true),
      [siguiente]: () => (++veces === 1 ? error('ERROR_INTERNO', 500) : lista([fila(3)])),
    });
    mostrar('/panel/auditoria');
    await operaciones();
    await userEvent.click(screen.getByRole('button', { name: 'Ver más' }));
    expect(await screen.findByText(/No se pudieron cargar más operaciones/)).toBeInTheDocument();
    expect(filas()).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Ver más' }));
    await waitFor(() => expect(filas()).toHaveLength(3));
  });

  it.each([
    [401, 'NO_AUTENTICADO'],
    [403, 'SIN_PERMISO'],
  ])('con un %i no queda ningún dato a la vista (criterio 19 g)', async (estado, codigo) => {
    let sinSesion = false;
    api({
      'GET /api/sesion': () => (sinSesion && estado === 401 ? error(codigo, 401) : sesion()()),
      [BASE]: () => lista([fila(1), fila(2)], true),
      [siguiente]: () => {
        sinSesion = true;
        return error(codigo, estado);
      },
    });
    mostrar('/panel/auditoria');
    await operaciones();
    await userEvent.click(screen.getByRole('button', { name: 'Ver más' }));
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Operaciones' })).not.toBeInTheDocument());
    expect(document.body.textContent).not.toContain('Camila');
    expect(document.body.textContent).not.toContain('Rosa Alvarez');
    expect(screen.queryByLabelText('Quién')).not.toBeInTheDocument();
  });
});

describe('«Auditoría»: el detalle (criterios 11 a 16 y 19 c a f)', () => {
  const RUTA = `GET /api/auditoria/${id(1)}`;

  async function abrir() {
    mostrar('/panel/auditoria');
    await operaciones();
    await userEvent.click(filas()[0]!);
    return screen.findByRole('dialog', { name: 'Aprobó un pago' });
  }

  it('muestra «Antes» y «Después», los datos sueltos, el motivo, la IP y el enlace a la ficha; al cerrar todo sigue igual', async () => {
    api({
      [RUTA]: () =>
        detalle({
          datos: [
            { dato: 'Monto ajustado', antes: 'Sin ajuste', despues: 'S/ 100.00' },
            { dato: 'Total', antes: 'S/ 120.00', despues: 'S/ 100.00' },
            { dato: 'Ticket', despues: '15' },
          ],
          motivo: { visible: true, texto: 'Descuento por hermanos' },
        }),
    });
    const dialogo = await abrir();
    const tabla = await within(dialogo).findByRole('table', { name: 'Qué cambió' });
    expect(
      within(tabla)
        .getAllByRole('columnheader')
        .map((c) => c.textContent),
    ).toEqual(['Dato', 'Antes', 'Después']);
    expect(within(tabla).getByRole('row', { name: /Monto ajustado/ })).toHaveTextContent('Sin ajuste');
    expect(within(tabla).getByRole('row', { name: /Total/ })).toHaveTextContent('S/ 120.00');
    expect(tabla).not.toHaveTextContent('Ticket');
    expect(dialogo).toHaveTextContent('Ticket15');
    expect(dialogo).toHaveTextContent('Motivo: Descuento por hermanos');
    expect(dialogo).toHaveTextContent('190.1.2.3');
    expect(dialogo).toHaveTextContent('08/03/2027 17:20');
    expect(within(dialogo).getByRole('link', { name: 'Ver la ficha' })).toHaveAttribute(
      'href',
      `/panel/alumnos/${ALUMNO.id}`,
    );
    expect(dialogo).not.toHaveTextContent('no se muestra');
    expect(within(dialogo).queryByRole('button', { name: /editar|borrar|eliminar/i })).not.toBeInTheDocument();

    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(filas()[0]).toHaveFocus();
  });

  it('sin «antes» no hay columnas; dice que hay un motivo y otros datos que no se muestran', async () => {
    api({
      [RUTA]: () =>
        detalle({
          datos: [{ dato: 'Tope', despues: '2' }],
          motivo: { visible: false },
          hayOtrosDatos: true,
          alumno: null,
          ip: null,
        }),
    });
    const dialogo = await abrir();
    expect(await within(dialogo).findByText('Se guardó un motivo, pero aquí no se muestra')).toBeInTheDocument();
    expect(within(dialogo).getByText('Hay otros datos guardados que no se muestran')).toBeInTheDocument();
    expect(within(dialogo).queryByRole('table')).not.toBeInTheDocument();
    expect(dialogo).not.toHaveTextContent('Antes');
    expect(dialogo).not.toHaveTextContent('Dirección IP');
    expect(within(dialogo).queryByRole('link')).not.toBeInTheDocument();
  });

  it('una operación que ya no está lo dice, y un fallo deja reintentar', async () => {
    let veces = 0;
    api({ [RUTA]: () => (++veces === 1 ? error('ERROR_INTERNO', 500) : error('NO_ENCONTRADO', 404)) });
    const dialogo = await abrir();
    await userEvent.click(await within(dialogo).findByRole('button', { name: 'Reintentar' }));
    expect(await within(dialogo).findByText('No encontramos esta operación.')).toBeInTheDocument();
    expect(within(dialogo).queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('con un 403 en el detalle se cierra y no queda ningún dato', async () => {
    api({ [RUTA]: () => error('SIN_PERMISO', 403) });
    mostrar('/panel/auditoria');
    await operaciones();
    await userEvent.click(filas()[0]!);
    expect(await screen.findByText('No se puede mostrar la auditoría.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('Camila');
  });
});

describe('«Auditoría»: los filtros se conservan al volver (criterio 19 f)', () => {
  function Atras() {
    const navegar = useNavigate();
    const state: unknown = useLocation().state;
    return (
      <>
        <button type="button" onClick={() => void navegar(-1)}>
          Atrás del navegador
        </button>
        <p data-testid="historial">{JSON.stringify(state)}</p>
      </>
    );
  }

  function mostrarConAtras() {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={cliente}>
        <MemoryRouter initialEntries={['/panel/auditoria']}>
          <Rutas />
          <Atras />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    return cliente;
  }

  const historial = () => screen.getByTestId('historial').textContent;
  const atras = () => screen.getByRole('button', { name: 'Atrás del navegador' });
  const guardados = (cliente: QueryClient) => cliente.getQueryCache().findAll({ queryKey: ['auditoria', 'filtros'] });

  const buscarAlumno = {
    'POST /api/alumnos/buscar': () => ({
      estado: 200,
      cuerpo: {
        alumnos: [
          {
            id: ALUMNO.id,
            nombres: ALUMNO.nombres,
            apellidos: ALUMNO.apellidos,
            dni: '70000001',
            estado: 'ALUMNO_ACTIVO',
            nivel: 'BASICO',
            tieneFoto: false,
          },
        ],
        hayMas: false,
      },
    }),
  };

  async function elegirAlumno(usuario: ReturnType<typeof userEvent.setup>) {
    await usuario.type(screen.getByLabelText('Buscar por DNI o nombre'), 'Camila');
    await usuario.click(screen.getByRole('button', { name: 'Buscar' }));
    await usuario.click(await screen.findByRole('button', { name: /Camila Huaman.*Nivel/ }));
  }

  async function irALaFicha(usuario: ReturnType<typeof userEvent.setup>) {
    await usuario.click(filas()[0]!);
    await usuario.click(await screen.findByRole('link', { name: 'Ver la ficha' }));
  }

  it('después de ir a la ficha y volver siguen puestos, también la persona elegida', async () => {
    const filtrada = `${BASE}&tipo=PAGOS&quien=${PERSONA}`;
    const simulado = api({ [filtrada]: () => lista([fila(1)]), [`GET /api/auditoria/${id(1)}`]: () => detalle() });
    const usuario = userEvent.setup();
    mostrarConAtras();
    const quien = await screen.findByLabelText('Quién');
    await within(screen.getByLabelText('Quién')).findByRole('option', { name: /Rosa Alvarez/ });
    await usuario.selectOptions(screen.getByLabelText('Tipo'), 'PAGOS');
    await usuario.selectOptions(screen.getByLabelText('Quién'), PERSONA);
    expect(quien).toBeDefined();
    await usuario.click(ver());
    await waitFor(() => expect(pedidos(simulado)).toContain(filtrada.slice(4)));
    await operaciones();
    await usuario.click(filas()[0]!);
    await usuario.click(await screen.findByRole('link', { name: 'Ver la ficha' }));
    expect(screen.queryByRole('heading', { name: 'Auditoría' })).not.toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Atrás del navegador' }));

    expect(await screen.findByRole('heading', { name: 'Auditoría' })).toBeInTheDocument();
    await within(screen.getByLabelText('Quién')).findByRole('option', { name: /Rosa Alvarez/ });
    expect(screen.getByLabelText('Tipo')).toHaveValue('PAGOS');
    expect(screen.getByLabelText('Quién')).toHaveValue(PERSONA);
    expect(pedidos(simulado).filter((url) => url === filtrada.slice(4))).toHaveLength(2);
  });

  it('el nombre del alumno elegido no queda en el historial: vive en la memoria de la sesión y se borra con ella', async () => {
    const filtrada = `${BASE}&alumnoId=${ALUMNO.id}`;
    const simulado = api({
      ...buscarAlumno,
      [filtrada]: () => lista([fila(1)]),
      [`GET /api/auditoria/${id(1)}`]: () => detalle(),
    });
    const usuario = userEvent.setup();
    const cliente = mostrarConAtras();
    await operaciones();
    await elegirAlumno(usuario);
    await usuario.click(ver());
    await waitFor(() => expect(pedidos(simulado)).toContain(filtrada.slice(4)));
    await operaciones();
    expect(historial()).not.toMatch(/Camila|Huaman/);
    expect(historial()).not.toContain(ALUMNO.id);
    expect(guardados(cliente)).toHaveLength(1);
    expect(guardados(cliente)[0]!.queryKey.at(-1)).toContain('delfines');
    // Mientras dure la sesión no caduca, aunque nadie la mire.
    expect(guardados(cliente)[0]!.options.gcTime).toBe(Infinity);

    await irALaFicha(usuario);
    expect(historial()).not.toMatch(/Camila|Huaman/);
    // Lo mismo que hace «Cerrar sesión»: sin la memoria, volver atrás muestra los filtros de siempre.
    cliente.clear();
    await usuario.click(atras());
    await operaciones();
    expect(screen.getByLabelText('Buscar por DNI o nombre')).toBeInTheDocument();
    expect(pedidos(simulado).at(-1)).not.toContain('alumnoId');
  });

  it('si lo guardado deja de valer, el formulario y lo que se pide vuelven a lo de siempre', async () => {
    // Sin «Hasta», el rango llega hasta hoy: dos días después pasa de 12 meses.
    const antigua = `GET /api/auditoria?desde=2026-03-11&tipo=PAGOS&alumnoId=${ALUMNO.id}`;
    const despues = 'GET /api/auditoria?desde=2027-03-01&hasta=2027-03-12';
    const simulado = api({
      ...buscarAlumno,
      [antigua]: () => lista([fila(1)]),
      [despues]: () => lista([fila(1)]),
      [`GET /api/auditoria/${id(1)}`]: () => detalle(),
    });
    const usuario = userEvent.setup();
    mostrarConAtras();
    await operaciones();
    await usuario.clear(screen.getByLabelText('Desde'));
    await usuario.type(screen.getByLabelText('Desde'), '2026-03-11');
    await usuario.clear(screen.getByLabelText('Hasta'));
    await usuario.selectOptions(screen.getByLabelText('Tipo'), 'PAGOS');
    await elegirAlumno(usuario);
    await usuario.click(ver());
    await waitFor(() => expect(pedidos(simulado)).toContain(antigua.slice(4)));
    await operaciones();
    await irALaFicha(usuario);

    vi.setSystemTime(new Date('2027-03-12T15:00:00Z'));
    await usuario.click(atras());
    await operaciones();
    expect(screen.getByLabelText('Desde')).toHaveValue('2027-03-01');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2027-03-12');
    expect(screen.getByLabelText('Tipo')).toHaveValue('');
    expect(screen.getByLabelText('Buscar por DNI o nombre')).toBeInTheDocument();
    expect(pedidos(simulado).at(-1)).toBe(despues.slice(4));
  });

  it('desde la ficha de quien todavía no es alumno lo dice y deja volver a «Auditoría» con los filtros', async () => {
    const filtrada = `${BASE}&tipo=PAGOS`;
    // La ficha no está en las rutas simuladas: responde 404, como la de quien nunca pagó.
    const simulado = api({ [filtrada]: () => lista([fila(1)]), [`GET /api/auditoria/${id(1)}`]: () => detalle() });
    const usuario = userEvent.setup();
    mostrarConAtras();
    await operaciones();
    await usuario.selectOptions(screen.getByLabelText('Tipo'), 'PAGOS');
    await usuario.click(ver());
    await waitFor(() => expect(pedidos(simulado)).toContain(filtrada.slice(4)));
    await operaciones();
    await irALaFicha(usuario);
    expect(await screen.findByText('Esta persona todavía no es alumno: no tiene ficha.')).toBeInTheDocument();
    expect(screen.queryByText(/No encontramos este carnet/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Volver a intentar' })).not.toBeInTheDocument();
    await usuario.click(screen.getByRole('link', { name: '← Volver a Auditoría' }));
    expect(await screen.findByRole('heading', { name: 'Auditoría' })).toBeInTheDocument();
    expect(screen.getByLabelText('Tipo')).toHaveValue('PAGOS');
  });
});
