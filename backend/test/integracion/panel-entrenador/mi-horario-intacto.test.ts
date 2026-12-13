import { miHorarioSchema } from '@aquagestion/contratos';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  CLAVES_DE_LA_CLASE_DEL_HORARIO,
  CLAVES_DEL_ALUMNO_DE_LA_CLASE,
  CLAVES_DEL_HORARIO,
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  horarioDe,
  prepararEscenarioDelEntrenador,
  RUTA_MI_HORARIO,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  AHORA_025B,
  insertarAsistenciaDeLaClase,
  insertarFaltaDeLaClase,
} from '../../utilidades/escenario-asistencia-de-hoy';
import { pedirCrudo } from '../../utilidades/escenario-panel';
import { asistenciaDeHoyDe, pedirAsistenciaDeHoy } from '../../utilidades/lista-alumnos-025b';

// Pruebas no protegidas de la 025b, criterio 37 (DT-9): `miHorarioSchema` y la respuesta de `GET /api/mi-horario` no cambian con la asistencia de hoy: las mismas claves exactas de la 012 (ninguna `asistencia`, `estado` ni
// `horaLlegada`), con y sin asistencias y faltas de hoy, y la misma respuesta antes y después de pedir `GET /api/mi-horario/asistencia-de-hoy`. Las pruebas protegidas de la 012 fijan el resto del contrato.

describe('criterio 37: GET /api/mi-horario intacto', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc, AHORA_025B);
    const llego = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'LlegoZq' });
    const falto = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Beto', apellidos: 'FaltoZq' });
    await insertarAsistenciaDeLaClase(esc, llego, esc.c1.id, { hora: '18:04' });
    await insertarFaltaDeLaClase(esc, falto, esc.c1.id);
  }, 180_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedirHorario = () => pedirCrudo(ctx.app, 'GET', RUTA_MI_HORARIO, { cookie: sesiones.e1 });

  it('miHorarioSchema sigue teniendo exactamente hoy, diaSemanaHoy, mes y clases, y sus clases y alumnos las mismas claves de la 012', () => {
    expect(Object.keys(miHorarioSchema.shape).sort()).toEqual(CLAVES_DEL_HORARIO);
    const clase = miHorarioSchema.shape.clases.element;
    expect(Object.keys(clase.shape).sort()).toEqual(CLAVES_DE_LA_CLASE_DEL_HORARIO);
    expect(Object.keys(clase.shape.alumnos.element.shape).sort()).toEqual(CLAVES_DEL_ALUMNO_DE_LA_CLASE);
  });

  it('la respuesta con asistencias y faltas de hoy trae las mismas claves y ningún dato de la asistencia', async () => {
    const respuesta = await pedirHorario();

    const horario = horarioDe(respuesta);
    expect(Object.keys(horario).sort()).toEqual(CLAVES_DEL_HORARIO);
    const clase = horario.clases.find((una) => una.id === esc.c1.id);
    expect(clase?.alumnos).toHaveLength(2);
    expect(Object.keys(clase ?? {}).sort()).toEqual(CLAVES_DE_LA_CLASE_DEL_HORARIO);
    for (const alumno of clase?.alumnos ?? [])
      expect(Object.keys(alumno).sort()).toEqual(CLAVES_DEL_ALUMNO_DE_LA_CLASE);
    expect(respuesta.texto).not.toMatch(/"(asistencia|estado|horaLlegada|llegada|falta|puntual|tarde)"/i);
    expect(miHorarioSchema.safeParse(respuesta.body).success).toBe(true);
  });

  it('pedir la asistencia de hoy no cambia la respuesta de GET /api/mi-horario (ni al revés)', async () => {
    const antes = await pedirHorario();
    const asistencia = asistenciaDeHoyDe(await pedirAsistenciaDeHoy(ctx.app, sesiones.e1));
    const despues = await pedirHorario();

    expect(asistencia.clases.map((clase) => clase.claseId)).toContain(esc.c1.id);
    expect([despues.status, despues.texto]).toEqual([200, antes.texto]);
    expect(despues.headers['cache-control']).toBe('no-store');
  });
});
