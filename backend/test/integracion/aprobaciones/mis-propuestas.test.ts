import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { crearEvaluacionSembrada, crearRecomendacionPendiente } from '../../utilidades/escenario-evaluaciones';
import {
  AHORA_012,
  buscarAlumnos,
  type Escenario041,
  insertarComentario,
  insertarPropuestaEvaluacion,
  leerEvaluaciones041,
  leerMisPropuestas,
  sembrarEscenario041,
  sesiones041,
} from '../../utilidades/propuestas-041';

// Criterio 29 de la 041a (prueba obligatoria): «Mis propuestas» da al entrenador lo suyo de cualquier alumno visible (lo pendiente y lo rechazado de los últimos 30 días), del más nuevo al más antiguo, como mucho 100.
// Además, dos detalles de implementación: la evaluación de ejemplo sin propuesta se ve como confirmada (decisión del orquestador) y el buscador no ignora las palabras de más.

interface Propuesta {
  id: string;
  tipo: string;
  alumno: { id: string; nombres: string; apellidos: string };
  estado: string;
  motivoRechazo: string | null;
  creadaEn: string;
  resueltaEn: string | null;
}

describe('«Mis propuestas» (criterio 29 de la 041a)', () => {
  let ctx: AppCarnet;
  let esc: Escenario041;
  let s: ReturnType<typeof sesiones041>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await sembrarEscenario041(ctx);
    s = sesiones041(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const deE1 = (alumnoId: string) => ({ academiaId: A(), alumnoId, entrenadorId: esc.E1.id });
  const propuestasDeE1 = async (): Promise<Propuesta[]> => {
    const respuesta = await leerMisPropuestas(ctx, s.e1);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(Object.keys(respuesta.body ?? {})).toEqual(['propuestas']);
    return respuesta.body!['propuestas'] as Propuesta[];
  };
  const hora = (dia: number) => enLima(`2026-11-${String(dia).padStart(2, '0')}`, '09:00');

  it('trae lo pendiente y lo rechazado de los tres tipos, del más nuevo al más antiguo, con el alumno, el estado y el motivo', async () => {
    const comentario = await insertarComentario({ ...deE1(esc.x2.alumnoId), creadoEn: hora(10) });
    const evaluacion = await insertarPropuestaEvaluacion({
      ...deE1(esc.x1.alumnoId),
      estado: 'RECHAZADA',
      motivoRechazo: 'Falta medir el tiempo',
      creadoEn: hora(11),
    });
    const nivel = await crearRecomendacionPendiente(A(), deE1(esc.vencido.alumnoId), {
      creado_en: hora(12),
      actualizado_en: hora(12),
    });

    const propuestas = await propuestasDeE1();

    expect(propuestas.map((una) => [una.id, una.tipo, una.estado, una.motivoRechazo])).toEqual([
      [nivel, 'NIVEL', 'PENDIENTE', null],
      [evaluacion, 'EVALUACION', 'RECHAZADA', 'Falta medir el tiempo'],
      [comentario, 'COMENTARIO', 'PENDIENTE', null],
    ]);
    expect(propuestas[2]?.alumno).toEqual({ id: esc.x2.alumnoId, nombres: 'Xavier', apellidos: 'Segunda Zq' });
    expect(propuestas[1]?.resueltaEn).not.toBeNull();
    expect(propuestas[0]?.resueltaEn).toBeNull();
    expect(Object.keys(propuestas[0]!).sort()).toEqual(
      ['alumno', 'creadaEn', 'estado', 'id', 'motivoRechazo', 'resueltaEn', 'tipo'].sort(),
    );
  });

  it('no trae lo confirmado, lo reemplazado, lo anulado, lo de otro entrenador, lo de un alumno que ya no es visible ni lo rechazado hace más de 30 días', async () => {
    for (const estado of ['CONFIRMADA', 'REEMPLAZADA'] as const) {
      await insertarPropuestaEvaluacion({ ...deE1(esc.x1.alumnoId), estado });
    }
    for (const estado of ['CONFIRMADA', 'ANULADA'] as const) {
      await insertarComentario({ ...deE1(esc.x1.alumnoId), estado });
    }
    await insertarComentario({ academiaId: A(), alumnoId: esc.x1.alumnoId, entrenadorId: esc.E2.id });
    await insertarComentario(deE1(esc.x2.alumnoId));
    await cambiarAlumno(A(), esc.x2.alumnoId, { estado: 'INACTIVO' });
    // Rechazada justo antes y justo después del límite de 30 días (el reloj está en el 15/11 a las 10:00 de Lima).
    const limite = new Date(AHORA_012.getTime() - 30 * 24 * 60 * 60 * 1000);
    await insertarComentario({
      ...deE1(esc.vencido.alumnoId),
      estado: 'RECHAZADA',
      creadoEn: new Date(limite.getTime() - 60 * 60 * 1000),
      resueltaEn: new Date(limite.getTime() - 1),
      texto: 'Rechazado hace mucho',
    });
    const reciente = await insertarComentario({
      ...deE1(esc.sinEntrenador.alumnoId),
      estado: 'RECHAZADA',
      creadoEn: new Date(limite.getTime() - 60 * 60 * 1000),
      resueltaEn: limite,
    });

    expect((await propuestasDeE1()).map((una) => una.id)).toEqual([reciente]);
  });

  it('como mucho 100', async () => {
    for (let n = 0; n < 101; n++) {
      await insertarComentario({ ...deE1(esc.x1.alumnoId), creadoEn: new Date(hora(1).getTime() + n * 1000) });
    }

    expect(await propuestasDeE1()).toHaveLength(100);
  }, 60_000);

  it('la evaluación de ejemplo sin propuesta (anterior a la 041a) se ve como la suya, CONFIRMADA y sin motivo', async () => {
    await crearEvaluacionSembrada(A(), deE1(esc.x1.alumnoId), { observaciones: 'DeAntesZq' });

    const respuesta = await leerEvaluaciones041(ctx, s.e1, esc.x1.alumnoId);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(respuesta.body?.['miEvaluacionDelMes']).toMatchObject({
      estado: 'CONFIRMADA',
      motivoRechazo: null,
      observaciones: 'DeAntesZq',
    });
  });

  it('en el buscador cuentan todas las palabras, también a partir de la sexta: no lista a casi todos', async () => {
    const respuesta = await buscarAlumnos(ctx, s.e1, 'a a a a a zzzzz');

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(respuesta.body).toEqual({ alumnos: [], hayMas: false });
  });
});
