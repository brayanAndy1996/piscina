import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  contenidoDeLaFila,
  cuerpoEvaluacion,
  leerEvaluaciones,
  propuestasDe,
  rutaEvaluacion,
} from '../../utilidades/escenario-evaluaciones';
import { camposConError, codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';

// Criterio 9 de la 013 (prueba obligatoria, no crítica, HU-21): el `PUT …/evaluacion` responde 400 `SOLICITUD_INVALIDA` con el campo en `detalles` si un estilo, la resistencia o la respiración
// están fuera de la escala, si un tiempo no es un entero o está fuera de 100 a 59 999 centésimas, si las observaciones tienen más de 1 000 caracteres, ningún carácter visible o controles, si el mes
// está mal formado o si los nueve campos están en `null` (campo `evaluacion`). Las observaciones se guardan recortadas. El 400 va antes de buscar al alumno y después del alcance.

describe('validaciones del PUT de la evaluación (criterio 9)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumnoId: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumnoId = (await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'ValidaZq' })).alumnoId;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const guardar = (cuerpo: unknown, id: string = alumnoId, cookie: string = sesiones.e1) =>
    pedirCrudo(ctx.app, 'PUT', rutaEvaluacion(id), { cookie, cuerpo });
  const TODO_NULO = {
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

  it.each([
    ['un estilo fuera de la escala', { crol: 'EXPERTO' }, 'crol'],
    ['un nivel en minúsculas', { espalda: 'basico' }, 'espalda'],
    ['un estilo con un número', { pecho: 2 }, 'pecho'],
    ['la resistencia fuera de la escala', { resistencia: 'ALTA' }, 'resistencia'],
    ['la respiración fuera de la escala', { respiracion: 'MALA' }, 'respiracion'],
    ['un tiempo de 25 m de 99 centésimas', { tiempo25m: 99 }, 'tiempo25m'],
    ['un tiempo de 50 m de 60 000 centésimas', { tiempo50m: 60_000 }, 'tiempo50m'],
    ['un tiempo con decimales', { tiempo25m: 18.45 }, 'tiempo25m'],
    ['un tiempo como texto', { tiempo50m: '4020' }, 'tiempo50m'],
    ['un tiempo negativo', { tiempo25m: -1845 }, 'tiempo25m'],
    ['observaciones de 1 001 caracteres', { observaciones: 'a'.repeat(1001) }, 'observaciones'],
    ['observaciones solo con espacios', { observaciones: '      ' }, 'observaciones'],
    ['observaciones vacías', { observaciones: '' }, 'observaciones'],
    ['observaciones con un salto de línea', { observaciones: 'Una línea\notra línea' }, 'observaciones'],
    ['observaciones con un carácter de control', { observaciones: 'Hola\u0000mundo' }, 'observaciones'],
    ['un mes que no es un mes', { mes: 'no-es-un-mes' }, 'mes'],
    ['un mes 13', { mes: '2026-13' }, 'mes'],
    ['un mes sin cero', { mes: '2026-1' }, 'mes'],
    ['un mes como número', { mes: 202611 }, 'mes'],
    ['sin mes', { mes: undefined }, 'mes'],
  ])('%s responde 400 SOLICITUD_INVALIDA con el campo %s en detalles y no escribe', async (_nombre, sobre, campo) => {
    const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

    const respuesta = await guardar(cuerpoEvaluacion(sobre));

    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(camposConError(respuesta)).toContain(campo);
    expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(antes);
  });

  it.each([
    ['igual al de 25 m', { tiempo25m: 1845, tiempo50m: 1845 }],
    ['menor que el de 25 m', { tiempo25m: 4020, tiempo50m: 1845 }],
  ])(
    'D-32: un tiempo de 50 m %s responde 400 SOLICITUD_INVALIDA con el campo tiempo50m y no escribe',
    async (_nombre, tiempos) => {
      const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

      const respuesta = await guardar(cuerpoEvaluacion(tiempos));

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
      expect(camposConError(respuesta)).toEqual(['tiempo50m']);
      expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(antes);
    },
  );

  it.each([
    ['mayor que el de 25 m', { tiempo25m: 1845, tiempo50m: 4020 }],
    ['sin el de 25 m', { tiempo25m: null, tiempo50m: 1000 }],
    ['sin el de 50 m', { tiempo25m: 4020, tiempo50m: null }],
  ])('D-32: los tiempos %s se aceptan con 200', async (_nombre, tiempos) => {
    const respuesta = await guardar(cuerpoEvaluacion(tiempos));

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(await propuestasDe(esc.e.A.id, alumnoId)).toHaveLength(1);
  });

  it('una evaluación con los nueve campos en null responde 400 con el campo evaluacion', async () => {
    const respuesta = await guardar({ mes: '2026-11', ...TODO_NULO });

    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(camposConError(respuesta)).toEqual(['evaluacion']);
    expect(await leerEvaluaciones(esc.e.A.id)).toEqual([]);
  });

  it('sin cuerpo o con un cuerpo que no es un objeto responde 400', async () => {
    for (const cuerpo of [undefined, null, 'texto', 42, []]) {
      const respuesta = await guardar(cuerpo);

      expect([respuesta.status, codigoDe(respuesta)], JSON.stringify(cuerpo)).toEqual([400, 'SOLICITUD_INVALIDA']);
    }
  });

  it('el 400 va antes de buscar al alumno: un alumno que no existe, que no es visible o que no es un UUID también responde 400 con un cuerpo inválido', async () => {
    const deE2 = (await crearAlumnoDe012(esc, { claseIds: [esc.c2.id] })).alumnoId;

    for (const id of ['no-es-un-uuid', '00000000-0000-4000-8000-000000000013', deE2]) {
      const respuesta = await guardar(cuerpoEvaluacion({ crol: 'EXPERTO' }), id);

      expect([respuesta.status, codigoDe(respuesta)], id).toEqual([400, 'SOLICITUD_INVALIDA']);
    }
  });

  it('el 400 va después del alcance: quien no puede evaluar (el alumno, la secretaria, el administrador) recibe 403 con un cuerpo inválido', async () => {
    for (const cookie of [sesiones.admin, sesiones.secretaria]) {
      const respuesta = await guardar(cuerpoEvaluacion({ crol: 'EXPERTO' }), alumnoId, cookie);

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'SIN_PERMISO']);
    }
  });

  it('las observaciones se guardan recortadas y con su texto tal como llega (tildes, ñ y signos incluidos)', async () => {
    const respuesta = await guardar(
      cuerpoEvaluacion({ observaciones: '   Mejoró la patada, ¡muy bien! Año nuevo   ' }),
    );

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const filas = await propuestasDe(esc.e.A.id, alumnoId);
    expect(filas[0]?.observaciones).toBe('Mejoró la patada, ¡muy bien! Año nuevo');
    expect((respuesta.body?.['evaluacion'] as { observaciones: string }).observaciones).toBe(
      'Mejoró la patada, ¡muy bien! Año nuevo',
    );
  });

  it('los bordes se aceptan: observaciones de 1 y de 1 000 caracteres, tiempos de 100 y de 59 999, un solo campo con dato', async () => {
    const casos = [
      cuerpoEvaluacion({ observaciones: 'x' }),
      cuerpoEvaluacion({ observaciones: 'a'.repeat(1000) }),
      cuerpoEvaluacion({ tiempo25m: 100, tiempo50m: 59_999 }),
      { mes: '2026-11', ...TODO_NULO, mariposa: 'AVANZADO' },
    ];

    for (const cuerpo of casos) {
      const respuesta = await guardar(cuerpo);

      expect(respuesta.status, `${JSON.stringify(cuerpo).slice(0, 100)}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
    }
    const filas = await propuestasDe(esc.e.A.id, alumnoId);
    const pendientes = filas.filter((fila) => fila.estado === 'PENDIENTE');
    expect(pendientes, 'cada PUT reemplaza la pendiente anterior').toHaveLength(1);
    expect(contenidoDeLaFila(pendientes[0]!)).toMatchObject({ mariposa: 'AVANZADO' });
  });

  it('la respuesta es { evaluacion } con el mes, los nueve campos, actualizadaEn y estado, sin ninguna clave más', async () => {
    const respuesta = await guardar(cuerpoEvaluacion());

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(Object.keys(respuesta.body ?? {})).toEqual(['evaluacion']);
    expect(Object.keys(respuesta.body?.['evaluacion'] as object).sort()).toEqual(
      [
        'actualizadaEn',
        'crol',
        'espalda',
        'estado',
        'mariposa',
        'mes',
        'observaciones',
        'pecho',
        'resistencia',
        'respiracion',
        'tiempo25m',
        'tiempo50m',
      ].sort(),
    );
    expect(respuesta.body?.['evaluacion']).toMatchObject({
      mes: '2026-11',
      crol: 'INTERMEDIO',
      tiempo25m: 1845,
      actualizadaEn: '2026-11-15T15:00:00.000Z',
      estado: 'PENDIENTE',
    });
  });

  it('un PUT con el mismo contenido responde 200 sin escribir (el reloj avanza una hora); uno distinto crea otra versión (041a, criterio 13)', async () => {
    const cuerpo = cuerpoEvaluacion();
    expect((await guardar(cuerpo)).status).toBe(200);
    const antes = await propuestasDe(esc.e.A.id, alumnoId);
    const mas = sesionesDe012(ctx, esc, new Date('2026-11-15T16:00:00.000Z'));

    const repetido = await guardar(cuerpo, alumnoId, mas.e1);
    expect(repetido.status).toBe(200);
    expect(await propuestasDe(esc.e.A.id, alumnoId), 'el mismo contenido no escribe').toEqual(antes);

    const corregido = await guardar(cuerpoEvaluacion({ crol: 'AVANZADO' }), alumnoId, mas.e1);

    expect(corregido.status).toBe(200);
    const despues = await propuestasDe(esc.e.A.id, alumnoId);
    expect(despues.map((fila) => fila.estado).sort()).toEqual(['PENDIENTE', 'REEMPLAZADA']);
    expect(despues.find((fila) => fila.estado === 'PENDIENTE')?.creado_en.toISOString()).toBe(
      '2026-11-15T16:00:00.000Z',
    );
    expect(await leerEvaluaciones(esc.e.A.id), 'nada confirmado').toEqual([]);
  });
});
