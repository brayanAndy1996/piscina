import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mostrar, sesionDe, simularApi } from '../../pruebas-api';

// Spec 021e, criterios 182, 185 y 202 (PQ-E4, DT-83): el texto visible de «Ver las clases afectadas», «Ver el detalle» y «Ver la ficha» es el comienzo de
// su nombre accesible (label-content-name-mismatch), que no cambia: lo leen las pruebas de cierres y de recuperaciones. La API se simula.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_VIGENTE = 'c1111111-1111-4111-8111-111111111111';
const ID_ANULADO = 'c2222222-2222-4222-8222-222222222222';
const ID_ALUMNO = 'a1111111-1111-4111-8111-111111111111';
const ID_SOLICITUD = 'b1111111-1111-4111-8111-111111111111';
const AHORA = new Date('2026-11-24T15:00:00.000Z');

function cierre(extra: Record<string, unknown>) {
  return {
    id: ID_VIGENTE,
    fecha: '2026-12-15',
    todoElDia: true,
    horaInicio: null,
    horaFin: null,
    motivo: 'FERIADO',
    detalle: 'Feriado de prueba',
    estado: 'VIGENTE',
    registradoEn: '2026-11-24T14:00:00.000Z',
    anulacion: null,
    clasesAfectadas: 1,
    ...extra,
  };
}

const MI_ACADEMIA = {
  academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null },
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
});

afterEach(() => {
  vi.useRealTimers();
});

/** El texto visible de un enlace es el comienzo de su nombre accesible (WCAG 2.5.3). */
function esComienzoDelNombre(enlace: HTMLElement) {
  const visible = (enlace.textContent ?? '').trim();
  const nombre = enlace.getAttribute('aria-label') ?? '';
  expect(visible).not.toBe('');
  expect(nombre.startsWith(visible)).toBe(true);
}

describe('días de cierre (criterio 182)', () => {
  it('«Ver las clases afectadas» y «Ver el detalle» son el comienzo de su nombre accesible, que no cambia', async () => {
    simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ADMIN', { id: ID_YO }) }),
      'GET /api/cierres': () => ({
        estado: 200,
        cuerpo: {
          desde: '2026-11-01',
          hasta: '2027-02-24',
          hayMas: false,
          cierres: [
            cierre({}),
            cierre({
              id: ID_ANULADO,
              fecha: '2026-12-17',
              estado: 'ANULADO',
              clasesAfectadas: 0,
              anulacion: { en: '2026-11-24T14:30:00.000Z', motivo: 'Se canceló el feriado' },
            }),
          ],
        },
      }),
    });
    mostrar('/panel/cierres');

    const vigente = within(await screen.findByRole('article', { name: 'Cierre del 15/12/2026' }));
    const clases = vigente.getByRole('link', { name: 'Ver las clases afectadas del cierre del 15/12/2026' });
    expect(clases).toHaveTextContent(/^Ver las clases afectadas$/);
    esComienzoDelNombre(clases);

    const anulado = within(screen.getByRole('article', { name: 'Cierre del 17/12/2026' }));
    const detalle = anulado.getByRole('link', { name: 'Ver el detalle del cierre del 17/12/2026' });
    expect(detalle).toHaveTextContent(/^Ver el detalle$/);
    esComienzoDelNombre(detalle);

    // Los textos de antes ya no están como texto visible.
    expect(screen.queryByText('Ver clases afectadas')).not.toBeInTheDocument();
    expect(screen.queryByText('Ver detalle')).not.toBeInTheDocument();
  });
});

describe('cambios de nivel (criterio 185)', () => {
  it('«Ver la ficha» es el comienzo de su nombre accesible «Ver la ficha de X», que no cambia', async () => {
    simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA', { id: ID_YO }) }),
      'GET /api/mi-academia': () => ({ estado: 200, cuerpo: MI_ACADEMIA }),
      'GET /api/aprobaciones': () => ({
        estado: 200,
        cuerpo: {
          hayMas: false,
          totales: { NIVEL: 1, EVALUACION: 0, COMENTARIO: 0, FOTO: 0 },
          pendientes: [
            {
              id: ID_SOLICITUD,
              tipo: 'NIVEL',
              alumno: { id: ID_ALUMNO, nombres: 'Lucía Fernanda', apellidos: 'Prado Quispe', nivel: 'BASICO' },
              nivelActual: 'BASICO',
              nivelPropuesto: 'INTERMEDIO',
              motivo: 'Domina el crol y la respiración.',
              entrenador: { nombres: 'Ernesto', apellidos: 'Valdivia Soto' },
              creadaEn: '2026-11-25T15:00:00.000Z',
            },
          ],
        },
      }),
    });
    mostrar('/panel/aprobaciones');

    const tarjeta = within(
      await screen.findByRole('article', { name: 'Cambio de nivel de Lucía Fernanda Prado Quispe' }),
    );
    const ficha = tarjeta.getByRole('link', { name: 'Ver la ficha de Lucía Fernanda Prado Quispe' });
    expect(ficha).toHaveTextContent(/^Ver la ficha$/);
    expect(ficha).toHaveAttribute('href', `/panel/alumnos/${ID_ALUMNO}`);
    esComienzoDelNombre(ficha);
    expect(screen.queryByText('Ver ficha')).not.toBeInTheDocument();
  });
});
