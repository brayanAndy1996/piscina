import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { error, llamadas, type Manejador, mostrar, sesionDe, simularApi } from '../../pruebas-api';

// Spec 031a, criterio 12 (prueba obligatoria, componentes): «Se dicta desde» y «Hasta» en el formulario de crear (el lote) y en el de editar,
// la vigencia en la grilla y el 409 `VIGENCIA_CON_INSCRITOS` con los meses. La API se simula; la regla la prueba el backend.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_MARIO = 'e1111111-1111-4111-8111-111111111111';
const C1 = 'c1111111-1111-4111-8111-111111111111';
const C2 = 'c2222222-2222-4222-8222-222222222222';
const C3 = 'c3333333-3333-4333-8333-333333333333';
const C4 = 'c4444444-4444-4444-8444-444444444444';
const MARIO = { id: ID_MARIO, nombres: 'Mario', apellidos: 'Castro Vega', activo: true };

function clase(extra: Record<string, unknown>) {
  return {
    id: C1,
    nivel: 'BASICO',
    diaSemana: 1,
    horaInicio: '18:00',
    horaFin: '19:00',
    aforo: 30,
    activo: true,
    vigenciaInicio: null,
    vigenciaFin: null,
    entrenador: MARIO,
    ...extra,
  };
}

const SIN_VIGENCIA = clase({});
const DESDE = clase({ id: C2, nivel: 'INTERMEDIO', diaSemana: 2, vigenciaInicio: '2027-01' });
const HASTA = clase({ id: C3, nivel: 'AVANZADO', diaSemana: 3, vigenciaFin: '2026-12' });
const TERMINO = clase({
  id: C4,
  diaSemana: 4,
  horaInicio: '19:00',
  horaFin: '20:00',
  vigenciaInicio: '2026-01',
  vigenciaFin: '2026-11',
});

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

function servidor(clases: ReturnType<typeof clase>[] = [SIN_VIGENCIA], extra: Record<string, Manejador> = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ADMIN', { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    'GET /api/usuarios': () => ({ estado: 200, cuerpo: { usuarios: USUARIOS } }),
    'GET /api/clases': () => ({ estado: 200, cuerpo: { clases } }),
    'GET /api/clases/ocupacion': () => ({ estado: 200, cuerpo: { mes: '2026-12', ocupacion: [] } }),
    ...extra,
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

const AYUDA =
  'Déjalos vacíos si la clase se dicta todo el año. Si la clase sigue igual el mes siguiente, no le pongas fin: sus alumnos conservan la prioridad para renovar.';
const EDITAR_C1 = /Editar la clase Básico del lunes de 18:00 a 19:00/;

const escribirMes = (campo: string, valor: string) =>
  fireEvent.change(screen.getByLabelText(campo), { target: { value: valor } });

async function abrirNueva() {
  const usuario = userEvent.setup();
  await usuario.click(await screen.findByRole('button', { name: 'Nueva clase' }));
  const dialogo = await screen.findByRole('dialog', { name: 'Nueva clase' });
  await waitFor(() => expect(screen.getByLabelText('Entrenador')).toBeEnabled());
  return { usuario, dialogo };
}

async function llenarNueva(usuario: ReturnType<typeof userEvent.setup>) {
  await usuario.selectOptions(screen.getByLabelText('Nivel'), 'INTERMEDIO');
  await usuario.click(within(screen.getByRole('group', { name: 'Días' })).getByRole('checkbox', { name: 'Martes' }));
  await usuario.selectOptions(screen.getByLabelText('Bloque'), '19:00 a 20:00');
  await usuario.selectOptions(screen.getByLabelText('Entrenador'), 'Castro Vega, Mario');
  await usuario.type(screen.getByLabelText('Aforo (alumnos)'), '25');
}

async function abrirEdicion(nombre: RegExp | string = EDITAR_C1) {
  const usuario = userEvent.setup();
  await usuario.click(await screen.findByRole('button', { name: nombre }));
  const dialogo = await screen.findByRole('dialog', { name: 'Editar clase' });
  return { usuario, dialogo };
}

describe('Nueva clase con vigencia (criterios 3 y 12)', () => {
  it('tiene «Se dicta desde» y «Hasta» como campos de mes, vacíos y opcionales, con la ayuda', async () => {
    servidor();
    mostrar('/panel/clases');
    await abrirNueva();
    for (const nombre of ['Se dicta desde', 'Hasta']) {
      const campo = screen.getByLabelText(nombre);
      expect(campo).toHaveAttribute('type', 'month');
      expect(campo).toHaveValue('');
      expect(campo).not.toBeRequired();
    }
    const grupo = screen.getByRole('group', { name: 'Vigencia de la clase' });
    expect(grupo).toHaveAccessibleDescription(AYUDA);
    expect(within(grupo).getByText(AYUDA)).toBeInTheDocument();
  });

  it('sin meses crea la clase sin mandar la vigencia', async () => {
    const api = servidor([SIN_VIGENCIA], {
      'POST /api/clases/lote': () => ({ estado: 201, cuerpo: { clases: [clase({ id: C2, diaSemana: 2 })] } }),
    });
    mostrar('/panel/clases');
    const { usuario } = await abrirNueva();
    await llenarNueva(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Crear clase' }));
    await screen.findByText(/Clase creada/);
    expect(llamadas(api, 'POST /api/clases/lote')).toEqual([
      { nivel: 'INTERMEDIO', diasSemana: [2], horaInicio: '19:00', entrenadorId: ID_MARIO, aforo: 25 },
    ]);
  });

  it('con los dos meses los manda en el lote, tal como se eligieron', async () => {
    const api = servidor([SIN_VIGENCIA], {
      'POST /api/clases/lote': () => ({
        estado: 201,
        cuerpo: { clases: [clase({ id: C2, diaSemana: 2, vigenciaInicio: '2027-01', vigenciaFin: '2027-03' })] },
      }),
    });
    mostrar('/panel/clases');
    const { usuario } = await abrirNueva();
    await llenarNueva(usuario);
    escribirMes('Se dicta desde', '2027-01');
    escribirMes('Hasta', '2027-03');
    await usuario.click(screen.getByRole('button', { name: 'Crear clase' }));
    await screen.findByText(/Clase creada/);
    expect(llamadas(api, 'POST /api/clases/lote')).toEqual([
      {
        nivel: 'INTERMEDIO',
        diasSemana: [2],
        horaInicio: '19:00',
        entrenadorId: ID_MARIO,
        aforo: 25,
        vigenciaInicio: '2027-01',
        vigenciaFin: '2027-03',
      },
    ]);
  });

  it('un fin anterior al inicio se dice junto a «Hasta» y no envía nada', async () => {
    const api = servidor();
    mostrar('/panel/clases');
    const { usuario, dialogo } = await abrirNueva();
    await llenarNueva(usuario);
    escribirMes('Se dicta desde', '2027-03');
    escribirMes('Hasta', '2027-01');
    await usuario.click(screen.getByRole('button', { name: 'Crear clase' }));
    const texto = await within(dialogo).findByText('El mes de fin no puede ser anterior al de inicio.');
    const hasta = screen.getByLabelText('Hasta');
    expect(hasta).toHaveAttribute('aria-invalid', 'true');
    expect(hasta.getAttribute('aria-describedby')).toContain(texto.id);
    expect(screen.getByLabelText('Se dicta desde')).not.toHaveAttribute('aria-invalid');
    expect(llamadas(api, 'POST /api/clases/lote')).toHaveLength(0);
    // Al corregir un mes, el aviso se quita.
    escribirMes('Hasta', '2027-03');
    await waitFor(() => expect(screen.queryByText(texto.textContent ?? '')).not.toBeInTheDocument());
  });

  it('el 400 del servidor en «vigenciaFin» se dice junto a «Hasta»', async () => {
    servidor([SIN_VIGENCIA], {
      'POST /api/clases/lote': () =>
        error('SOLICITUD_INVALIDA', 400, {
          errores: [{ campo: 'vigenciaFin', mensaje: 'El mes de fin no puede ser anterior al de inicio.' }],
        }),
    });
    mostrar('/panel/clases');
    const { usuario, dialogo } = await abrirNueva();
    await llenarNueva(usuario);
    escribirMes('Hasta', '2027-03');
    await usuario.click(screen.getByRole('button', { name: 'Crear clase' }));
    const texto = await within(dialogo).findByText('El mes de fin no puede ser anterior al de inicio.');
    expect(screen.getByLabelText('Hasta').getAttribute('aria-describedby')).toContain(texto.id);
    expect(within(dialogo).getAllByRole('alert')).toHaveLength(1);
  });
});

describe('Editar clase con vigencia (criterios 4 y 12)', () => {
  it('trae la vigencia de la clase y no deja guardar sin cambios', async () => {
    servidor([clase({ vigenciaInicio: '2027-01', vigenciaFin: '2027-03' })]);
    mostrar('/panel/clases');
    await abrirEdicion();
    expect(screen.getByLabelText('Se dicta desde')).toHaveValue('2027-01');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2027-03');
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
  });

  it('manda solo el mes que cambió y la grilla muestra la vigencia nueva', async () => {
    const api = servidor([SIN_VIGENCIA], {
      [`PATCH /api/clases/${C1}`]: () => ({ estado: 200, cuerpo: { clase: clase({ vigenciaFin: '2027-03' }) } }),
    });
    mostrar('/panel/clases');
    const { usuario } = await abrirEdicion();
    escribirMes('Hasta', '2027-03');
    await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await screen.findByText('Clase guardada.');
    expect(llamadas(api, `PATCH /api/clases/${C1}`)).toEqual([{ vigenciaFin: '2027-03' }]);
    expect(screen.getByLabelText('Hasta')).toHaveValue('2027-03');
  });

  it('vaciar un mes manda null', async () => {
    const api = servidor([clase({ vigenciaFin: '2027-03' })], {
      [`PATCH /api/clases/${C1}`]: () => ({ estado: 200, cuerpo: { clase: clase({}) } }),
    });
    mostrar('/panel/clases');
    const { usuario } = await abrirEdicion(/Editar la clase Básico del lunes de 18:00 a 19:00/);
    escribirMes('Hasta', '');
    await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await screen.findByText('Clase guardada.');
    expect(llamadas(api, `PATCH /api/clases/${C1}`)).toEqual([{ vigenciaFin: null }]);
    expect(screen.getByLabelText('Hasta')).toHaveValue('');
  });

  it('un fin anterior al inicio de la clase se dice junto a «Hasta» sin enviar', async () => {
    const api = servidor([clase({ vigenciaInicio: '2027-01' })]);
    mostrar('/panel/clases');
    const { usuario, dialogo } = await abrirEdicion();
    escribirMes('Hasta', '2026-12');
    await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await within(dialogo).findByText('El mes de fin no puede ser anterior al de inicio.');
    expect(screen.getByLabelText('Hasta')).toHaveAttribute('aria-invalid', 'true');
    expect(llamadas(api, `PATCH /api/clases/${C1}`)).toHaveLength(0);
  });

  describe('el 409 VIGENCIA_CON_INSCRITOS', () => {
    const conMeses = (meses: string[]) => ({
      [`PATCH /api/clases/${C1}`]: () => error('VIGENCIA_CON_INSCRITOS', 409, { meses }),
    });

    it('dice el mes con alumnos junto a «Se dicta desde» cuando cambió el inicio, y deja lo escrito', async () => {
      servidor([SIN_VIGENCIA], conMeses(['2026-12']));
      mostrar('/panel/clases');
      const { usuario, dialogo } = await abrirEdicion();
      escribirMes('Se dicta desde', '2027-01');
      await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      const texto = await within(dialogo).findByText(
        'Tiene alumnos en diciembre de 2026: muévelos antes de cambiar la vigencia.',
      );
      const desde = screen.getByLabelText('Se dicta desde');
      expect(desde).toHaveAttribute('aria-invalid', 'true');
      expect(desde.getAttribute('aria-describedby')).toContain(texto.id);
      expect(desde).toHaveValue('2027-01');
      expect(within(dialogo).getAllByRole('alert')).toHaveLength(1);
      expect(screen.getByRole('dialog', { name: 'Editar clase' })).toBeInTheDocument();
    });

    it('lo dice junto a «Hasta» cuando solo cambió el fin, con varios meses', async () => {
      servidor([SIN_VIGENCIA], conMeses(['2027-01', '2027-02']));
      mostrar('/panel/clases');
      const { usuario, dialogo } = await abrirEdicion();
      escribirMes('Hasta', '2026-12');
      await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      const texto = await within(dialogo).findByText(
        'Tiene alumnos en enero de 2027 y febrero de 2027: muévelos antes de cambiar la vigencia.',
      );
      expect(screen.getByLabelText('Hasta').getAttribute('aria-describedby')).toContain(texto.id);
      expect(screen.getByLabelText('Se dicta desde')).not.toHaveAttribute('aria-invalid');
    });

    it('con detalles que no cumplen el contrato lo dice igual, sin meses', async () => {
      servidor([SIN_VIGENCIA], {
        [`PATCH /api/clases/${C1}`]: () => error('VIGENCIA_CON_INSCRITOS', 409),
      });
      mostrar('/panel/clases');
      const { usuario, dialogo } = await abrirEdicion();
      escribirMes('Se dicta desde', '2027-01');
      await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await within(dialogo).findByText(
        'Tiene alumnos en meses que la vigencia deja fuera: muévelos antes de cambiar la vigencia.',
      );
    });

    it('el aviso se quita al tocar uno de los meses y no deja el mensaje general', async () => {
      servidor([SIN_VIGENCIA], conMeses(['2026-12']));
      mostrar('/panel/clases');
      const { usuario, dialogo } = await abrirEdicion();
      escribirMes('Se dicta desde', '2027-01');
      await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await within(dialogo).findByText(/Tiene alumnos en diciembre de 2026/);
      escribirMes('Se dicta desde', '2026-12');
      await waitFor(() => expect(within(dialogo).queryByRole('alert')).not.toBeInTheDocument());
    });
  });
});

describe('la grilla con la vigencia (criterio 12)', () => {
  it('marca cada clase con su vigencia: «Desde», «Hasta» y «Terminó en» según el mes en curso de la API', async () => {
    servidor([SIN_VIGENCIA, DESDE, HASTA, TERMINO]);
    mostrar('/panel/clases');
    const desde = await screen.findByRole('button', { name: /Editar la clase Intermedio del martes/ });
    expect(within(desde).getByText('Desde ene. 2027')).toBeInTheDocument();
    expect(desde).toHaveAccessibleName(/Intermedio, Mario Castro, Aforo 30, Desde ene\. 2027$/);

    const hasta = screen.getByRole('button', { name: /Editar la clase Avanzado del miércoles/ });
    await waitFor(() => expect(within(hasta).getByText('Hasta dic. 2026')).toBeInTheDocument());

    const termino = screen.getByRole('button', { name: /Editar la clase Básico del jueves/ });
    expect(within(termino).getByText('Desde ene. 2026')).toBeInTheDocument();
    await waitFor(() => expect(within(termino).getByText('Terminó en nov. 2026')).toBeInTheDocument());
    expect(within(termino).queryByText(/^Hasta/)).not.toBeInTheDocument();
  });

  it('una clase sin vigencia se ve como siempre', async () => {
    servidor([SIN_VIGENCIA]);
    mostrar('/panel/clases');
    const boton = await screen.findByRole('button', { name: EDITAR_C1 });
    expect(boton.textContent).not.toMatch(/Desde|Hasta|Terminó/);
  });

  it('con el mes de la API en enero, una clase que acabó en diciembre dice «Terminó en dic. 2026»', async () => {
    servidor([HASTA], {
      'GET /api/clases/ocupacion': () => ({ estado: 200, cuerpo: { mes: '2027-01', ocupacion: [] } }),
    });
    mostrar('/panel/clases');
    const boton = await screen.findByRole('button', { name: /Editar la clase Avanzado del miércoles/ });
    await waitFor(() => expect(within(boton).getByText('Terminó en dic. 2026')).toBeInTheDocument());
  });
});
