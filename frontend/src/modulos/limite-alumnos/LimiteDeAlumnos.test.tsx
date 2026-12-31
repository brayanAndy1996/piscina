import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { error, llamadas, type Manejador, mostrar, sesionDe, simularApi } from '../../pruebas-api';

// Spec 049, criterios 20, 21 y 24: el consumo y los avisos en el inicio y en la lista de alumnos, y el límite en la pantalla del Superadmin.

const GET_CONSUMO = 'GET /api/limite-alumnos';
const CERCA = 'Tu academia está cerca de su límite de alumnos. Pide la ampliación a Mybra Tech.';
const COMPLETO =
  'No se aceptan inscripciones nuevas: los alumnos activos y las inscripciones en curso llegaron al límite. Pide la ampliación a Mybra Tech. Tus alumnos pueden renovar con normalidad.';

function personal(rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR', consumo: Manejador) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    [GET_CONSUMO]: consumo,
  });
}

const responde = (limite: number | null, activos: number, aviso: 'NINGUNO' | 'CERCA' | 'COMPLETO'): Manejador => {
  return () => ({ estado: 200, cuerpo: { limite, activos, aviso } });
};

describe('Consumo de alumnos en el panel (criterios 20 y 21)', () => {
  it.each(['/panel', '/panel/alumnos'])('en %s muestra el consumo y su aclaración, sin avisos', async (ruta) => {
    personal('SECRETARIA', responde(150, 120, 'NINGUNO'));
    mostrar(ruta);
    expect(await screen.findByText('120 de 150 alumnos activos')).toBeInTheDocument();
    expect(screen.getByText('Con este mes o el siguiente pagado')).toBeInTheDocument();
    expect(screen.queryByText(CERCA)).not.toBeInTheDocument();
    expect(screen.queryByText(COMPLETO)).not.toBeInTheDocument();
  });

  it('sin límite dice solo cuántos hay', async () => {
    personal('ADMIN', responde(null, 120, 'NINGUNO'));
    mostrar('/panel');
    expect(await screen.findByText('120 alumnos activos')).toBeInTheDocument();
  });

  it.each([
    ['CERCA', 135, CERCA],
    ['COMPLETO', 140, COMPLETO],
  ] as const)('con %s muestra su aviso', async (aviso, activos, texto) => {
    personal('ADMIN', responde(150, activos, aviso));
    mostrar('/panel');
    expect(await screen.findByText(texto)).toBeInTheDocument();
  });

  it('si la consulta falla, el resto del inicio sigue', async () => {
    personal('ADMIN', () => error('ERROR_INTERNO', 500));
    mostrar('/panel');
    expect(await screen.findByText('No pudimos cargar el consumo de alumnos.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cambiar contraseña' })).toBeInTheDocument();
  });

  it('a un entrenador no se le muestra ni se le pide', async () => {
    const api = personal('ENTRENADOR', responde(150, 120, 'NINGUNO'));
    mostrar('/panel');
    await screen.findByRole('link', { name: 'Cambiar contraseña' });
    expect(llamadas(api, GET_CONSUMO)).toHaveLength(0);
  });
});

const academia = (id: string, nombre: string, estado: 'ACTIVA' | 'SUSPENDIDA' = 'ACTIVA') => ({
  id,
  nombre,
  nombreCorto: nombre.toLowerCase(),
  estado,
  creadaEn: '2026-11-12T03:00:00.000Z',
  suspendidaEn: null,
  motivoSuspension: null,
});
const DELFINES = academia('0b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', 'Delfines');
const ORCAS = academia('1c2d3e4f-5a6b-4b7c-9d8e-0f1a2b3c4d5e', 'Orcas');
const TIBURONES = academia('2d3e4f5a-6b7c-4c8d-8e9f-1a2b3c4d5e6f', 'Tiburones', 'SUSPENDIDA');
const rutaLimite = (id: string) => `/api/plataforma/academias/${id}/limite-alumnos`;

function plataforma(extra: Record<string, Manejador> = {}) {
  return simularApi({
    'GET /api/plataforma/sesion': () => ({
      estado: 200,
      cuerpo: { superadmin: { id: TIBURONES.id, correo: 'dueno@aquagestion.test', nombre: 'Dueño' } },
    }),
    'GET /api/plataforma/academias': () => ({ estado: 200, cuerpo: { academias: [DELFINES, ORCAS, TIBURONES] } }),
    [`GET ${rutaLimite(DELFINES.id)}`]: () => ({ estado: 200, cuerpo: { limite: 150, activos: 120 } }),
    [`GET ${rutaLimite(ORCAS.id)}`]: () => ({ estado: 200, cuerpo: { limite: null, activos: 7 } }),
    ...extra,
  });
}

async function abrirDialogo(nombre: string) {
  const user = userEvent.setup();
  mostrar('/plataforma/academias');
  await user.click(await screen.findByRole('button', { name: `Límite de alumnos de ${nombre}` }));
  const dialogo = screen.getByRole('dialog');
  const campo = await within(dialogo).findByLabelText('Límite de alumnos activos');
  return { user, dialogo, campo };
}

describe('Límite de alumnos en la plataforma (criterio 24)', () => {
  it('cada academia activa muestra su consumo; las suspendidas, no', async () => {
    const api = plataforma();
    mostrar('/plataforma/academias');
    expect(await screen.findByText('120 de 150 alumnos activos')).toBeInTheDocument();
    expect(await screen.findByText('7 alumnos activos · sin límite')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Límite de alumnos de Tiburones' })).not.toBeInTheDocument();
    expect(llamadas(api, `GET ${rutaLimite(TIBURONES.id)}`)).toHaveLength(0);
  });

  it('si el conteo de una no carga, las demás se ven igual', async () => {
    plataforma({ [`GET ${rutaLimite(ORCAS.id)}`]: () => error('ERROR_INTERNO', 500) });
    mostrar('/plataforma/academias');
    expect(await screen.findByText('120 de 150 alumnos activos')).toBeInTheDocument();
    expect(await screen.findByText('No se pudo cargar el consumo de alumnos.')).toBeInTheDocument();
  });

  it('abre con el valor actual, avisa si queda bajo el consumo y guarda', async () => {
    const api = plataforma({
      [`PUT ${rutaLimite(DELFINES.id)}`]: () => ({ estado: 200, cuerpo: { limite: 100, activos: 120 } }),
    });
    const { user, dialogo, campo } = await abrirDialogo('Delfines');
    const aviso = 'Hay 120 alumnos activos. Nadie pierde su lugar, pero no entrarán personas nuevas.';
    expect(campo).toHaveValue('150');
    expect(within(dialogo).queryByText(aviso)).not.toBeInTheDocument();
    await user.clear(campo);
    await user.type(campo, '100');
    expect(within(dialogo).getByText(aviso)).toBeInTheDocument();
    await user.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('120 de 100 alumnos activos')).toBeInTheDocument();
    expect(llamadas(api, `PUT ${rutaLimite(DELFINES.id)}`)).toEqual([{ limite: 100 }]);
  });

  it('el campo vacío quita el límite', async () => {
    const api = plataforma({
      [`PUT ${rutaLimite(DELFINES.id)}`]: () => ({ estado: 200, cuerpo: { limite: null, activos: 120 } }),
    });
    const { user, dialogo, campo } = await abrirDialogo('Delfines');
    await user.clear(campo);
    await user.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('120 alumnos activos · sin límite')).toBeInTheDocument();
    expect(llamadas(api, `PUT ${rutaLimite(DELFINES.id)}`)).toEqual([{ limite: null }]);
  });

  it.each(['0', '-3', '1.5', 'muchos', '100001'])('no envía «%s»', async (valor) => {
    const api = plataforma();
    const { user, dialogo, campo } = await abrirDialogo('Delfines');
    await user.clear(campo);
    await user.type(campo, valor);
    await user.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
    expect(
      await within(dialogo).findByText('El límite debe ser un número entero de 1 a 100 000, o quedar vacío.'),
    ).toBeInTheDocument();
    expect(llamadas(api, `PUT ${rutaLimite(DELFINES.id)}`)).toHaveLength(0);
  });
});
