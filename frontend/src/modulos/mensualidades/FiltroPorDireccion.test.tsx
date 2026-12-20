import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mostrar, rutaActual, sesionDe, simularApi } from '../../pruebas-api';

// spec 032, criterio 18 (pruebas no protegidas): `/panel/mensualidades?estado=` elige el filtro inicial; un valor que no es uno de los cuatro
// estados se ignora y sin el parámetro la pantalla es la de siempre. La API se simula.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f71';
const AHORA = new Date('2026-11-27T15:00:00.000Z');

function listado() {
  return {
    mes: '2026-11',
    hoy: '2026-11-27',
    totales: { AL_DIA: 0, POR_VENCER: 0, VENCIDO: 0, PENDIENTE_VERIFICACION: 0 },
    alumnos: [],
    hayMas: false,
  };
}

function servidor() {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ADMIN', { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    'GET /api/mensualidades?mes=2026-11': () => ({ estado: 200, cuerpo: listado() }),
    'GET /api/mensualidades?mes=2026-11&estado=POR_VENCER': () => ({ estado: 200, cuerpo: listado() }),
    'GET /api/mensualidades?mes=2026-11&estado=VENCIDO': () => ({ estado: 200, cuerpo: listado() }),
  });
}

function pedidas(api: ReturnType<typeof simularApi>): string[] {
  return api.mock.calls.map(([url, opciones]) => `${opciones?.method ?? 'GET'} ${url}`);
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

describe('/panel/mensualidades?estado= (criterio 18)', () => {
  it('con estado=POR_VENCER abre con el filtro «Por vencer» elegido y pide solo ese estado', async () => {
    const api = servidor();
    mostrar('/panel/mensualidades?estado=POR_VENCER');
    const estado = await screen.findByRole('combobox', { name: 'Estado' });
    expect(estado).toHaveValue('POR_VENCER');
    expect(pedidas(api)).toContain('GET /api/mensualidades?mes=2026-11&estado=POR_VENCER');
  });

  it.each(['TODOS', 'por_vencer', 'AL_DIA2', ''])(
    'un valor inválido (%j) se ignora y abre sin filtro',
    async (valor) => {
      const api = servidor();
      mostrar(`/panel/mensualidades?estado=${valor}`);
      const estado = await screen.findByRole('combobox', { name: 'Estado' });
      expect(estado).toHaveValue('');
      expect(pedidas(api).filter((p) => p.includes('estado='))).toHaveLength(0);
      expect(pedidas(api)).toContain('GET /api/mensualidades?mes=2026-11');
    },
  );

  it('sin el parámetro, la pantalla es la de siempre', async () => {
    servidor();
    mostrar('/panel/mensualidades');
    expect(await screen.findByRole('combobox', { name: 'Estado' })).toHaveValue('');
  });

  it('el filtro inicial se puede cambiar y la dirección no se reescribe', async () => {
    servidor();
    mostrar('/panel/mensualidades?estado=POR_VENCER');
    const estado = await screen.findByRole('combobox', { name: 'Estado' });
    await userEvent.selectOptions(estado, 'VENCIDO');
    expect(estado).toHaveValue('VENCIDO');
    expect(rutaActual()).toBe('/panel/mensualidades?estado=POR_VENCER');
  });
});
