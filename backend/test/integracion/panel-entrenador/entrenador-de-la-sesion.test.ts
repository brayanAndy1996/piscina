// spec: 012-panel-entrenador (pruebas protegidas)
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterios 2 y 5; D-43, punto 16): la ficha de un alumno de otro entrenador pasa de 404 a 200 con `clases: []` (con los mismos agregados, idéntica); su asistencia sigue en 404. El 404 de la ficha se comprueba ahora con un alumno de B).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  conParametro,
  type EscenarioDelEntrenador,
  fichaDelEntrenadorDe,
  prepararEscenarioDelEntrenador,
  RUTA_MI_HORARIO,
  rutaMiAlumno,
  rutaMiAsistencia,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { codigoDe, type RespuestaCruda, pedirCrudo } from '../../utilidades/escenario-panel';

// Criterio 3 (crítico, RN-18, D-23): el entrenador sale de la sesión. `GET /api/mi-horario` no recibe ningún id. Con la sesión de E1, la respuesta es idéntica (estado y cuerpo) con y sin `?entrenadorId=`, `?usuarioId=`, `?academiaId=`, `?claseId=`, un cuerpo JSON con esos campos y las cabeceras `X-Usuario-Id`, `X-Entrenador-Id` y `X-Academia-Id` con el id de E2
// o de otra academia. En `GET /api/mis-alumnos/{id}` y `.../asistencias`, esos mismos agregados no cambian la respuesta.
// Lecturas estrictas elegidas: «idéntica» es el mismo estado y el mismo texto del cuerpo; la comparación se hace con las tres rutas y con el alumno de E1 y con el de E2 (que con la sesión de E1 es un 404 también con los agregados que lo hacen pasar por E2: nunca se vuelve visible); el `claseId` es el de la clase de E2 y el de E1; las cabeceras llevan el id de E2, el de la academia B y el de un
// alumno de E2; las dos sesiones (E1 y E2) se prueban, y las respuestas de E1 y de E2 son distintas (no es una comparación vacía).

describe('el entrenador sale de la sesión (criterio 3)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let deE1: AlumnoDeAsistencia;
  let deE2: AlumnoDeAsistencia;
  let deB: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    deE1 = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'DeElenaZq' });
    deE2 = await crearAlumnoDe012(esc, { claseIds: [esc.c2.id], nombres: 'Bruno', apellidos: 'DeZulemaZq' });
    deB = await crearAlumnoDe012(esc, { academia: 'B', claseIds: [esc.e.lunesB.id], nombres: 'Cora' });
  }, 60_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  interface Variante {
    nombre: string;
    ruta: (base: string) => string;
    headers?: Record<string, string>;
    cuerpo?: unknown;
  }

  const variantesDe = (entrenadorAjeno: string, alumnoAjeno: string, claseAjena: string): Variante[] => {
    const cabeceras = {
      'x-usuario-id': entrenadorAjeno,
      'x-entrenador-id': entrenadorAjeno,
      'x-academia-id': esc.e.B.id,
      'x-alumno-id': alumnoAjeno,
    };
    const campos = {
      entrenadorId: entrenadorAjeno,
      usuarioId: entrenadorAjeno,
      academiaId: esc.e.B.id,
      claseId: claseAjena,
    };
    return [
      {
        nombre: '?entrenadorId= el de otro entrenador',
        ruta: (base) => conParametro(base, `entrenadorId=${entrenadorAjeno}`),
      },
      {
        nombre: '?usuarioId= el de otro entrenador',
        ruta: (base) => conParametro(base, `usuarioId=${entrenadorAjeno}`),
      },
      { nombre: '?academiaId= el de B', ruta: (base) => conParametro(base, `academiaId=${esc.e.B.id}`) },
      { nombre: '?claseId= la de otro entrenador', ruta: (base) => conParametro(base, `claseId=${claseAjena}`) },
      {
        nombre: 'todos los parámetros juntos',
        ruta: (base) =>
          conParametro(
            conParametro(
              conParametro(conParametro(base, `entrenadorId=${entrenadorAjeno}`), `usuarioId=${entrenadorAjeno}`),
              `academiaId=${esc.e.B.id}`,
            ),
            `claseId=${claseAjena}`,
          ),
      },
      { nombre: 'un cuerpo JSON con esos campos', ruta: (base) => base, cuerpo: campos },
      {
        nombre: 'las cabeceras X-Usuario-Id, X-Entrenador-Id y X-Academia-Id',
        ruta: (base) => base,
        headers: cabeceras,
      },
      {
        nombre: 'parámetros, cuerpo y cabeceras a la vez',
        ruta: (base) => conParametro(base, `entrenadorId=${entrenadorAjeno}&academiaId=${esc.e.B.id}`),
        headers: cabeceras,
        cuerpo: campos,
      },
    ];
  };

  const pedirVariante = (variante: Variante, base: string, cookie: string): Promise<RespuestaCruda> =>
    pedirCrudo(ctx.app, 'GET', variante.ruta(base), { cookie, headers: variante.headers, cuerpo: variante.cuerpo });

  describe('con la sesión de E1, los agregados con el id de E2 o de B no cambian ninguna respuesta', () => {
    it('GET /api/mi-horario', async () => {
      const base = await pedirCrudo(ctx.app, 'GET', RUTA_MI_HORARIO, { cookie: sesiones.e1 });
      const deOtro = await pedirCrudo(ctx.app, 'GET', RUTA_MI_HORARIO, { cookie: sesiones.e2 });
      expect(base.status, base.texto.slice(0, 300)).toBe(200);
      expect(base.texto, 'las respuestas de E1 y de E2 son distintas').not.toBe(deOtro.texto);
      expect(base.texto).toContain(deE1.alumnoId);
      expect(base.texto).not.toContain(deE2.alumnoId);

      for (const variante of variantesDe(esc.E2.id, deE2.alumnoId, esc.c2.id)) {
        const respuesta = await pedirVariante(variante, RUTA_MI_HORARIO, sesiones.e1);

        expect([respuesta.status, respuesta.texto], variante.nombre).toEqual([200, base.texto]);
      }
    });

    it.each([
      ['GET /api/mis-alumnos/{id}', rutaMiAlumno],
      ['GET /api/mis-alumnos/{id}/asistencias', (id: string) => rutaMiAsistencia(id, '2026-11')],
    ])('%s con un alumno de E1', async (_nombre, ruta) => {
      const base = await pedirCrudo(ctx.app, 'GET', ruta(deE1.alumnoId), { cookie: sesiones.e1 });
      expect(base.status, base.texto.slice(0, 300)).toBe(200);

      for (const variante of variantesDe(esc.E2.id, deE2.alumnoId, esc.c2.id)) {
        const respuesta = await pedirVariante(variante, ruta(deE1.alumnoId), sesiones.e1);

        expect([respuesta.status, respuesta.texto], variante.nombre).toEqual([200, base.texto]);
      }
    });

    it.each([
      ['GET /api/mis-alumnos/{id}', rutaMiAlumno, 200],
      ['GET /api/mis-alumnos/{id}/asistencias', (id: string) => rutaMiAsistencia(id, '2026-11'), 404],
    ] as const)(
      '%s con un alumno de E2 da lo mismo (la ficha, sin clases; la asistencia, 404) aunque la petición diga que es E2, la clase de E2 o la academia',
      async (_nombre, ruta, esperado) => {
        const base = await pedirCrudo(ctx.app, 'GET', ruta(deE2.alumnoId), { cookie: sesiones.e1 });
        expect(base.status, base.texto.slice(0, 200)).toBe(esperado);
        if (esperado === 200) expect(fichaDelEntrenadorDe(base).clases).toEqual([]);
        else expect(codigoDe(base)).toBe('NO_ENCONTRADO');

        for (const variante of variantesDe(esc.E2.id, deE2.alumnoId, esc.c2.id)) {
          const respuesta = await pedirVariante(variante, ruta(deE2.alumnoId), sesiones.e1);

          expect([respuesta.status, respuesta.texto], variante.nombre).toEqual([esperado, base.texto]);
        }
      },
    );

    it('la ficha de un alumno de B sigue en 404 aunque la petición diga la academia B, su entrenador o su clase', async () => {
      for (const variante of variantesDe(esc.E2.id, deB.alumnoId, esc.e.lunesB.id)) {
        const respuesta = await pedirVariante(variante, rutaMiAlumno(deB.alumnoId), sesiones.e1);

        expect([respuesta.status, codigoDe(respuesta)], variante.nombre).toEqual([404, 'NO_ENCONTRADO']);
      }
    });
  });

  describe('con la sesión de E2, los agregados con el id de E1 no cambian ninguna respuesta', () => {
    it('GET /api/mi-horario, y del alumno de E1 E2 solo tiene la ficha sin clases: su asistencia sigue en 404', async () => {
      const base = await pedirCrudo(ctx.app, 'GET', RUTA_MI_HORARIO, { cookie: sesiones.e2 });
      expect(base.status, base.texto.slice(0, 300)).toBe(200);
      expect(base.texto).toContain(deE2.alumnoId);
      expect(base.texto).not.toContain(deE1.alumnoId);

      for (const variante of variantesDe(esc.E1.id, deE1.alumnoId, esc.c1.id)) {
        const respuesta = await pedirVariante(variante, RUTA_MI_HORARIO, sesiones.e2);
        expect([respuesta.status, respuesta.texto], variante.nombre).toEqual([200, base.texto]);

        const ficha = await pedirVariante(variante, rutaMiAlumno(deE1.alumnoId), sesiones.e2);
        expect(fichaDelEntrenadorDe(ficha).clases, `${variante.nombre}: la ficha del alumno de E1`).toEqual([]);
        const ajeno = await pedirVariante(variante, rutaMiAsistencia(deE1.alumnoId, '2026-11'), sesiones.e2);
        expect([ajeno.status, codigoDe(ajeno)], `${variante.nombre}: su asistencia`).toEqual([404, 'NO_ENCONTRADO']);
      }
    });
  });
});
