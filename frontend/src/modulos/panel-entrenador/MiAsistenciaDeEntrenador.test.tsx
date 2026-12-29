import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { error, llamadas, mostrar, rutaActual, sesionDe, simularApi } from '../../pruebas-api';

// Spec 035b, criterios 28 y 29 (pruebas no protegidas): «Mi asistencia» del entrenador, que se abre desde «Mi QR»; este mes o el anterior, sin quién lo
// reemplazó, sin motivos y sin montos. La API se simula.

const ID_CLASE = 'c1111111-1111-4111-8111-111111111111';
const ESTE = 'GET /api/mi-horario/mi-asistencia';
const ANTERIOR = 'GET /api/mi-horario/mi-asistencia?mes=2027-02';

const cifras = (extra: Record<string, number> = {}) => ({
  dictadas: 0,
  reemplazos: 0,
  tardanzas: 0,
  faltas: 0,
  faltasReemplazadas: 0,
  particulares: 0,
  ...extra,
});

const registro = (extra: Record<string, unknown>) => ({
  fecha: '2027-03-08',
  clase: { id: ID_CLASE, nivel: 'BASICO' },
  horaInicio: '17:00',
  horaFin: '18:00',
  resultado: 'DICTADA',
  horaLlegada: '17:15',
  estadoLlegada: 'TARDE',
  reemplazada: false,
  ...extra,
});

const marzo = {
  mes: '2027-03',
  registros: [
    registro({}),
    registro({
      horaInicio: '18:00',
      horaFin: '19:00',
      resultado: 'FALTA',
      horaLlegada: null,
      estadoLlegada: null,
      reemplazada: true,
    }),
    registro({
      fecha: '2027-03-09',
      horaInicio: '19:00',
      horaFin: '20:00',
      resultado: 'REEMPLAZO',
      horaLlegada: '18:55',
      estadoLlegada: null,
    }),
  ],
  totales: cifras({ dictadas: 1, reemplazos: 1, tardanzas: 1, faltas: 1, faltasReemplazadas: 1, particulares: 3 }),
};
const febrero = { mes: '2027-02', registros: [], totales: cifras() };

function servidor({
  rol = 'ENTRENADOR',
  este = () => ({ estado: 200, cuerpo: marzo }),
}: {
  rol?: Parameters<typeof sesionDe>[0];
  este?: () => { estado: number; cuerpo?: unknown };
} = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    [ESTE]: este,
    [ANTERIOR]: () => ({ estado: 200, cuerpo: febrero }),
  });
}

afterEach(cleanup);

describe('«Mi asistencia» del entrenador (035b, criterios 28 y 29)', () => {
  it('se abre desde «Mi QR» y el menú no suma ninguna opción', async () => {
    servidor();
    mostrar('/panel');
    const tarjeta = await screen.findByRole('region', { name: 'Mi QR' });
    await userEvent.click(within(tarjeta).getByRole('link', { name: 'Ver mi asistencia' }));
    expect(rutaActual()).toBe('/panel/mi-asistencia');
    expect(await screen.findByRole('heading', { level: 1, name: 'Mi asistencia' })).toBeInTheDocument();
    const menu = screen.getByRole('navigation', { name: 'Menú principal' });
    expect(within(menu).queryByRole('link', { name: 'Mi asistencia' })).not.toBeInTheDocument();
  });

  it('muestra los totales y cada clase, sin quién lo reemplazó ni montos', async () => {
    servidor();
    mostrar('/panel/mi-asistencia');
    expect(await screen.findByRole('heading', { level: 2, name: 'Marzo de 2027' })).toBeInTheDocument();
    const totales = screen.getByRole('region', { name: 'Totales del mes' });
    expect(within(totales).getByText('Dictadas').nextSibling).toHaveTextContent('1');
    expect(within(totales).getByText('Reemplazos que hiciste').nextSibling).toHaveTextContent('1');
    expect(within(totales).getByText('Clases particulares').nextSibling).toHaveTextContent('3');
    const [dictada, falta, reemplazo] = within(
      screen.getByRole('list', { name: 'Tus clases de marzo de 2027' }),
    ).getAllByRole('listitem');
    expect(dictada).toHaveTextContent('Lunes 08/03/2027');
    expect(dictada).toHaveTextContent('17:00 a 18:00 · Básico');
    expect(dictada).toHaveTextContent('Llegaste a las 17:15');
    expect(within(dictada!).getByText('Tarde')).toBeInTheDocument();
    expect(falta).toHaveTextContent('Falta');
    expect(falta).toHaveTextContent('Otra persona te reemplazó.');
    expect(falta).not.toHaveTextContent('Llegaste');
    expect(reemplazo).toHaveTextContent('Reemplazo');
    expect(reemplazo).not.toHaveTextContent(/Puntual|Tarde/);
    expect(screen.getByRole('main')).not.toHaveTextContent('S/');
  });

  it('el mes anterior sale del mes que dice la API y se pide con `mes`', async () => {
    const api = servidor();
    mostrar('/panel/mi-asistencia');
    const mes = await screen.findByLabelText('Mes');
    expect(
      within(mes)
        .getAllByRole('option')
        .map((opcion) => opcion.textContent),
    ).toEqual(['Marzo de 2027', 'Febrero de 2027']);
    expect(llamadas(api, ANTERIOR)).toHaveLength(0);
    await userEvent.selectOptions(mes, 'anterior');
    expect(await screen.findByText('Todavía no hay clases registradas en febrero de 2027.')).toBeInTheDocument();
    expect(llamadas(api, ANTERIOR)).toHaveLength(1);
    // La página es de solo lectura: el único control es el mes.
    expect(screen.getByRole('main').querySelectorAll('input, textarea')).toHaveLength(0);
  });

  it('si falla ofrece volver a intentar', async () => {
    let falla = true;
    servidor({ este: () => (falla ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: marzo }) });
    mostrar('/panel/mi-asistencia');
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar tu asistencia.');
    falla = false;
    await userEvent.click(screen.getByRole('button', { name: 'Volver a intentar' }));
    expect(await screen.findByRole('list', { name: 'Tus clases de marzo de 2027' })).toBeInTheDocument();
  });

  it.each(['ADMIN', 'SECRETARIA', 'ALUMNO'] as const)('el rol %s no la ve ni la pide', async (rol) => {
    const api = servidor({ rol });
    mostrar('/panel/mi-asistencia');
    await screen.findByRole('navigation', { name: 'Menú principal' });
    await new Promise((resolver) => setTimeout(resolver, 30));
    await waitFor(() => expect(screen.queryByRole('heading', { level: 1, name: 'Mi asistencia' })).toBeNull());
    expect(llamadas(api, ESTE)).toHaveLength(0);
  });
});
