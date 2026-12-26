import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { periodoDeMeses } from '@aquagestion/contratos';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { llamadas, mostrar, sesionDe, simularApi } from '../../pruebas-api';
import { Rutas } from '../../rutas/Rutas';

// Spec 023b, criterio 34 (pruebas no protegidas): el campo «Buscar por código, DNI o nombre» de /panel/solicitudes. Busca al enviar, se combina con el filtro de estado, lleva la
// búsqueda en la clave de la consulta y se limpia con «Quitar búsqueda». La API se simula; la búsqueda misma la prueba el backend (criterios 32 y 33).

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const S1 = 'a1111111-1111-4111-8111-111111111111';
const PLAN = 'b1111111-1111-4111-8111-111111111111';
const CLASE = 'c1111111-1111-4111-8111-111111111111';
const ACTIVAS = 'GET /api/solicitudes?estado=ACTIVAS';
const TODAS = 'GET /api/solicitudes?estado=TODAS';

function solicitud(extra: Record<string, unknown> = {}) {
  return {
    id: S1,
    codigo: 'AQ-7F3K9X',
    estado: 'PENDIENTE_PAGO',
    creadaEn: '2026-11-20T15:00:00.000Z',
    reservaVenceEn: '2026-11-21T20:30:00.000Z',
    nombres: 'Lucía Fernanda',
    apellidos: 'Prado Quispe',
    dni: '45678912',
    telefono: '987654321',
    menorDeEdad: false,
    plan: { id: PLAN, nombre: 'Plan 3 veces' },
    clases: [{ id: CLASE, nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
    periodo: periodoDeMeses('2026-11'),
    clasesTotales: 5,
    monto: '88.00',
    ajuste: null,
    pago: null,
    ...extra,
  };
}

const LUCIA = solicitud();
const PEDRO = solicitud({
  id: 'a2222222-2222-4222-8222-222222222222',
  codigo: 'AQ-4D6E8F',
  nombres: 'Pedro',
  dni: '40987654',
});

function servidor(rutas: Record<string, unknown[]>) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA') }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    ...Object.fromEntries(
      Object.entries(rutas).map(([clave, solicitudes]) => [clave, () => ({ estado: 200, cuerpo: { solicitudes } })]),
    ),
  });
}

const campo = () => screen.getByRole('textbox', { name: 'Buscar por código, DNI o nombre' });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('/panel/solicitudes: búsqueda (criterio 34)', () => {
  it('sin buscar pide la lista de siempre; busca al enviar con «Buscar» o con Enter, y la dirección lleva el texto codificado', async () => {
    const api = servidor({
      [ACTIVAS]: [LUCIA, PEDRO],
      'GET /api/solicitudes?estado=ACTIVAS&buscar=luc%C3%ADa': [LUCIA],
      'GET /api/solicitudes?estado=ACTIVAS&buscar=45678912': [LUCIA],
    });
    mostrar('/panel/solicitudes');
    const usuario = userEvent.setup();
    await screen.findByRole('article', { name: 'Solicitud AQ-4D6E8F' });
    expect(screen.queryByRole('button', { name: 'Quitar búsqueda' })).not.toBeInTheDocument();

    // Escribir no busca todavía.
    await usuario.type(campo(), 'lucía');
    expect(llamadas(api, 'GET /api/solicitudes?estado=ACTIVAS&buscar=luc%C3%ADa')).toHaveLength(0);

    await usuario.click(screen.getByRole('button', { name: 'Buscar' }));
    await screen.findByRole('article', { name: 'Solicitud AQ-7F3K9X' });
    expect(screen.queryByRole('article', { name: 'Solicitud AQ-4D6E8F' })).not.toBeInTheDocument();
    expect(llamadas(api, 'GET /api/solicitudes?estado=ACTIVAS&buscar=luc%C3%ADa')).toHaveLength(1);

    // Enter también busca, y el texto se recorta.
    await usuario.clear(campo());
    await usuario.type(campo(), '  45678912  {Enter}');
    await screen.findByRole('article', { name: 'Solicitud AQ-7F3K9X' });
    expect(llamadas(api, 'GET /api/solicitudes?estado=ACTIVAS&buscar=45678912')).toHaveLength(1);
  });

  it('se combina con el filtro de estado y «Quitar búsqueda» vuelve a la lista completa', async () => {
    const api = servidor({
      [ACTIVAS]: [LUCIA, PEDRO],
      [TODAS]: [LUCIA, PEDRO],
      'GET /api/solicitudes?estado=TODAS&buscar=pedro': [PEDRO],
    });
    mostrar('/panel/solicitudes');
    const usuario = userEvent.setup();
    await screen.findByRole('article', { name: 'Solicitud AQ-4D6E8F' });

    await usuario.type(campo(), 'pedro{Enter}');
    await screen.findByRole('button', { name: 'Quitar búsqueda' });
    await usuario.click(screen.getByRole('button', { name: 'Todas' }));
    const tarjeta = await screen.findByRole('article', { name: 'Solicitud AQ-4D6E8F' });
    expect(within(tarjeta).getByText('Pedro Prado Quispe')).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Solicitud AQ-7F3K9X' })).not.toBeInTheDocument();
    expect(llamadas(api, 'GET /api/solicitudes?estado=TODAS&buscar=pedro')).toHaveLength(1);

    await usuario.click(screen.getByRole('button', { name: 'Quitar búsqueda' }));
    await screen.findByRole('article', { name: 'Solicitud AQ-7F3K9X' });
    expect(campo()).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Quitar búsqueda' })).not.toBeInTheDocument();
  });

  it('sin resultados dice «No hay solicitudes que coincidan con «{texto}».»', async () => {
    servidor({ [ACTIVAS]: [LUCIA], 'GET /api/solicitudes?estado=ACTIVAS&buscar=zzzz': [] });
    mostrar('/panel/solicitudes');
    const usuario = userEvent.setup();
    await screen.findByRole('article', { name: 'Solicitud AQ-7F3K9X' });

    await usuario.type(campo(), 'zzzz{Enter}');
    expect(await screen.findByText('No hay solicitudes que coincidan con «zzzz».')).toBeInTheDocument();
    expect(screen.queryByText('No hay solicitudes activas.')).not.toBeInTheDocument();
  });

  it('un texto de una letra se rechaza antes de pedir nada y uno vacío equivale a quitar la búsqueda', async () => {
    const api = servidor({ [ACTIVAS]: [LUCIA], 'GET /api/solicitudes?estado=ACTIVAS&buscar=ab': [] });
    mostrar('/panel/solicitudes');
    const usuario = userEvent.setup();
    await screen.findByRole('article', { name: 'Solicitud AQ-7F3K9X' });

    await usuario.type(campo(), 'a{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('La búsqueda debe tener de 2 a 60 caracteres');
    expect(campo()).toHaveAttribute('aria-invalid', 'true');
    expect(api.mock.calls.filter(([url]) => String(url).includes('buscar='))).toHaveLength(0);

    await usuario.clear(campo());
    await usuario.type(campo(), 'ab{Enter}');
    await screen.findByText('No hay solicitudes que coincidan con «ab».');
    await usuario.clear(campo());
    await usuario.type(campo(), '   {Enter}');
    await screen.findByRole('article', { name: 'Solicitud AQ-7F3K9X' });
    expect(screen.queryByRole('button', { name: 'Quitar búsqueda' })).not.toBeInTheDocument();
  });

  it('la clave de la consulta lleva la academia, la identidad de la sesión y la búsqueda', async () => {
    servidor({ [ACTIVAS]: [LUCIA], 'GET /api/solicitudes?estado=ACTIVAS&buscar=pedro': [PEDRO] });
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={cliente}>
        <MemoryRouter initialEntries={['/panel/solicitudes']}>
          <Rutas />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const usuario = userEvent.setup();
    await screen.findByRole('article', { name: 'Solicitud AQ-7F3K9X' });
    await usuario.type(campo(), 'pedro{Enter}');
    await screen.findByRole('article', { name: 'Solicitud AQ-4D6E8F' });
    const claves = () =>
      cliente
        .getQueryCache()
        .findAll({ queryKey: ['solicitudes'] })
        .map((q) => q.queryKey);
    expect(claves()).toContainEqual(['solicitudes', 'delfines', ID_YO, 'ACTIVAS', 'pedro']);
    expect(claves()).toContainEqual(['solicitudes', 'delfines', ID_YO, 'ACTIVAS']);
  });
});
