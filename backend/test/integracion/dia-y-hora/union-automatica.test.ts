// spec: 038-cupo-por-hora (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 38; D-43 punto 9, aprobada por Bryan el 22/12/2026): `GET /api/clases/ocupacion` trae los inscritos en `clases`.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  filasDelHorario,
  type Nivel,
  ponerHorario,
  sembrarMatriculaDeDiciembre,
  vistaDe,
} from '../../utilidades/dia-y-hora';
import {
  type AlumnoDeAsistencia,
  cambiarMatricula,
  crearAlumnoDeAsistencia,
  en,
  type EscenarioDeAsistencia,
  prepararEscenarioDeAsistencia,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { AHORA_007 } from '../../utilidades/escenario-pagos';
import type { Objeto, RespuestaApi } from '../../utilidades/inscripciones';
import { crearClaseDePrueba, crearEntrenadorDePrueba, cuerpoClase } from '../../utilidades/planes-clases';
import { cookieDeUsuario, type UsuarioDePrueba } from '../../utilidades/usuarios';

// Criterios 3 y 4 (críticos, P4, RN-18): un alumno BASICO con el lunes 07:00 sin clase se une solo a la clase cuando existe, sin que nada escriba en su matrícula (se lee por `GET /api/mensualidades` y por el
// horario del entrenador); y la clase cuenta como inscritos suyos a las matrículas unidas desde el mes en curso, no a un horario sin entrenador de un mes que no cubre.
// Lecturas elegidas: (1) «sale sin entrenador» se lee en el listado de mensualidades como `id: null` (criterio 12); (2) «sin escribir en la matrícula» = ni las filas del horario ni `matriculas.actualizado_en` cambian.

interface ClaseDeListado {
  id: string | null;
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
}

describe('la clase se une sola al horario (criterios 3 y 4)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let E1: UsuarioDePrueba;
  let E2: UsuarioDePrueba;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_007);
    esc = await prepararEscenarioDeAsistencia(ctx);
    E1 = await crearEntrenadorDePrueba(esc.e.A.id, { nombres: 'Elena', apellidos: 'Uno' });
    E2 = await crearEntrenadorDePrueba(esc.e.A.id, { nombres: 'Zulema', apellidos: 'Dos' });
    alumno = await crearAlumnoDeAsistencia(ctx, esc);
    await ponerHorario(esc.e.A.id, alumno.matriculaId, [{ dia: 1, hora: '07:00' }]);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const admin = () => en(ctx, esc, AHORA_007).admin;

  const exigir = (respuesta: Pick<RespuestaApi, 'status' | 'texto'>, estado: number) =>
    expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(estado);

  async function crearClase(sobre: Objeto = {}): Promise<string> {
    const respuesta = await ctx.http.post(
      '/api/clases',
      cuerpoClase(E1.id, { diaSemana: 1, horaInicio: '07:00', ...sobre }),
      { cookie: admin() },
    );
    exigir(respuesta, 201);
    return (respuesta.body?.['clase'] as { id: string }).id;
  }

  const patch = (claseId: string, cuerpo: Objeto) =>
    ctx.http.enviar('PATCH', `/api/clases/${claseId}`, { cuerpo, cookie: admin() });

  /** El horario del alumno en `GET /api/mensualidades?mes=`. */
  async function horarioEnElListado(mes: string, alumnoId = alumno.alumnoId): Promise<ClaseDeListado[]> {
    const respuesta = await ctx.http.get(`/api/mensualidades?mes=${mes}`, { cookie: admin() });
    exigir(respuesta, 200);
    const filas = respuesta.body?.['alumnos'] as { alumnoId: string; mensualidad: { clases: ClaseDeListado[] } }[];
    const fila = filas.find((f) => f.alumnoId === alumnoId);
    expect(fila, `el alumno sale en el listado de ${mes}`).toBeDefined();
    return (fila as (typeof filas)[number]).mensualidad.clases;
  }

  const lunes07 = (id: string | null): ClaseDeListado[] => [
    { id, diaSemana: 1, horaInicio: '07:00', horaFin: '08:00' },
  ];

  /** Los ids de clase donde el entrenador ve al alumno en `GET /api/mi-horario`. */
  async function clasesDondeLoVe(entrenador: UsuarioDePrueba, alumnoId = alumno.alumnoId): Promise<string[]> {
    const respuesta = await ctx.http.get('/api/mi-horario', { cookie: cookieDeUsuario(entrenador, AHORA_007) });
    exigir(respuesta, 200);
    const clases = respuesta.body?.['clases'] as { id: string; alumnos: { id: string }[] }[];
    return clases.filter((c) => c.alumnos.some((a) => a.id === alumnoId)).map((c) => c.id);
  }

  async function loDeLaMatricula(matriculaId = alumno.matriculaId): Promise<string> {
    const { rows } = await ejecutarComo(
      'propietario',
      'SELECT actualizado_en FROM matriculas WHERE id = $1::uuid',
      [matriculaId],
      { academiaId: A() },
    );
    return JSON.stringify([await filasDelHorario(A(), matriculaId), rows]);
  }

  it('criterio 3 (punto de partida): sin clase, el listado trae el lunes 07:00 con id null y ningún entrenador lo ve', async () => {
    expect(await horarioEnElListado('2026-11')).toEqual(lunes07(null));
    expect(await clasesDondeLoVe(E1)).toEqual([]);
    expect((await vistaDe(A(), alumno.matriculaId))[0]?.clase_id).toBeNull();
  });

  it('criterio 3 a: al crear la clase BASICO del lunes 07:00 con E1, la siguiente lectura lo muestra con ella y E1 lo ve entre sus alumnos, sin escribir en la matrícula', async () => {
    const antes = await loDeLaMatricula();

    const claseId = await crearClase();

    expect(await horarioEnElListado('2026-11')).toEqual(lunes07(claseId));
    expect(await clasesDondeLoVe(E1)).toEqual([claseId]);
    expect((await vistaDe(A(), alumno.matriculaId))[0]).toMatchObject({ clase_id: claseId, entrenador_id: E1.id });
    expect(await loDeLaMatricula()).toBe(antes);
  });

  it.each([
    ['de nivel INTERMEDIO', { nivel: 'INTERMEDIO' }],
    ['de otro día (martes)', { diaSemana: 2 }],
    ['de otra hora (06:00)', { horaInicio: '06:00' }],
    ['vigente solo desde el mes siguiente', { vigenciaInicio: '2026-12' }],
  ])('criterio 3 b: una clase %s no lo une: sigue sin entrenador en noviembre', async (_nombre, sobre) => {
    await crearClase(sobre);

    expect(await horarioEnElListado('2026-11')).toEqual(lunes07(null));
    expect(await clasesDondeLoVe(E1)).toEqual([]);
  });

  it('criterio 3 c: el PATCH que cambia el entrenador de E1 a E2 pasa al alumno a E2', async () => {
    const claseId = await crearClase();

    exigir(await patch(claseId, { entrenadorId: E2.id }), 200);

    expect(await clasesDondeLoVe(E1)).toEqual([]);
    expect(await clasesDondeLoVe(E2)).toEqual([claseId]);
    expect(await horarioEnElListado('2026-11')).toEqual(lunes07(claseId));
  });

  it('criterio 3 d y e: con la clase vigente solo en noviembre, diciembre sale sin entrenador; al ampliar la vigencia a diciembre se une', async () => {
    const diciembre = await sembrarMatriculaDeDiciembre(A(), alumno.alumnoId, esc.e.plan.id);
    await ponerHorario(A(), diciembre, [{ dia: 1, hora: '07:00' }]);
    const claseId = await crearClase({ vigenciaInicio: '2026-11', vigenciaFin: '2026-11' });

    expect((await vistaDe(A(), alumno.matriculaId))[0]?.clase_id).toBe(claseId);
    expect((await vistaDe(A(), diciembre))[0]?.clase_id).toBeNull();
    const antes = await loDeLaMatricula(diciembre);

    exigir(await patch(claseId, { vigenciaFin: '2026-12' }), 200);

    expect((await vistaDe(A(), diciembre))[0]?.clase_id).toBe(claseId);
    expect(await loDeLaMatricula(diciembre)).toBe(antes);
  });

  it('criterio 3 e: una clase inactiva de ese bloque no se une y, al reactivarla, sí', async () => {
    const inactiva = await crearClaseDePrueba(A(), E1.id, { dia_semana: 1, hora_inicio: '07:00', activo: false });
    expect(await horarioEnElListado('2026-11')).toEqual(lunes07(null));

    exigir(await patch(inactiva.id, { activo: true }), 200);

    expect(await horarioEnElListado('2026-11')).toEqual(lunes07(inactiva.id));
    expect(await clasesDondeLoVe(E1)).toEqual([inactiva.id]);
  });

  it('criterio 3: el nivel que decide es el de la fila del horario, no el del alumno de hoy', async () => {
    await cambiarAlumno(A(), alumno.alumnoId, { nivel: 'INTERMEDIO' });

    const claseId = await crearClase();

    expect(await horarioEnElListado('2026-11')).toEqual(lunes07(claseId));
  });

  describe('criterio 4: los inscritos de una clase son las matrículas unidas a ella desde el mes en curso', () => {
    const inscritos = async (claseId: string): Promise<number | undefined> => {
      const respuesta = await ctx.http.get('/api/clases/ocupacion', { cookie: admin() });
      exigir(respuesta, 200);
      return (respuesta.body?.['clases'] as { claseId: string; inscritos: number }[]).find((o) => o.claseId === claseId)
        ?.inscritos;
    };

    const rechazo = (respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>, codigo: string) =>
      expect([respuesta.status, respuesta.body?.['codigo']], respuesta.texto.slice(0, 400)).toEqual([409, codigo]);

    it('criterio 4: la clase creada cuenta al alumno que ya tenía ese día y hora, y no se puede desactivar (409 CLASE_CON_INSCRITOS)', async () => {
      const claseId = await crearClase();

      expect(await inscritos(claseId)).toBe(1);
      rechazo(await patch(claseId, { activo: false }), 'CLASE_CON_INSCRITOS');
      expect((await vistaDe(A(), alumno.matriculaId))[0]?.clase_id).toBe(claseId);
    });

    it('criterio 4: una vigencia que deja fuera noviembre, con ese inscrito, es 409 VIGENCIA_CON_INSCRITOS con el mes', async () => {
      const claseId = await crearClase();

      const respuesta = await patch(claseId, { vigenciaInicio: '2026-12' });

      rechazo(respuesta, 'VIGENCIA_CON_INSCRITOS');
      expect(respuesta.body?.['detalles']).toEqual({ meses: ['2026-11'] });
    });

    it('criterio 4: un horario de noviembre sin entrenador no es inscrito de una clase que solo cubre diciembre: se puede cambiar su vigencia y desactivarla', async () => {
      const claseId = await crearClase({ vigenciaInicio: '2026-12' });

      expect(await inscritos(claseId)).toBe(0);
      exigir(await patch(claseId, { vigenciaFin: '2027-01' }), 200);
      exigir(await patch(claseId, { activo: false }), 200);
    });

    it.each(['INTERMEDIO', 'AVANZADO'] as Nivel[])(
      'criterio 4: el horario de otro nivel (%s) a la misma hora no es inscrito de la clase BASICO',
      async (nivel) => {
        await ponerHorario(A(), alumno.matriculaId, [{ dia: 1, hora: '07:00', nivel }]);
        const claseId = await crearClase();

        expect(await inscritos(claseId)).toBe(0);
        exigir(await patch(claseId, { activo: false }), 200);
      },
    );

    it('criterio 4: una matrícula FINALIZADA con ese día y hora no impide desactivar la clase', async () => {
      const claseId = await crearClase();
      await cambiarMatricula(A(), alumno.matriculaId, { estado: 'FINALIZADA' });

      expect(await inscritos(claseId)).toBe(0);
      exigir(await patch(claseId, { activo: false }), 200);
    });
  });
});
