import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, mostrar, rutaActual, sesionDe, simularApi } from '../../pruebas-api';
import { fotosDelAlumno, RUTA_FOTOS_DEL_ALUMNO } from '../multimedia/pruebas-multimedia';

// Spec 012, criterios 23, 24 y 25 (con la sección «Progreso» de la 013, criterio 27, ya simulada): «Mi horario» en el inicio y en `/panel/mi-horario` (Hoy y Semana, la lista de la clase con «Aviso médico»), la
// ficha `/panel/mis-alumnos/{id}` con los datos médicos arriba y la asistencia por mes, y que todo sea de solo lectura. La API se simula; lo que lleva
// cada respuesta y el aislamiento los prueba el backend.

const RUTA_HORARIO = 'GET /api/mi-horario';
const RUTA_PARTICULARES = 'GET /api/mi-horario/clases-particulares';
const RUTA_CIERRES = 'GET /api/mi-horario/cierres';
const RUTA_RECUPERACIONES = 'GET /api/mi-horario/recuperaciones';
const ID_LUCIA = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_MARIO = 'a2222222-2222-4222-8222-222222222222';
const RUTA_FICHA = `GET /api/mis-alumnos/${ID_LUCIA}`;
const RUTA_NOVIEMBRE = `GET /api/mis-alumnos/${ID_LUCIA}/asistencias?mes=2026-11`;
const RUTA_OCTUBRE = `GET /api/mis-alumnos/${ID_LUCIA}/asistencias?mes=2026-10`;
const RUTA_PROGRESO = `GET /api/mis-alumnos/${ID_LUCIA}/evaluaciones`;

const LUCIA = {
  id: ID_LUCIA,
  nombres: 'Lucía Fernanda',
  apellidos: 'Prado Quispe',
  edad: 11,
  nivel: 'INTERMEDIO',
  avisoMedico: true,
};
const MARIO = {
  id: ID_MARIO,
  nombres: 'Mario',
  apellidos: 'Rojas Díaz',
  edad: 1,
  nivel: 'BASICO',
  avisoMedico: false,
};

function clase(id: string, diaSemana: number, horaInicio: string, horaFin: string, alumnos: unknown[]) {
  return { id, nivel: 'INTERMEDIO', diaSemana, horaInicio, horaFin, inscritos: alumnos.length, alumnos };
}

// Hoy es lunes 30/11/2026 en Lima (la API lo dice); el reloj del navegador marca un miércoles.
const HORARIO = {
  hoy: '2026-11-30',
  diaSemanaHoy: 1,
  mes: '2026-11',
  clases: [
    clase('c1111111-1111-4111-8111-111111111111', 1, '18:00', '19:00', [LUCIA, MARIO]),
    clase('c2222222-2222-4222-8222-222222222222', 3, '19:00', '20:00', [MARIO]),
    clase('c3333333-3333-4333-8333-333333333333', 5, '08:00', '09:00', []),
  ],
};

const CLASE = { horaInicio: '18:00', horaFin: '19:00' };

const FICHA = {
  hoy: '2026-11-30',
  mesesDeAsistencia: ['2026-11', '2026-10'],
  alumno: {
    id: ID_LUCIA,
    nombres: 'Lucía Fernanda',
    apellidos: 'Prado Quispe',
    edad: 11,
    nivel: 'INTERMEDIO',
    foto: null,
  },
  fichaMedica: { alergias: 'Alergia a la penicilina', enfermedades: null, medicamentos: 'Salbutamol' },
  apoderado: { nombres: 'Rosa', apellidos: 'Quispe Mamani' },
  clases: [
    {
      id: 'c1111111-1111-4111-8111-111111111111',
      nivel: 'INTERMEDIO',
      diaSemana: 1,
      horaInicio: '18:00',
      horaFin: '19:00',
    },
  ],
};

// Spec 013: la sección «Progreso» de la ficha (su contenido y sus acciones las prueba `evaluaciones/Evaluaciones.test.tsx`); aquí solo hace falta que la
// API responda.
const PROGRESO = {
  mesEnCurso: '2026-11',
  alumno: { id: ID_LUCIA, nombres: 'Lucía Fernanda', apellidos: 'Prado Quispe', nivel: 'INTERMEDIO' },
  estilos: { crol: null, espalda: null, pecho: null, mariposa: null },
  miEvaluacionDelMes: null,
  evaluaciones: [],
  recomendacion: null,
  pendienteDeOtro: null,
};

const NOVIEMBRE = {
  mes: '2026-11',
  matricula: { clasesTotales: 12, clasesUsadas: 2, clasesRestantes: 10 },
  registros: [
    {
      tipo: 'ASISTENCIA',
      fecha: '2026-11-09',
      clase: CLASE,
      horaLlegada: '18:02',
      estadoLlegada: 'PUNTUAL',
      metodo: 'QR',
      registroPosterior: false,
      faltaCubierta: false,
    },
    { tipo: 'FALTA', fecha: '2026-11-16', clase: CLASE },
  ],
};
const OCTUBRE = {
  mes: '2026-10',
  matricula: null,
  registros: [{ tipo: 'FALTA', fecha: '2026-10-26', clase: CLASE }],
};

function servidor(rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO', rutas: Parameters<typeof simularApi>[0] = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    [RUTA_HORARIO]: () => ({ estado: 200, cuerpo: HORARIO }),
    // Spec 016b: la sección «Mis clases particulares» (su contenido, más abajo); aquí no tiene ninguna.
    [RUTA_PARTICULARES]: () => ({ estado: 200, cuerpo: { hoy: '2026-11-30', clasesParticulares: [] } }),
    // Spec 017b: la sección «Cierres y recuperaciones» (su contenido lo prueba `cierres/Recuperaciones.test.tsx`); aquí no hay cierres.
    [RUTA_CIERRES]: () => ({ estado: 200, cuerpo: { hoy: '2026-11-30', cierres: [] } }),
    // Spec 018b: «Recuperaciones en mis clases» (su contenido lo prueba `recuperables/Agenda.test.tsx`); aquí no hay ninguna.
    [RUTA_RECUPERACIONES]: () => ({ estado: 200, cuerpo: { hoy: '2026-11-30', recuperaciones: [] } }),
    [RUTA_FICHA]: () => ({ estado: 200, cuerpo: FICHA }),
    [RUTA_NOVIEMBRE]: () => ({ estado: 200, cuerpo: NOVIEMBRE }),
    [RUTA_OCTUBRE]: () => ({ estado: 200, cuerpo: OCTUBRE }),
    [RUTA_PROGRESO]: () => ({ estado: 200, cuerpo: PROGRESO }),
    // Spec 041a: los comentarios de la ficha (su contenido lo prueba `FichaLimitada.test.tsx`); aquí no hay ninguno.
    [`GET /api/mis-alumnos/${ID_LUCIA}/comentarios`]: () => ({
      estado: 200,
      cuerpo: { comentarios: [], hayMas: false },
    }),
    // Spec 014a: la sección «Fotos» de la ficha (su contenido lo prueba `multimedia/Multimedia.test.tsx`); aquí solo hace falta que la API responda.
    [RUTA_FOTOS_DEL_ALUMNO]: () => ({ estado: 200, cuerpo: fotosDelAlumno({ multimedia: [] }) }),
    ...rutas,
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  // El reloj del navegador marca otro día y otro mes que la API: la web debe usar lo de la API (DT-15). Solo se finge la fecha.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-17T15:00:00.000Z') });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Inicio: la opción «Mi horario» (criterio 23)', () => {
  it('el entrenador la ve y lleva a /panel/mi-horario', async () => {
    servidor('ENTRENADOR');
    mostrar('/panel');
    const enlace = await screen.findByRole('link', { name: /Mi horario/ });
    expect(enlace).toHaveAttribute('href', '/panel/mi-horario');
  });

  it.each(['ADMIN', 'SECRETARIA', 'ALUMNO'] as const)('el rol %s no la ve', async (rol) => {
    servidor(rol);
    mostrar('/panel');
    await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' });
    expect(screen.queryByRole('link', { name: /Mi horario/ })).not.toBeInTheDocument();
  });

  it.each(['ADMIN', 'SECRETARIA', 'ALUMNO'] as const)(
    'el rol %s no tiene la página y no consulta nada',
    async (rol) => {
      const api = servidor(rol);
      mostrar('/panel/mi-horario');
      expect(
        await screen.findByRole('heading', { name: 'No tienes permiso para ver esta página' }),
      ).toBeInTheDocument();
      expect(llamadas(api, RUTA_HORARIO)).toHaveLength(0);
    },
  );
});

describe('/panel/mi-horario: Hoy y Semana (criterio 23)', () => {
  it('«Hoy» es la vista por defecto y muestra solo las clases del día que dice la API, no del reloj del navegador', async () => {
    servidor('ENTRENADOR');
    mostrar('/panel/mi-horario');
    expect(await screen.findByRole('heading', { level: 1, name: 'Mi horario' })).toBeInTheDocument();
    expect(await screen.findByText(/Hoy es lunes 30\/11\/2026/)).toHaveTextContent('Alumnos de noviembre de 2026');
    expect(screen.getByRole('tab', { name: 'Hoy' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Semana' })).toHaveAttribute('aria-selected', 'false');
    const lista = screen.getByRole('list', { name: 'Clases de hoy' });
    const clases = within(lista).getAllByRole('listitem');
    expect(clases).toHaveLength(1);
    expect(clases[0]).toHaveTextContent('18:00 a 19:00');
    expect(clases[0]).toHaveTextContent('Intermedio');
    expect(clases[0]).toHaveTextContent('2 alumnos');
    expect(screen.queryByText(/19:00 a 20:00/)).not.toBeInTheDocument();
  });

  it('sin clases hoy dice «Hoy no tienes clases»', async () => {
    servidor('ENTRENADOR', { [RUTA_HORARIO]: () => ({ estado: 200, cuerpo: { ...HORARIO, diaSemanaHoy: 2 } }) });
    mostrar('/panel/mi-horario');
    expect(await screen.findByText('Hoy no tienes clases')).toBeInTheDocument();
  });

  it('un entrenador sin ninguna clase ve «Todavía no tienes clases asignadas», no «Hoy no tienes clases» ni la semana vacía', async () => {
    servidor('ENTRENADOR', { [RUTA_HORARIO]: () => ({ estado: 200, cuerpo: { ...HORARIO, clases: [] } }) });
    mostrar('/panel/mi-horario');
    expect(await screen.findByText('Todavía no tienes clases asignadas')).toBeInTheDocument();
    expect(screen.queryByText('Hoy no tienes clases')).not.toBeInTheDocument();
    expect(screen.queryByText('Sin clases')).not.toBeInTheDocument();
  });

  it('«Semana» muestra las clases de lunes a domingo con los mismos datos, y marca el día de hoy', async () => {
    servidor('ENTRENADOR');
    mostrar('/panel/mi-horario');
    await userEvent.setup().click(await screen.findByRole('tab', { name: 'Semana' }));
    expect(screen.getByRole('tab', { name: 'Semana' })).toHaveAttribute('aria-selected', 'true');
    const dias = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'LunesHoy',
      ...dias.slice(1),
    ]);
    expect(within(screen.getByRole('region', { name: 'Lunes' })).getByText('2 alumnos')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Miércoles' })).getByText('19:00 a 20:00')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Miércoles' })).getByText('1 alumno')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Viernes' })).getByText('0 alumnos')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Martes' })).getByText('Sin clases')).toBeInTheDocument();
  });

  it('al tocar una clase muestra sus alumnos con edad, nivel y «Aviso médico» solo donde corresponde, sin pedir otra cosa', async () => {
    const api = servidor('ENTRENADOR');
    mostrar('/panel/mi-horario');
    const usuario = userEvent.setup();
    const boton = await screen.findByRole('button', { name: /18:00 a 19:00/ });
    expect(boton).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('list', { name: 'Alumnos de la clase' })).not.toBeInTheDocument();
    await usuario.click(boton);
    expect(boton).toHaveAttribute('aria-expanded', 'true');
    const alumnos = within(screen.getByRole('list', { name: 'Alumnos de la clase' })).getAllByRole('listitem');
    expect(alumnos).toHaveLength(2);
    expect(alumnos[0]).toHaveTextContent('Lucía Fernanda Prado Quispe');
    expect(alumnos[0]).toHaveTextContent('11 años · Intermedio');
    expect(within(alumnos[0] as HTMLElement).getByText('Aviso médico')).toBeInTheDocument();
    expect(alumnos[1]).toHaveTextContent('Mario Rojas Díaz');
    expect(alumnos[1]).toHaveTextContent('1 año · Básico');
    expect(alumnos[1]).not.toHaveTextContent('Aviso médico');
    expect(screen.getAllByText('Aviso médico')).toHaveLength(1);
    // Los datos salen del mismo horario: ninguna petición más.
    expect(api.mock.calls.map(([url]) => String(url)).filter((u) => u.includes('/api/mis-alumnos'))).toEqual([]);
    expect(llamadas(api, RUTA_HORARIO)).toHaveLength(1);
    // Tocar otra vez la cierra.
    await usuario.click(boton);
    expect(screen.queryByRole('list', { name: 'Alumnos de la clase' })).not.toBeInTheDocument();
  });

  it('una clase sin alumnos lo dice', async () => {
    servidor('ENTRENADOR', { [RUTA_HORARIO]: () => ({ estado: 200, cuerpo: { ...HORARIO, diaSemanaHoy: 5 } }) });
    mostrar('/panel/mi-horario');
    await userEvent.setup().click(await screen.findByRole('button', { name: /08:00 a 09:00/ }));
    expect(screen.getByText('Esta clase no tiene alumnos este mes.')).toBeInTheDocument();
  });

  it('el nombre del alumno lleva a su ficha', async () => {
    servidor('ENTRENADOR');
    mostrar('/panel/mi-horario');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: /18:00 a 19:00/ }));
    await usuario.click(screen.getByRole('link', { name: 'Lucía Fernanda Prado Quispe' }));
    expect(rutaActual()).toBe(`/panel/mis-alumnos/${ID_LUCIA}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Lucía Fernanda Prado Quispe' })).toBeInTheDocument();
  });

  it('con un error ofrece «Volver a intentar»', async () => {
    let intentos = 0;
    servidor('ENTRENADOR', {
      [RUTA_HORARIO]: () => {
        intentos += 1;
        return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: HORARIO };
      },
    });
    mostrar('/panel/mi-horario');
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo contactar al servidor');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Volver a intentar' }));
    expect(await screen.findByRole('list', { name: 'Clases de hoy' })).toBeInTheDocument();
  });

  it('con un 401 lleva a pedir entrar por el enlace de la academia', async () => {
    let vencida = false;
    simularApi({
      'GET /api/sesion': () =>
        vencida ? error('NO_AUTENTICADO', 401) : { estado: 200, cuerpo: sesionDe('ENTRENADOR') },
      [RUTA_HORARIO]: () => {
        vencida = true;
        return error('NO_AUTENTICADO', 401);
      },
    });
    mostrar('/panel/mi-horario');
    expect(await screen.findByRole('heading', { name: 'Entra por el enlace de tu academia' })).toBeInTheDocument();
  });
});

describe('/panel/mis-alumnos/{id}: la ficha (criterio 24)', () => {
  it('muestra arriba alergias, enfermedades y medicamentos, y que en una emergencia avise a recepción, sin teléfonos (041a, criterios 3 y 32)', async () => {
    servidor('ENTRENADOR');
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    const medicos = await screen.findByRole('region', { name: 'Datos médicos' });
    expect(medicos).toHaveTextContent('Alergias');
    expect(medicos).toHaveTextContent('Alergia a la penicilina');
    expect(medicos).toHaveTextContent('Salbutamol');
    expect(within(medicos).getAllByText('Sin datos registrados')).toHaveLength(1); // enfermedades
    expect(medicos).toHaveTextContent('En una emergencia, avisa a recepción: allí están los teléfonos.');
    expect(medicos).not.toHaveTextContent('Tipo de sangre');
    expect(medicos).not.toHaveTextContent('Seguro');
    expect(medicos).not.toHaveTextContent('Contacto de emergencia');
    expect(document.querySelector('a[href^="tel:"]')?.closest('main') ?? null).toBeNull();
    // Los datos médicos van antes que el resto de la ficha.
    const secciones = screen
      .getAllByRole('region')
      .map((r) => r.getAttribute('aria-label') ?? r.querySelector('h2')?.textContent);
    expect(secciones[0]).toBe('Datos médicos');
  });

  it('sin ficha médica dice que avise a recepción, con un texto distinto al de un campo vacío', async () => {
    servidor('ENTRENADOR', { [RUTA_FICHA]: () => ({ estado: 200, cuerpo: { ...FICHA, fichaMedica: null } }) });
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    const medicos = await screen.findByRole('region', { name: 'Datos médicos' });
    expect(medicos).toHaveTextContent('Sin ficha médica registrada. Avisa a recepción.');
    expect(medicos).not.toHaveTextContent('Sin datos registrados');
    expect(medicos).toHaveTextContent('En una emergencia, avisa a recepción: allí están los teléfonos.');
  });

  it('un dato médico con solo espacios o caracteres invisibles se muestra como «Sin datos registrados»', async () => {
    servidor('ENTRENADOR', {
      [RUTA_FICHA]: () => ({
        estado: 200,
        cuerpo: {
          ...FICHA,
          fichaMedica: { ...FICHA.fichaMedica, alergias: '  \u200b ', enfermedades: '', medicamentos: 'Salbutamol' },
        },
      }),
    });
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    const medicos = await screen.findByRole('region', { name: 'Datos médicos' });
    expect(within(medicos).getAllByText('Sin datos registrados').length).toBeGreaterThanOrEqual(2);
    expect(medicos).toHaveTextContent('Salbutamol');
  });

  it('muestra el nombre, la edad, el nivel, «Foto pendiente», solo el nombre del apoderado y sus clases', async () => {
    servidor('ENTRENADOR');
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Lucía Fernanda Prado Quispe' })).toBeInTheDocument();
    const datos = screen.getByRole('region', { name: 'Datos del alumno' });
    expect(datos).toHaveTextContent('11 años');
    expect(datos).toHaveTextContent('Nivel: Intermedio');
    expect(within(datos).getByRole('img', { name: 'Foto pendiente' })).toBeInTheDocument();
    const apoderado = screen.getByRole('region', { name: 'Apoderado' });
    expect(apoderado).toHaveTextContent('Rosa Quispe Mamani');
    expect(apoderado).not.toHaveTextContent('Madre');
    expect(within(apoderado).queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Tus clases con este alumno' })).toHaveTextContent(
      'Lunes 18:00 a 19:00 · Intermedio',
    );
  });

  it('con foto la muestra, y sin apoderado no muestra la sección', async () => {
    servidor('ENTRENADOR', {
      [RUTA_FICHA]: () => ({
        estado: 200,
        cuerpo: {
          ...FICHA,
          apoderado: null,
          alumno: { ...FICHA.alumno, foto: 'data:image/jpeg;base64,AAAA' },
        },
      }),
    });
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    expect(await screen.findByRole('img', { name: 'Foto de Lucía Fernanda Prado Quispe' })).toHaveAttribute(
      'src',
      'data:image/jpeg;base64,AAAA',
    );
    expect(screen.queryByRole('region', { name: 'Apoderado' })).not.toBeInTheDocument();
    expect(screen.queryByText('Menor de edad')).not.toBeInTheDocument();
  });

  it('la asistencia es la del mes en curso de la API, con un selector de mes que pide el otro mes', async () => {
    const api = servidor('ENTRENADOR');
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    const lista = await screen.findByRole('list', { name: 'Asistencia de noviembre de 2026' });
    expect(lista).toHaveTextContent('Lunes 09/11/2026');
    expect(lista).toHaveTextContent('Puntual');
    expect(lista).toHaveTextContent('Llegó a las 18:02');
    expect(lista).not.toHaveTextContent('QR');
    expect(lista).toHaveTextContent('Falta');
    const selector = screen.getByLabelText('Mes');
    expect(
      within(selector)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['noviembre de 2026', 'octubre de 2026']);
    expect(selector).toHaveValue('2026-11');
    expect(llamadas(api, RUTA_OCTUBRE)).toHaveLength(0);
    await userEvent.setup().selectOptions(selector, 'octubre de 2026');
    expect(await screen.findByRole('list', { name: 'Asistencia de octubre de 2026' })).toHaveTextContent(
      'Lunes 26/10/2026',
    );
    expect(llamadas(api, RUTA_OCTUBRE)).toHaveLength(1);
    expect(screen.getByText('No tuvo una mensualidad en octubre de 2026.')).toBeInTheDocument();
  });

  it('«Volver a mi horario» lleva a /panel/mi-horario', async () => {
    servidor('ENTRENADOR');
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    await userEvent.setup().click(await screen.findByRole('link', { name: '← Volver a mi horario' }));
    expect(rutaActual()).toBe('/panel/mi-horario');
  });

  it('con un 404 dice «No encontramos a este alumno.», sin reintentar ni pedir la asistencia', async () => {
    const api = servidor('ENTRENADOR', { [RUTA_FICHA]: () => error('NO_ENCONTRADO', 404) });
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    expect(await screen.findByRole('alert')).toHaveTextContent('No encontramos a este alumno.');
    expect(screen.queryByRole('button', { name: 'Volver a intentar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Datos médicos' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Progreso' })).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_NOVIEMBRE)).toHaveLength(0);
    expect(llamadas(api, RUTA_PROGRESO)).toHaveLength(0);
    expect(screen.getByRole('link', { name: '← Volver a mi horario' })).toBeInTheDocument();
  });

  it('con otro error ofrece «Volver a intentar»', async () => {
    let intentos = 0;
    servidor('ENTRENADOR', {
      [RUTA_FICHA]: () => {
        intentos += 1;
        return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: FICHA };
      },
    });
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo contactar al servidor');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Volver a intentar' }));
    expect(await screen.findByRole('region', { name: 'Datos médicos' })).toBeInTheDocument();
  });

  it('si la asistencia falla, la ficha sigue y se puede volver a intentar', async () => {
    let intentos = 0;
    servidor('ENTRENADOR', {
      [RUTA_NOVIEMBRE]: () => {
        intentos += 1;
        return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: NOVIEMBRE };
      },
    });
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    const seccion = await screen.findByRole('region', { name: 'Asistencia en tus clases' });
    expect(await within(seccion).findByRole('alert')).toHaveTextContent('No se pudo contactar al servidor');
    expect(screen.getByRole('region', { name: 'Datos médicos' })).toBeInTheDocument();
    await userEvent.setup().click(within(seccion).getByRole('button', { name: 'Volver a intentar' }));
    expect(await within(seccion).findByRole('list', { name: 'Asistencia de noviembre de 2026' })).toBeInTheDocument();
  });

  it('con un 401 lleva a pedir entrar por el enlace de la academia', async () => {
    let vencida = false;
    simularApi({
      'GET /api/sesion': () =>
        vencida ? error('NO_AUTENTICADO', 401) : { estado: 200, cuerpo: sesionDe('ENTRENADOR') },
      [RUTA_FICHA]: () => {
        vencida = true;
        return error('NO_AUTENTICADO', 401);
      },
    });
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    expect(await screen.findByRole('heading', { name: 'Entra por el enlace de tu academia' })).toBeInTheDocument();
  });

  it.each(['ADMIN', 'SECRETARIA', 'ALUMNO'] as const)(
    'el rol %s no tiene la página y no consulta nada',
    async (rol) => {
      const api = servidor(rol);
      mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
      expect(
        await screen.findByRole('heading', { name: 'No tienes permiso para ver esta página' }),
      ).toBeInTheDocument();
      expect(llamadas(api, RUTA_FICHA)).toHaveLength(0);
      expect(llamadas(api, RUTA_NOVIEMBRE)).toHaveLength(0);
      expect(llamadas(api, RUTA_PROGRESO)).toHaveLength(0);
    },
  );
});

describe('Solo lectura en la web del entrenador (criterio 25)', () => {
  const prohibidos = /editar|registrar|cobrar|renovar|regenerar|subir|cambiar (mi |el )?horario|guardar|marcar/i;

  it('«Mi horario» no tiene campos de texto, formularios ni acciones de edición, y dice a quién avisar', async () => {
    servidor('ENTRENADOR');
    mostrar('/panel/mi-horario');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: /18:00 a 19:00/ }));
    await usuario.click(screen.getByRole('tab', { name: 'Semana' }));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(document.querySelector('input, textarea, select, form')).toBeNull();
    expect(screen.queryByRole('button', { name: prohibidos })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: prohibidos })).not.toBeInTheDocument();
    expect(screen.getByText('Para corregir un dato del alumno, avisa a recepción.')).toBeInTheDocument();
  });

  it('la ficha no tiene campos de texto: solo el selector de mes, «Volver a mi horario», las dos acciones del progreso (013), «Escribir un comentario» (041a) y el selector de fotos (014a)', async () => {
    servidor('ENTRENADOR');
    mostrar(`/panel/mis-alumnos/${ID_LUCIA}`);
    await screen.findByRole('list', { name: 'Asistencia de noviembre de 2026' });
    await screen.findByRole('region', { name: 'Progreso' });
    // Spec 014a, criterio 28: la sección «Fotos» suma el selector de archivos para subir (con la cámara en el celular); nada más.
    expect(await screen.findByLabelText('Subir fotos')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(document.querySelector('input:not([type="file"]), textarea, form')).toBeNull();
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
    expect(screen.getByLabelText('Mes')).toBeInTheDocument();
    // Las únicas acciones nuevas son las de la sección «Progreso» (spec 013, criterio 27): evaluar el mes y recomendar un cambio de nivel.
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Cerrar sesión',
      'Recomendar cambio de nivel',
      'Escribir un comentario',
    ]);
    expect(screen.queryByRole('button', { name: prohibidos })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: prohibidos })).not.toBeInTheDocument();
    // Spec 021, criterio 47: el marco del panel suma «Saltar al contenido», «Inicio» y los accesos del menú del entrenador
    // («Mi horario», además de «Volver a mi horario», «Asistencia de mis clases» —034— y «Mis pagos»); la ficha sigue sin acciones nuevas.
    expect(
      screen
        .getAllByRole('link')
        .map((l) => l.getAttribute('href'))
        .sort(),
    ).toEqual([
      '#contenido',
      '/panel',
      '/panel/asistencia-de-mis-clases',
      '/panel/mi-horario',
      '/panel/mi-horario',
      // Spec 041a, criterio 32: «Alumnos» en el menú; la ficha ya no tiene teléfonos.
      '/panel/mis-alumnos',
      `/panel/mis-alumnos/${ID_LUCIA}/evaluacion`,
      '/panel/mis-pagos',
    ]);
    expect(screen.getByText('Para corregir un dato del alumno, avisa a recepción.')).toBeInTheDocument();
  });

  it('solo hace lecturas: ninguna petición que no sea GET', async () => {
    const api = servidor('ENTRENADOR');
    mostrar('/panel/mi-horario');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: /18:00 a 19:00/ }));
    await usuario.click(screen.getByRole('link', { name: 'Lucía Fernanda Prado Quispe' }));
    await screen.findByRole('list', { name: 'Asistencia de noviembre de 2026' });
    await screen.findByRole('region', { name: 'Progreso' });
    const metodos = api.mock.calls.map(([, opciones]) => opciones?.method ?? 'GET');
    expect(metodos.every((metodo) => metodo === 'GET')).toBe(true);
  });
});

// Spec 016b, criterio 40: la sección «Mis clases particulares» de `/panel/mi-horario`: de solo lectura, con el aviso médico y sin precio, pago ni enlaces
// a la ficha. Lo que lleva la respuesta y que sean solo las suyas lo prueba el backend.
describe('«Mis clases particulares» en /panel/mi-horario (criterio 40 de 016b)', () => {
  const alumna = { nombres: 'Valeria Andrea', apellidos: 'Mendoza Salas', edad: 9, nivel: 'BASICO', avisoMedico: true };
  const alumno = { nombres: 'Rodrigo', apellidos: 'Paredes Linares', edad: 1, nivel: 'INTERMEDIO', avisoMedico: false };
  const PARTICULARES = {
    hoy: '2026-11-30',
    clasesParticulares: [
      {
        id: 'd1111111-1111-4111-8111-111111111111',
        fecha: '2026-11-30',
        horaInicio: '16:00',
        horaFin: '17:00',
        estado: 'PAGADA',
        alumno: alumna,
      },
      {
        id: 'd2222222-2222-4222-8222-222222222222',
        fecha: '2026-12-02',
        horaInicio: '10:15',
        horaFin: '11:00',
        estado: 'AUTORIZADA',
        alumno,
      },
      {
        id: 'd3333333-3333-4333-8333-333333333333',
        fecha: '2026-12-03',
        horaInicio: '09:00',
        horaFin: '10:00',
        estado: 'REALIZADA',
        alumno,
      },
    ],
  };

  it('lista sus clases con el día, el horario, el estado y la persona, y marca «Hoy» y «Aviso médico» donde corresponde', async () => {
    const api = servidor('ENTRENADOR', { [RUTA_PARTICULARES]: () => ({ estado: 200, cuerpo: PARTICULARES }) });
    mostrar('/panel/mi-horario');
    const seccion = within(await screen.findByRole('region', { name: 'Mis clases particulares' }));
    const items = within(await seccion.findByRole('list', { name: 'Mis clases particulares' })).getAllByRole(
      'listitem',
    );
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Lunes 30/11/2026, 16:00 a 17:00');
    expect(items[0]).toHaveTextContent('Valeria Andrea Mendoza Salas');
    expect(items[0]).toHaveTextContent('9 años · Básico');
    expect(items[0]).toHaveTextContent('Hoy');
    expect(items[0]).toHaveTextContent('Pagada');
    expect(items[0]).toHaveTextContent('Aviso médico');
    expect(items[1]).toHaveTextContent('Miércoles 02/12/2026, 10:15 a 11:00');
    expect(items[1]).toHaveTextContent('1 año · Intermedio');
    expect(items[1]).toHaveTextContent('Autorizada');
    expect(items[1]).not.toHaveTextContent('Hoy');
    expect(items[1]).not.toHaveTextContent('Aviso médico');
    expect(items[2]).toHaveTextContent('Realizada');
    expect(llamadas(api, RUTA_PARTICULARES)).toHaveLength(1);
  });

  it('es de solo lectura: sin precio, sin pago, sin botones ni enlaces a la ficha', async () => {
    servidor('ENTRENADOR', { [RUTA_PARTICULARES]: () => ({ estado: 200, cuerpo: PARTICULARES }) });
    mostrar('/panel/mi-horario');
    const seccion = within(await screen.findByRole('region', { name: 'Mis clases particulares' }));
    await seccion.findByRole('list', { name: 'Mis clases particulares' });
    expect(seccion.queryByRole('button')).not.toBeInTheDocument();
    expect(seccion.queryByRole('link')).not.toBeInTheDocument();
    expect(seccion.queryByRole('textbox')).not.toBeInTheDocument();
    expect(seccion.queryByText(/S\//)).not.toBeInTheDocument();
  });

  it('sin clases particulares lo dice', async () => {
    servidor('ENTRENADOR');
    mostrar('/panel/mi-horario');
    const seccion = within(await screen.findByRole('region', { name: 'Mis clases particulares' }));
    expect(await seccion.findByText('No tienes clases particulares programadas.')).toBeInTheDocument();
  });

  it('se ve aunque no tenga clases grupales', async () => {
    servidor('ENTRENADOR', {
      [RUTA_HORARIO]: () => ({ estado: 200, cuerpo: { ...HORARIO, clases: [] } }),
      [RUTA_PARTICULARES]: () => ({ estado: 200, cuerpo: PARTICULARES }),
    });
    mostrar('/panel/mi-horario');
    expect(await screen.findByText('Todavía no tienes clases asignadas')).toBeInTheDocument();
    const seccion = within(screen.getByRole('region', { name: 'Mis clases particulares' }));
    expect(await seccion.findAllByRole('listitem')).toHaveLength(3);
  });

  it('si fallan, el horario sigue y se puede volver a intentar solo la sección', async () => {
    let intentos = 0;
    servidor('ENTRENADOR', {
      [RUTA_PARTICULARES]: () => {
        intentos += 1;
        return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: PARTICULARES };
      },
    });
    mostrar('/panel/mi-horario');
    expect(await screen.findByRole('list', { name: 'Clases de hoy' })).toBeInTheDocument();
    const seccion = within(screen.getByRole('region', { name: 'Mis clases particulares' }));
    expect(await seccion.findByRole('alert')).toHaveTextContent('No pudimos cargar tus clases particulares.');
    await userEvent.setup().click(seccion.getByRole('button', { name: 'Volver a intentar' }));
    expect(await seccion.findByRole('list', { name: 'Mis clases particulares' })).toBeInTheDocument();
  });
});
