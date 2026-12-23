// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  camposDelCuerpo,
  COLUMNA_DEL_CAMPO,
  contenidoDeLaFila,
  crearEvaluacionSembrada,
  detallesDe,
  leerEvaluaciones,
  resumen,
  sinTablas,
} from '../../utilidades/escenario-evaluaciones';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { type Objeto, type RespuestaApi } from '../../utilidades/inscripciones';
import {
  AHORA_012,
  aprobarPropuesta,
  cuerpoEvaluacion,
  enviarEvaluacion,
  type Escenario041,
  exigirTablasDe041,
  type FilaPropuesta,
  insertarPropuestaEvaluacion,
  leerPropuestas,
  sembrarEscenario041,
  sesiones041,
} from '../../utilidades/propuestas-041';

// Criterios 12 y 13 (críticos, D-43): la evaluación del entrenador queda pendiente y cada versión es una propuesta nueva.
//   - 12: el `PUT` de `/api/mis-alumnos/{id}/evaluacion` (cuerpo y validaciones de la 013, D-32) para cualquier alumno visible crea la propuesta `PENDIENTE` de (alumno, M, E1) y responde 200 con
//     `{ evaluacion: { mes, …campos, actualizadaEn, estado } }`; no toca `evaluaciones`, el nivel ni nada más, ni audita; otro mes es 409 `MES_CAMBIO`; no hay forma de escribir la de otro entrenador ni de confirmar la propia.
//   - 13: un `PUT` distinto pasa la pendiente a `REEMPLAZADA` y crea otra con otro id; con el mismo contenido que la pendiente, o que la confirmada si no hay pendiente, responde 200 sin escribir.
//   Las concurrencias del criterio 13 están en `evaluacion-concurrencia-041.test.ts`.
// Lecturas estrictas elegidas: «sin escribir» es que la instantánea de todas las tablas de A y B no cambia; sin pendiente y con el mismo contenido que la confirmada, la respuesta lleva `estado: 'CONFIRMADA'` y la `actualizadaEn` de la confirmada; con la pendiente, `estado: 'PENDIENTE'` y la `actualizadaEn` de cuando se escribió.
//   El mes en curso es noviembre de 2026 (reloj en el 15/11 a las 10:00 de Lima).

const CLAVES_DE_LA_EVALUACION = [...Object.keys(COLUMNA_DEL_CAMPO), 'mes', 'actualizadaEn', 'estado'].sort();
const MAS_TARDE = enLima('2026-11-20', '09:00');

describe('la evaluación queda pendiente (criterios 12 y 13)', () => {
  let ctx: AppCarnet;
  let esc: Escenario041;
  let s: ReturnType<typeof sesiones041>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await sembrarEscenario041(ctx);
    s = sesiones041(ctx, esc);
    await exigirTablasDe041();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
  const propuestasDe = (alumnoId: string, entrenadorId?: string) =>
    leerPropuestas(A(), { alumnoId, ...(entrenadorId ? { entrenadorId } : {}) });
  const pendientesDe = async (alumnoId: string) =>
    (await propuestasDe(alumnoId)).filter((fila) => fila.estado === 'PENDIENTE');
  const contenidoDe = (fila: FilaPropuesta) => contenidoDeLaFila(fila);
  const evaluacionDe = (respuesta: RespuestaApi) => {
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body!['evaluacion'] as Objeto;
  };

  /** Una fila de `evaluaciones` (lo confirmado) con el contenido del cuerpo. */
  async function confirmada(alumnoId: string, entrenadorId: string, cuerpo: Objeto, sobre: Objeto = {}): Promise<void> {
    const columnas = Object.fromEntries(
      Object.entries(COLUMNA_DEL_CAMPO).map(([campo, columna]) => [columna, cuerpo[campo] ?? null]),
    );
    await crearEvaluacionSembrada(A(), { alumnoId, entrenadorId }, { ...columnas, ...sobre });
  }

  describe('criterio 12: el PUT crea una propuesta PENDIENTE', () => {
    it('criterio 12: responde 200 con la evaluación en PENDIENTE (claves exactas) y solo cambia propuestas_evaluacion: ni evaluaciones, ni el nivel, ni la auditoría', async () => {
      const antes = await instantanea();
      const cuerpo = cuerpoEvaluacion({ observaciones: '  Mejoró la patada  ' });

      const respuesta = await enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId, cuerpo);

      const evaluacion = evaluacionDe(respuesta);
      expect(Object.keys(respuesta.body!)).toEqual(['evaluacion']);
      expect(Object.keys(evaluacion).sort()).toEqual(CLAVES_DE_LA_EVALUACION);
      expect(evaluacion).toMatchObject({
        ...camposDelCuerpo({ ...cuerpo, observaciones: 'Mejoró la patada' }),
        mes: '2026-11',
        actualizadaEn: AHORA_012.toISOString(),
        estado: 'PENDIENTE',
      });
      const despues = await instantanea();
      expect(sinTablas(despues, ['propuestas_evaluacion'])).toEqual(sinTablas(antes, ['propuestas_evaluacion']));
      const filas = await propuestasDe(esc.x1.alumnoId);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({
        entrenador_id: esc.E1.id,
        anio: 2026,
        mes: 11,
        estado: 'PENDIENTE',
        resuelta_por: null,
        resuelta_en: null,
        motivo_rechazo: null,
      });
      expect(filas[0]!.creado_en.toISOString()).toBe(AHORA_012.toISOString());
      expect(contenidoDe(filas[0]!)).toEqual(camposDelCuerpo({ ...cuerpo, observaciones: 'Mejoró la patada' }));
    });

    it.each(['x2', 'sinEntrenador', 'vencido'] as const)(
      'criterio 12: también para %s (un alumno visible que no es de sus clases): 200 y la propuesta es de E1',
      async (cual) => {
        const respuesta = await enviarEvaluacion(ctx, s.e1, esc[cual].alumnoId);

        expect(evaluacionDe(respuesta)['estado']).toBe('PENDIENTE');
        const filas = await propuestasDe(esc[cual].alumnoId);
        expect(filas.map((fila) => [fila.entrenador_id, fila.estado])).toEqual([[esc.E1.id, 'PENDIENTE']]);
        expect(await leerEvaluaciones(A())).toEqual([]);
      },
    );

    it('criterio 12: para un CLIENTE, un INACTIVO, un alumno de B, uno que no existe o un id que no es UUID responde 404 NO_ENCONTRADO sin escribir', async () => {
      const antes = await instantanea();
      const ids = [esc.cliente.alumnoId, esc.inactivo.alumnoId, esc.xB.alumnoId, randomUUID(), 'no-es-uuid'];

      for (const id of ids) {
        const respuesta = await enviarEvaluacion(ctx, s.e1, id);
        expect(resumen(respuesta), id).toEqual([404, 'NO_ENCONTRADO']);
      }

      expect(await instantanea()).toEqual(antes);
    });

    it.each(['2026-10', '2026-12', '2025-11'])(
      'criterio 12: con mes %s responde 409 MES_CAMBIO con el mes en curso y no escribe, tampoco para quien no es de sus clases',
      async (mes) => {
        const antes = await instantanea();

        for (const alumnoId of [esc.x1.alumnoId, esc.x2.alumnoId]) {
          const respuesta = await enviarEvaluacion(ctx, s.e1, alumnoId, cuerpoEvaluacion({ mes }));
          expect(resumen(respuesta)).toEqual([409, 'MES_CAMBIO']);
          expect(detallesDe(respuesta)).toMatchObject({ mes: '2026-11' });
        }

        expect(await instantanea()).toEqual(antes);
      },
    );

    it.each([
      ['entrenadorId', () => ({ entrenadorId: esc.E2.id })],
      ['alumnoId', () => ({ alumnoId: esc.x2.alumnoId })],
      ['academiaId', () => ({ academiaId: esc.e.B.id })],
      ['anio', () => ({ anio: 2026 })],
      ['id', () => ({ id: randomUUID() })],
      ['estado', () => ({ estado: 'CONFIRMADA' })],
      ['resueltaPor', () => ({ resueltaPor: esc.E1.id })],
    ])(
      'criterio 12: un cuerpo con %s de más responde 400 SOLICITUD_INVALIDA y no escribe (no hay forma de escribir la de otro ni de darla por confirmada)',
      async (_clave, sobre) => {
        const antes = await instantanea();

        const respuesta = await enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId, cuerpoEvaluacion(sobre()));

        expect(resumen(respuesta)).toEqual([400, 'SOLICITUD_INVALIDA']);
        expect(await instantanea()).toEqual(antes);
      },
    );

    it.each([
      [
        'los nueve campos en null',
        {
          crol: null,
          espalda: null,
          resistencia: null,
          respiracion: null,
          tiempo25m: null,
          tiempo50m: null,
          observaciones: null,
        },
      ],
      ['el de 50 m no mayor que el de 25 m', { tiempo25m: 4000, tiempo50m: 4000 }],
      ['las observaciones con un salto de línea', { observaciones: 'Una\nDos' }],
      ['un tiempo de 99 centésimas', { tiempo25m: 99 }],
    ])('criterio 12: las validaciones de hoy siguen: %s es 400 y no escribe', async (_nombre, sobre) => {
      const antes = await instantanea();

      const respuesta = await enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId, cuerpoEvaluacion(sobre));

      expect(resumen(respuesta)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await instantanea()).toEqual(antes);
    });

    it('criterio 12: el PUT de E2 crea la suya y no toca la pendiente de E1: cada una es de quien la escribió', async () => {
      await enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId, cuerpoEvaluacion({ observaciones: 'Lo de E1' }));
      const deE1 = await propuestasDe(esc.x1.alumnoId, esc.E1.id);

      const respuesta = await enviarEvaluacion(
        ctx,
        s.e2,
        esc.x1.alumnoId,
        cuerpoEvaluacion({ observaciones: 'Lo de E2' }),
      );

      expect(evaluacionDe(respuesta)['observaciones']).toBe('Lo de E2');
      expect(await propuestasDe(esc.x1.alumnoId, esc.E1.id)).toEqual(deE1);
      expect((await pendientesDe(esc.x1.alumnoId)).map((fila) => fila.entrenador_id).sort()).toEqual(
        [esc.E1.id, esc.E2.id].sort(),
      );
    });

    it('criterio 12: el entrenador no puede confirmar la suya: 403 SIN_PERMISO y sigue PENDIENTE, sin fila en evaluaciones', async () => {
      await enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId);
      const [propuesta] = await propuestasDe(esc.x1.alumnoId);
      expect(propuesta, 'el PUT dejó una propuesta').toBeDefined();
      const antes = await instantanea();

      const respuesta = await aprobarPropuesta(ctx, s.e1, 'evaluaciones', propuesta!.id);

      expect(resumen(respuesta)).toEqual([403, 'SIN_PERMISO']);
      expect(await instantanea()).toEqual(antes);
    });
  });

  describe('criterio 13: otra versión reemplaza a la pendiente', () => {
    const BASE = () => cuerpoEvaluacion();

    it.each([
      ['crol', { crol: 'AVANZADO' }],
      ['espalda', { espalda: null }],
      ['pecho', { pecho: 'BASICO' }],
      ['mariposa', { mariposa: 'BASICO' }],
      ['resistencia', { resistencia: 'AVANZADO' }],
      ['respiracion', { respiracion: 'AVANZADO' }],
      ['tiempo25m', { tiempo25m: 1846 }],
      ['tiempo50m', { tiempo50m: null }],
      ['observaciones', { observaciones: 'Otra observación' }],
    ])(
      'criterio 13: si solo cambia %s, la pendiente pasa a REEMPLAZADA sin cambiar su contenido y se crea otra con otro id',
      async (_campo, cambio) => {
        await enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId, BASE());
        const [primera] = await propuestasDe(esc.x1.alumnoId);
        const cuerpo = cuerpoEvaluacion(cambio);

        const respuesta = await enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId, cuerpo);

        expect(evaluacionDe(respuesta)['estado']).toBe('PENDIENTE');
        const filas = await propuestasDe(esc.x1.alumnoId);
        expect(filas).toHaveLength(2);
        const vieja = filas.find((fila) => fila.id === primera!.id)!;
        const nueva = filas.find((fila) => fila.id !== primera!.id)!;
        expect(vieja.estado).toBe('REEMPLAZADA');
        expect(contenidoDe(vieja)).toEqual(camposDelCuerpo(BASE()));
        expect(nueva.estado).toBe('PENDIENTE');
        expect(contenidoDe(nueva)).toEqual(camposDelCuerpo(cuerpo));
      },
    );

    it('criterio 13: con el mismo contenido que la pendiente responde 200 sin escribir, con la actualizadaEn de cuando se escribió (también con espacios de más en las observaciones)', async () => {
      await enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId, BASE());
      const despues = sesiones041(ctx, esc, MAS_TARDE);
      const antes = await instantanea();

      for (const cuerpo of [BASE(), cuerpoEvaluacion({ observaciones: '  Mejoró la patada en crol  ' })]) {
        const respuesta = await enviarEvaluacion(ctx, despues.e1, esc.x1.alumnoId, cuerpo);
        expect(evaluacionDe(respuesta)).toMatchObject({
          ...camposDelCuerpo(BASE()),
          estado: 'PENDIENTE',
          actualizadaEn: AHORA_012.toISOString(),
        });
      }

      expect(await instantanea()).toEqual(antes);
    });

    it('criterio 13: sin pendiente y con el mismo contenido que la confirmada responde 200 sin escribir (estado CONFIRMADA)', async () => {
      await confirmada(esc.x1.alumnoId, esc.E1.id, BASE(), {
        actualizado_en: new Date('2026-11-05T15:00:00.000Z'),
        creado_en: new Date('2026-11-05T15:00:00.000Z'),
      });
      const antes = await instantanea();

      const respuesta = await enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId, BASE());

      expect(evaluacionDe(respuesta)).toMatchObject({
        ...camposDelCuerpo(BASE()),
        mes: '2026-11',
        estado: 'CONFIRMADA',
        actualizadaEn: '2026-11-05T15:00:00.000Z',
      });
      expect(await instantanea()).toEqual(antes);
    });

    it('criterio 13: con una pendiente distinta de la confirmada, enviar el contenido de la confirmada sí es otra versión (se compara con la pendiente)', async () => {
      await confirmada(esc.x1.alumnoId, esc.E1.id, BASE());
      await enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId, cuerpoEvaluacion({ crol: 'AVANZADO' }));

      const respuesta = await enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId, BASE());

      expect(evaluacionDe(respuesta)['estado']).toBe('PENDIENTE');
      const filas = await propuestasDe(esc.x1.alumnoId);
      expect(filas.map((fila) => fila.estado).sort()).toEqual(['PENDIENTE', 'REEMPLAZADA']);
      expect(contenidoDe((await pendientesDe(esc.x1.alumnoId))[0]!)).toEqual(camposDelCuerpo(BASE()));
    });

    it('criterio 13: volver al contenido de una versión REEMPLAZADA crea una versión nueva', async () => {
      await enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId, BASE());
      await enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId, cuerpoEvaluacion({ crol: 'AVANZADO' }));

      await enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId, BASE());

      const filas = await propuestasDe(esc.x1.alumnoId);
      expect(filas).toHaveLength(3);
      expect(filas.filter((fila) => fila.estado === 'REEMPLAZADA')).toHaveLength(2);
      expect(contenidoDe((await pendientesDe(esc.x1.alumnoId))[0]!)).toEqual(camposDelCuerpo(BASE()));
    });

    it('criterio 13: con el mismo contenido que una RECHAZADA también se crea una pendiente nueva', async () => {
      await insertarPropuestaEvaluacion({
        academiaId: A(),
        alumnoId: esc.x1.alumnoId,
        entrenadorId: esc.E1.id,
        estado: 'RECHAZADA',
        campos: Object.fromEntries(
          Object.entries(COLUMNA_DEL_CAMPO).map(([campo, columna]) => [columna, BASE()[campo] ?? null]),
        ),
      });

      const respuesta = await enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId, BASE());

      expect(evaluacionDe(respuesta)['estado']).toBe('PENDIENTE');
      expect((await propuestasDe(esc.x1.alumnoId)).map((fila) => fila.estado).sort()).toEqual([
        'PENDIENTE',
        'RECHAZADA',
      ]);
    });

    it('criterio 13: la confirmada de E2 o la de E1 de octubre con el mismo contenido no cuentan: se crea la pendiente', async () => {
      await confirmada(esc.x1.alumnoId, esc.E2.id, BASE());
      await confirmada(esc.x1.alumnoId, esc.E1.id, BASE(), { mes: 10 });

      const respuesta = await enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId, BASE());

      expect(evaluacionDe(respuesta)['estado']).toBe('PENDIENTE');
      expect(await propuestasDe(esc.x1.alumnoId, esc.E1.id)).toHaveLength(1);
    });

    it('criterio 13: la pendiente de E2 con el mismo contenido tampoco cuenta ni se reemplaza', async () => {
      await enviarEvaluacion(ctx, s.e2, esc.x1.alumnoId, BASE());
      const deE2 = await propuestasDe(esc.x1.alumnoId, esc.E2.id);

      await enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId, BASE());

      expect(await propuestasDe(esc.x1.alumnoId, esc.E2.id)).toEqual(deE2);
      expect((await propuestasDe(esc.x1.alumnoId, esc.E1.id)).map((fila) => fila.estado)).toEqual(['PENDIENTE']);
    });
  });
});
