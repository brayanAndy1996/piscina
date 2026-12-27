import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { error, llamadas, type Manejador, mostrar, sesionDe, simularApi } from '../../pruebas-api';
import { textoDeClasesPorProgramar } from './AvisoDeClasesPorProgramar';

// Spec 045b, criterios 32 y 33: el aviso del alumno y del apoderado en su panel. La API se simula: cuántas le faltan lo decide ella.

const RUTA_PANEL = 'GET /api/mi-panel';
const RUTA = 'GET /api/mi-panel/clases-por-programar';

const PANEL = {
  hoy: '2027-03-10',
  mesEnCurso: '2027-03',
  alumno: {
    nombres: 'Lucía Fernanda',
    apellidos: 'Prado Quispe',
    dni: '45678912',
    nivel: 'BASICO',
    edad: 11,
    estado: 'ALUMNO_ACTIVO',
  },
  mensualidad: { pagadoHasta: null, proximoInicio: null, estado: null, actual: null, siguiente: null },
  mesesDeAsistencia: ['2027-03'],
};

function servidor(porProgramar: Manejador) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ALUMNO') }),
    [RUTA_PANEL]: () => ({ estado: 200, cuerpo: PANEL }),
    [RUTA]: porProgramar,
  });
}

const conClases = (porProgramar: number) => () => ({
  estado: 200,
  cuerpo: { hoy: '2027-03-10', hasta: '2027-03-31', porProgramar },
});

async function abrirPanel() {
  mostrar('/panel');
  await screen.findByRole('heading', { level: 2, name: 'Mis datos' });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('el aviso de las clases por programar (045b, criterio 32)', () => {
  it('dice cuántas le faltan, de qué mes y hasta cuándo', async () => {
    servidor(conClases(3));
    await abrirPanel();
    expect(
      await screen.findByText('Te faltan programar 3 clases de marzo. Pídelas en recepción antes del 31 de marzo.'),
    ).toBeInTheDocument();
  });

  it('con una sola lo dice en singular', () => {
    expect(textoDeClasesPorProgramar(1, '2027-04-30')).toBe(
      'Te falta programar 1 clase de abril. Pídela en recepción antes del 30 de abril.',
    );
    expect(textoDeClasesPorProgramar(2, '2028-02-29')).toBe(
      'Te faltan programar 2 clases de febrero. Pídelas en recepción antes del 29 de febrero.',
    );
  });

  it('sin clases por programar no muestra nada', async () => {
    const api = servidor(conClases(0));
    await abrirPanel();
    expect(llamadas(api, RUTA)).toHaveLength(1);
    expect(screen.queryByText(/programar/)).not.toBeInTheDocument();
  });

  it('si la lectura falla, el resto del panel sigue igual y no se muestra ningún aviso', async () => {
    servidor(() => error('ERROR_INTERNO', 500));
    await abrirPanel();
    expect(screen.getByRole('heading', { level: 2, name: 'Mi mensualidad' })).toBeInTheDocument();
    expect(screen.queryByText(/programar/)).not.toBeInTheDocument();
  });
});
