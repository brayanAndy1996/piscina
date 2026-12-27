import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { error, llamadas, type Manejador, mostrar, rutaActual, sesionDe, simularApi } from '../../../pruebas-api';

// Spec 045b, criterios 31 y 33: la página «Clases por completar» de recepción, con sus dos listas. La API se simula: quién sale y cuántas clases son lo
// decide ella (y lo prueban las de integración).

const RUTA = 'GET /api/clases-por-completar';
const ID_ANA = 'a1111111-1111-4111-8111-111111111111';
const ID_BETO = 'b2222222-2222-4222-8222-222222222222';
const ID_CARLA = 'c3333333-3333-4333-8333-333333333333';

const ANA = {
  alumnoId: ID_ANA,
  nombres: 'Ana',
  apellidos: 'Castro Ruiz',
  nivel: 'BASICO',
  restantes: 12,
  enSuHorario: 5,
  extras: 0,
  porAsignar: 7,
};
const BETO = {
  ...ANA,
  alumnoId: ID_BETO,
  nombres: 'Beto',
  apellidos: 'Díaz Solís',
  restantes: 3,
  enSuHorario: 1,
  extras: 1,
  porAsignar: 1,
};
const CARLA = { alumnoId: ID_CARLA, nombres: 'Carla', apellidos: 'Mora Paz', nivel: 'INTERMEDIO', noUsadas: 3 };

function listas(
  esteMes: unknown[] = [ANA, BETO],
  mesPasado: unknown[] = [CARLA],
  { masEsteMes = false, masPasado = false } = {},
) {
  return {
    hoy: '2027-04-02',
    mes: '2027-04',
    esteMes: { alumnos: esteMes, hayMas: masEsteMes },
    mesPasado: { alumnos: mesPasado, hayMas: masPasado },
  };
}

function servidor(rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO' = 'SECRETARIA', ruta?: Manejador) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    [RUTA]: ruta ?? (() => ({ estado: 200, cuerpo: listas() })),
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('«Clases por completar» (045b, criterios 31 y 33)', () => {
  it.each(['ADMIN', 'SECRETARIA'] as const)('%s la abre desde el menú y ve «Este mes» con cada ficha', async (rol) => {
    servidor(rol);
    mostrar('/panel/clases-por-completar');
    const usuario = userEvent.setup();
    expect(await screen.findByRole('heading', { level: 1, name: 'Clases por completar' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Este mes (2)' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Del mes pasado (1)' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/hasta el 30 de abril/)).toBeInTheDocument();

    const filas = within(screen.getByRole('list', { name: 'Alumnos con clases por programar' })).getAllByRole('link');
    expect(filas).toHaveLength(2);
    expect(filas[0]).toHaveTextContent('Castro Ruiz, Ana');
    expect(filas[0]).toHaveTextContent('Faltan programar 7');
    expect(filas[0]).toHaveTextContent('Nivel Básico · Le quedan 12 · 5 en su horario');
    expect(filas[0]).not.toHaveTextContent('clases extra');
    expect(filas[0]).toHaveAttribute('href', `/panel/alumnos/${ID_ANA}#clases-del-mes`);
    expect(filas[1]).toHaveTextContent('Falta programar 1');
    expect(filas[1]).toHaveTextContent('1 clase extra');
    expect(
      within(screen.getByRole('navigation', { name: 'Menú principal' })).getByRole('link', {
        name: 'Clases por completar',
      }),
    ).toHaveAttribute('href', '/panel/clases-por-completar');
    await usuario.click(filas[0] as HTMLElement);
    expect(rutaActual()).toBe(`/panel/alumnos/${ID_ANA}`);
  });

  it('«Del mes pasado» muestra las clases sin usar, lleva a la sección de recuperables y queda en la dirección', async () => {
    servidor();
    mostrar('/panel/clases-por-completar');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Del mes pasado (1)' }));
    expect(rutaActual()).toBe('/panel/clases-por-completar?lista=mes-pasado');
    expect(screen.getByText(/clases de marzo y todavía no se las pasaron a abril/)).toBeInTheDocument();
    const fila = within(screen.getByRole('list', { name: 'Alumnos con clases del mes pasado' })).getByRole('link');
    expect(fila).toHaveTextContent('Mora Paz, Carla');
    expect(fila).toHaveTextContent('3 clases sin usar');
    expect(fila).toHaveTextContent('Nivel Intermedio');
    expect(fila).toHaveAttribute('href', `/panel/alumnos/${ID_CARLA}#clases-recuperables`);
  });

  it('en enero, el mes pasado es diciembre', async () => {
    servidor('ADMIN', () => ({
      estado: 200,
      cuerpo: { ...listas([], []), hoy: '2027-01-02', mes: '2027-01' },
    }));
    mostrar('/panel/clases-por-completar?lista=mes-pasado');
    expect(await screen.findByText('No hay clases de diciembre por pasar.')).toBeInTheDocument();
  });

  it('cada lista vacía lo dice', async () => {
    servidor('ADMIN', () => ({ estado: 200, cuerpo: listas([], []) }));
    mostrar('/panel/clases-por-completar');
    const usuario = userEvent.setup();
    expect(await screen.findByText('Nadie tiene clases por programar este mes.')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Del mes pasado (0)' }));
    expect(screen.getByText('No hay clases de marzo por pasar.')).toBeInTheDocument();
  });

  it('avisa si la lista viene recortada', async () => {
    servidor('ADMIN', () => ({ estado: 200, cuerpo: listas([ANA], [CARLA], { masEsteMes: true }) }));
    mostrar('/panel/clases-por-completar');
    expect(await screen.findByRole('button', { name: 'Este mes (1+)' })).toBeInTheDocument();
    expect(
      screen.getByText('Se muestran los primeros 1. Al completar sus clases, aparecen los siguientes.'),
    ).toBeInTheDocument();
  });

  it('en «Del mes pasado», los siguientes aparecen al pasarlas', async () => {
    servidor('ADMIN', () => ({ estado: 200, cuerpo: listas([ANA], [CARLA], { masPasado: true }) }));
    mostrar('/panel/clases-por-completar?lista=mes-pasado');
    expect(
      await screen.findByText('Se muestran los primeros 1. Al pasarlas, aparecen los siguientes.'),
    ).toBeInTheDocument();
  });

  it('con una sola clase por usar lo dice en singular', async () => {
    servidor('ADMIN', () => ({ estado: 200, cuerpo: listas([{ ...ANA, restantes: 1, porAsignar: 1 }]) }));
    mostrar('/panel/clases-por-completar');
    const fila = await screen.findByRole('link', { name: /Castro Ruiz/ });
    expect(fila).toHaveTextContent('Nivel Básico · Le queda 1 · 5 en su horario');
  });

  it('dice que carga, y ante un error ofrece volver a intentar', async () => {
    let intentos = 0;
    const api = servidor('ADMIN', () => {
      intentos += 1;
      return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: listas() };
    });
    mostrar('/panel/clases-por-completar');
    const usuario = userEvent.setup();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Volver a intentar' }));
    expect(await screen.findByRole('list', { name: 'Alumnos con clases por programar' })).toBeInTheDocument();
    expect(llamadas(api, RUTA)).toHaveLength(2);
  });

  it('el entrenador no la tiene: ni se piden las listas ni sale en su menú', async () => {
    const api = servidor('ENTRENADOR');
    mostrar('/panel/clases-por-completar');
    await screen.findByText(/no tienes permiso para ver esta página/i);
    expect(screen.queryByRole('link', { name: 'Clases por completar' })).not.toBeInTheDocument();
    expect(llamadas(api, RUTA)).toHaveLength(0);
  });
});
