import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, mostrar, rutaActual, sesionDe, simularApi } from '../../pruebas-api';
import { fotosDelAlumno } from '../multimedia/pruebas-multimedia';

// Spec 041a, criterio 32: «Alumnos» (buscador y «Mis propuestas»), la ficha limitada de cualquier alumno y los estados de lo que envía el entrenador.
// La API se simula; qué alumnos ve, qué lleva cada respuesta y su aislamiento los prueba el backend.

const ID_X2 = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_PROPUESTA = 'b1111111-1111-4111-8111-111111111111';

const RUTA_BUSCAR = 'POST /api/mis-alumnos/buscar';
const RUTA_PROPUESTAS = 'GET /api/mis-propuestas';
const RUTA_FICHA = `GET /api/mis-alumnos/${ID_X2}`;
const RUTA_PROGRESO = `GET /api/mis-alumnos/${ID_X2}/evaluaciones`;
const RUTA_COMENTARIOS = `GET /api/mis-alumnos/${ID_X2}/comentarios`;
const RUTA_COMENTAR = `POST /api/mis-alumnos/${ID_X2}/comentarios`;
const RUTA_FOTOS = `GET /api/multimedia/alumnos/${ID_X2}`;
const RUTA_ASISTENCIA = `GET /api/mis-alumnos/${ID_X2}/asistencias?mes=2026-11`;

const ALUMNO = { id: ID_X2, nombres: 'Mario', apellidos: 'Rojas Díaz' };

/** X2: no es de sus clases (`clases: []`). Hoy es 30/11/2026 en Lima. */
const FICHA = {
  hoy: '2026-11-30',
  mesesDeAsistencia: ['2026-11', '2026-10'],
  alumno: { ...ALUMNO, edad: 9, nivel: 'BASICO', foto: null },
  fichaMedica: { alergias: 'Alergia al cloro', enfermedades: null, medicamentos: null },
  apoderado: { nombres: 'Elena', apellidos: 'Díaz Paz' },
  clases: [],
};

const SIN_NIVELES = {
  crol: null,
  espalda: null,
  pecho: null,
  mariposa: null,
  resistencia: null,
  respiracion: null,
  tiempo25m: null,
  tiempo50m: null,
  observaciones: null,
};

const EVALUACION_PENDIENTE = {
  mes: '2026-11',
  ...SIN_NIVELES,
  crol: 'INTERMEDIO',
  actualizadaEn: '2026-11-20T15:00:00.000Z',
  estado: 'PENDIENTE',
  motivoRechazo: null,
};

function progreso(extra: Record<string, unknown> = {}) {
  return {
    mesEnCurso: '2026-11',
    alumno: { ...ALUMNO, nivel: 'BASICO' },
    estilos: { crol: null, espalda: null, pecho: null, mariposa: null },
    miEvaluacionDelMes: null,
    evaluaciones: [],
    recomendacion: null,
    pendienteDeOtro: null,
    ...extra,
  };
}

function recomendacion(extra: Record<string, unknown> = {}) {
  return {
    estado: 'RECHAZADA',
    nivelActual: 'BASICO',
    nivelPropuesto: 'INTERMEDIO',
    motivo: 'Ya flota bien.',
    motivoRechazo: 'Falta la respiración.',
    creadaEn: '2026-11-10T15:00:00.000Z',
    resueltaEn: '2026-11-11T15:00:00.000Z',
    esMia: true,
    ...extra,
  };
}

function comentario(extra: Record<string, unknown> = {}) {
  return {
    id: 'c1111111-1111-4111-8111-111111111111',
    texto: 'Mete bien la cara.',
    estado: 'CONFIRMADA',
    motivoRechazo: null,
    motivoAnulacion: null,
    escritoEn: '2026-11-20T15:00:00.000Z',
    entrenador: { nombres: 'Ernesto', apellidos: 'Valdivia Soto' },
    esMio: true,
    ...extra,
  };
}

function servidor(rutas: Parameters<typeof simularApi>[0] = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ENTRENADOR') }),
    [RUTA_PROPUESTAS]: () => ({ estado: 200, cuerpo: { propuestas: [] } }),
    [RUTA_FICHA]: () => ({ estado: 200, cuerpo: FICHA }),
    [RUTA_PROGRESO]: () => ({ estado: 200, cuerpo: progreso() }),
    [RUTA_COMENTARIOS]: () => ({ estado: 200, cuerpo: { comentarios: [], hayMas: false } }),
    [RUTA_FOTOS]: () => ({ estado: 200, cuerpo: fotosDelAlumno({ multimedia: [] }) }),
    ...rutas,
  });
}

const usuario = () => userEvent.setup();

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  // El reloj del navegador marca otro mes que la API.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-15T15:00:00.000Z') });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('«Alumnos»: el buscador (041a, criterio 32)', () => {
  const resultado = (hayMas = false) => ({
    alumnos: [{ ...ALUMNO, edad: 9, nivel: 'BASICO' }],
    hayMas,
  });

  async function buscar(texto: string) {
    const persona = usuario();
    await persona.type(await screen.findByLabelText('Buscar por nombre'), texto);
    await persona.click(screen.getByRole('button', { name: 'Buscar' }));
    return persona;
  }

  it('el menú suma «Alumnos», que lleva al buscador', async () => {
    servidor();
    mostrar('/panel/mis-pagos');
    const menu = await screen.findByRole('navigation', { name: 'Opciones' });
    await usuario().click(within(menu).getByRole('link', { name: 'Alumnos' }));
    expect(rutaActual()).toBe('/panel/mis-alumnos');
    expect(await screen.findByRole('heading', { level: 1, name: 'Alumnos' })).toBeInTheDocument();
    expect(screen.getByText('Escribe al menos 3 letras del nombre.')).toBeInTheDocument();
  });

  it('con menos de 3 letras seguidas no busca y lo dice en el campo', async () => {
    const api = servidor();
    mostrar('/panel/mis-alumnos');
    await buscar('a e i');
    expect(await screen.findByRole('alert')).toHaveTextContent('Escribe al menos 3 letras del nombre.');
    expect(llamadas(api, RUTA_BUSCAR)).toHaveLength(0);
  });

  it('envía el texto en el cuerpo y no lo deja en la dirección ni en el almacenamiento del navegador', async () => {
    const api = servidor({ [RUTA_BUSCAR]: () => ({ estado: 200, cuerpo: resultado() }) });
    mostrar('/panel/mis-alumnos');
    await buscar('mario');
    const lista = await screen.findByRole('list', { name: 'Alumnos encontrados' });
    expect(lista).toHaveTextContent('Mario Rojas Díaz');
    expect(lista).toHaveTextContent('9 años · Básico');
    expect(llamadas(api, RUTA_BUSCAR)).toEqual([{ texto: 'mario' }]);
    expect(rutaActual()).toBe('/panel/mis-alumnos');
    expect(api.mock.calls.map(([url]) => String(url)).some((url) => url.includes('mario'))).toBe(false);
    expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain('mario');
  });

  it('con «hayMas» pide el nombre completo; sin resultados lo dice', async () => {
    let veces = 0;
    servidor({
      [RUTA_BUSCAR]: () => {
        veces += 1;
        return { estado: 200, cuerpo: veces === 1 ? resultado(true) : { alumnos: [], hayMas: false } };
      },
    });
    mostrar('/panel/mis-alumnos');
    const persona = await buscar('mario');
    expect(await screen.findByText('Hay más resultados: escribe el nombre completo')).toBeInTheDocument();
    await persona.click(screen.getByRole('button', { name: 'Buscar' }));
    expect(await screen.findByText('No encontramos alumnos con ese nombre.')).toBeInTheDocument();
  });

  it('con demasiadas búsquedas muestra el mensaje de la API', async () => {
    servidor({ [RUTA_BUSCAR]: () => error('DEMASIADAS_SOLICITUDES', 429) });
    mostrar('/panel/mis-alumnos');
    await buscar('mario');
    expect(await screen.findByRole('alert')).toHaveTextContent('Mensaje de DEMASIADAS_SOLICITUDES');
  });

  it('desde un resultado abre la ficha, y «Volver» regresa a «Alumnos»', async () => {
    servidor({ [RUTA_BUSCAR]: () => ({ estado: 200, cuerpo: resultado() }) });
    mostrar('/panel/mis-alumnos');
    const persona = await buscar('mario');
    await persona.click(await screen.findByRole('link', { name: /Mario Rojas Díaz/ }));
    expect(rutaActual()).toBe(`/panel/mis-alumnos/${ID_X2}`);
    await persona.click(await screen.findByRole('link', { name: '← Volver a Alumnos' }));
    expect(rutaActual()).toBe('/panel/mis-alumnos');
  });

  it.each([
    ['«Evaluar»', /^Evaluar /, null],
    [
      '«Corregir y enviar de nuevo»',
      /^Corregir y enviar de nuevo la evaluación/,
      { ...EVALUACION_PENDIENTE, estado: 'RECHAZADA', motivoRechazo: 'Revisa.' },
    ],
  ])('al ir a la evaluación por %s y volver, la ficha sigue ofreciendo volver a «Alumnos»', async (_n, enlace, mia) => {
    servidor({
      [RUTA_BUSCAR]: () => ({ estado: 200, cuerpo: resultado() }),
      [RUTA_PROGRESO]: () => ({ estado: 200, cuerpo: progreso({ miEvaluacionDelMes: mia }) }),
    });
    mostrar('/panel/mis-alumnos');
    const persona = await buscar('mario');
    await persona.click(await screen.findByRole('link', { name: /Mario Rojas Díaz/ }));

    // Vuelve con el enlace de arriba de la evaluación y, la segunda vez, con el botón de abajo.
    for (const volver of ['← Volver a la ficha', 'Volver a la ficha']) {
      await persona.click(await screen.findByRole('link', { name: enlace }));
      await screen.findByRole('button', { name: 'Guardar' });
      await persona.click(screen.getByRole('link', { name: volver }));
      expect(await screen.findByRole('link', { name: '← Volver a Alumnos' })).toBeInTheDocument();
    }
    expect(screen.queryByRole('link', { name: '← Volver a mi horario' })).not.toBeInTheDocument();
  });

  it.each(['ADMIN', 'SECRETARIA', 'ALUMNO'] as const)('el rol %s no tiene la página', async (rol) => {
    const api = servidor({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }) });
    mostrar('/panel/mis-alumnos');
    expect(await screen.findByRole('heading', { name: 'No tienes permiso para ver esta página' })).toBeInTheDocument();
    expect(llamadas(api, RUTA_PROPUESTAS)).toHaveLength(0);
  });
});

describe('«Mis propuestas» (041a, criterios 29 y 32)', () => {
  const propuesta = (id: string, tipo: string, extra: Record<string, unknown> = {}) => ({
    id,
    tipo,
    alumno: ALUMNO,
    estado: 'PENDIENTE',
    motivoRechazo: null,
    creadaEn: '2026-11-25T15:00:00.000Z',
    resueltaEn: null,
    ...extra,
  });

  it('lista cada una con su tipo, el alumno con enlace a la ficha y «Pendiente» o «Rechazada: {motivo}»', async () => {
    servidor({
      [RUTA_PROPUESTAS]: () => ({
        estado: 200,
        cuerpo: {
          propuestas: [
            propuesta(ID_PROPUESTA, 'EVALUACION'),
            propuesta('b2222222-2222-4222-8222-222222222222', 'COMENTARIO', {
              estado: 'RECHAZADA',
              motivoRechazo: 'Sin nombres de otros niños.',
              resueltaEn: '2026-11-26T15:00:00.000Z',
            }),
            propuesta('b3333333-3333-4333-8333-333333333333', 'NIVEL'),
          ],
        },
      }),
    });
    mostrar('/panel/mis-alumnos');
    const lista = await screen.findByRole('list', { name: 'Mis propuestas' });
    const [evaluacion, comentarioRechazado, nivel] = Array.from(lista.children) as HTMLElement[];
    expect(evaluacion).toHaveTextContent('EvaluaciónMario Rojas Díaz');
    expect(evaluacion).toHaveTextContent('Pendiente');
    expect(comentarioRechazado).toHaveTextContent('ComentarioMario Rojas Díaz');
    expect(comentarioRechazado).toHaveTextContent('Rechazada: Sin nombres de otros niños.');
    expect(nivel).toHaveTextContent('Cambio de nivelMario Rojas Díaz');
    expect(within(evaluacion!).getByRole('link', { name: 'Mario Rojas Díaz' })).toHaveAttribute(
      'href',
      `/panel/mis-alumnos/${ID_X2}`,
    );
  });

  it('sin ninguna lo dice, y con un error deja volver a intentar', async () => {
    let intentos = 0;
    servidor({
      [RUTA_PROPUESTAS]: () => {
        intentos += 1;
        return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: { propuestas: [] } };
      },
    });
    mostrar('/panel/mis-alumnos');
    await usuario().click(await screen.findByRole('button', { name: 'Volver a intentar' }));
    expect(
      await screen.findByText('No tienes propuestas pendientes ni rechazadas en los últimos 30 días.'),
    ).toBeInTheDocument();
  });
});

describe('la ficha de un alumno que no es de sus clases (041a, criterios 3 y 32)', () => {
  it('no muestra clases ni asistencia ni pide la asistencia; las fotos sí, porque son de cualquier alumno (041b)', async () => {
    const api = servidor();
    mostrar(`/panel/mis-alumnos/${ID_X2}`);
    expect(await screen.findByRole('region', { name: 'Datos médicos' })).toHaveTextContent('Alergia al cloro');
    await screen.findByRole('region', { name: 'Progreso' });
    await screen.findByRole('region', { name: 'Comentarios' });
    expect(await screen.findByText('Todavía no hay fotos de este alumno.')).toBeInTheDocument();
    expect(screen.getByLabelText('Subir fotos')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Tus clases con este alumno' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Asistencia en tus clases' })).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_ASISTENCIA)).toHaveLength(0);
  });

  it('si es de sus clases, además se ve la asistencia', async () => {
    servidor({
      [RUTA_FICHA]: () => ({
        estado: 200,
        cuerpo: {
          ...FICHA,
          clases: [
            {
              id: 'c1111111-1111-4111-8111-111111111111',
              nivel: 'BASICO',
              diaSemana: 1,
              horaInicio: '18:00',
              horaFin: '19:00',
            },
          ],
        },
      }),
      [RUTA_ASISTENCIA]: () => ({ estado: 200, cuerpo: { mes: '2026-11', matricula: null, registros: [] } }),
    });
    mostrar(`/panel/mis-alumnos/${ID_X2}`);
    expect(await screen.findByRole('region', { name: 'Asistencia en tus clases' })).toBeInTheDocument();
    // La sección es otro elemento mientras carga: se espera al texto que solo sale con la lista cargada.
    expect(await screen.findByText('Todavía no hay fotos de este alumno.')).toBeInTheDocument();
  });
});

describe('lo que envió, con su estado (041a, criterio 32)', () => {
  const ficha = () => mostrar(`/panel/mis-alumnos/${ID_X2}`);

  it('«Mis propuestas» nombra las fotos, pendientes o rechazadas con su motivo (041b, criterio 46)', async () => {
    const propuesta = (id: string, extra: Record<string, unknown>) => ({
      id,
      tipo: 'FOTO',
      alumno: ALUMNO,
      creadaEn: '2026-11-20T15:00:00.000Z',
      ...extra,
    });
    servidor({
      [RUTA_PROPUESTAS]: () => ({
        estado: 200,
        cuerpo: {
          propuestas: [
            propuesta('f1111111-1111-4111-8111-111111111111', {
              estado: 'PENDIENTE',
              motivoRechazo: null,
              resueltaEn: null,
            }),
            propuesta('f2222222-2222-4222-8222-222222222222', {
              estado: 'RECHAZADA',
              motivoRechazo: 'Salió movida.',
              resueltaEn: '2026-11-21T15:00:00.000Z',
            }),
          ],
        },
      }),
    });
    mostrar('/panel/mis-alumnos');
    const lista = await screen.findByRole('list', { name: 'Mis propuestas' });
    const filas = within(lista).getAllByRole('listitem');
    expect(filas[0]).toHaveTextContent('Foto');
    expect(filas[0]).toHaveTextContent('Pendiente');
    expect(filas[1]).toHaveTextContent('Rechazada: Salió movida.');
  });

  it('la evaluación pendiente se ve con lo que envió y «Pendiente»', async () => {
    servidor({
      [RUTA_PROGRESO]: () => ({ estado: 200, cuerpo: progreso({ miEvaluacionDelMes: EVALUACION_PENDIENTE }) }),
    });
    ficha();
    const propia = await screen.findByRole('region', { name: 'Tu evaluación de noviembre de 2026' });
    expect(propia).toHaveTextContent('Pendiente');
    expect(propia).toHaveTextContent('Crol: Intermedio');
    expect(screen.getByRole('link', { name: 'Corregir la evaluación de noviembre de 2026' })).toBeInTheDocument();
  });

  it('la evaluación rechazada dice el motivo y «Corregir y enviar de nuevo» lleva a la evaluación con lo que envió', async () => {
    servidor({
      [RUTA_PROGRESO]: () => ({
        estado: 200,
        cuerpo: progreso({
          miEvaluacionDelMes: { ...EVALUACION_PENDIENTE, estado: 'RECHAZADA', motivoRechazo: 'Revisa el crol.' },
        }),
      }),
    });
    ficha();
    const propia = await screen.findByRole('region', { name: 'Tu evaluación de noviembre de 2026' });
    expect(propia).toHaveTextContent('Rechazada: Revisa el crol.');
    expect(screen.queryByRole('link', { name: 'Corregir la evaluación de noviembre de 2026' })).not.toBeInTheDocument();
    const corregir = within(propia).getByRole('link', {
      name: 'Corregir y enviar de nuevo la evaluación de noviembre de 2026',
    });
    expect(corregir).toHaveTextContent('Corregir y enviar de nuevo');
    await usuario().click(corregir);
    expect(await screen.findByLabelText('Crol')).toHaveValue('INTERMEDIO');
    expect(screen.getByText('Lo verá la familia cuando recepción lo confirme.')).toBeInTheDocument();
    expect(screen.getByText('Rechazada: Revisa el crol.')).toBeInTheDocument();
  });

  it('el cambio de nivel rechazado este mes se corrige con lo que envió', async () => {
    servidor({ [RUTA_PROGRESO]: () => ({ estado: 200, cuerpo: progreso({ recomendacion: recomendacion() }) }) });
    ficha();
    const lista = await screen.findByRole('list', { name: 'Recomendaciones de cambio de nivel' });
    expect(lista).toHaveTextContent('Rechazada: Falta la respiración.');
    await usuario().click(within(lista).getByRole('button', { name: 'Corregir y enviar de nuevo el cambio de nivel' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Recomendar cambio de nivel' });
    expect(within(dialogo).getByLabelText('Nivel propuesto')).toHaveValue('INTERMEDIO');
    expect(within(dialogo).getByLabelText('Motivo')).toHaveValue('Ya flota bien.');
    expect(dialogo).toHaveTextContent('Lo verá la familia cuando recepción lo confirme.');
  });

  it('un rechazado de otro mes no ofrece corregirlo, y uno aprobado dice «Confirmada»', async () => {
    let aprobada = false;
    servidor({
      [RUTA_PROGRESO]: () => ({
        estado: 200,
        cuerpo: progreso({
          recomendacion: aprobada
            ? recomendacion({ estado: 'APROBADA', motivoRechazo: null })
            : recomendacion({ creadaEn: '2026-10-10T15:00:00.000Z' }),
        }),
      }),
    });
    const { unmount } = ficha();
    const lista = await screen.findByRole('list', { name: 'Recomendaciones de cambio de nivel' });
    expect(within(lista).queryByRole('button')).not.toBeInTheDocument();
    unmount();
    aprobada = true;
    ficha();
    expect(await screen.findByRole('list', { name: 'Recomendaciones de cambio de nivel' })).toHaveTextContent(
      'Confirmada',
    );
  });

  it('con un cambio pendiente de otro entrenador dice a qué nivel y no ofrece recomendar', async () => {
    servidor({
      [RUTA_PROGRESO]: () => ({
        estado: 200,
        cuerpo: progreso({ pendienteDeOtro: { nivelPropuesto: 'AVANZADO' } }),
      }),
    });
    ficha();
    expect(await screen.findByText(/Otro entrenador propuso pasar a Avanzado y está pendiente/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Recomendar cambio de nivel' })).not.toBeInTheDocument();
  });
});

describe('comentarios del entrenador (041a, criterios 19, 27 y 32)', () => {
  const lista = async () => screen.findByRole('list', { name: 'Comentarios' });
  const conComentarios = (comentarios: unknown[], extra: Parameters<typeof simularApi>[0] = {}) =>
    servidor({ [RUTA_COMENTARIOS]: () => ({ estado: 200, cuerpo: { comentarios, hayMas: false } }), ...extra });

  async function escribir(texto: string) {
    const persona = usuario();
    await persona.click(await screen.findByRole('button', { name: 'Escribir un comentario' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Escribir un comentario' });
    expect(dialogo).toHaveTextContent('Lo verá la familia cuando recepción lo confirme.');
    await persona.type(within(dialogo).getByLabelText('Comentario'), texto);
    await persona.click(within(dialogo).getByRole('button', { name: 'Enviar comentario' }));
    return { persona, dialogo };
  }

  it('lo suyo lleva su estado y el motivo; lo de otro, solo el texto, su nombre y la fecha', async () => {
    const id = (n: number) => `c${n}111111-1111-4111-8111-111111111111`;
    conComentarios([
      comentario({ id: id(1), texto: 'Uno', estado: 'PENDIENTE' }),
      comentario({ id: id(2), texto: 'Dos' }),
      comentario({ id: id(3), texto: 'Tres', estado: 'RECHAZADA', motivoRechazo: 'Muy corto.' }),
      comentario({ id: id(4), texto: 'Cuatro', estado: 'ANULADA', motivoAnulacion: 'Era de otro niño.' }),
      comentario({ id: id(5), texto: 'Cinco', esMio: false, entrenador: { nombres: 'Ana', apellidos: 'Ríos' } }),
    ]);
    mostrar(`/panel/mis-alumnos/${ID_X2}`);
    const [uno, dos, tres, cuatro, cinco] = Array.from((await lista()).children) as HTMLElement[];
    expect(uno).toHaveTextContent('Pendiente');
    expect(dos).toHaveTextContent('Confirmada');
    expect(tres).toHaveTextContent('Rechazada: Muy corto.');
    expect(cuatro).toHaveTextContent('Anulado: Era de otro niño.');
    expect(cinco).toHaveTextContent('Ana Ríos · 20/11/2026');
    expect(cinco).not.toHaveTextContent(/Pendiente|Confirmada|Tuyo/);
  });

  it('envía el texto en una línea con su clave y avisa que queda con recepción', async () => {
    const api = conComentarios([], {
      [RUTA_COMENTAR]: () => ({ estado: 201, cuerpo: { comentario: comentario({ estado: 'PENDIENTE' }) } }),
    });
    mostrar(`/panel/mis-alumnos/${ID_X2}`);
    await escribir('Flota mejor.{Enter}Sigue así.');
    expect(await screen.findByText(/Enviamos tu comentario a recepción/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_COMENTAR)).toEqual([
      { texto: 'Flota mejor. Sigue así.', claveIdempotencia: expect.stringMatching(/^[0-9a-f-]{36}$/) as string },
    ]);
  });

  it('un reintento del mismo texto usa la misma clave; con otro texto, otra', async () => {
    const api = conComentarios([], { [RUTA_COMENTAR]: () => error('ERROR_INTERNO', 500) });
    mostrar(`/panel/mis-alumnos/${ID_X2}`);
    const { persona, dialogo } = await escribir('Flota mejor.');
    await within(dialogo).findByRole('alert');
    await persona.click(within(dialogo).getByRole('button', { name: 'Enviar comentario' }));
    await waitFor(() => expect(llamadas(api, RUTA_COMENTAR)).toHaveLength(2));
    await persona.type(within(dialogo).getByLabelText('Comentario'), ' Mucho.');
    await persona.click(within(dialogo).getByRole('button', { name: 'Enviar comentario' }));
    await waitFor(() => expect(llamadas(api, RUTA_COMENTAR)).toHaveLength(3));
    const claves = (llamadas(api, RUTA_COMENTAR) as { claveIdempotencia: string }[]).map((c) => c.claveIdempotencia);
    expect(claves[1]).toBe(claves[0]);
    expect(claves[2]).not.toBe(claves[0]);
  });

  it('con 2 letras no envía; con el límite de pendientes lo dice y no deja repetir', async () => {
    const api = conComentarios([], { [RUTA_COMENTAR]: () => error('LIMITE_DE_COMENTARIOS', 409) });
    mostrar(`/panel/mis-alumnos/${ID_X2}`);
    const { persona, dialogo } = await escribir('ab');
    expect(within(dialogo).getByRole('alert')).toHaveTextContent('al menos 3 caracteres');
    expect(llamadas(api, RUTA_COMENTAR)).toHaveLength(0);
    await persona.type(within(dialogo).getByLabelText('Comentario'), 'c');
    await persona.click(within(dialogo).getByRole('button', { name: 'Enviar comentario' }));
    expect(await within(dialogo).findByText('Mensaje de LIMITE_DE_COMENTARIOS')).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Enviar comentario' })).toBeDisabled();
  });

  it('un rechazado de este mes se corrige con su texto; el de otro mes, no', async () => {
    conComentarios([
      comentario({ texto: 'De ahora', estado: 'RECHAZADA', motivoRechazo: 'Corrige.' }),
      comentario({
        id: 'c2111111-1111-4111-8111-111111111111',
        texto: 'De antes',
        estado: 'RECHAZADA',
        motivoRechazo: 'Corrige.',
        escritoEn: '2026-10-20T15:00:00.000Z',
      }),
    ]);
    mostrar(`/panel/mis-alumnos/${ID_X2}`);
    const [ahora, antes] = Array.from((await lista()).children) as HTMLElement[];
    expect(within(antes!).queryByRole('button')).not.toBeInTheDocument();
    await usuario().click(within(ahora!).getByRole('button', { name: /Corregir y enviar de nuevo/ }));
    expect(within(await screen.findByRole('dialog')).getByLabelText('Comentario')).toHaveValue('De ahora');
  });
});
