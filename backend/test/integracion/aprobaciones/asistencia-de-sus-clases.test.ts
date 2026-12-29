// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  fichaDelEntrenadorDe,
  horarioDe,
  idsDeAlumnosDelHorario,
  RUTA_MI_HORARIO,
  rutaMiAsistencia,
} from '../../utilidades/escenario-entrenador';
import { codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';
import {
  comentar,
  type Escenario041,
  rutaMiAlumno,
  sembrarEscenario041,
  sesiones041,
} from '../../utilidades/propuestas-041';

// 041a, criterio 5 (crítico; D-42, 012 criterios 2 y 19): `GET /api/mis-alumnos/{id}/asistencias`, `GET /api/mi-horario` y lo que cuelga de él responden lo mismo
// que hoy: la asistencia de X2 pedida por E1 es 404 aunque su ficha sea 200. Si el administrador reasigna la clase de X1 a E2, la siguiente petición de E1 da la
// ficha con `clases: []` y la asistencia, 404.

const DEL_HORARIO = [
  RUTA_MI_HORARIO,
  `${RUTA_MI_HORARIO}/clases-particulares`,
  `${RUTA_MI_HORARIO}/cierres`,
  `${RUTA_MI_HORARIO}/recuperaciones`,
  `${RUTA_MI_HORARIO}/asistencia-de-hoy`,
];

describe('la asistencia sigue siendo de sus clases (041a, criterio 5)', () => {
  let ctx: AppCarnet;
  let esc: Escenario041;
  let sesiones: ReturnType<typeof sesiones041>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await sembrarEscenario041(ctx);
    sesiones = sesiones041(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (ruta: string, cookie = sesiones.e1) => pedirCrudo(ctx.app, 'GET', ruta, { cookie });

  it('X1, de su clase: la ficha y la asistencia son 200 (control)', async () => {
    expect((await pedir(rutaMiAlumno(esc.x1.alumnoId))).status).toBe(200);
    expect((await pedir(rutaMiAsistencia(esc.x1.alumnoId))).status).toBe(200);
  });

  it.each([
    ['X2, de la clase de E2', (): string => esc.x2.alumnoId],
    ['el que no tiene entrenador asignado', (): string => esc.sinEntrenador.alumnoId],
    ['el de la mensualidad vencida', (): string => esc.vencido.alumnoId],
  ])('%s: la ficha es 200 y la asistencia sigue en 404, igual que la de un id que no existe', async (_nombre, id) => {
    const ficha = await pedir(rutaMiAlumno(id()));
    expect(fichaDelEntrenadorDe(ficha).clases).toEqual([]);

    const inexistente = await pedir(rutaMiAsistencia(randomUUID()));
    expect([inexistente.status, codigoDe(inexistente)]).toEqual([404, 'NO_ENCONTRADO']);
    for (const mes of [undefined, '2026-11', '2026-10']) {
      const respuesta = await pedir(rutaMiAsistencia(id(), mes));
      expect([respuesta.status, respuesta.texto], String(mes)).toEqual([404, inexistente.texto]);
    }
  });

  it('abrir la ficha de X2 y escribirle un comentario no lo pone en mi horario ni abre su asistencia', async () => {
    const antes: [number, string][] = [];
    for (const ruta of DEL_HORARIO) {
      const respuesta = await pedir(ruta);
      antes.push([respuesta.status, respuesta.texto]);
    }
    expect(antes.map(([estado]) => estado)).toEqual(DEL_HORARIO.map(() => 200));

    expect((await pedir(rutaMiAlumno(esc.x2.alumnoId))).status).toBe(200);
    const comentario = await comentar(ctx, sesiones.e1, esc.x2.alumnoId);
    expect(comentario.status, comentario.texto.slice(0, 300)).toBe(201);

    for (const [indice, ruta] of DEL_HORARIO.entries()) {
      const respuesta = await pedir(ruta);
      expect([respuesta.status, respuesta.texto], ruta).toEqual(antes[indice]);
    }
    const horario = horarioDe(await pedir(RUTA_MI_HORARIO));
    expect(idsDeAlumnosDelHorario(horario)).toEqual([esc.x1.alumnoId]);
    expect((await pedir(rutaMiAsistencia(esc.x2.alumnoId))).status).toBe(404);
  });

  it('si el administrador reasigna las clases de X1 a E2, la siguiente petición de E1 da la ficha con `clases: []` y la asistencia, 404; E2 ve la clase', async () => {
    const antes = fichaDelEntrenadorDe(await pedir(rutaMiAlumno(esc.x1.alumnoId)));
    expect(antes.clases.map((clase) => clase.id)).toEqual([esc.c1.id]);

    await ejecutarComo(
      'propietario',
      'UPDATE clases SET entrenador_id = $3 WHERE academia_id = $1::uuid AND entrenador_id = $2::uuid',
      [esc.e.A.id, esc.E1.id, esc.E2.id],
      { academiaId: esc.e.A.id },
    );

    const despues = await pedir(rutaMiAlumno(esc.x1.alumnoId));
    expect(fichaDelEntrenadorDe(despues).clases).toEqual([]);
    const asistencia = await pedir(rutaMiAsistencia(esc.x1.alumnoId));
    expect([asistencia.status, codigoDe(asistencia)]).toEqual([404, 'NO_ENCONTRADO']);
    expect(idsDeAlumnosDelHorario(horarioDe(await pedir(RUTA_MI_HORARIO)))).toEqual([]);

    const deE2 = fichaDelEntrenadorDe(await pedir(rutaMiAlumno(esc.x1.alumnoId), sesiones.e2));
    expect(deE2.clases.map((clase) => clase.id)).toEqual([esc.c1.id]);
    expect((await pedir(rutaMiAsistencia(esc.x1.alumnoId), sesiones.e2)).status).toBe(200);
  });
});
