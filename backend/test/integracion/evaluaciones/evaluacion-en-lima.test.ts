import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  DICIEMBRE_012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  cuerpoEvaluacion,
  detallesDe,
  evaluacionesDe,
  leerEvaluaciones,
  rutaEvaluacion,
  rutaEvaluaciones,
} from '../../utilidades/escenario-evaluaciones';
import { codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';
import { sembrarMatriculaDelMes } from '../../utilidades/escenario-renovacion';

// Criterio 11 de la 013 (prueba obligatoria, no crítica, RNF-12, DR-4): con `RELOJ` fijo y el proceso en `TZ=Asia/Tokyo` (y en UTC), el 30/11/2026 a las 19:30 de Lima (ya es 1/12 en UTC) `mes: '2026-11'` se acepta y
// `'2026-12'` responde `MES_CAMBIO` con `2026-11`; el 30/11 a las 23:59:59.999 se acepta noviembre; el 1/12 a las 00:00:00.000, noviembre responde `MES_CAMBIO` con `2026-12` y diciembre se acepta solo si el alumno renovó en
// una clase de E1 (si no, 404). `mesEnCurso` de las lecturas sigue la misma regla.
// Lecturas elegidas: el alumno «renovó» tiene noviembre y diciembre `VIGENTE` en c1; el que «no renovó» solo tiene noviembre, así que el 1/12 ya no es de E1 y responde 404 con noviembre y con diciembre.

const ZONA_ORIGINAL = process.env['TZ'];
const LUNES_30_A_LAS_19_30 = enLima('2026-11-30', '19:30');
const LUNES_30_ULTIMO_INSTANTE = enLima('2026-11-30', '23:59:59.999');
const PRIMERO_DE_DICIEMBRE = enLima('2026-12-01', '00:00:00.000');

describe.each(['UTC', 'Asia/Tokyo'])('la evaluación y la zona de Lima, con el proceso en TZ=%s', (zona) => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let renovo: AlumnoDeAsistencia;
  let noRenovo: AlumnoDeAsistencia;

  beforeAll(async () => {
    process.env['TZ'] = zona;
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    process.env['TZ'] = zona;
    esc = await prepararEscenarioDelEntrenador(ctx);
    renovo = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Rita', apellidos: 'RenovoZq' });
    noRenovo = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Nora', apellidos: 'NoRenovoZq' });
    await sembrarMatriculaDelMes(esc.e.A.id, esc.planUno.id, [renovo.alumnoId], [esc.c1.id], DICIEMBRE_012);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const guardar = (instante: Date, alumnoId: string, mes: string) =>
    pedirCrudo(ctx.app, 'PUT', rutaEvaluacion(alumnoId), {
      cookie: sesionesDe012(ctx, esc, instante).e1,
      cuerpo: cuerpoEvaluacion({ mes }),
    });
  const leer = (instante: Date, alumnoId: string) =>
    pedirCrudo(ctx.app, 'GET', rutaEvaluaciones(alumnoId), { cookie: sesionesDe012(ctx, esc, instante).e1 });

  it('el lunes 30/11 a las 19:30 de Lima (ya es 1/12 en UTC): noviembre se acepta y diciembre responde MES_CAMBIO con 2026-11', async () => {
    const diciembre = await guardar(LUNES_30_A_LAS_19_30, renovo.alumnoId, '2026-12');
    const noviembre = await guardar(LUNES_30_A_LAS_19_30, renovo.alumnoId, '2026-11');

    expect([diciembre.status, codigoDe(diciembre)], diciembre.texto.slice(0, 300)).toEqual([409, 'MES_CAMBIO']);
    expect(detallesDe(diciembre)?.['mes']).toBe('2026-11');
    expect(noviembre.status, noviembre.texto.slice(0, 300)).toBe(200);
    const filas = await evaluacionesDe(esc.e.A.id, renovo.alumnoId);
    expect(filas).toHaveLength(1);
    expect(await evaluacionesDe(esc.e.A.id, renovo.alumnoId, 2026, 12), 'nada se guardó en diciembre').toEqual([]);
  });

  it('el lunes 30/11 a las 23:59:59.999 de Lima todavía se acepta noviembre', async () => {
    const respuesta = await guardar(LUNES_30_ULTIMO_INSTANTE, noRenovo.alumnoId, '2026-11');

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(await evaluacionesDe(esc.e.A.id, noRenovo.alumnoId)).toHaveLength(1);
  });

  it('el martes 1/12 a las 00:00:00.000 de Lima, el que renovó: noviembre responde MES_CAMBIO con 2026-12 y diciembre se acepta', async () => {
    const noviembre = await guardar(PRIMERO_DE_DICIEMBRE, renovo.alumnoId, '2026-11');
    const diciembre = await guardar(PRIMERO_DE_DICIEMBRE, renovo.alumnoId, '2026-12');

    expect([noviembre.status, codigoDe(noviembre)], noviembre.texto.slice(0, 300)).toEqual([409, 'MES_CAMBIO']);
    expect(detallesDe(noviembre)?.['mes']).toBe('2026-12');
    expect(diciembre.status, diciembre.texto.slice(0, 300)).toBe(200);
    expect(await evaluacionesDe(esc.e.A.id, renovo.alumnoId, 2026, 11)).toEqual([]);
    expect(await evaluacionesDe(esc.e.A.id, renovo.alumnoId, 2026, 12)).toHaveLength(1);
  });

  it('el martes 1/12 a las 00:00:00.000 de Lima, el que no renovó ya no es de E1: 404 con noviembre y con diciembre, sin escribir', async () => {
    for (const mes of ['2026-11', '2026-12']) {
      const respuesta = await guardar(PRIMERO_DE_DICIEMBRE, noRenovo.alumnoId, mes);

      expect([respuesta.status, codigoDe(respuesta)], `${mes}: ${respuesta.texto.slice(0, 300)}`).toEqual([
        404,
        'NO_ENCONTRADO',
      ]);
    }
    expect(await leerEvaluaciones(esc.e.A.id)).toEqual([]);
  });

  it('mesEnCurso de la lectura sigue la misma regla: 2026-11 el 30/11 a las 23:59:59.999 y 2026-12 el 1/12 a las 00:00:00.000', async () => {
    const antes = await leer(LUNES_30_ULTIMO_INSTANTE, renovo.alumnoId);
    const despues = await leer(PRIMERO_DE_DICIEMBRE, renovo.alumnoId);
    const aLas19_30 = await leer(LUNES_30_A_LAS_19_30, renovo.alumnoId);

    expect(antes.body?.['mesEnCurso']).toBe('2026-11');
    expect(aLas19_30.body?.['mesEnCurso']).toBe('2026-11');
    expect(despues.body?.['mesEnCurso']).toBe('2026-12');
  });

  it('miEvaluacionDelMes es la del mes en curso de Lima: la de noviembre el 30/11 y null el 1/12 (la de diciembre todavía no existe)', async () => {
    expect((await guardar(LUNES_30_A_LAS_19_30, renovo.alumnoId, '2026-11')).status).toBe(200);

    const el30 = await leer(LUNES_30_A_LAS_19_30, renovo.alumnoId);
    const el1 = await leer(PRIMERO_DE_DICIEMBRE, renovo.alumnoId);

    expect(el30.body?.['miEvaluacionDelMes']).toMatchObject({ mes: '2026-11', crol: 'INTERMEDIO' });
    expect(el1.body?.['miEvaluacionDelMes']).toBeNull();
    expect((el1.body?.['evaluaciones'] as unknown[]).length, 'la de noviembre sigue en la lista').toBe(1);
  });
});
