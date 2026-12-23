import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { error, llamadas, type Manejador, mostrar, sesionDe, simularApi } from '../../pruebas-api';

// Spec 031b, criterio 25 (prueba obligatoria, componentes): la sección «Inscripción anticipada» de /panel/clases. La API se simula; las reglas
// de la apertura las prueba el backend.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';

function mesDe(extra: Record<string, unknown>) {
  return {
    mes: '2027-01',
    abreEl: null,
    ventanaDesde: '2026-12-27',
    inscripcionDesde: '2026-12-27',
    abierta: false,
    ...extra,
  };
}

const SIN_APERTURAS = {
  hoy: '2026-12-18',
  meses: [mesDe({}), mesDe({ mes: '2027-02', ventanaDesde: '2027-01-27', inscripcionDesde: '2027-01-27' })],
};
const ENERO_ABIERTO = {
  hoy: '2026-12-18',
  meses: [mesDe({ abreEl: '2026-12-10', inscripcionDesde: '2026-12-10', abierta: true }), SIN_APERTURAS.meses[1]],
};

function servidor(
  inicial: unknown = SIN_APERTURAS,
  extra: Record<string, Manejador> = {},
  rol: 'ADMIN' | 'SECRETARIA' = 'ADMIN',
) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol, { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    'GET /api/usuarios': () => ({ estado: 200, cuerpo: { usuarios: [] } }),
    'GET /api/clases': () => ({ estado: 200, cuerpo: { clases: [] } }),
    'GET /api/clases/ocupacion': () => ({
      estado: 200,
      cuerpo: { mes: '2026-12', horas: [], clases: [], sinClase: [] },
    }),
    'GET /api/inscripciones/aperturas': () => ({ estado: 200, cuerpo: inicial }),
    ...extra,
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

async function seccion() {
  const titulo = await screen.findByRole('heading', { name: 'Inscripción anticipada' });
  await screen.findByRole('heading', { name: 'Enero de 2027' });
  return within(titulo.closest('section') as HTMLElement);
}

describe('Inscripción anticipada en /panel/clases (criterio 25)', () => {
  it('muestra el mes siguiente y el que le sigue con la fecha de la ventana cuando no hay apertura', async () => {
    servidor();
    mostrar('/panel/clases');
    const dentro = await seccion();
    expect(
      dentro.getByText('Las inscripciones para enero se abren el 27/12 (últimos 5 días de diciembre).'),
    ).toBeInTheDocument();
    expect(
      dentro.getByText('Las inscripciones para febrero se abren el 27/01 (últimos 5 días de enero).'),
    ).toBeInTheDocument();
    expect(dentro.getAllByRole('button', { name: 'Abrir desde…' })).toHaveLength(2);
    expect(dentro.queryByRole('button', { name: 'Quitar apertura' })).not.toBeInTheDocument();
  });

  it('«Abrir hoy» solo aparece para el mes siguiente, que sí admite hoy', async () => {
    servidor();
    mostrar('/panel/clases');
    const dentro = await seccion();
    expect(dentro.getAllByRole('button', { name: 'Abrir hoy' })).toHaveLength(1);
    const enero = within(dentro.getByRole('article', { name: /enero de 2027/ }));
    expect(enero.getByRole('button', { name: 'Abrir hoy' })).toBeInTheDocument();
  });

  it('«Abrir hoy» manda el día de hoy de la API y muestra «Abiertas desde el 18/12.»', async () => {
    const abierto = {
      hoy: '2026-12-18',
      meses: [mesDe({ abreEl: '2026-12-18', inscripcionDesde: '2026-12-18', abierta: true }), SIN_APERTURAS.meses[1]],
    };
    const api = servidor(SIN_APERTURAS, {
      'PUT /api/inscripciones/aperturas/2027-01': () => ({ estado: 200, cuerpo: abierto }),
    });
    mostrar('/panel/clases');
    const dentro = await seccion();
    await userEvent.click(dentro.getByRole('button', { name: 'Abrir hoy' }));
    expect(await dentro.findByText('Abiertas desde el 18/12.')).toBeInTheDocument();
    expect(llamadas(api, 'PUT /api/inscripciones/aperturas/2027-01')).toEqual([{ abreEl: '2026-12-18' }]);
    expect(dentro.queryByRole('button', { name: 'Abrir hoy' })).not.toBeInTheDocument();
    expect(dentro.getByRole('button', { name: 'Quitar apertura' })).toBeInTheDocument();
  });

  it('«Abrir desde…» pide un día del mes anterior (límites del mes, no del reloj) y lo guarda', async () => {
    const programado = {
      hoy: '2026-12-18',
      meses: [mesDe({ abreEl: '2026-12-20', inscripcionDesde: '2026-12-20' }), SIN_APERTURAS.meses[1]],
    };
    const api = servidor(SIN_APERTURAS, {
      'PUT /api/inscripciones/aperturas/2027-01': () => ({ estado: 200, cuerpo: programado }),
    });
    mostrar('/panel/clases');
    const dentro = await seccion();
    const enero = within(dentro.getByRole('article', { name: /enero de 2027/ }));
    await userEvent.click(enero.getByRole('button', { name: 'Abrir desde…' }));
    const campo = enero.getByLabelText('Abrir enero de 2027 desde');
    expect(campo).toHaveAttribute('type', 'date');
    expect(campo).toHaveAttribute('min', '2026-12-01');
    expect(campo).toHaveAttribute('max', '2026-12-31');
    await userEvent.type(campo, '2026-12-20');
    await userEvent.click(enero.getByRole('button', { name: 'Guardar' }));
    expect(
      await dentro.findByText('Las inscripciones para enero se abren el 20/12, la fecha que elegiste.'),
    ).toBeInTheDocument();
    expect(llamadas(api, 'PUT /api/inscripciones/aperturas/2027-01')).toEqual([{ abreEl: '2026-12-20' }]);
  });

  it('al volver a pulsar «Abrir desde…» el campo muestra la apertura vigente y no una fecha vieja', async () => {
    const programado = {
      hoy: '2026-12-18',
      meses: [mesDe({ abreEl: '2026-12-20', inscripcionDesde: '2026-12-20' }), SIN_APERTURAS.meses[1]],
    };
    let escrituras = 0;
    servidor(SIN_APERTURAS, {
      'PUT /api/inscripciones/aperturas/2027-01': () => ({
        estado: 200,
        cuerpo: ++escrituras === 1 ? programado : SIN_APERTURAS,
      }),
    });
    mostrar('/panel/clases');
    const dentro = await seccion();
    const enero = within(dentro.getByRole('article', { name: /enero de 2027/ }));
    await userEvent.click(enero.getByRole('button', { name: 'Abrir desde…' }));
    await userEvent.type(enero.getByLabelText('Abrir enero de 2027 desde'), '2026-12-20');
    await userEvent.click(enero.getByRole('button', { name: 'Guardar' }));
    await dentro.findByText('Las inscripciones para enero se abren el 20/12, la fecha que elegiste.');
    await userEvent.click(enero.getByRole('button', { name: 'Abrir desde…' }));
    expect(enero.getByLabelText('Abrir enero de 2027 desde')).toHaveValue('2026-12-20');
    await userEvent.click(enero.getByRole('button', { name: 'Cancelar' }));
    await userEvent.click(enero.getByRole('button', { name: 'Quitar apertura' }));
    await dentro.findByText('Las inscripciones para enero se abren el 27/12 (últimos 5 días de diciembre).');
    await userEvent.click(enero.getByRole('button', { name: 'Abrir desde…' }));
    expect(enero.getByLabelText('Abrir enero de 2027 desde')).toHaveValue('');
  });

  it('sin elegir el día no envía nada y lo dice junto al campo', async () => {
    const api = servidor();
    mostrar('/panel/clases');
    const dentro = await seccion();
    const enero = within(dentro.getByRole('article', { name: /enero de 2027/ }));
    await userEvent.click(enero.getByRole('button', { name: 'Abrir desde…' }));
    await userEvent.click(enero.getByRole('button', { name: 'Guardar' }));
    expect(await enero.findByText('Elige el día desde el que se abre.')).toBeInTheDocument();
    expect(llamadas(api, 'PUT /api/inscripciones/aperturas/2027-01')).toEqual([]);
  });

  it('un 400 de la API va junto al campo', async () => {
    servidor(SIN_APERTURAS, {
      'PUT /api/inscripciones/aperturas/2027-01': () =>
        error('SOLICITUD_INVALIDA', 400, {
          errores: [{ campo: 'abreEl', mensaje: 'La fecha debe ser un día del mes anterior al que se abre.' }],
        }),
    });
    mostrar('/panel/clases');
    const dentro = await seccion();
    const enero = within(dentro.getByRole('article', { name: /enero de 2027/ }));
    await userEvent.click(enero.getByRole('button', { name: 'Abrir desde…' }));
    await userEvent.type(enero.getByLabelText('Abrir enero de 2027 desde'), '2026-11-30');
    await userEvent.click(enero.getByRole('button', { name: 'Guardar' }));
    const mensaje = await enero.findByText('La fecha debe ser un día del mes anterior al que se abre.');
    expect(mensaje).toHaveAttribute('role', 'alert');
    expect(enero.getByLabelText('Abrir enero de 2027 desde')).toHaveAttribute('aria-invalid', 'true');
  });

  it('un 409 MES_NO_PERMITIDO nombra los meses permitidos y vuelve a pedir la lista', async () => {
    const api = servidor(SIN_APERTURAS, {
      'PUT /api/inscripciones/aperturas/2027-01': () =>
        error('MES_NO_PERMITIDO', 409, { mesesPermitidos: ['2027-02', '2027-03'] }),
    });
    mostrar('/panel/clases');
    const dentro = await seccion();
    await userEvent.click(dentro.getByRole('button', { name: 'Abrir hoy' }));
    expect(
      await dentro.findByText(
        'Solo se puede programar la apertura de febrero de 2027 y marzo de 2027. Actualizamos la lista.',
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(llamadas(api, 'GET /api/inscripciones/aperturas').length).toBe(2));
  });

  it('«Quitar apertura» manda null y vuelve al texto de la ventana', async () => {
    const api = servidor(ENERO_ABIERTO, {
      'PUT /api/inscripciones/aperturas/2027-01': () => ({ estado: 200, cuerpo: SIN_APERTURAS }),
    });
    mostrar('/panel/clases');
    const dentro = await seccion();
    expect(dentro.getByText('Abiertas desde el 10/12.')).toBeInTheDocument();
    await userEvent.click(dentro.getByRole('button', { name: 'Quitar apertura' }));
    expect(
      await dentro.findByText('Las inscripciones para enero se abren el 27/12 (últimos 5 días de diciembre).'),
    ).toBeInTheDocument();
    expect(llamadas(api, 'PUT /api/inscripciones/aperturas/2027-01')).toEqual([{ abreEl: null }]);
  });

  it('un doble clic en «Abrir hoy» envía una sola petición', async () => {
    const api = servidor(SIN_APERTURAS, {
      // La respuesta tarda: el segundo clic llega con la primera petición todavía en curso.
      'PUT /api/inscripciones/aperturas/2027-01': () =>
        new Promise((resolver) => setTimeout(() => resolver({ estado: 200, cuerpo: ENERO_ABIERTO }), 100)),
    });
    mostrar('/panel/clases');
    const dentro = await seccion();
    const boton = dentro.getByRole('button', { name: 'Abrir hoy' });
    await userEvent.dblClick(boton);
    await dentro.findByText('Abiertas desde el 10/12.');
    expect(llamadas(api, 'PUT /api/inscripciones/aperturas/2027-01')).toHaveLength(1);
  });

  it('si no se puede cargar, lo dice y deja reintentar', async () => {
    servidor(SIN_APERTURAS, { 'GET /api/inscripciones/aperturas': () => error('ERROR_INTERNO', 500) });
    mostrar('/panel/clases');
    expect(await screen.findByText(/No se pudo cargar la inscripción anticipada/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
  });

  it('la secretaria no ve la página ni pide las aperturas', async () => {
    const api = servidor(SIN_APERTURAS, {}, 'SECRETARIA');
    mostrar('/panel/clases');
    await waitFor(() => expect(llamadas(api, 'GET /api/sesion').length).toBeGreaterThan(0));
    expect(screen.queryByRole('heading', { name: 'Inscripción anticipada' })).not.toBeInTheDocument();
    expect(llamadas(api, 'GET /api/inscripciones/aperturas')).toEqual([]);
  });
});
