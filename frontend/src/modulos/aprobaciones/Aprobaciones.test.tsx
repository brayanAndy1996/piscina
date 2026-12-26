import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { error, llamadas, mostrar, rutaActual, sesionDe, simularApi } from '../../pruebas-api';

// Spec 041a, criterios 22 a 24 y 33: «Aprobaciones», la bandeja única de recepción. La API se simula; qué trae cada respuesta, quién puede resolver y que
// se resuelva una sola vez lo prueba el backend. El cambio de nivel (sus botones y avisos) lo prueban además `evaluaciones` y `alumnos/CambioDeNivel`.

const ID_EVALUACION = 'e1111111-1111-4111-8111-111111111111';
const ID_COMENTARIO = 'c1111111-1111-4111-8111-111111111111';
const ID_NIVEL = 'b1111111-1111-4111-8111-111111111111';

const RUTA_BANDEJA = 'GET /api/aprobaciones';
const RUTA_CONFIRMAR_EVALUACION = `POST /api/aprobaciones/evaluaciones/${ID_EVALUACION}/aprobacion`;
const RUTA_RECHAZAR_EVALUACION = `POST /api/aprobaciones/evaluaciones/${ID_EVALUACION}/rechazo`;
const RUTA_CONFIRMAR_COMENTARIO = `POST /api/aprobaciones/comentarios/${ID_COMENTARIO}/aprobacion`;
const RUTA_RECHAZAR_COMENTARIO = `POST /api/aprobaciones/comentarios/${ID_COMENTARIO}/rechazo`;

const ALUMNO = {
  id: 'a1111111-1111-4111-8111-111111111111',
  nombres: 'Mario',
  apellidos: 'Rojas Díaz',
  nivel: 'BASICO',
};
const ERNESTO = { nombres: 'Ernesto', apellidos: 'Valdivia Soto' };
const comunes = { creadaEn: '2026-11-25T15:00:00.000Z', alumno: ALUMNO, entrenador: ERNESTO };

const CONFIRMADA = {
  mes: '2026-11',
  crol: 'BASICO',
  espalda: null,
  pecho: null,
  mariposa: null,
  resistencia: null,
  respiracion: null,
  tiempo25m: 2000,
  tiempo50m: null,
  observaciones: 'Antes.',
};

const EVALUACION = {
  ...comunes,
  id: ID_EVALUACION,
  tipo: 'EVALUACION',
  evaluacion: { ...CONFIRMADA, crol: 'INTERMEDIO', tiempo25m: null, observaciones: 'Ahora.' },
  confirmada: CONFIRMADA,
};
const COMENTARIO = { ...comunes, id: ID_COMENTARIO, tipo: 'COMENTARIO', texto: 'Ya mete la cara.' };
const NIVEL = {
  ...comunes,
  id: ID_NIVEL,
  tipo: 'NIVEL',
  nivelActual: 'BASICO',
  nivelPropuesto: 'INTERMEDIO',
  motivo: 'Domina el crol.',
};

const bandeja = (pendientes: { tipo: string }[]) => ({
  pendientes,
  hayMas: false,
  totales: {
    NIVEL: pendientes.filter((p) => p.tipo === 'NIVEL').length,
    EVALUACION: pendientes.filter((p) => p.tipo === 'EVALUACION').length,
    COMENTARIO: pendientes.filter((p) => p.tipo === 'COMENTARIO').length,
    FOTO: pendientes.filter((p) => p.tipo === 'FOTO').length,
  },
});

function servidor(
  rutas: Parameters<typeof simularApi>[0] = {},
  rol: Parameters<typeof sesionDe>[0] = 'SECRETARIA',
  pendientes: { tipo: string }[] = [NIVEL, EVALUACION, COMENTARIO],
) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    [RUTA_BANDEJA]: () => ({ estado: 200, cuerpo: bandeja(pendientes) }),
    ...rutas,
  });
}

const usuario = () => userEvent.setup();
const tarjeta = (nombre: string | RegExp) => screen.findByRole('article', { name: nombre });

describe('«Aprobaciones» (041a, criterio 33)', () => {
  it.each(['ADMIN', 'SECRETARIA'] as const)('el menú de %s la lleva en lugar de «Cambios de nivel»', async (rol) => {
    servidor({}, rol);
    mostrar('/panel');
    const menu = await screen.findByRole('navigation', { name: 'Opciones' });
    expect(within(menu).queryByRole('link', { name: /Cambios de nivel/ })).not.toBeInTheDocument();
    await usuario().click(within(menu).getByRole('link', { name: 'Aprobaciones' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Aprobaciones' })).toBeInTheDocument();
    expect(rutaActual()).toBe('/panel/aprobaciones');
  });

  it('la dirección anterior redirige', async () => {
    servidor();
    mostrar('/panel/cambios-de-nivel');
    expect(await screen.findByRole('heading', { level: 1, name: 'Aprobaciones' })).toBeInTheDocument();
    expect(rutaActual()).toBe('/panel/aprobaciones');
  });

  it.each(['ENTRENADOR', 'ALUMNO'] as const)('el rol %s no la tiene y no consulta la bandeja', async (rol) => {
    const api = servidor({}, rol);
    mostrar('/panel/aprobaciones');
    expect(await screen.findByRole('heading', { name: 'No tienes permiso para ver esta página' })).toBeInTheDocument();
    expect(llamadas(api, RUTA_BANDEJA)).toHaveLength(0);
  });

  it('filtra por tipo con sus totales, y el filtro va en la dirección', async () => {
    const api = servidor({
      'GET /api/aprobaciones?tipo=COMENTARIO': () => ({
        estado: 200,
        cuerpo: { pendientes: [COMENTARIO], hayMas: false, totales: bandeja([NIVEL, EVALUACION, COMENTARIO]).totales },
      }),
    });
    mostrar('/panel/aprobaciones');
    await tarjeta('Comentario sobre Mario Rojas Díaz');
    const filtros = screen.getByRole('group', { name: 'Filtrar por tipo' });
    expect(
      within(filtros)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Todas (3)', 'Niveles (1)', 'Evaluaciones (1)', 'Comentarios (1)', 'Fotos (0)']);
    await usuario().click(within(filtros).getByRole('button', { name: 'Comentarios (1)' }));
    expect(rutaActual()).toBe('/panel/aprobaciones?tipo=COMENTARIO');
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(1));
    expect(within(filtros).getByRole('button', { name: 'Comentarios (1)' })).toHaveAttribute('aria-pressed', 'true');
    expect(llamadas(api, 'GET /api/aprobaciones?tipo=COMENTARIO').length).toBeGreaterThan(0);
  });

  it('la corrección de una evaluación muestra los nueve campos al lado de lo que hoy ve la familia', async () => {
    servidor();
    mostrar('/panel/aprobaciones');
    const evaluacion = await tarjeta('Evaluación de noviembre de 2026 de Mario Rojas Díaz');
    expect(evaluacion).toHaveTextContent('Es una corrección');
    expect(evaluacion).toHaveTextContent('Ernesto Valdivia Soto');
    const tabla = within(evaluacion).getByRole('table');
    expect(
      within(tabla)
        .getAllByRole('columnheader')
        .map((c) => c.textContent),
    ).toEqual(['Dato', 'Se va a confirmar', 'Hoy ve la familia']);
    const filas = within(tabla).getAllByRole('row').slice(1);
    // Ocho filas; las observaciones van aparte, a todo el ancho.
    expect(filas).toHaveLength(8);
    const celdas = (nombre: string) =>
      within(within(tabla).getByRole('row', { name: new RegExp(`^${nombre}`) }))
        .getAllByRole('cell')
        .map((c) => c.textContent);
    expect(celdas('Crol')).toEqual(['Intermediocambia', 'Básico']);
    expect(celdas('Tiempo en 25 m')).toEqual(['Sin evaluarcambia', '20,00 s']);
    expect(celdas('Espalda')).toEqual(['Sin evaluar', 'Sin evaluar']);
    expect(evaluacion).toHaveTextContent('Observaciones que se van a confirmarcambiaAhora.');
    expect(evaluacion).toHaveTextContent('Observaciones que hoy ve la familiaAntes.');
  });

  it('una evaluación sin confirmada no muestra la columna de la familia', async () => {
    servidor({}, 'ADMIN', [{ ...EVALUACION, confirmada: null } as { tipo: string }]);
    mostrar('/panel/aprobaciones');
    const evaluacion = await tarjeta(/^Evaluación de/);
    expect(evaluacion).toHaveTextContent('Todavía no hay una evaluación confirmada de ese mes');
    expect(within(evaluacion).queryByRole('columnheader', { name: 'Hoy ve la familia' })).not.toBeInTheDocument();
  });

  it.each([
    ['evaluación', 'Aprobar la evaluación de Mario Rojas Díaz', RUTA_CONFIRMAR_EVALUACION, /Aprobaste la evaluación/],
    [
      'comentario',
      'Aprobar el comentario sobre Mario Rojas Díaz',
      RUTA_CONFIRMAR_COMENTARIO,
      /Aprobaste el comentario/,
    ],
  ])('aprobar una %s envía {} a su ruta, avisa y vuelve a pedir la bandeja', async (_tipo, boton, ruta, aviso) => {
    const api = servidor({ [ruta]: () => ({ estado: 200, cuerpo: { id: ID_EVALUACION, estado: 'CONFIRMADA' } }) });
    mostrar('/panel/aprobaciones');
    await usuario().click(await screen.findByRole('button', { name: boton }));
    expect(await screen.findByText(aviso)).toBeInTheDocument();
    expect(llamadas(api, ruta)).toEqual([{}]);
    await waitFor(() => expect(llamadas(api, RUTA_BANDEJA).length).toBeGreaterThan(1));
  });

  it.each([
    ['REEMPLAZADA', 'Mario Rojas Díaz: El entrenador envió otra versión: revísala.'],
    ['CONFIRMADA', 'Mario Rojas Díaz: Otra persona ya la resolvió.'],
  ])('un 409 con estado %s lo dice y recarga', async (estado, texto) => {
    const api = servidor({
      [RUTA_CONFIRMAR_EVALUACION]: () => error('SOLICITUD_YA_RESUELTA', 409, { estado }),
    });
    mostrar('/panel/aprobaciones');
    await usuario().click(await screen.findByRole('button', { name: 'Aprobar la evaluación de Mario Rojas Díaz' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(texto);
    await waitFor(() => expect(llamadas(api, RUTA_BANDEJA).length).toBeGreaterThan(1));
  });

  it.each([
    ['Rechazar la evaluación de Mario Rojas Díaz', 'Rechazar la evaluación', RUTA_RECHAZAR_EVALUACION],
    ['Rechazar el comentario sobre Mario Rojas Díaz', 'Rechazar el comentario', RUTA_RECHAZAR_COMENTARIO],
  ])('%s pide el motivo y lo envía', async (abrir, enviar, ruta) => {
    const api = servidor({ [ruta]: () => ({ estado: 200, cuerpo: { id: ID_EVALUACION, estado: 'RECHAZADA' } }) });
    mostrar('/panel/aprobaciones');
    const persona = usuario();
    await persona.click(await screen.findByRole('button', { name: abrir }));
    const dialogo = await screen.findByRole('dialog', { name: abrir });
    await persona.click(within(dialogo).getByRole('button', { name: enviar }));
    expect(await within(dialogo).findByText('El motivo debe tener al menos 3 caracteres.')).toBeInTheDocument();
    await persona.type(within(dialogo).getByLabelText('Motivo del rechazo'), 'Revisa el texto.');
    await persona.click(within(dialogo).getByRole('button', { name: enviar }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(llamadas(api, ruta)).toEqual([{ motivo: 'Revisa el texto.' }]);
    expect(await screen.findByText(/El entrenador verá el motivo/)).toBeInTheDocument();
  });

  it('en el diálogo, otra versión lo dice y no deja repetir', async () => {
    servidor({ [RUTA_RECHAZAR_EVALUACION]: () => error('SOLICITUD_YA_RESUELTA', 409, { estado: 'REEMPLAZADA' }) });
    mostrar('/panel/aprobaciones');
    const persona = usuario();
    await persona.click(await screen.findByRole('button', { name: 'Rechazar la evaluación de Mario Rojas Díaz' }));
    const dialogo = await screen.findByRole('dialog');
    await persona.type(within(dialogo).getByLabelText('Motivo del rechazo'), 'No por ahora');
    await persona.click(within(dialogo).getByRole('button', { name: 'Rechazar la evaluación' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('El entrenador envió otra versión: revísala.');
    expect(within(dialogo).getByRole('button', { name: 'Rechazar la evaluación' })).toBeDisabled();
  });

  it('el comentario muestra todo su texto', async () => {
    servidor();
    mostrar('/panel/aprobaciones');
    expect(await tarjeta('Comentario sobre Mario Rojas Díaz')).toHaveTextContent('Ya mete la cara.');
  });
});
