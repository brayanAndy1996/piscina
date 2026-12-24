import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { error, llamadas, type Manejador, mostrar, sesionDe, simularApi } from '../../pruebas-api';
import { Rutas } from '../../rutas/Rutas';

// Spec 005b, criterio 46 (PB14) y 038b, criterios 38 y 41: la ocupación de la semana en la grilla con GET /api/clases/ocupacion (cupo por hora, inscritos por clase y
// grupos sin entrenador), «Crear clase» con el grupo ya puesto y CLASE_CON_INSCRITOS en el formulario. La API se simula; las reglas las prueba el backend.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_MARIO = 'e1111111-1111-4111-8111-111111111111';
const C1 = 'c1111111-1111-4111-8111-111111111111';
const C2 = 'c2222222-2222-4222-8222-222222222222';
const MARIO = { id: ID_MARIO, nombres: 'Mario', apellidos: 'Castro Vega', activo: true };

function clase(extra: Record<string, unknown>) {
  return {
    id: C1,
    nivel: 'BASICO',
    diaSemana: 1,
    horaInicio: '18:00',
    horaFin: '19:00',
    activo: true,
    vigenciaInicio: null,
    vigenciaFin: null,
    entrenador: MARIO,
    ...extra,
  };
}

const CLASE_1 = clase({});
const CLASE_2 = clase({ id: C2, nivel: 'INTERMEDIO' });
const OCUPACION = {
  mes: '2026-11',
  horas: [{ diaSemana: 1, horaInicio: '18:00', horaFin: '19:00', cupo: 30, ocupados: 28, libres: 2 }],
  clases: [
    { claseId: C1, inscritos: 28 },
    { claseId: C2, inscritos: 0 },
  ],
  sinClase: [
    { nivel: 'AVANZADO', diaSemana: 2, horaInicio: '07:00', horaFin: '08:00', meses: ['2026-11'], alumnos: 2 },
  ],
};

const USUARIOS = [
  {
    id: ID_MARIO,
    dni: '20000001',
    nombres: 'Mario',
    apellidos: 'Castro Vega',
    rol: 'ENTRENADOR',
    estado: 'ACTIVO',
    debeCambiarClave: false,
    bloqueado: false,
    ultimoAcceso: null,
  },
];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

const PATCH_C1 = `PATCH /api/clases/${C1}`;

function servidor(
  extra: Record<string, Manejador> = {},
  ocupacion: () => ReturnType<Manejador> = () => ({ estado: 200, cuerpo: OCUPACION }),
) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ADMIN', { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    'GET /api/usuarios': () => ({ estado: 200, cuerpo: { usuarios: USUARIOS } }),
    'GET /api/clases': () => ({ estado: 200, cuerpo: { clases: [CLASE_1, CLASE_2] } }),
    'GET /api/clases/ocupacion': ocupacion,
    'GET /api/inscripciones/aperturas': () => ({ estado: 200, cuerpo: { hoy: '2026-12-18', meses: [] } }),
    ...extra,
  });
}

const EDITAR_C1 = /Editar la clase Básico del lunes de 18:00 a 19:00/;

async function abrirEdicion() {
  const usuario = userEvent.setup();
  await usuario.click(await screen.findByRole('button', { name: EDITAR_C1 }));
  const dialogo = await screen.findByRole('dialog', { name: 'Editar clase' });
  return { usuario, dialogo };
}

describe('grilla: la ocupación de la semana (038b, criterio 41)', () => {
  it('muestra «{ocupados} de {cupo}» en el bloque y los inscritos de cada clase', async () => {
    const api = servidor();
    mostrar('/panel/clases');
    const primera = await screen.findByRole('button', { name: EDITAR_C1 });
    await waitFor(() => expect(primera).toHaveTextContent('Inscritos 28'));
    expect(primera).toHaveAttribute('aria-label', expect.stringContaining('28 inscritos'));
    expect(screen.getByRole('button', { name: /Editar la clase Intermedio/ })).toHaveTextContent('Inscritos 0');
    expect(primera.closest('td')).toHaveTextContent('28 de 30');
    expect(llamadas(api, 'GET /api/clases/ocupacion')).toHaveLength(1);
  });

  it('las claves de las consultas llevan la academia y la identidad de la sesión', async () => {
    servidor();
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={cliente}>
        <MemoryRouter initialEntries={['/panel/clases']}>
          <Rutas />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('Inscritos 28');
    expect(
      cliente
        .getQueryCache()
        .findAll({ queryKey: ['ocupacion'] })
        .map((q) => q.queryKey),
    ).toEqual([['ocupacion', 'delfines', ID_YO]]);
  });

  it('si la ocupación no llega, la grilla sigue con las clases y lo avisa sin bloquear nada', async () => {
    servidor({}, () => error('ERROR_INTERNO', 500));
    mostrar('/panel/clases');
    const primera = await screen.findByRole('button', { name: EDITAR_C1 });
    expect(primera).not.toHaveTextContent(/Inscritos/);
    expect(await screen.findByText(/No pudimos cargar la ocupación de cada hora/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('«Crear clase» de un grupo sin entrenador abre el formulario con el nivel, el día y la hora puestos', async () => {
    const api = servidor({
      'POST /api/clases/lote': () => ({
        estado: 201,
        cuerpo: {
          clases: [
            clase({
              id: 'c7777777-7777-4777-8777-777777777777',
              nivel: 'AVANZADO',
              diaSemana: 2,
              horaInicio: '07:00',
              horaFin: '08:00',
            }),
          ],
        },
      }),
    });
    mostrar('/panel/clases');
    const usuario = userEvent.setup();
    expect(await screen.findByText(/Sin entrenador asignado · 2 alumnos/)).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: /^Crear clase de Avanzado del martes/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Nueva clase' });
    expect(within(dialogo).getByLabelText('Nivel')).toHaveValue('AVANZADO');
    expect(within(dialogo).getByLabelText('Bloque')).toHaveValue('07:00');
    expect(within(dialogo).getByRole('checkbox', { name: 'Martes' })).toBeChecked();
    await within(dialogo).findByRole('option', { name: 'Castro Vega, Mario' });
    await usuario.selectOptions(within(dialogo).getByLabelText('Entrenador'), 'Castro Vega, Mario');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Crear clase' }));
    expect(await screen.findByText(/Clase creada: Avanzado, martes/)).toBeInTheDocument();
    expect(llamadas(api, 'POST /api/clases/lote')).toEqual([
      { nivel: 'AVANZADO', diasSemana: [2], horaInicio: '07:00', entrenadorId: ID_MARIO },
    ]);
    await waitFor(() => expect(llamadas(api, 'GET /api/clases/ocupacion').length).toBeGreaterThan(1));
  });

  it('tras guardar un cambio, vuelve a pedir la ocupación', async () => {
    const api = servidor({ [PATCH_C1]: () => ({ estado: 200, cuerpo: { clase: { ...CLASE_1, activo: false } } }) });
    mostrar('/panel/clases');
    const { usuario } = await abrirEdicion();
    await usuario.click(screen.getByLabelText('Clase activa'));
    await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await screen.findByText('Clase guardada.');
    await waitFor(() => expect(llamadas(api, 'GET /api/clases/ocupacion')).toHaveLength(2));
  });
});

describe('formulario de clases: CLASE_CON_INSCRITOS (criterio 46, DR-5)', () => {
  it('explica que hay que mover a los inscritos o cancelar sus solicitudes, junto al campo del estado', async () => {
    const api = servidor({ [PATCH_C1]: () => error('CLASE_CON_INSCRITOS', 409, { inscritos: 7 }) });
    mostrar('/panel/clases');
    const { usuario, dialogo } = await abrirEdicion();
    await usuario.click(within(dialogo).getByLabelText('Clase activa'));
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar cambios' }));

    const mensaje = await within(dialogo).findByText(/La clase tiene 7 inscritos/);
    expect(mensaje).toHaveTextContent('Primero hay que moverlos a otra clase o cancelar sus solicitudes.');
    expect(within(dialogo).getByLabelText('Clase activa')).toHaveAttribute('aria-invalid', 'true');
    expect(llamadas(api, PATCH_C1)).toEqual([{ activo: false }]);
    // No es un diálogo de confirmación: el formulario sigue ahí.
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });
});
