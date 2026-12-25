import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { error, llamadas, mostrar, sesionDe, simularApi } from '../../pruebas-api';
import { carnetDePrueba, ID_ALUMNO } from '../carnet/pruebas-carnet';
import { misFotos, RUTA_MIS_FOTOS } from '../multimedia/pruebas-multimedia';

// Spec 041a, criterios 21, 26, 28, 33 y 34: «Comentarios» con «Anular» en la ficha del personal y «Comentarios de los entrenadores» en «Mi progreso».

const ID_COMENTARIO = 'c1111111-1111-4111-8111-111111111111';
const RUTA_DEL_PERSONAL = `GET /api/alumnos/${ID_ALUMNO}/comentarios`;
const RUTA_ANULAR = `POST /api/aprobaciones/comentarios/${ID_COMENTARIO}/anulacion`;
const RUTA_MIOS = 'GET /api/mi-panel/comentarios';

const DE_ERNESTO = {
  texto: 'Ya flota sin ayuda.',
  entrenador: { nombres: 'Ernesto', apellidos: 'Valdivia Soto' },
  escritoEn: '2026-11-20T15:00:00.000Z',
};

const usuario = () => userEvent.setup();

describe('ficha del personal: «Comentarios» (041a, criterios 28 y 33)', () => {
  function servidor(rutas: Parameters<typeof simularApi>[0] = {}, rol: Parameters<typeof sesionDe>[0] = 'SECRETARIA') {
    return simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
      [`GET /api/alumnos/${ID_ALUMNO}/carnet`]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
      [RUTA_DEL_PERSONAL]: () => ({
        estado: 200,
        cuerpo: { comentarios: [{ id: ID_COMENTARIO, ...DE_ERNESTO }], hayMas: false },
      }),
      ...rutas,
    });
  }

  const seccionCon = async (texto: string) => {
    await waitFor(() => expect(screen.getByRole('region', { name: 'Comentarios' })).toHaveTextContent(texto));
    return screen.getByRole('region', { name: 'Comentarios' });
  };

  it.each(['ADMIN', 'SECRETARIA'] as const)('%s ve los confirmados y anula uno con motivo', async (rol) => {
    let anulado = false;
    const api = servidor(
      {
        [RUTA_DEL_PERSONAL]: () => ({
          estado: 200,
          cuerpo: { comentarios: anulado ? [] : [{ id: ID_COMENTARIO, ...DE_ERNESTO }], hayMas: false },
        }),
        [RUTA_ANULAR]: () => {
          anulado = true;
          return { estado: 200, cuerpo: { id: ID_COMENTARIO, estado: 'ANULADA' } };
        },
      },
      rol,
    );
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const seccion = await seccionCon('Ya flota sin ayuda.');
    expect(seccion).toHaveTextContent('Ernesto Valdivia Soto · 20/11/2026 10:00');
    const persona = usuario();
    await persona.click(within(seccion).getByRole('button', { name: /^Anular el comentario de Ernesto/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Anular el comentario' });
    await persona.type(within(dialogo).getByLabelText('Motivo de la anulación'), 'Era de otro alumno.');
    await persona.click(within(dialogo).getByRole('button', { name: 'Anular el comentario' }));
    expect(await screen.findByText('Se anuló el comentario. La familia ya no lo ve.')).toBeInTheDocument();
    expect(llamadas(api, RUTA_ANULAR)).toEqual([{ motivo: 'Era de otro alumno.' }]);
    expect(await seccionCon('Todavía no hay comentarios confirmados de este alumno.')).toBeInTheDocument();
  });

  it('si ya se anuló, el diálogo lo dice', async () => {
    servidor({ [RUTA_ANULAR]: () => error('SOLICITUD_YA_RESUELTA', 409, { estado: 'ANULADA' }) });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const seccion = await seccionCon('Ya flota sin ayuda.');
    const persona = usuario();
    await persona.click(within(seccion).getByRole('button', { name: /^Anular/ }));
    const dialogo = await screen.findByRole('dialog');
    await persona.type(within(dialogo).getByLabelText('Motivo de la anulación'), 'Repetido');
    await persona.click(within(dialogo).getByRole('button', { name: 'Anular el comentario' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('Otra persona ya la resolvió.');
  });
});

describe('panel del alumno: «Comentarios de los entrenadores» (041a, criterios 26 y 34)', () => {
  const panel = {
    hoy: '2026-11-26',
    mesEnCurso: '2026-11',
    alumno: {
      nombres: 'Lucía',
      apellidos: 'Prado',
      dni: '45678912',
      nivel: 'BASICO',
      edad: 11,
      estado: 'ALUMNO_ACTIVO',
    },
    mensualidad: { estado: null, actual: null, siguiente: null, pagadoHasta: null, proximoInicio: null },
    mesesDeAsistencia: ['2026-11', '2026-10'],
  };

  function servidor(comentarios: unknown[]) {
    return simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ALUMNO') }),
      'GET /api/mi-panel': () => ({ estado: 200, cuerpo: panel }),
      'GET /api/mi-panel/progreso': () => ({
        estado: 200,
        cuerpo: {
          mesEnCurso: '2026-11',
          nivel: 'BASICO',
          estilos: { crol: null, espalda: null, pecho: null, mariposa: null },
          evaluaciones: [],
        },
      }),
      [RUTA_MIS_FOTOS]: () => ({ estado: 200, cuerpo: misFotos({ multimedia: [] }) }),
      [RUTA_MIOS]: () => ({ estado: 200, cuerpo: { comentarios, hayMas: false } }),
    });
  }

  it('dentro de «Mi progreso», con la fecha y el nombre, en solo lectura', async () => {
    servidor([DE_ERNESTO]);
    mostrar('/panel');
    const lista = await screen.findByRole('list', { name: 'Comentarios de los entrenadores' });
    expect(lista).toHaveTextContent('Ya flota sin ayuda.');
    expect(lista).toHaveTextContent('Ernesto Valdivia Soto · 20/11/2026');
    const progreso = screen.getByRole('region', { name: 'Mi progreso' });
    expect(progreso).toContainElement(lista);
    expect(progreso.querySelector('input, textarea, button, a')).toBeNull();
  });

  it('sin ninguno, no aparece', async () => {
    const api = servidor([]);
    mostrar('/panel');
    await screen.findByText('Tu entrenador todavía no registró evaluaciones.');
    await waitFor(() => expect(llamadas(api, RUTA_MIOS)).toHaveLength(1));
    expect(screen.queryByText('Comentarios de los entrenadores')).not.toBeInTheDocument();
  });
});
