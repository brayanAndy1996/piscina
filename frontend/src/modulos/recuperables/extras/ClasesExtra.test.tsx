import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, mostrar, sesionDe, simularApi } from '../../../pruebas-api';
import { carnetDePrueba, ID_ALUMNO } from '../../carnet/pruebas-carnet';
import { porSemanas, tituloDeSemana } from './semanas';

// Spec 045a, criterio 24 (pruebas no protegidas, de componentes): «Clases del mes» en la ficha, «Asignar clases extra» (contador, un solo envío, rechazos y reintento), «Cambiar» y «Quitar».
// La API se simula; cuántas faltan, el cupo y las reglas los prueba el backend.

const RUTA = `/api/alumnos/${ID_ALUMNO}/clases-extra`;
const RUTA_MES = `GET ${RUTA}`;
const RUTA_OFERTA = `GET ${RUTA}/oferta`;
const RUTA_CAMBIAR = `POST ${RUTA}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const CLASE_18 = 'c1b2c3d4-0000-4000-8000-000000000018';
const CLASE_19 = 'c1b2c3d4-0000-4000-8000-000000000019';
const CLASE_18_OTRA = 'c1b2c3d4-0000-4000-8000-000000000118';
const EXTRA_PENDIENTE = 'e1b2c3d4-0000-4000-8000-000000000001';
const EXTRA_ASISTIDA = 'e1b2c3d4-0000-4000-8000-000000000002';
const EXTRA_CANCELADA = 'e1b2c3d4-0000-4000-8000-000000000003';

const extra = (id: string, fecha: string, estadoVisible: string) => ({
  id,
  fecha,
  horaInicio: '19:00',
  horaFin: '20:00',
  nivel: 'INTERMEDIO',
  estadoVisible,
});

function mes(cambios: Record<string, unknown> = {}, clasesExtra: unknown[] = []) {
  return {
    hoy: '2027-03-22',
    mes: {
      clasesTotales: 12,
      clasesUsadas: 0,
      restantes: 12,
      enSuHorario: 5,
      extras: 0,
      porAsignar: 7,
      hasta: '2027-03-31',
      ...cambios,
    },
    clasesExtra,
  };
}

const clase = (id: string, horaInicio: string, horaFin: string, cuposRestantes: number, nombres = 'Marco') => ({
  id,
  horaInicio,
  horaFin,
  cuposRestantes,
  entrenador: { nombres, apellidos: 'Rojas' },
});

function oferta(cambios: { lugaresDe19?: number } = {}) {
  return {
    hoy: '2027-03-22',
    hasta: '2027-03-31',
    dias: [
      {
        fecha: '2027-03-23',
        clases: [
          clase(CLASE_18, '18:00', '19:00', 3),
          clase(CLASE_18_OTRA, '18:00', '19:00', 2, 'Ana'),
          clase(CLASE_19, '19:00', '20:00', cambios.lugaresDe19 ?? 1),
        ],
      },
      { fecha: '2027-03-30', clases: [clase(CLASE_18, '18:00', '19:00', 0)] },
    ],
  };
}

function servidor(rutas: Parameters<typeof simularApi>[0] = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA') }),
    [`GET /api/alumnos/${ID_ALUMNO}/carnet`]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
    [RUTA_MES]: () => ({ estado: 200, cuerpo: mes() }),
    [RUTA_OFERTA]: () => ({ estado: 200, cuerpo: oferta() }),
    ...rutas,
  });
}

async function seccion() {
  mostrar(`/panel/alumnos/${ID_ALUMNO}`);
  const region = await screen.findByRole('region', { name: 'Clases del mes' });
  await within(region).findByText(/Le quedan|no hay clases extra|No le quedan/);
  return region;
}

async function abrirAsignar() {
  const region = await seccion();
  const usuario = userEvent.setup();
  await usuario.click(within(region).getByRole('button', { name: 'Asignar clases extra' }));
  const dialogo = await screen.findByRole('dialog', { name: 'Asignar clases extra' });
  await within(dialogo).findByRole('group', { name: 'Martes 23/3' });
  return { usuario, dialogo, region };
}

const casillas = (dialogo: HTMLElement, dia: string) =>
  within(within(dialogo).getByRole('group', { name: dia })).getAllByRole('checkbox');

beforeEach(() => {
  vi.useRealTimers();
});

describe('«Clases del mes» en la ficha', () => {
  it('dice cuántas le quedan, cuántas van en su horario y cuántas faltan programar', async () => {
    servidor();
    const region = await seccion();
    expect(region).toHaveTextContent('Le quedan 12 · 5 en su horario · faltan programar 7');
    expect(region).toHaveTextContent('Las clases de marzo de 2027 se pueden usar hasta el 31/03/2027.');
    expect(within(region).queryByRole('list')).not.toBeInTheDocument();
  });

  it('lista las extras con «Cambiar» y «Quitar» solo en las pendientes, sin las canceladas', async () => {
    servidor({
      [RUTA_MES]: () => ({
        estado: 200,
        cuerpo: mes({ extras: 1, porAsignar: 6 }, [
          extra(EXTRA_ASISTIDA, '2027-03-19', 'ASISTIDA'),
          extra(EXTRA_PENDIENTE, '2027-03-24', 'PENDIENTE'),
          extra(EXTRA_CANCELADA, '2027-03-25', 'CANCELADA'),
        ]),
      }),
    });
    const region = await seccion();
    expect(region).toHaveTextContent('Le quedan 12 · 5 en su horario · 1 clase extra · faltan programar 6');
    const filas = within(within(region).getByRole('list', { name: 'Clases extra' })).getAllByRole('listitem');
    expect(filas).toHaveLength(2);
    expect(filas[0]).toHaveTextContent('viernes 19/3 de 19:00 a 20:00');
    expect(within(filas[0] as HTMLElement).queryByRole('button')).not.toBeInTheDocument();
    expect(filas[1]).toHaveTextContent('miércoles 24/3 de 19:00 a 20:00');
    expect(
      within(filas[1] as HTMLElement).getByRole('button', {
        name: 'Quitar la clase extra del miércoles 24/3 de 19:00 a 20:00',
      }),
    ).toBeEnabled();
    expect(region).not.toHaveTextContent('jueves 25/3');
  });

  it('con más fechas que clases por usar no ofrece asignar y explica por qué', async () => {
    servidor({
      [RUTA_MES]: () => ({
        estado: 200,
        cuerpo: mes({ clasesUsadas: 4, restantes: 8, enSuHorario: 10, extras: 2, porAsignar: 0 }),
      }),
    });
    const region = await seccion();
    expect(region).toHaveTextContent('Le quedan 8 · 10 en su horario · 2 clases extra · no falta programar ninguna');
    expect(region).toHaveTextContent(
      'Tiene más fechas programadas que clases por usar: se descuentan en el orden en que venga y, al usar la última, las clases extra que queden se quitan solas.',
    );
    expect(within(region).queryByRole('button', { name: 'Asignar clases extra' })).not.toBeInTheDocument();
  });

  it('sin clases por usar o sin mensualidad no habla de su horario', async () => {
    servidor({ [RUTA_MES]: () => ({ estado: 200, cuerpo: mes({ restantes: 0, porAsignar: 0 }) }) });
    const region = await seccion();
    expect(region).toHaveTextContent('No le quedan clases en su plan de este mes.');
    expect(region).not.toHaveTextContent('en su horario');
  });

  it('sin mensualidad vigente lo dice', async () => {
    servidor({ [RUTA_MES]: () => ({ estado: 200, cuerpo: { hoy: '2027-03-22', mes: null, clasesExtra: [] } }) });
    const region = await seccion();
    expect(region).toHaveTextContent('No tiene una mensualidad vigente este mes');
    expect(within(region).queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('«Asignar clases extra»', () => {
  it('cuenta lo elegido, no deja pasar de las que faltan ni elegir dos a la misma hora y envía todo de una vez', async () => {
    const api = servidor({
      [RUTA_MES]: () => ({ estado: 200, cuerpo: mes({ porAsignar: 2, enSuHorario: 10 }) }),
      [RUTA_CAMBIAR]: () => ({
        estado: 201,
        cuerpo: mes({ porAsignar: 0, enSuHorario: 10, extras: 2 }, [extra(EXTRA_PENDIENTE, '2027-03-23', 'PENDIENTE')]),
      }),
    });
    const { usuario, dialogo, region } = await abrirAsignar();
    expect(dialogo).toHaveTextContent('0 de 2 clases elegidas');
    expect(within(dialogo).getByRole('button', { name: 'Asignar clases' })).toBeDisabled();
    expect(within(dialogo).getByRole('heading', { name: 'Semana del 22/3 al 28/3' })).toBeInTheDocument();
    expect(within(dialogo).getByRole('heading', { name: 'Semana del 29/3 al 4/4' })).toBeInTheDocument();
    const [a18, otra18, a19] = casillas(dialogo, 'Martes 23/3') as [HTMLElement, HTMLElement, HTMLElement];
    expect(casillas(dialogo, 'Martes 30/3')[0]).toBeDisabled();
    expect(within(dialogo).getByRole('group', { name: 'Martes 30/3' })).toHaveTextContent('Sin lugar');

    await usuario.click(a18);
    expect(otra18).toBeDisabled();
    expect(a19).toBeEnabled();
    expect(dialogo).toHaveTextContent('1 de 2 clases elegidas');
    await usuario.click(a19);
    expect(dialogo).toHaveTextContent('2 de 2 clases elegidas');
    await usuario.dblClick(within(dialogo).getByRole('button', { name: 'Asignar 2 clases' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(llamadas(api, RUTA_CAMBIAR)).toEqual([
      {
        asignar: [
          { claseId: CLASE_18, fecha: '2027-03-23', claveIdempotencia: expect.stringMatching(UUID) as unknown },
          { claseId: CLASE_19, fecha: '2027-03-23', claveIdempotencia: expect.stringMatching(UUID) as unknown },
        ],
        quitar: [],
      },
    ]);
    expect(within(region).getByText('Se asignaron 2 clases extra.')).toBeInTheDocument();
    expect(region).toHaveTextContent('no falta programar ninguna');
  });

  it('sin lugar: lo dice, vuelve a pedir la oferta y conserva lo elegido que siga libre', async () => {
    let pedidas = 0;
    servidor({
      [RUTA_OFERTA]: () => ({ estado: 200, cuerpo: oferta(pedidas++ === 0 ? {} : { lugaresDe19: 0 }) }),
      [RUTA_CAMBIAR]: () => error('SIN_CUPO', 409, { horas: [{ fecha: '2027-03-23', horaInicio: '19:00' }] }),
    });
    const { usuario, dialogo } = await abrirAsignar();
    const [a18, , a19] = casillas(dialogo, 'Martes 23/3') as [HTMLElement, HTMLElement, HTMLElement];
    await usuario.click(a18);
    await usuario.click(a19);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Asignar 2 clases' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(
      'Ya no queda lugar el martes 23/3 a las 19:00. Elige otra hora.',
    );
    await waitFor(() => expect(casillas(dialogo, 'Martes 23/3')[2]).toBeDisabled());
    expect(casillas(dialogo, 'Martes 23/3')[0]).toBeChecked();
    expect(casillas(dialogo, 'Martes 23/3')[2]).not.toBeChecked();
    expect(dialogo).toHaveTextContent('1 de 7 clases elegidas');
  });

  it('si ahora faltan menos, el contador toma el número nuevo y hay que quitar', async () => {
    servidor({ [RUTA_CAMBIAR]: () => error('CLASES_EXTRA_DE_MAS', 409, { porAsignar: 1 }) });
    const { usuario, dialogo } = await abrirAsignar();
    const [a18, , a19] = casillas(dialogo, 'Martes 23/3') as [HTMLElement, HTMLElement, HTMLElement];
    await usuario.click(a18);
    await usuario.click(a19);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Asignar 2 clases' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('Ahora solo falta programar 1 clase.');
    expect(dialogo).toHaveTextContent('2 de 1 clase elegida');
    expect(within(dialogo).getByRole('button', { name: 'Asignar 2 clases' })).toBeDisabled();
    await usuario.click(a19);
    expect(within(dialogo).getByRole('button', { name: 'Asignar 1 clase' })).toBeEnabled();
  });

  it('tras un corte, «Reintentar» manda el mismo envío con las mismas claves', async () => {
    let intento = 0;
    const api = servidor({
      [RUTA_CAMBIAR]: () =>
        intento++ === 0 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: mes({ porAsignar: 6 }) },
    });
    const { usuario, dialogo } = await abrirAsignar();
    await usuario.click(casillas(dialogo, 'Martes 23/3')[0] as HTMLElement);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Asignar 1 clase' }));
    await usuario.click(await within(dialogo).findByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const enviados = llamadas(api, RUTA_CAMBIAR);
    expect(enviados).toHaveLength(2);
    expect(enviados[1]).toEqual(enviados[0]);
    expect(llamadas(api, RUTA_OFERTA)).toHaveLength(1);
  });

  it('tras un corte, con otra elección deja de ser un reintento; con la misma de antes, conserva sus claves', async () => {
    let intento = 0;
    const api = servidor({
      [RUTA_CAMBIAR]: () => (intento++ === 0 ? error('ERROR_INTERNO', 500) : { estado: 201, cuerpo: mes() }),
    });
    const { usuario, dialogo } = await abrirAsignar();
    const primera = casillas(dialogo, 'Martes 23/3')[0] as HTMLElement;
    await usuario.click(primera);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Asignar 1 clase' }));
    await within(dialogo).findByRole('button', { name: 'Reintentar' });
    await usuario.click(primera);
    expect(within(dialogo).queryByRole('alert')).not.toBeInTheDocument();
    await usuario.click(primera);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Asignar 1 clase' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const enviados = llamadas(api, RUTA_CAMBIAR);
    expect(enviados[1]).toEqual(enviados[0]);
  });

  it('sin clases que ofrecer lo dice', async () => {
    servidor({ [RUTA_OFERTA]: () => ({ estado: 200, cuerpo: { hoy: '2027-03-31', hasta: '2027-03-31', dias: [] } }) });
    const region = await seccion();
    await userEvent.setup().click(within(region).getByRole('button', { name: 'Asignar clases extra' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Asignar clases extra' });
    expect(await within(dialogo).findByText('No quedan clases que se le puedan asignar este mes.')).toBeInTheDocument();
  });
});

describe('«Cambiar» y «Quitar»', () => {
  const conUnaExtra = () => ({
    estado: 200,
    cuerpo: mes({ extras: 1, porAsignar: 0, enSuHorario: 11 }, [extra(EXTRA_PENDIENTE, '2027-03-24', 'PENDIENTE')]),
  });

  it('«Cambiar» manda un solo envío que quita la anterior y asigna la nueva', async () => {
    const api = servidor({
      [RUTA_MES]: conUnaExtra,
      [RUTA_CAMBIAR]: () => ({ estado: 201, cuerpo: mes() }),
    });
    const region = await seccion();
    const usuario = userEvent.setup();
    await usuario.click(within(region).getByRole('button', { name: /^Cambiar la clase extra del miércoles 24\/3/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Cambiar clase extra' });
    expect(dialogo).toHaveTextContent('Cambias la clase extra del miércoles 24/3 de 19:00 a 20:00.');
    const grupo = await within(dialogo).findByRole('group', { name: 'Martes 23/3' });
    await usuario.click(within(grupo).getAllByRole('radio')[2] as HTMLElement);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar clase' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(llamadas(api, RUTA_CAMBIAR)).toEqual([
      {
        asignar: [
          { claseId: CLASE_19, fecha: '2027-03-23', claveIdempotencia: expect.stringMatching(UUID) as unknown },
        ],
        quitar: [EXTRA_PENDIENTE],
      },
    ]);
    expect(within(region).getByText('Se cambió la clase extra.')).toBeInTheDocument();
  });

  it('si con sus fechas ya completa el plan, «Cambiar» explica que no se puede y la extra queda', async () => {
    servidor({
      [RUTA_MES]: conUnaExtra,
      [RUTA_CAMBIAR]: () => error('CLASES_EXTRA_DE_MAS', 409, { porAsignar: 0 }),
    });
    const region = await seccion();
    const usuario = userEvent.setup();
    await usuario.click(within(region).getByRole('button', { name: /^Cambiar la clase extra/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Cambiar clase extra' });
    await usuario.click((await within(dialogo).findAllByRole('radio'))[0] as HTMLElement);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar clase' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(
      'No se puede cambiar: sus fechas ya completan las clases que le quedan.',
    );
  });

  it('«Quitar» pide confirmación y manda solo lo que se quita', async () => {
    const api = servidor({ [RUTA_MES]: conUnaExtra, [RUTA_CAMBIAR]: () => ({ estado: 200, cuerpo: mes() }) });
    const region = await seccion();
    const usuario = userEvent.setup();
    await usuario.click(within(region).getByRole('button', { name: /^Quitar la clase extra/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Quitar clase extra' });
    await usuario.click(within(dialogo).getByRole('button', { name: 'Quitar clase extra' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(llamadas(api, RUTA_CAMBIAR)).toEqual([{ asignar: [], quitar: [EXTRA_PENDIENTE] }]);
    expect(within(region).getByText('Se quitó la clase extra.')).toBeInTheDocument();
    expect(within(region).queryByRole('list')).not.toBeInTheDocument();
  });

  it('una que ya empezó no se quita y el diálogo solo deja cerrar', async () => {
    servidor({ [RUTA_MES]: conUnaExtra, [RUTA_CAMBIAR]: () => error('RECUPERACION_YA_EMPEZO', 409) });
    const region = await seccion();
    const usuario = userEvent.setup();
    await usuario.click(within(region).getByRole('button', { name: /^Quitar la clase extra/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Quitar clase extra' });
    await usuario.click(within(dialogo).getByRole('button', { name: 'Quitar clase extra' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('ya empezó');
    expect(within(dialogo).getByRole('button', { name: 'Quitar clase extra' })).toBeDisabled();
    expect(within(dialogo).getByRole('button', { name: 'Cerrar' })).toBeEnabled();
  });
});

describe('el panel del alumno con dos clases el mismo día', () => {
  const mia = (horaInicio: string, horaFin: string, claseExtra: boolean) => ({
    fecha: '2027-03-24',
    horaInicio,
    horaFin,
    nivel: 'INTERMEDIO',
    entrenador: { nombres: 'Marco', apellidos: 'Rojas' },
    estadoVisible: 'PENDIENTE',
    ...(claseExtra ? { claseExtra: true } : {}),
  });

  async function verPanel(recuperaciones: unknown[], titulo: string) {
    simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ALUMNO') }),
      'GET /api/mi-panel': () => ({
        estado: 200,
        cuerpo: {
          alumno: {
            nombres: 'Lucía',
            apellidos: 'Prado',
            dni: '45678912',
            edad: 20,
            nivel: 'INTERMEDIO',
            estado: 'ALUMNO_ACTIVO',
          },
          hoy: '2027-03-22',
          mensualidad: { estado: null, actual: null, siguiente: null, pagadoHasta: null, proximoInicio: null },
          mesEnCurso: '2027-03',
          mesesDeAsistencia: ['2027-03'],
        },
      }),
      'GET /api/mi-panel/recuperaciones-agendadas': () => ({
        estado: 200,
        cuerpo: { hoy: '2027-03-22', recuperaciones },
      }),
    });
    mostrar('/panel');
    return screen.findByRole('region', { name: titulo });
  }

  it('muestra las dos, marcadas como clase extra', async () => {
    const region = await verPanel([mia('17:00', '18:00', true), mia('19:00', '20:00', true)], 'Mis clases extra');
    const filas = within(region).getAllByTestId('mi-recuperacion');
    expect(filas).toHaveLength(2);
    expect(filas[0]).toHaveTextContent('miércoles 24/3 de 17:00 a 18:00');
    expect(filas[1]).toHaveTextContent('miércoles 24/3 de 19:00 a 20:00');
    for (const fila of filas) expect(within(fila).getByText('Clase extra')).toBeInTheDocument();
  });

  it('mezcladas con una recuperación, el título dice las dos cosas', async () => {
    const region = await verPanel(
      [mia('17:00', '18:00', false), mia('19:00', '20:00', true)],
      'Mis recuperaciones y clases extra',
    );
    expect(within(region).getAllByText('Clase extra')).toHaveLength(1);
  });
});

describe('las semanas de la oferta', () => {
  it('van de lunes a domingo, también al cruzar de mes y de año', () => {
    const semanas = porSemanas([{ fecha: '2026-12-31' }, { fecha: '2027-01-03' }, { fecha: '2027-01-04' }]);
    expect(semanas.map((semana) => [semana.lunes, semana.dias.length])).toEqual([
      ['2026-12-28', 2],
      ['2027-01-04', 1],
    ]);
    expect(tituloDeSemana('2026-12-28')).toBe('Semana del 28/12 al 3/1');
  });
});
