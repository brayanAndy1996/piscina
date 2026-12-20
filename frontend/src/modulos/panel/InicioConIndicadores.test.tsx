import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mostrar, sesionDe, simularApi } from '../../pruebas-api';

// spec 032, criterio 17 (pruebas no protegidas): en `/panel`, S, E y AL ven lo mismo que antes y la web no pide `GET /api/dashboard`; el
// menú no gana ninguna opción. La API se simula; una ruta sin manejador responde 404.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const AHORA = new Date('2026-12-20T15:00:00.000Z');

function servidor(rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO') {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol, { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: null } }),
    'GET /api/pagos/pendientes': () => ({ estado: 200, cuerpo: { pagos: [] } }),
    'GET /api/solicitudes?estado=ACTIVAS': () => ({ estado: 200, cuerpo: { solicitudes: [] } }),
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('los demás roles no cambian (criterio 17)', () => {
  it.each(['SECRETARIA', 'ENTRENADOR', 'ALUMNO'] as const)(
    '%s ve su inicio sin la sección de indicadores y la web no pide /api/dashboard',
    async (rol) => {
      const api = servidor(rol);
      mostrar('/panel');
      expect(await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' })).toBeInTheDocument();
      if (rol === 'SECRETARIA') {
        // Termina de cargar el resumen de recepción: ahí habría salido cualquier petición del dashboard.
        await waitFor(() => expect(screen.queryByText(/^Cargando/)).not.toBeInTheDocument());
      }
      expect(screen.queryByRole('region', { name: 'Indicadores de la academia' })).not.toBeInTheDocument();
      expect(screen.queryByText('Indicadores de la academia')).not.toBeInTheDocument();
      expect(api.mock.calls.filter(([url]) => String(url).startsWith('/api/dashboard'))).toHaveLength(0);
    },
  );

  it('la secretaria sigue viendo los tres bloques de recepción', async () => {
    servidor('SECRETARIA');
    mostrar('/panel');
    expect(await screen.findByRole('region', { name: /^Caja (de hoy|del )/ })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Comprobantes por verificar' })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Solicitudes activas' })).toBeInTheDocument();
  });

  it('el administrador la ve y el menú no tiene ninguna opción nueva de indicadores', async () => {
    servidor('ADMIN');
    mostrar('/panel');
    expect(await screen.findByRole('region', { name: 'Indicadores de la academia' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /indicadores|dashboard/i })).not.toBeInTheDocument();
  });
});
