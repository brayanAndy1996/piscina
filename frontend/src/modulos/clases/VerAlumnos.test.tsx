import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { llamadas, type Manejador, mostrar, rutaActual, sesionDe, simularApi } from '../../pruebas-api';

// Spec 025b, criterio 31 (pruebas no protegidas, de componentes): el enlace «Ver alumnos (N)» de cada clase activa de la grilla de `/panel/clases`, fuera del
// botón de editar, con N de `GET /api/alumnos/clases`; sin número mientras no llega o si falla; sin enlace en una clase inactiva; y el botón de editar
// y la línea «Inscritos X / aforo» como antes. La API se simula.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_MARIO = 'e1111111-1111-4111-8111-111111111111';
const C1 = 'c1111111-1111-4111-8111-111111111111';
const C2 = 'c2222222-2222-4222-8222-222222222222';
const C3 = 'c3333333-3333-4333-8333-333333333333';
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

const CLASES = [
  clase({}),
  clase({ id: C2, nivel: 'AVANZADO', diaSemana: 1, horaInicio: '19:00', horaFin: '20:00', aforo: 20 }),
  clase({ id: C3, diaSemana: 1, horaInicio: '08:00', horaFin: '09:00', activo: false }),
];

const OCUPACION = {
  mes: '2026-11',
  ocupacion: [
    { claseId: C1, inscritos: 28, cuposRestantes: 2 },
    { claseId: C2, inscritos: 0, cuposRestantes: 20 },
    { claseId: C3, inscritos: 0, cuposRestantes: 30 },
  ],
};

const CLASES_CON_ALUMNOS = {
  mes: '2026-11',
  clases: [
    { id: C3, nivel: 'BASICO', diaSemana: 1, horaInicio: '08:00', horaFin: '09:00', total: 4, pagoPendiente: 0 },
    { id: C1, nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00', total: 3, pagoPendiente: 1 },
    { id: C2, nivel: 'AVANZADO', diaSemana: 1, horaInicio: '19:00', horaFin: '20:00', total: 0, pagoPendiente: 0 },
  ],
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

function servidor(rutas: Record<string, Manejador> = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ADMIN', { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    'GET /api/clases': () => ({ estado: 200, cuerpo: { clases: CLASES } }),
    'GET /api/clases/ocupacion': () => ({ estado: 200, cuerpo: OCUPACION }),
    'GET /api/inscripciones/aperturas': () => ({ estado: 200, cuerpo: { hoy: '2026-12-18', meses: [] } }),
    'GET /api/alumnos/clases': () => ({ estado: 200, cuerpo: CLASES_CON_ALUMNOS }),
    // La lista de alumnos, a la que llega el enlace.
    'POST /api/alumnos/lista': () => ({
      estado: 200,
      cuerpo: { mes: '2026-11', pagina: 1, porPagina: 50, total: 0, clase: null, alumnos: [] },
    }),
    ...rutas,
  });
}

/** Lo que se ve del enlace: su texto sin lo que es solo para lectores de pantalla (`sr-only`). */
function textoVisible(elemento: HTMLElement): string {
  const copia = elemento.cloneNode(true) as HTMLElement;
  copia.querySelectorAll('.sr-only').forEach((oculto) => oculto.remove());
  return (copia.textContent ?? '').replace(/\s+/g, ' ').trim();
}

const EDITAR_C1 = /Editar la clase Básico del lunes de 18:00 a 19:00/;

describe('«Ver alumnos (N)» en la grilla de Clases (criterio 31)', () => {
  it('cada clase activa tiene su enlace con el número de personas de GET /api/alumnos/clases y su nombre accesible completo', async () => {
    servidor();
    mostrar('/panel/clases');
    const enlace = await screen.findByRole('link', {
      name: 'Ver alumnos de la clase Básico del lunes de 18:00 a 19:00 (3)',
    });
    expect(textoVisible(enlace)).toBe('Ver alumnos (3)');
    expect(enlace).toHaveAttribute('href', `/panel/alumnos?clase=${C1}`);
    const avanzado = screen.getByRole('link', {
      name: 'Ver alumnos de la clase Avanzado del lunes de 19:00 a 20:00 (0)',
    });
    expect(textoVisible(avanzado)).toBe('Ver alumnos (0)');
    expect(avanzado).toHaveAttribute('href', `/panel/alumnos?clase=${C2}`);
  });

  it('el enlace va junto al botón de editar y fuera de él, y el botón no cambia', async () => {
    servidor();
    mostrar('/panel/clases');
    const enlace = await screen.findByRole('link', {
      name: /^Ver alumnos de la clase Básico del lunes de 18:00 a 19:00/,
    });
    const editar = await screen.findByRole('button', { name: EDITAR_C1 });
    expect(editar).not.toContainElement(enlace);
    expect(editar.parentElement).toBe(enlace.parentElement);
    expect(within(editar).queryByRole('link')).not.toBeInTheDocument();
    expect(editar).toHaveAttribute(
      'aria-label',
      'Editar la clase Básico del lunes de 18:00 a 19:00, entrenador Mario Castro, aforo 30, 28 inscritos, Básico, Mario Castro, Inscritos 28 / 30',
    );
    expect(editar).toHaveTextContent('Inscritos 28 / 30');
    expect(editar).not.toHaveTextContent('Ver alumnos');
  });

  it('una clase inactiva no lleva el enlace', async () => {
    servidor();
    mostrar('/panel/clases');
    await screen.findByRole('link', { name: /^Ver alumnos de la clase Básico del lunes de 18:00/ });
    expect(
      await screen.findByRole('button', { name: /Editar la clase Básico del lunes de 08:00 a 09:00.*inactiva/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /de 08:00 a 09:00/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /^Ver alumnos de la clase/ })).toHaveLength(2);
  });

  it('mientras no llega el conteo el enlace dice «Ver alumnos» sin número, y luego el número', async () => {
    let responder: () => void = () => undefined;
    const espera = new Promise<void>((resolver) => {
      responder = resolver;
    });
    servidor({
      'GET /api/alumnos/clases': async () => {
        await espera;
        return { estado: 200, cuerpo: CLASES_CON_ALUMNOS };
      },
    });
    mostrar('/panel/clases');
    const sinNumero = await screen.findByRole('link', {
      name: 'Ver alumnos de la clase Básico del lunes de 18:00 a 19:00',
    });
    expect(textoVisible(sinNumero)).toBe('Ver alumnos');
    responder();
    await waitFor(() => expect(textoVisible(sinNumero)).toBe('Ver alumnos (3)'));
    expect(sinNumero).toHaveAccessibleName('Ver alumnos de la clase Básico del lunes de 18:00 a 19:00 (3)');
  });

  it('si el conteo falla, el enlace queda sin número y la grilla sigue funcionando', async () => {
    servidor({ 'GET /api/alumnos/clases': () => ({ estado: 500, cuerpo: { codigo: 'ERROR_INTERNO', mensaje: 'x' } }) });
    mostrar('/panel/clases');
    const enlace = await screen.findByRole('link', {
      name: 'Ver alumnos de la clase Básico del lunes de 18:00 a 19:00',
    });
    expect(textoVisible(enlace)).toBe('Ver alumnos');
    expect(await screen.findByRole('button', { name: EDITAR_C1 })).toHaveTextContent('Inscritos 28 / 30');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('el enlace lleva a /panel/alumnos?clase={id}, que pide solo esa clase', async () => {
    const api = servidor();
    mostrar('/panel/clases');
    const usuario = userEvent.setup();
    await usuario.click(
      await screen.findByRole('link', { name: /^Ver alumnos de la clase Básico del lunes de 18:00 a 19:00/ }),
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Alumnos' })).toBeInTheDocument();
    expect(rutaActual()).toBe(`/panel/alumnos?clase=${C1}`);
    await waitFor(() => expect(llamadas(api, 'POST /api/alumnos/lista')).toEqual([{ claseId: C1, pagina: 1 }]));
  });

  it('explica en la pantalla que N y «Inscritos» miden cosas distintas', async () => {
    servidor();
    mostrar('/panel/clases');
    expect(await screen.findByText(/«Ver alumnos \(N\)» cuenta a las personas que tienen su cupo/)).toBeInTheDocument();
  });
});
