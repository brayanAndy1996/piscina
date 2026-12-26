import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, mostrar, rutaActual, sesionDe, simularApi } from '../../pruebas-api';
import { carnetDePrueba, ID_ALUMNO } from '../carnet/pruebas-carnet';
import { fotosDelAlumno, misFotos, RUTA_FOTOS_DEL_ALUMNO, RUTA_MIS_FOTOS } from '../multimedia/pruebas-multimedia';

// Spec 013, criterios 27, 28 y 29: «Progreso», «Evaluar {mes}» y «Recomendar cambio de nivel» del entrenador, la página de la evaluación, «Mi progreso»
// del alumno y «Cambios de nivel» y «Progreso» de recepción. La API se simula; lo que lleva cada respuesta, los permisos y el aislamiento los prueba el
// backend. El reloj del navegador marca otro mes que la API: la web tiene que usar el de la API.

const ID_LUCIA = ID_ALUMNO;
const ID_SOLICITUD = 'b1111111-1111-4111-8111-111111111111';
const ID_OTRA_SOLICITUD = 'b2222222-2222-4222-8222-222222222222';

const RUTA_PROGRESO_ENTRENADOR = `GET /api/mis-alumnos/${ID_LUCIA}/evaluaciones`;
const RUTA_EVALUACION = `PUT /api/mis-alumnos/${ID_LUCIA}/evaluacion`;
const RUTA_RECOMENDAR = `POST /api/mis-alumnos/${ID_LUCIA}/recomendacion-nivel`;
const RUTA_MI_PROGRESO = 'GET /api/mi-panel/progreso';
const RUTA_PROGRESO_PERSONAL = `GET /api/alumnos/${ID_LUCIA}/progreso`;
const RUTA_BANDEJA = 'GET /api/aprobaciones';
const RUTA_APROBAR = `POST /api/cambios-de-nivel/${ID_SOLICITUD}/aprobacion`;
const RUTA_RECHAZAR = `POST /api/cambios-de-nivel/${ID_SOLICITUD}/rechazo`;

const ERNESTO = { nombres: 'Ernesto', apellidos: 'Valdivia Soto' };
const BEATRIZ = { nombres: 'Beatriz', apellidos: 'Montoya Ríos' };
const ROSA = { nombres: 'Rosa', apellidos: 'Quispe Mamani' };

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

const DE_NOVIEMBRE = {
  mes: '2026-11',
  ...SIN_NIVELES,
  crol: 'INTERMEDIO',
  resistencia: 'AVANZADO',
  tiempo25m: 1845,
  observaciones: 'Mejoró la patada.',
  actualizadaEn: '2026-11-20T15:00:00.000Z',
};

const DE_OCTUBRE = {
  mes: '2026-10',
  ...SIN_NIVELES,
  mariposa: 'BASICO',
  tiempo50m: 6530,
  actualizadaEn: '2026-10-28T15:00:00.000Z',
};

const ALUMNO = { id: ID_LUCIA, nombres: 'Lucía Fernanda', apellidos: 'Prado Quispe', nivel: 'BASICO' };
const ESTILOS = { crol: 'INTERMEDIO', espalda: null, pecho: null, mariposa: 'BASICO' };

function progresoDelEntrenador(extra: Record<string, unknown> = {}) {
  return {
    mesEnCurso: '2026-11',
    alumno: ALUMNO,
    estilos: ESTILOS,
    miEvaluacionDelMes: null,
    evaluaciones: [
      { ...DE_NOVIEMBRE, entrenador: BEATRIZ, esMia: false },
      { ...DE_OCTUBRE, entrenador: ERNESTO, esMia: true },
    ],
    recomendacion: null,
    pendienteDeOtro: null,
    ...extra,
  };
}

/** `miEvaluacionDelMes` lleva su estado y, si se rechazó, el motivo (041a, criterio 27). */
const MIA_CONFIRMADA = { estado: 'CONFIRMADA', motivoRechazo: null };

function recomendacion(extra: Record<string, unknown> = {}) {
  return {
    estado: 'PENDIENTE',
    nivelActual: 'BASICO',
    nivelPropuesto: 'INTERMEDIO',
    motivo: 'Domina el crol y la respiración.',
    motivoRechazo: null,
    creadaEn: '2026-11-25T15:00:00.000Z',
    resueltaEn: null,
    esMia: true,
    ...extra,
  };
}

function servidor(rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO', rutas: Parameters<typeof simularApi>[0] = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol, { id: 'a0000000-0000-4000-8000-0000000000a1' }) }),
    // Spec 014a: las secciones de fotos de la ficha y del panel (su contenido lo prueba `multimedia/Multimedia.test.tsx`); aquí solo hace falta que la API responda.
    [RUTA_FOTOS_DEL_ALUMNO]: () => ({ estado: 200, cuerpo: fotosDelAlumno({ multimedia: [] }) }),
    [RUTA_MIS_FOTOS]: () => ({ estado: 200, cuerpo: misFotos({ multimedia: [] }) }),
    // Spec 041a: los comentarios de cada pantalla (su contenido lo prueba `comentarios/Comentarios.test.tsx`); aquí no hay ninguno.
    [`GET /api/mis-alumnos/${ID_LUCIA}/comentarios`]: () => ({
      estado: 200,
      cuerpo: { comentarios: [], hayMas: false },
    }),
    [`GET /api/alumnos/${ID_LUCIA}/comentarios`]: () => ({ estado: 200, cuerpo: { comentarios: [], hayMas: false } }),
    'GET /api/mi-panel/comentarios': () => ({ estado: 200, cuerpo: { comentarios: [], hayMas: false } }),
    ...rutas,
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  // El reloj del navegador marca otro mes que la API (marzo de 2027): la web debe usar el `mesEnCurso` de la API. Solo se finge la fecha.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-15T15:00:00.000Z') });
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * La sección ya cargada: mientras carga y cuando falla es otro elemento que cuando muestra el progreso, así que se vuelve a buscar hasta que trae
 * el texto esperado.
 */
async function seccionCargada(nombre: string, texto: string) {
  await waitFor(() =>
    expect(within(screen.getByRole('region', { name: nombre })).getByText(texto)).toBeInTheDocument(),
  );
  return screen.getByRole('region', { name: nombre });
}

/** El nivel de un estilo en la lista «Nivel por estilo» de una sección (el mismo texto puede aparecer también en una evaluación). */
function estiloDe(seccion: HTMLElement, texto: string) {
  return within(within(seccion).getByRole('list', { name: 'Nivel por estilo' })).getByText(texto);
}

// Los componentes con formularios de React Hook Form y la espera de TanStack Query no avanzan con temporizadores falsos; solo se finge la fecha.
const usuario = () => userEvent.setup();

describe('ficha del entrenador: sección «Progreso» (criterio 27)', () => {
  const ficha = {
    hoy: '2026-11-30',
    mesesDeAsistencia: ['2026-11', '2026-10'],
    alumno: { ...ALUMNO, edad: 11, foto: null, nivel: 'BASICO' },
    fichaMedica: null,
    apoderado: null,
    // Es de sus clases: con `clases: []` la ficha no muestra la asistencia (041a, criterio 32).
    clases: [
      {
        id: 'c1111111-1111-4111-8111-111111111111',
        nivel: 'BASICO',
        diaSemana: 1,
        horaInicio: '18:00',
        horaFin: '19:00',
      },
    ],
  };
  const RUTA_FICHA = `GET /api/mis-alumnos/${ID_LUCIA}`;
  const RUTA_ASISTENCIA = `GET /api/mis-alumnos/${ID_LUCIA}/asistencias?mes=2026-11`;
  const asistencia = { mes: '2026-11', matricula: null, registros: [] };

  function conFicha(progreso: unknown = progresoDelEntrenador(), extra: Parameters<typeof simularApi>[0] = {}) {
    return servidor('ENTRENADOR', {
      [RUTA_FICHA]: () => ({ estado: 200, cuerpo: ficha }),
      [RUTA_ASISTENCIA]: () => ({ estado: 200, cuerpo: asistencia }),
      [RUTA_PROGRESO_ENTRENADOR]: () => ({ estado: 200, cuerpo: progreso }),
      ...extra,
    });
  }

  it('muestra el nivel general, los cuatro estilos con «Sin evaluar» y las evaluaciones por mes con sus tiempos y observaciones', async () => {
    conFicha();
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    const seccion = await seccionCargada('Progreso', 'Nivel: Básico');

    const estilos = within(seccion).getByRole('list', { name: 'Nivel por estilo' });
    expect(
      within(estilos)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Crol: Intermedio', 'Espalda: Sin evaluar', 'Pecho: Sin evaluar', 'Mariposa: Básico']);

    const evaluaciones = within(seccion).getByRole('list', { name: 'Evaluaciones por mes' });
    const [noviembre, octubre] = Array.from(evaluaciones.children);
    expect(noviembre).toHaveTextContent('Noviembre de 2026');
    expect(noviembre).toHaveTextContent('Entrenador: Beatriz Montoya Ríos');
    expect(noviembre).toHaveTextContent('Crol: Intermedio');
    expect(noviembre).toHaveTextContent('Resistencia: Avanzado');
    expect(noviembre).toHaveTextContent('Tiempo en 25 m: 18,45 s');
    expect(noviembre).toHaveTextContent('Observaciones: Mejoró la patada.');
    expect(noviembre).not.toHaveTextContent('Tuya');
    // Lo que quedó «Sin evaluar» en esa evaluación no se repite.
    expect(noviembre).not.toHaveTextContent('Espalda');
    expect(octubre).toHaveTextContent('Octubre de 2026');
    expect(octubre).toHaveTextContent('Entrenador: Ernesto Valdivia Soto');
    expect(octubre).toHaveTextContent('Tuya');
    expect(octubre).toHaveTextContent('Tiempo en 50 m: 1:05,30');
  });

  it('sin evaluaciones lo dice, y con ninguna recomendación no muestra la parte del cambio de nivel', async () => {
    conFicha(
      progresoDelEntrenador({ evaluaciones: [], estilos: { crol: null, espalda: null, pecho: null, mariposa: null } }),
    );
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    const seccion = await seccionCargada('Progreso', 'Todavía no hay evaluaciones de este alumno.');
    expect(within(seccion).queryByRole('list', { name: 'Recomendaciones de cambio de nivel' })).not.toBeInTheDocument();
  });

  it('«Evaluar {mes}» usa el mes de la API, no el del reloj del navegador, y lleva a la página de la evaluación', async () => {
    conFicha();
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    const enlace = await screen.findByRole('link', { name: 'Evaluar noviembre de 2026' });
    expect(enlace).toHaveAttribute('href', `/panel/mis-alumnos/${ID_LUCIA}/evaluacion`);
    expect(screen.queryByRole('link', { name: /marzo de 2027/ })).not.toBeInTheDocument();
  });

  it('con la evaluación del mes ya registrada dice «Corregir la evaluación de {mes}»', async () => {
    conFicha(progresoDelEntrenador({ miEvaluacionDelMes: { ...DE_NOVIEMBRE, ...MIA_CONFIRMADA } }));
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    expect(
      await screen.findByRole('link', { name: 'Corregir la evaluación de noviembre de 2026' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Evaluar noviembre de 2026' })).not.toBeInTheDocument();
  });

  it('muestra la recomendación más reciente con su estado y, si está rechazada, el motivo; sigue ofreciendo recomendar', async () => {
    conFicha(
      progresoDelEntrenador({
        recomendacion: recomendacion({
          estado: 'RECHAZADA',
          motivoRechazo: 'Mejor esperar a la próxima evaluación.',
          resueltaEn: '2026-11-26T15:00:00.000Z',
        }),
      }),
    );
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    const lista = await screen.findByRole('list', { name: 'Recomendaciones de cambio de nivel' });
    expect(lista).toHaveTextContent('Básico → Intermedio');
    expect(lista).toHaveTextContent('Rechazada');
    expect(lista).toHaveTextContent('Motivo: Domina el crol y la respiración.');
    // Spec 041a, criterio 32: lo suyo rechazado dice «Rechazada: {motivo}».
    expect(lista).toHaveTextContent('Rechazada: Mejor esperar a la próxima evaluación.');
    expect(screen.getByRole('button', { name: 'Recomendar cambio de nivel' })).toBeInTheDocument();
  });

  it('con una recomendación pendiente la muestra «Pendiente» y no ofrece recomendar otra', async () => {
    conFicha(progresoDelEntrenador({ recomendacion: recomendacion() }));
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    const lista = await screen.findByRole('list', { name: 'Recomendaciones de cambio de nivel' });
    expect(lista).toHaveTextContent('Pendiente');
    expect(lista).toHaveTextContent('Tuya');
    expect(screen.queryByRole('button', { name: 'Recomendar cambio de nivel' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Evaluar noviembre de 2026' })).toBeInTheDocument();
  });

  it('«Recomendar cambio de nivel» pide el nivel (menos el actual) y el motivo, y lo envía con el esquema compartido', async () => {
    let enviada = false;
    const api = conFicha(undefined, {
      [RUTA_PROGRESO_ENTRENADOR]: () => ({
        estado: 200,
        cuerpo: progresoDelEntrenador({ recomendacion: enviada ? recomendacion() : null }),
      }),
      [RUTA_RECOMENDAR]: () => {
        enviada = true;
        return { estado: 201, cuerpo: { recomendacion: { id: ID_SOLICITUD, ...recomendacion({ esMia: undefined }) } } };
      },
    });
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    const u = usuario();
    await u.click(await screen.findByRole('button', { name: 'Recomendar cambio de nivel' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Recomendar cambio de nivel' });
    expect(dialogo).toHaveTextContent('Lucía Fernanda Prado Quispe');
    expect(dialogo).toHaveTextContent('Nivel actual: Básico');
    expect(
      within(within(dialogo).getByLabelText('Nivel propuesto'))
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Elige un nivel', 'Intermedio', 'Avanzado']);

    // Sin elegir nada, no se envía y se dice qué falta.
    await u.click(within(dialogo).getByRole('button', { name: 'Enviar recomendación' }));
    expect(await within(dialogo).findByText('Elige el nivel que propones.')).toBeInTheDocument();
    expect(within(dialogo).getByText(/El motivo debe tener al menos 3 caracteres/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_RECOMENDAR)).toHaveLength(0);

    await u.selectOptions(within(dialogo).getByLabelText('Nivel propuesto'), 'INTERMEDIO');
    await u.type(within(dialogo).getByLabelText('Motivo'), '  Domina el crol y la respiración.  ');
    await u.click(within(dialogo).getByRole('button', { name: 'Enviar recomendación' }));

    expect(await screen.findByText(/Enviamos tu recomendación a recepción/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_RECOMENDAR)).toEqual([
      { nivelPropuesto: 'INTERMEDIO', motivo: 'Domina el crol y la respiración.' },
    ]);
    // La ficha vuelve a pedir el progreso: ahora hay una pendiente y ya no ofrece recomendar otra.
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Recomendar cambio de nivel' })).not.toBeInTheDocument(),
    );
  });

  it('si ya hay una recomendación pendiente (409), lo dice y deja cerrar', async () => {
    conFicha(undefined, {
      [RUTA_RECOMENDAR]: () => error('RECOMENDACION_PENDIENTE', 409, { nivelPropuesto: 'AVANZADO' }),
    });
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    const u = usuario();
    await u.click(await screen.findByRole('button', { name: 'Recomendar cambio de nivel' }));
    const dialogo = await screen.findByRole('dialog');
    await u.selectOptions(within(dialogo).getByLabelText('Nivel propuesto'), 'AVANZADO');
    await u.type(within(dialogo).getByLabelText('Motivo'), 'Quiero que suba');
    await u.click(within(dialogo).getByRole('button', { name: 'Enviar recomendación' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('ya tiene una recomendación pendiente');
    expect(within(dialogo).getByRole('button', { name: 'Enviar recomendación' })).toBeDisabled();
    await u.click(within(dialogo).getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('un motivo con Enter (salto de línea) se envía en una sola línea, sin error técnico', async () => {
    const api = conFicha(undefined, {
      [RUTA_RECOMENDAR]: () => ({
        estado: 201,
        cuerpo: { recomendacion: { id: ID_SOLICITUD, ...recomendacion({ esMia: undefined }) } },
      }),
    });
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    const u = usuario();
    await u.click(await screen.findByRole('button', { name: 'Recomendar cambio de nivel' }));
    const dialogo = await screen.findByRole('dialog');
    await u.selectOptions(within(dialogo).getByLabelText('Nivel propuesto'), 'INTERMEDIO');
    await u.type(within(dialogo).getByLabelText('Motivo'), 'Domina el crol{Enter}y la respiración.');
    await u.click(within(dialogo).getByRole('button', { name: 'Enviar recomendación' }));
    await waitFor(() => expect(llamadas(api, RUTA_RECOMENDAR)).toHaveLength(1));
    expect(llamadas(api, RUTA_RECOMENDAR)).toEqual([
      { nivelPropuesto: 'INTERMEDIO', motivo: 'Domina el crol y la respiración.' },
    ]);
    expect(screen.queryByText(/caracteres de control/)).not.toBeInTheDocument();
  });

  it('si el progreso falla, la ficha sigue y se puede volver a intentar', async () => {
    let intentos = 0;
    conFicha(undefined, {
      [RUTA_PROGRESO_ENTRENADOR]: () => {
        intentos += 1;
        return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: progresoDelEntrenador() };
      },
    });
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    const seccion = await screen.findByRole('region', { name: 'Progreso' });
    expect(await within(seccion).findByRole('alert')).toHaveTextContent('No se pudo contactar al servidor');
    expect(await screen.findByRole('region', { name: 'Asistencia en tus clases' })).toBeInTheDocument();
    await usuario().click(within(seccion).getByRole('button', { name: 'Volver a intentar' }));
    expect(await screen.findByRole('list', { name: 'Nivel por estilo' })).toBeInTheDocument();
  });
});

describe('/panel/mis-alumnos/{id}/evaluacion: la evaluación del mes (criterio 27)', () => {
  const RUTA = `/panel/mis-alumnos/${ID_LUCIA}/evaluacion`;
  const SELECTORES = ['Crol', 'Espalda', 'Pecho', 'Mariposa', 'Resistencia', 'Respiración'];

  function conProgreso(progreso: unknown = progresoDelEntrenador(), extra: Parameters<typeof simularApi>[0] = {}) {
    return servidor('ENTRENADOR', { [RUTA_PROGRESO_ENTRENADOR]: () => ({ estado: 200, cuerpo: progreso }), ...extra });
  }

  it('muestra un selector por estilo, resistencia y respiración con «Sin evaluar», los dos tiempos, las observaciones y «Guardar»', async () => {
    conProgreso();
    mostrar(RUTA);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Evaluación de noviembre de 2026' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Lucía Fernanda Prado Quispe')).toBeInTheDocument();
    for (const nombre of SELECTORES) {
      const selector = screen.getByLabelText(nombre);
      expect(selector).toHaveValue('');
      expect(
        within(selector)
          .getAllByRole('option')
          .map((o) => o.textContent),
      ).toEqual(['Sin evaluar', 'Básico', 'Intermedio', 'Avanzado']);
    }
    expect(screen.getByLabelText('Tiempo en 25 m')).toHaveValue('');
    expect(screen.getByLabelText('Tiempo en 50 m')).toHaveValue('');
    expect(screen.getByLabelText('Observaciones')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled();
  });

  it('dice hasta cuándo se puede corregir con el último día del mes de la API (30/11/2026), no del reloj del navegador', async () => {
    conProgreso();
    mostrar(RUTA);
    expect(await screen.findByText(/Puedes corregirla hasta el 30\/11\/2026\./)).toBeInTheDocument();
  });

  it('con la evaluación del mes ya registrada la muestra en el formulario', async () => {
    conProgreso(progresoDelEntrenador({ miEvaluacionDelMes: { ...DE_NOVIEMBRE, tiempo50m: 6530, ...MIA_CONFIRMADA } }));
    mostrar(RUTA);
    await screen.findByRole('heading', { level: 1, name: 'Evaluación de noviembre de 2026' });
    expect(screen.getByLabelText('Crol')).toHaveValue('INTERMEDIO');
    expect(screen.getByLabelText('Resistencia')).toHaveValue('AVANZADO');
    expect(screen.getByLabelText('Espalda')).toHaveValue('');
    expect(screen.getByLabelText('Tiempo en 25 m')).toHaveValue('18,45');
    expect(screen.getByLabelText('Tiempo en 50 m')).toHaveValue('1:05,30');
    expect(screen.getByLabelText('Observaciones')).toHaveValue('Mejoró la patada.');
    expect(screen.getByText(/Ya registraste esta evaluación/)).toBeInTheDocument();
  });

  it('guarda con el mes de la API y los tiempos en centésimas, y confirma', async () => {
    const guardada = {
      ...DE_NOVIEMBRE,
      crol: 'INTERMEDIO',
      tiempo25m: 1845,
      tiempo50m: 6530,
      observaciones: 'Muy bien.',
      estado: 'PENDIENTE',
    };
    const api = conProgreso(undefined, {
      [RUTA_EVALUACION]: () => ({ estado: 200, cuerpo: { evaluacion: guardada } }),
    });
    mostrar(RUTA);
    const u = usuario();
    await screen.findByRole('heading', { level: 1, name: 'Evaluación de noviembre de 2026' });
    await u.selectOptions(screen.getByLabelText('Crol'), 'INTERMEDIO');
    await u.type(screen.getByLabelText('Tiempo en 25 m'), '18,45');
    await u.type(screen.getByLabelText('Tiempo en 50 m'), '1:05,30');
    await u.type(screen.getByLabelText('Observaciones'), 'Muy bien.');
    await u.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se guardó la evaluación de noviembre de 2026.')).toBeInTheDocument();
    expect(llamadas(api, RUTA_EVALUACION)).toEqual([
      {
        mes: '2026-11',
        crol: 'INTERMEDIO',
        espalda: null,
        pecho: null,
        mariposa: null,
        resistencia: null,
        respiracion: null,
        tiempo25m: 1845,
        tiempo50m: 6530,
        observaciones: 'Muy bien.',
      },
    ]);
    // Guardar vuelve a pedir el progreso para que la ficha lo muestre.
    await waitFor(() => expect(llamadas(api, RUTA_PROGRESO_ENTRENADOR).length).toBeGreaterThan(1));
  });

  it('unas observaciones con Enter se envían en una sola línea y la ayuda lo dice', async () => {
    const api = conProgreso(undefined, {
      [RUTA_EVALUACION]: () => ({
        estado: 200,
        cuerpo: { evaluacion: { ...DE_NOVIEMBRE, observaciones: 'Muy bien. Sigue así.', estado: 'PENDIENTE' } },
      }),
    });
    mostrar(RUTA);
    const u = usuario();
    await screen.findByRole('heading', { level: 1, name: 'Evaluación de noviembre de 2026' });
    expect(screen.getByText(/Los saltos de línea se guardan como espacios/)).toBeInTheDocument();
    await u.selectOptions(screen.getByLabelText('Crol'), 'BASICO');
    await u.type(screen.getByLabelText('Observaciones'), 'Muy bien.{Enter}Sigue así.');
    await u.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(llamadas(api, RUTA_EVALUACION)).toHaveLength(1));
    expect(llamadas(api, RUTA_EVALUACION)).toMatchObject([{ observaciones: 'Muy bien. Sigue así.' }]);
  });

  it('un tiempo que no se entiende da su error en el campo y no se envía nada', async () => {
    const api = conProgreso();
    mostrar(RUTA);
    const u = usuario();
    await screen.findByRole('heading', { level: 1, name: 'Evaluación de noviembre de 2026' });
    await u.selectOptions(screen.getByLabelText('Crol'), 'BASICO');
    await u.type(screen.getByLabelText('Tiempo en 25 m'), 'rápido');
    await u.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText(/Escribe el tiempo como segundos y centésimas/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_EVALUACION)).toHaveLength(0);
  });

  it('una evaluación sin ningún dato no se envía: «La evaluación necesita al menos un dato.»', async () => {
    const api = conProgreso();
    mostrar(RUTA);
    await screen.findByRole('heading', { level: 1, name: 'Evaluación de noviembre de 2026' });
    await usuario().click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('La evaluación necesita al menos un dato.');
    expect(llamadas(api, RUTA_EVALUACION)).toHaveLength(0);
  });

  it('un error de campo de la API se muestra en el campo', async () => {
    conProgreso(undefined, {
      [RUTA_EVALUACION]: () =>
        error('SOLICITUD_INVALIDA', 400, {
          errores: [{ campo: 'observaciones', mensaje: 'Las observaciones no son válidas.' }],
        }),
    });
    mostrar(RUTA);
    const u = usuario();
    await screen.findByRole('heading', { level: 1, name: 'Evaluación de noviembre de 2026' });
    await u.selectOptions(screen.getByLabelText('Crol'), 'BASICO');
    await u.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Las observaciones no son válidas.')).toBeInTheDocument();
    expect(screen.getByLabelText('Observaciones')).toHaveAttribute('aria-invalid', 'true');
  });

  it('si el mes terminó con el formulario abierto (409 MES_CAMBIO) lo dice, no deja guardar y vuelve a pedir la lectura', async () => {
    let meses = 0;
    const api = conProgreso(undefined, {
      [RUTA_PROGRESO_ENTRENADOR]: () => {
        meses += 1;
        return { estado: 200, cuerpo: progresoDelEntrenador({ mesEnCurso: meses === 1 ? '2026-11' : '2026-12' }) };
      },
      [RUTA_EVALUACION]: () => error('MES_CAMBIO', 409, { mes: '2026-12' }),
    });
    mostrar(RUTA);
    const u = usuario();
    await screen.findByRole('heading', { level: 1, name: 'Evaluación de noviembre de 2026' });
    await u.selectOptions(screen.getByLabelText('Crol'), 'BASICO');
    await u.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('El mes terminó: esta evaluación ya no se puede guardar.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    await waitFor(() => expect(llamadas(api, RUTA_PROGRESO_ENTRENADOR).length).toBeGreaterThan(1));
    // El formulario sigue siendo el de noviembre: no pasa a diciembre sin que la persona lo pida.
    expect(screen.getByRole('heading', { level: 1, name: 'Evaluación de noviembre de 2026' })).toBeInTheDocument();
    expect(llamadas(api, RUTA_EVALUACION)).toHaveLength(1);
  });

  it('si el mes cambia mientras el formulario está abierto, avisa al volver a la ventana y no guarda en el mes nuevo', async () => {
    let meses = 0;
    const api = conProgreso(undefined, {
      [RUTA_PROGRESO_ENTRENADOR]: () => {
        meses += 1;
        return { estado: 200, cuerpo: progresoDelEntrenador({ mesEnCurso: meses === 1 ? '2026-11' : '2026-12' }) };
      },
    });
    mostrar(RUTA);
    const u = usuario();
    await screen.findByRole('heading', { level: 1, name: 'Evaluación de noviembre de 2026' });
    await u.selectOptions(screen.getByLabelText('Crol'), 'BASICO');
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    expect(await screen.findByText('El mes terminó: esta evaluación ya no se puede guardar.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    expect(screen.getByRole('heading', { level: 1, name: 'Evaluación de noviembre de 2026' })).toBeInTheDocument();
    expect(llamadas(api, RUTA_EVALUACION)).toHaveLength(0);
  });

  it('con un 404 dice «No encontramos a este alumno.» y no muestra el formulario', async () => {
    servidor('ENTRENADOR', { [RUTA_PROGRESO_ENTRENADOR]: () => error('NO_ENCONTRADO', 404) });
    mostrar(RUTA);
    expect(await screen.findByRole('alert')).toHaveTextContent('No encontramos a este alumno.');
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Volver a intentar' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '← Volver a la ficha' })).toHaveAttribute(
      'href',
      `/panel/mis-alumnos/${ID_LUCIA}`,
    );
  });

  it('con otro error ofrece «Volver a intentar»', async () => {
    let intentos = 0;
    servidor('ENTRENADOR', {
      [RUTA_PROGRESO_ENTRENADOR]: () => {
        intentos += 1;
        return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: progresoDelEntrenador() };
      },
    });
    mostrar(RUTA);
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo contactar al servidor');
    await usuario().click(screen.getByRole('button', { name: 'Volver a intentar' }));
    expect(await screen.findByRole('button', { name: 'Guardar' })).toBeInTheDocument();
  });

  it('«← Volver a la ficha» lleva a la ficha del alumno', async () => {
    conProgreso(undefined, { [`GET /api/mis-alumnos/${ID_LUCIA}`]: () => error('ERROR_INTERNO', 500) });
    mostrar(RUTA);
    await usuario().click(await screen.findByRole('link', { name: '← Volver a la ficha' }));
    expect(rutaActual()).toBe(`/panel/mis-alumnos/${ID_LUCIA}`);
  });

  it.each(['ADMIN', 'SECRETARIA', 'ALUMNO'] as const)(
    'el rol %s no tiene la página y no consulta nada',
    async (rol) => {
      const api = servidor(rol, {
        [RUTA_PROGRESO_ENTRENADOR]: () => ({ estado: 200, cuerpo: progresoDelEntrenador() }),
      });
      mostrar(RUTA);
      expect(
        await screen.findByRole('heading', { name: 'No tienes permiso para ver esta página' }),
      ).toBeInTheDocument();
      expect(llamadas(api, RUTA_PROGRESO_ENTRENADOR)).toHaveLength(0);
    },
  );
});

describe('/panel del alumno: «Mi progreso» (criterio 28)', () => {
  const panel = {
    hoy: '2026-11-30',
    mesEnCurso: '2026-11',
    alumno: {
      nombres: 'Lucía Fernanda',
      apellidos: 'Prado Quispe',
      dni: '45678912',
      nivel: 'INTERMEDIO',
      edad: 11,
      estado: 'ALUMNO_ACTIVO',
    },
    mensualidad: { estado: null, actual: null, siguiente: null, pagadoHasta: null, proximoInicio: null },
    mesesDeAsistencia: ['2026-11'],
  };
  const sinIds = (evaluacion: Record<string, unknown>, entrenador: Record<string, string>) => ({
    ...Object.fromEntries(Object.entries(evaluacion).filter(([campo]) => campo !== 'actualizadaEn')),
    entrenador,
  });
  const miProgreso = {
    mesEnCurso: '2026-11',
    nivel: 'INTERMEDIO',
    estilos: { crol: 'INTERMEDIO', espalda: null, pecho: null, mariposa: 'BASICO' },
    evaluaciones: [sinIds(DE_NOVIEMBRE, ERNESTO), sinIds(DE_OCTUBRE, BEATRIZ)],
  };

  function comoAlumno(progreso: unknown = miProgreso, extra: Parameters<typeof simularApi>[0] = {}) {
    return servidor('ALUMNO', {
      'GET /api/mi-panel': () => ({ estado: 200, cuerpo: panel }),
      'GET /api/mi-panel/asistencias?mes=2026-11': () => ({
        estado: 200,
        cuerpo: { mes: '2026-11', matricula: null, registros: [] },
      }),
      [RUTA_MI_PROGRESO]: () => ({ estado: 200, cuerpo: progreso }),
      ...extra,
    });
  }

  it('muestra el nivel general, los estilos y la evolución mes a mes con el entrenador, los niveles, los tiempos y las observaciones', async () => {
    comoAlumno();
    mostrar('/panel');
    const seccion = await seccionCargada('Mi progreso', 'Nivel: Intermedio');
    expect(estiloDe(seccion, 'Mariposa: Básico')).toBeInTheDocument();
    expect(estiloDe(seccion, 'Espalda: Sin evaluar')).toBeInTheDocument();
    expect(estiloDe(seccion, 'Crol: Intermedio')).toBeInTheDocument();

    const evaluaciones = within(seccion).getByRole('list', { name: 'Evaluaciones por mes' });
    const [noviembre, octubre] = Array.from(evaluaciones.children);
    expect(noviembre).toHaveTextContent('Noviembre de 2026');
    expect(noviembre).toHaveTextContent('Entrenador: Ernesto Valdivia Soto');
    expect(noviembre).toHaveTextContent('Resistencia: Avanzado');
    expect(noviembre).toHaveTextContent('Tiempo en 25 m: 18,45 s');
    expect(noviembre).toHaveTextContent('Observaciones: Mejoró la patada.');
    expect(octubre).toHaveTextContent('Octubre de 2026');
    expect(octubre).toHaveTextContent('Entrenador: Beatriz Montoya Ríos');
    expect(octubre).toHaveTextContent('Tiempo en 50 m: 1:05,30');
  });

  it('sin evaluaciones dice «Tu entrenador todavía no registró evaluaciones.»', async () => {
    comoAlumno({
      ...miProgreso,
      evaluaciones: [],
      estilos: { crol: null, espalda: null, pecho: null, mariposa: null },
    });
    mostrar('/panel');
    const seccion = await seccionCargada('Mi progreso', 'Tu entrenador todavía no registró evaluaciones.');
    expect(estiloDe(seccion, 'Crol: Sin evaluar')).toBeInTheDocument();
  });

  it('es de solo lectura y no muestra recomendaciones en trámite: ni campos, ni botones, ni enlaces, ni «Tuya»', async () => {
    comoAlumno();
    mostrar('/panel');
    const seccion = await seccionCargada('Mi progreso', 'Nivel: Intermedio');
    expect(seccion.querySelector('input, textarea, select, form, button, a')).toBeNull();
    expect(seccion).not.toHaveTextContent('Tuya');
    expect(within(seccion).queryByText('Cambio de nivel')).not.toBeInTheDocument();
    expect(screen.getByText('Para corregir tus datos o cambiar tu horario, acércate a recepción.')).toBeInTheDocument();
  });

  it('si el progreso falla, el resto del panel sigue y se puede volver a intentar', async () => {
    let intentos = 0;
    comoAlumno(undefined, {
      [RUTA_MI_PROGRESO]: () => {
        intentos += 1;
        return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: miProgreso };
      },
    });
    mostrar('/panel');
    const seccion = await screen.findByRole('region', { name: 'Mi progreso' });
    expect(await within(seccion).findByRole('alert')).toHaveTextContent('No se pudo contactar al servidor');
    expect(screen.getByRole('region', { name: 'Mis datos' })).toHaveTextContent('Lucía Fernanda');
    await usuario().click(within(seccion).getByRole('button', { name: 'Volver a intentar' }));
    await seccionCargada('Mi progreso', 'Nivel: Intermedio');
  });

  it('el apoderado (la misma cuenta del alumno) ve lo mismo; los demás roles no consultan el progreso', async () => {
    for (const rol of ['ADMIN', 'SECRETARIA', 'ENTRENADOR'] as const) {
      const api = servidor(rol, { [RUTA_MI_PROGRESO]: () => ({ estado: 200, cuerpo: miProgreso }) });
      const { unmount } = mostrar('/panel');
      await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' });
      expect(screen.queryByRole('region', { name: 'Mi progreso' })).not.toBeInTheDocument();
      expect(llamadas(api, RUTA_MI_PROGRESO)).toHaveLength(0);
      unmount();
    }
  });
});

describe('recepción: los cambios de nivel en «Aprobaciones» (criterio 29; 041a, criterio 33)', () => {
  const pendiente = (extra: Record<string, unknown> = {}) => ({
    id: ID_SOLICITUD,
    tipo: 'NIVEL',
    alumno: { ...ALUMNO },
    nivelActual: 'BASICO',
    nivelPropuesto: 'INTERMEDIO',
    motivo: 'Domina el crol y la respiración.',
    entrenador: ERNESTO,
    creadaEn: '2026-11-25T15:00:00.000Z',
    ...extra,
  });
  const bandeja = (pendientes: unknown[] = [pendiente()], hayMas = false) => ({
    pendientes,
    hayMas,
    totales: { NIVEL: pendientes.length, EVALUACION: 0, COMENTARIO: 0, FOTO: 0 },
  });

  describe('el inicio', () => {
    it.each(['ADMIN', 'SECRETARIA'] as const)(
      'el rol %s ve «Aprobaciones» y lleva a /panel/aprobaciones',
      async (rol) => {
        servidor(rol, { [RUTA_BANDEJA]: () => ({ estado: 200, cuerpo: bandeja() }) });
        mostrar('/panel');
        const enlace = await screen.findByRole('link', { name: /Aprobaciones/ });
        expect(enlace).toHaveAttribute('href', '/panel/aprobaciones');
        await usuario().click(enlace);
        expect(await screen.findByRole('heading', { level: 1, name: 'Aprobaciones' })).toBeInTheDocument();
        expect(rutaActual()).toBe('/panel/aprobaciones');
      },
    );

    it.each(['ENTRENADOR', 'ALUMNO'] as const)('el rol %s no la ve', async (rol) => {
      servidor(rol);
      mostrar('/panel');
      await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' });
      expect(screen.queryByRole('link', { name: /Aprobaciones/ })).not.toBeInTheDocument();
    });
  });

  describe('la bandeja', () => {
    it('lista cada recomendación con el alumno, el cambio de nivel, quién la hizo, la fecha y el motivo', async () => {
      servidor('SECRETARIA', {
        [RUTA_BANDEJA]: () => ({
          estado: 200,
          cuerpo: bandeja([
            pendiente(),
            pendiente({
              id: ID_OTRA_SOLICITUD,
              alumno: {
                id: 'c1111111-1111-4111-8111-111111111111',
                nombres: 'Mario',
                apellidos: 'Rojas Díaz',
                nivel: 'AVANZADO',
              },
              nivelActual: 'AVANZADO',
              nivelPropuesto: 'INTERMEDIO',
              entrenador: BEATRIZ,
              motivo: 'Le cuesta la clase.',
            }),
          ]),
        }),
      });
      mostrar('/panel/aprobaciones');
      const primera = await screen.findByRole('article', { name: 'Cambio de nivel de Lucía Fernanda Prado Quispe' });
      expect(primera).toHaveTextContent('Básico → Intermedio');
      expect(primera).toHaveTextContent('Ernesto Valdivia Soto');
      expect(primera).toHaveTextContent('25/11/2026 10:00');
      expect(primera).toHaveTextContent('Domina el crol y la respiración.');
      expect(
        within(primera).getByRole('link', { name: 'Ver la ficha de Lucía Fernanda Prado Quispe' }),
      ).toHaveAttribute('href', `/panel/alumnos/${ID_LUCIA}`);
      const segunda = screen.getByRole('article', { name: 'Cambio de nivel de Mario Rojas Díaz' });
      expect(segunda).toHaveTextContent('Avanzado → Intermedio');
      expect(segunda).toHaveTextContent('Beatriz Montoya Ríos');
    });

    it('sin pendientes lo dice; con más de las que caben avisa que son las más antiguas', async () => {
      servidor('ADMIN', { [RUTA_BANDEJA]: () => ({ estado: 200, cuerpo: bandeja([]) }) });
      mostrar('/panel/aprobaciones');
      expect(await screen.findByText('No hay nada por aprobar.')).toBeInTheDocument();
    });

    it('con «hayMas» dice que se muestran las 200 más antiguas', async () => {
      servidor('ADMIN', { [RUTA_BANDEJA]: () => ({ estado: 200, cuerpo: bandeja([pendiente()], true) }) });
      mostrar('/panel/aprobaciones');
      expect(await screen.findByText('Se muestran las 200 más antiguas.')).toBeInTheDocument();
    });

    it('con un error ofrece «Reintentar»', async () => {
      let intentos = 0;
      servidor('ADMIN', {
        [RUTA_BANDEJA]: () => {
          intentos += 1;
          return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: bandeja() };
        },
      });
      mostrar('/panel/aprobaciones');
      expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron cargar las aprobaciones');
      await usuario().click(screen.getByRole('button', { name: 'Reintentar' }));
      expect(await screen.findByRole('article', { name: /Cambio de nivel de Lucía/ })).toBeInTheDocument();
    });

    it.each(['ENTRENADOR', 'ALUMNO'] as const)('el rol %s no tiene la página y no consulta la bandeja', async (rol) => {
      const api = servidor(rol, { [RUTA_BANDEJA]: () => ({ estado: 200, cuerpo: bandeja() }) });
      mostrar('/panel/aprobaciones');
      expect(
        await screen.findByRole('heading', { name: 'No tienes permiso para ver esta página' }),
      ).toBeInTheDocument();
      expect(llamadas(api, RUTA_BANDEJA)).toHaveLength(0);
    });
  });

  describe('aprobar', () => {
    it('envía la aprobación sin cuerpo, avisa que las clases no cambian, enlaza a la ficha y vuelve a pedir la bandeja', async () => {
      let resuelta = false;
      const api = servidor('SECRETARIA', {
        [RUTA_BANDEJA]: () => ({ estado: 200, cuerpo: bandeja(resuelta ? [] : [pendiente()]) }),
        [RUTA_APROBAR]: () => {
          resuelta = true;
          return {
            estado: 200,
            cuerpo: {
              recomendacion: {
                id: ID_SOLICITUD,
                ...recomendacion({ estado: 'APROBADA', esMia: undefined, resueltaEn: '2026-11-26T15:00:00.000Z' }),
              },
              alumno: { id: ID_LUCIA, nivel: 'INTERMEDIO' },
            },
          };
        },
      });
      mostrar('/panel/aprobaciones');
      await usuario().click(
        await screen.findByRole('button', { name: 'Aprobar el cambio de nivel de Lucía Fernanda Prado Quispe' }),
      );

      const aviso = await screen.findByText(
        'El nivel de Lucía Fernanda Prado Quispe ahora es Intermedio. Sus clases de este mes no cambian: si hace falta, cámbialas desde su ficha.',
      );
      expect(aviso).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Ir a la ficha del alumno' })).toHaveAttribute(
        'href',
        `/panel/alumnos/${ID_LUCIA}`,
      );
      expect(llamadas(api, RUTA_APROBAR)).toEqual([{}]);
      expect(await screen.findByText('No hay nada por aprobar.')).toBeInTheDocument();
      expect(llamadas(api, RUTA_BANDEJA).length).toBeGreaterThan(1);
    });

    it('si otra persona ya la resolvió (409) dice «Otra persona ya la resolvió.» y recarga la bandeja', async () => {
      let resuelta = false;
      const api = servidor('ADMIN', {
        [RUTA_BANDEJA]: () => ({ estado: 200, cuerpo: bandeja(resuelta ? [] : [pendiente()]) }),
        [RUTA_APROBAR]: () => {
          resuelta = true;
          return error('SOLICITUD_YA_RESUELTA', 409, { estado: 'APROBADA' });
        },
      });
      mostrar('/panel/aprobaciones');
      await usuario().click(await screen.findByRole('button', { name: /Aprobar el cambio de nivel de Lucía/ }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Otra persona ya la resolvió.');
      expect(await screen.findByText('No hay nada por aprobar.')).toBeInTheDocument();
      expect(llamadas(api, RUTA_BANDEJA).length).toBeGreaterThan(1);
    });

    it('si el nivel del alumno cambió (409 NIVEL_DESACTUALIZADO) lo dice con el nombre del alumno y sugiere rechazarla', async () => {
      servidor('ADMIN', {
        [RUTA_BANDEJA]: () => ({ estado: 200, cuerpo: bandeja() }),
        [RUTA_APROBAR]: () => error('NIVEL_DESACTUALIZADO', 409),
      });
      mostrar('/panel/aprobaciones');
      await usuario().click(await screen.findByRole('button', { name: /Aprobar el cambio de nivel de Lucía/ }));
      const alerta = await screen.findByRole('alert');
      expect(alerta).toHaveTextContent('Lucía Fernanda Prado Quispe: El nivel del alumno cambió');
      expect(alerta).toHaveTextContent('Recházala');
    });

    it('el aviso de error conserva el nombre del alumno aunque la bandeja se recargue y su tarjeta desaparezca', async () => {
      let resuelta = false;
      servidor('ADMIN', {
        [RUTA_BANDEJA]: () => ({ estado: 200, cuerpo: bandeja(resuelta ? [] : [pendiente()]) }),
        [RUTA_APROBAR]: () => {
          resuelta = true;
          return error('ALUMNO_INACTIVO', 409);
        },
      });
      mostrar('/panel/aprobaciones');
      await usuario().click(await screen.findByRole('button', { name: /Aprobar el cambio de nivel de Lucía/ }));
      expect(await screen.findByText('No hay nada por aprobar.')).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('Lucía Fernanda Prado Quispe: El alumno está inactivo');
    });

    it('si el alumno está inactivo (409 ALUMNO_INACTIVO) lo dice y deja rechazar', async () => {
      servidor('ADMIN', {
        [RUTA_BANDEJA]: () => ({ estado: 200, cuerpo: bandeja() }),
        [RUTA_APROBAR]: () => error('ALUMNO_INACTIVO', 409),
      });
      mostrar('/panel/aprobaciones');
      await usuario().click(await screen.findByRole('button', { name: /Aprobar el cambio de nivel de Lucía/ }));
      expect(await screen.findByRole('alert')).toHaveTextContent('El alumno está inactivo');
      expect(screen.getByRole('button', { name: /Rechazar el cambio de nivel de Lucía/ })).toBeEnabled();
    });
  });

  describe('rechazar', () => {
    it('pide un motivo de al menos 3 caracteres, lo envía recortado y avisa que el nivel sigue igual', async () => {
      let resuelta = false;
      const api = servidor('SECRETARIA', {
        [RUTA_BANDEJA]: () => ({ estado: 200, cuerpo: bandeja(resuelta ? [] : [pendiente()]) }),
        [RUTA_RECHAZAR]: () => {
          resuelta = true;
          return {
            estado: 200,
            cuerpo: {
              recomendacion: {
                id: ID_SOLICITUD,
                ...recomendacion({
                  estado: 'RECHAZADA',
                  esMia: undefined,
                  motivoRechazo: 'Mejor esperar.',
                  resueltaEn: '2026-11-26T15:00:00.000Z',
                }),
              },
            },
          };
        },
      });
      mostrar('/panel/aprobaciones');
      const u = usuario();
      await u.click(
        await screen.findByRole('button', { name: 'Rechazar el cambio de nivel de Lucía Fernanda Prado Quispe' }),
      );
      const dialogo = await screen.findByRole('dialog', {
        name: 'Rechazar el cambio de nivel de Lucía Fernanda Prado Quispe',
      });
      expect(dialogo).toHaveTextContent('Básico → Intermedio');

      await u.click(within(dialogo).getByRole('button', { name: 'Rechazar la recomendación' }));
      expect(await within(dialogo).findByText('El motivo debe tener al menos 3 caracteres.')).toBeInTheDocument();
      expect(llamadas(api, RUTA_RECHAZAR)).toHaveLength(0);

      await u.type(within(dialogo).getByLabelText('Motivo del rechazo'), '  Mejor esperar.  ');
      await u.click(within(dialogo).getByRole('button', { name: 'Rechazar la recomendación' }));
      expect(
        await screen.findByText(
          /Rechazaste la recomendación de cambio de nivel de Lucía Fernanda Prado Quispe\. Su nivel sigue siendo Básico\./,
        ),
      ).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(llamadas(api, RUTA_RECHAZAR)).toEqual([{ motivo: 'Mejor esperar.' }]);
      expect(await screen.findByText('No hay nada por aprobar.')).toBeInTheDocument();
    });

    it('un motivo con Enter (salto de línea) se envía en una sola línea', async () => {
      const api = servidor('ADMIN', {
        [RUTA_BANDEJA]: () => ({ estado: 200, cuerpo: bandeja() }),
        [RUTA_RECHAZAR]: () => ({
          estado: 200,
          cuerpo: {
            recomendacion: {
              id: ID_SOLICITUD,
              ...recomendacion({
                estado: 'RECHAZADA',
                esMia: undefined,
                motivoRechazo: 'x',
                resueltaEn: '2026-11-26T15:00:00.000Z',
              }),
            },
          },
        }),
      });
      mostrar('/panel/aprobaciones');
      const u = usuario();
      await u.click(await screen.findByRole('button', { name: /Rechazar el cambio de nivel de Lucía/ }));
      const dialogo = await screen.findByRole('dialog');
      await u.type(within(dialogo).getByLabelText('Motivo del rechazo'), 'Mejor esperar{Enter}a la próxima.');
      await u.click(within(dialogo).getByRole('button', { name: 'Rechazar la recomendación' }));
      await waitFor(() => expect(llamadas(api, RUTA_RECHAZAR)).toHaveLength(1));
      expect(llamadas(api, RUTA_RECHAZAR)).toEqual([{ motivo: 'Mejor esperar a la próxima.' }]);
    });

    it('si otra persona ya la resolvió, lo dice en el diálogo y deja cerrar', async () => {
      servidor('ADMIN', {
        [RUTA_BANDEJA]: () => ({ estado: 200, cuerpo: bandeja() }),
        [RUTA_RECHAZAR]: () => error('SOLICITUD_YA_RESUELTA', 409, { estado: 'RECHAZADA' }),
      });
      mostrar('/panel/aprobaciones');
      const u = usuario();
      await u.click(await screen.findByRole('button', { name: /Rechazar el cambio de nivel de Lucía/ }));
      const dialogo = await screen.findByRole('dialog');
      await u.type(within(dialogo).getByLabelText('Motivo del rechazo'), 'No por ahora');
      await u.click(within(dialogo).getByRole('button', { name: 'Rechazar la recomendación' }));
      expect(await within(dialogo).findByRole('alert')).toHaveTextContent('Otra persona ya la resolvió.');
      expect(within(dialogo).getByRole('button', { name: 'Rechazar la recomendación' })).toBeDisabled();
      await u.click(within(dialogo).getByRole('button', { name: 'Cerrar' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});

describe('recepción: sección «Progreso» en /panel/alumnos/{id} (criterio 29)', () => {
  const RUTA_CARNET = `GET /api/alumnos/${ID_LUCIA}/carnet`;
  const RUTA_FICHA = `GET /api/alumnos/${ID_LUCIA}/ficha`;
  const progresoDelPersonal = {
    mesEnCurso: '2026-11',
    alumno: { ...ALUMNO, nivel: 'INTERMEDIO' },
    estilos: ESTILOS,
    evaluaciones: [
      { ...DE_NOVIEMBRE, entrenador: ERNESTO },
      { ...DE_OCTUBRE, entrenador: BEATRIZ },
    ],
    recomendaciones: [
      {
        id: ID_SOLICITUD,
        estado: 'APROBADA',
        nivelActual: 'BASICO',
        nivelPropuesto: 'INTERMEDIO',
        motivo: 'Domina el crol y la respiración.',
        motivoRechazo: null,
        creadaEn: '2026-11-25T15:00:00.000Z',
        resueltaEn: '2026-11-26T15:00:00.000Z',
        entrenador: ERNESTO,
        resueltaPor: ROSA,
      },
      {
        id: ID_OTRA_SOLICITUD,
        estado: 'RECHAZADA',
        nivelActual: 'BASICO',
        nivelPropuesto: 'AVANZADO',
        motivo: 'Quiere subir.',
        motivoRechazo: 'Todavía no cumple.',
        creadaEn: '2026-10-20T15:00:00.000Z',
        resueltaEn: '2026-10-21T15:00:00.000Z',
        entrenador: BEATRIZ,
        resueltaPor: ROSA,
      },
    ],
  };

  function comoPersonal(
    rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO',
    extra: Parameters<typeof simularApi>[0] = {},
  ) {
    return servidor(rol, {
      [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
      [RUTA_FICHA]: () => ({ estado: 200, cuerpo: { alumno: {}, fichaMedica: null, apoderado: null } }),
      [RUTA_PROGRESO_PERSONAL]: () => ({ estado: 200, cuerpo: progresoDelPersonal }),
      ...extra,
    });
  }

  it.each(['ADMIN', 'SECRETARIA'] as const)(
    'el rol %s ve el nivel, los estilos, las evaluaciones y las recomendaciones con quién las hizo y quién las resolvió',
    async (rol) => {
      comoPersonal(rol);
      mostrar(`/panel/alumnos/${ID_LUCIA}`);
      const seccion = await seccionCargada('Progreso', 'Nivel: Intermedio');
      expect(estiloDe(seccion, 'Mariposa: Básico')).toBeInTheDocument();
      const evaluaciones = within(seccion).getByRole('list', { name: 'Evaluaciones por mes' });
      expect(evaluaciones).toHaveTextContent('Entrenador: Ernesto Valdivia Soto');
      expect(evaluaciones).toHaveTextContent('Entrenador: Beatriz Montoya Ríos');
      const recomendaciones = within(seccion).getByRole('list', { name: 'Recomendaciones de cambio de nivel' });
      const [primera, segunda] = Array.from(recomendaciones.children);
      expect(primera).toHaveTextContent('Básico → Intermedio');
      expect(primera).toHaveTextContent('Aprobada');
      expect(primera).toHaveTextContent('por Ernesto Valdivia Soto');
      expect(primera).toHaveTextContent('Aprobada el 26/11/2026 por Rosa Quispe Mamani');
      expect(segunda).toHaveTextContent('Básico → Avanzado');
      expect(segunda).toHaveTextContent('Rechazada');
      expect(segunda).toHaveTextContent('Motivo del rechazo: Todavía no cumple.');
    },
  );

  it('es de solo lectura: la sección no tiene campos, botones ni enlaces', async () => {
    comoPersonal('ADMIN');
    mostrar(`/panel/alumnos/${ID_LUCIA}`);
    const seccion = await seccionCargada('Progreso', 'Nivel: Intermedio');
    expect(seccion.querySelector('input, textarea, select, form, button, a')).toBeNull();
  });

  it('si el progreso falla, el carnet sigue y se puede volver a intentar; un 404 no ofrece reintentar', async () => {
    let intentos = 0;
    comoPersonal('SECRETARIA', {
      [RUTA_PROGRESO_PERSONAL]: () => {
        intentos += 1;
        return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: progresoDelPersonal };
      },
    });
    mostrar(`/panel/alumnos/${ID_LUCIA}`);
    const seccion = await screen.findByRole('region', { name: 'Progreso' });
    expect(await within(seccion).findByRole('alert')).toHaveTextContent('No se pudo contactar al servidor');
    expect(screen.getByRole('article', { name: 'Carnet de Lucía Fernanda Prado Quispe' })).toBeInTheDocument();
    await usuario().click(within(seccion).getByRole('button', { name: 'Volver a intentar' }));
    await seccionCargada('Progreso', 'Nivel: Intermedio');
  });

  it('con un 404 dice que no encontramos el progreso, sin reintentar', async () => {
    comoPersonal('ADMIN', { [RUTA_PROGRESO_PERSONAL]: () => error('NO_ENCONTRADO', 404) });
    mostrar(`/panel/alumnos/${ID_LUCIA}`);
    const seccion = await screen.findByRole('region', { name: 'Progreso' });
    expect(await within(seccion).findByRole('alert')).toHaveTextContent('No encontramos el progreso de este alumno.');
    expect(within(seccion).queryByRole('button')).not.toBeInTheDocument();
  });

  it.each(['ENTRENADOR', 'ALUMNO'] as const)('el rol %s no tiene esta página ni consulta el progreso', async (rol) => {
    const api = comoPersonal(rol);
    mostrar(`/panel/alumnos/${ID_LUCIA}`);
    expect(await screen.findByRole('heading', { name: 'No tienes permiso para ver esta página' })).toBeInTheDocument();
    expect(llamadas(api, RUTA_PROGRESO_PERSONAL)).toHaveLength(0);
  });
});
