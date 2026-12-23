// spec: 038-cupo-por-hora (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ponerHorario } from '../../utilidades/dia-y-hora';
import {
  type AlumnoDeAsistencia,
  en,
  enLima,
  filaAsistenciaValida,
  insertarAsistencia,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  rutaFichaDelPersonal,
  rutaMiAlumno,
  rutaMiAsistencia,
  RUTA_MI_HORARIO,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { rutaEvaluaciones } from '../../utilidades/escenario-evaluaciones';

// Criterio 11 (crítico, RN-18, 012): un alumno cuyos horarios están todos sin clase no sale en el panel, la ficha, la asistencia de hoy, las evaluaciones ni las fotos de ningún entrenador: 404, como un alumno
// ajeno. Con uno unido a E1 y otro sin clase, E1 ve solo lo de su clase.
// Lecturas elegidas: (1) «404 como un ajeno» es el mismo estado y el mismo cuerpo que para un id que no existe; (2) «ve solo lo de su clase»: en la ficha, sus clases son solo las de E1; en las asistencias y en la
// asistencia de hoy no aparece lo marcado a la hora sin clase. Lunes 16/11/2026: c1 es AVANZADO de 18:00 con E1.

const LUNES = '2026-11-16';
const AL_MEDIODIA = enLima(LUNES, '12:00');

describe('quién ve al alumno sin entrenador (criterio 11)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const get = (cookie: string, ruta: string) => ctx.http.get(ruta, { cookie });

  async function alumnoSinClase(): Promise<AlumnoDeAsistencia> {
    const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
    await ponerHorario(A(), alumno.matriculaId, [{ dia: 1, hora: '07:00', nivel: 'AVANZADO' }]);
    return alumno;
  }

  async function alumnoMixto(): Promise<AlumnoDeAsistencia> {
    const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
    await ponerHorario(A(), alumno.matriculaId, [
      { dia: 1, hora: '07:00', nivel: 'AVANZADO' },
      { dia: 1, hora: '18:00', nivel: 'AVANZADO' },
    ]);
    return alumno;
  }

  const rutasDelAlumno = (id: string): [string, string][] => [
    ['la ficha', rutaMiAlumno(id)],
    ['las asistencias', rutaMiAsistencia(id, '2026-11')],
    ['las evaluaciones', rutaEvaluaciones(id)],
    ['las fotos', `/api/multimedia/alumnos/${id}`],
  ];

  it('criterio 11: para E1, E2 y E3, la ficha, las asistencias, las evaluaciones y las fotos de un alumno sin clase son 404 iguales a las de uno que no existe', async () => {
    const alumno = await alumnoSinClase();
    const s = sesionesDe012(ctx, esc, AL_MEDIODIA);
    const inexistente = randomUUID();

    for (const cookie of [s.e1, s.e2, s.e3]) {
      const ajenas = rutasDelAlumno(inexistente);
      for (const [indice, [nombre, ruta]] of rutasDelAlumno(alumno.alumnoId).entries()) {
        const respuesta = await get(cookie, ruta);
        const deNadie = await get(cookie, (ajenas[indice] as [string, string])[1]);

        expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 300)}`).toBe(404);
        expect([respuesta.status, respuesta.texto], nombre).toEqual([deNadie.status, deNadie.texto]);
      }
    }
  });

  it('criterio 11: no sale en el horario, en la asistencia de hoy ni en los cierres de ningún entrenador', async () => {
    const alumno = await alumnoSinClase();
    await sembrarCierre(esc, { fecha: '2026-11-23', todoElDia: true });
    const s = sesionesDe012(ctx, esc, AL_MEDIODIA);

    for (const cookie of [s.e1, s.e2, s.e3]) {
      for (const ruta of [RUTA_MI_HORARIO, `${RUTA_MI_HORARIO}/asistencia-de-hoy`, `${RUTA_MI_HORARIO}/cierres`]) {
        const respuesta = await get(cookie, ruta);
        expect(respuesta.status, `${ruta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
        expect(respuesta.texto, ruta).not.toContain(alumno.alumnoId);
        expect(respuesta.texto, ruta).not.toContain('07:00');
      }
    }
  });

  it('criterio 11 (control): la secretaria sí ve su ficha', async () => {
    const alumno = await alumnoSinClase();

    const respuesta = await get(en(ctx, esc, AL_MEDIODIA).secretaria, rutaFichaDelPersonal(alumno.alumnoId));

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
  });

  describe('con un horario unido a E1 y otro sin clase', () => {
    it('criterio 11: E1 lo ve solo en su clase, y en la ficha solo con su clase; E2 sigue en 404', async () => {
      const alumno = await alumnoMixto();
      const s = sesionesDe012(ctx, esc, AL_MEDIODIA);

      const horario = await get(s.e1, RUTA_MI_HORARIO);
      const clases = horario.body?.['clases'] as { id: string; alumnos: { id: string }[] }[];
      expect(clases.filter((c) => c.alumnos.some((a) => a.id === alumno.alumnoId)).map((c) => c.id)).toEqual([
        esc.c1.id,
      ]);
      const ficha = await get(s.e1, rutaMiAlumno(alumno.alumnoId));
      expect(ficha.status, ficha.texto.slice(0, 300)).toBe(200);
      expect((ficha.body?.['clases'] as { id: string }[]).map((c) => c.id)).toEqual([esc.c1.id]);
      expect(ficha.texto).not.toContain('07:00');
      expect((await get(s.e2, rutaMiAlumno(alumno.alumnoId))).status).toBe(404);
    });

    it('criterio 11: lo marcado a la hora sin clase no aparece en las asistencias de E1 ni en su asistencia de hoy', async () => {
      const alumno = await alumnoMixto();
      await insertarAsistencia(
        'propietario',
        A(),
        filaAsistenciaValida(
          {
            alumnoId: alumno.alumnoId,
            matriculaId: alumno.matriculaId,
            claseId: esc.c1.id,
            usuarioId: esc.e.secretariaA.id,
          },
          {
            clase_id: null,
            nivel: 'AVANZADO',
            hora_inicio: '07:00',
            llegada_en: enLima(LUNES, '07:05'),
            registrado_en: enLima(LUNES, '07:05'),
          },
        ),
      );
      const s = sesionesDe012(ctx, esc, enLima(LUNES, '18:10'));

      const asistencias = await get(s.e1, rutaMiAsistencia(alumno.alumnoId, '2026-11'));
      const hoy = await get(s.e1, `${RUTA_MI_HORARIO}/asistencia-de-hoy`);

      expect(asistencias.status, asistencias.texto.slice(0, 300)).toBe(200);
      expect(asistencias.body?.['registros']).toEqual([]);
      const clases = hoy.body?.['clases'] as { claseId: string; alumnos: { alumnoId?: string; estado: string }[] }[];
      const deC1 = clases.find((c) => c.claseId === esc.c1.id);
      expect(deC1?.alumnos.map((a) => a.estado)).toEqual(['SIN_REGISTRO']);
    });
  });
});
