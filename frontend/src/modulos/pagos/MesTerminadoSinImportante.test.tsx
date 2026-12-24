import { screen } from '@testing-library/react';
import { periodoDeMeses } from '@aquagestion/contratos';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mostrar, sesionDe, simularApi } from '../../pruebas-api';

// Spec 021e, criterio 164 y 202: la tarjeta de un pago de un mes terminado se distingue con la utilidad `tarjeta-atencion` y no con clases con `!`. La API
// se simula; el borde calculado lo comprueba la E2E (jsdom no carga la hoja de estilos).

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const AHORA = new Date('2026-11-24T15:00:00.000Z');

function pendiente(n: number, codigo: string, extra: Record<string, unknown>) {
  return {
    id: `a${n}111111-1111-4111-8111-111111111111`,
    metodo: 'YAPE',
    monto: '88.00',
    numeroOperacion: `OP-${codigo}`,
    fechaOperacion: '2026-11-24',
    enviadoEn: '2026-11-24T14:30:00.000Z',
    solicitud: { id: `b${n}111111-1111-4111-8111-111111111111`, codigo },
    cliente: { nombres: 'Lucía Fernanda', apellidos: 'Prado Quispe', dni: '45678912' },
    periodo: periodoDeMeses('2026-11'),
    mesTerminado: false,
    ...extra,
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
  simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA', { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    'GET /api/pagos/pendientes': () => ({
      estado: 200,
      cuerpo: {
        pagos: [
          pendiente(1, 'AQ-7F3K9X', {}),
          pendiente(2, 'AQ-2B4C6D', {
            periodo: periodoDeMeses('2026-10'),
            mesTerminado: true,
            fechaOperacion: '2026-10-30',
          }),
        ],
      },
    }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: null } }),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

const clasesDe = (elemento: HTMLElement) => Array.from(elemento.classList);

describe('tarjeta del mes terminado sin `!` (criterio 164)', () => {
  it('solo la del mes terminado lleva `tarjeta-atencion`, junto a `tarjeta`, y ninguna usa clases con `!`', async () => {
    mostrar('/panel/pagos');
    const terminada = await screen.findByRole('article', { name: 'Pago de la solicitud AQ-2B4C6D' });
    const normal = await screen.findByRole('article', { name: 'Pago de la solicitud AQ-7F3K9X' });

    expect(clasesDe(terminada)).toContain('tarjeta');
    expect(clasesDe(terminada)).toContain('tarjeta-atencion');
    expect(clasesDe(normal)).toContain('tarjeta');
    expect(clasesDe(normal)).not.toContain('tarjeta-atencion');

    for (const tarjeta of [terminada, normal]) {
      expect(clasesDe(tarjeta).filter((c) => c.startsWith('!') || c.endsWith('!'))).toEqual([]);
      expect(tarjeta.className).not.toMatch(/border-2|border-atencion/);
    }
  });

  it('el aviso de mes terminado conserva su texto', async () => {
    mostrar('/panel/pagos');
    expect(await screen.findByText(/Es de octubre de 2026, un mes que ya terminó/)).toBeInTheDocument();
  });
});
