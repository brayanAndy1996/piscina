// spec: 038-cupo-por-hora (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type FilaPedida, ponerHorario } from '../../utilidades/dia-y-hora';
import {
  type AlumnoDeAsistencia,
  cambiarMatricula,
  crearAlumnoDeAsistencia,
  en,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_017,
  detalleCierreApi,
  type Escenario017,
  listarCierresApi,
  LUNES_23,
  MARTES_8_DIC,
  prepararEscenarioDe017,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import { asignarRecuperacionApi, cuerpoRecuperacion } from '../../utilidades/escenario-recuperaciones';
import { cuerpoClase } from '../../utilidades/planes-clases';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Criterio 10 (crítico, RN-33, D-23): el detalle de un cierre suma `horariosSinClase` (`{ nivel, diaSemana, horaInicio, horaFin, alumnos }`) con los horarios sin entrenador afectados; no llevan recuperación hasta que
// exista su clase; al crearla, pasa a `clases` con sus alumnos y se le puede asignar la recuperación. `clasesAfectadas` y `clasesSinRecuperacion` cuentan solo clases. El alumno ve el cierre de su horario sin clase
// con `recuperacion: null`.
// Lecturas elegidas: (1) un grupo por nivel, día y hora; sus `alumnos` tienen la forma de los de una clase (`{ id, nombres, apellidos, pagoPendiente }`); (2) el orden entre grupos no se fija; (3) sin horarios sin
// clase, `horariosSinClase` es `[]`; un cierre anulado también.

interface Grupo {
  nivel: string;
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
  alumnos: { id: string; nombres: string; apellidos: string; pagoPendiente: boolean }[];
}

interface Detalle {
  clases: { id: string; alumnos: { id: string }[]; recuperacion?: unknown }[];
  horariosSinClase: Grupo[];
}

describe('los cierres con horarios sin clase (criterio 10)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_017);
    esc = await prepararEscenarioDe017(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const admin = () => en(ctx, esc, AHORA_017).admin;
  const lunes07: FilaPedida = { dia: 1, hora: '07:00' };

  async function alumnoCon(
    filas: readonly FilaPedida[],
    opciones: Parameters<typeof crearAlumnoDeAsistencia>[2] = {},
  ): Promise<AlumnoDeAsistencia> {
    const alumno = await crearAlumnoDeAsistencia(ctx, esc, opciones);
    await ponerHorario(alumno.academiaId, alumno.matriculaId, filas);
    return alumno;
  }

  async function detalle(cierreId: string): Promise<Detalle> {
    const respuesta = await detalleCierreApi(ctx, admin(), cierreId);
    expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
    return respuesta.body as unknown as Detalle;
  }

  async function resumenEnLaLista(cierreId: string) {
    const respuesta = await listarCierresApi(ctx, admin(), '?desde=2026-11-01&hasta=2026-12-31');
    expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
    const cierre = (
      respuesta.body?.['cierres'] as { id: string; clasesAfectadas: number; clasesSinRecuperacion?: number }[]
    ).find((c) => c.id === cierreId);
    return [cierre?.clasesAfectadas, cierre?.clasesSinRecuperacion];
  }

  const todoElLunes = () => sembrarCierre(esc, { fecha: LUNES_23, todoElDia: true });
  const grupoDe = (grupos: Grupo[], nivel: string, horaInicio: string) =>
    grupos.find((g) => g.nivel === nivel && g.horaInicio === horaInicio);
  const ids = (grupo: Grupo | undefined) => (grupo?.alumnos ?? []).map((a) => a.id).sort();

  it('criterio 10: trae un grupo por nivel, día y hora con sus alumnos, y esos alumnos no salen en `clases`', async () => {
    const basico1 = await alumnoCon([lunes07], { nombres: 'Ana', apellidos: 'Ríos' });
    const basico2 = await alumnoCon([lunes07]);
    const intermedio = await alumnoCon([{ ...lunes07, nivel: 'INTERMEDIO' }]);
    const de20 = await alumnoCon([{ dia: 1, hora: '20:00' }]);
    const cierre = await todoElLunes();

    const resultado = await detalle(cierre.id);

    expect(resultado.horariosSinClase).toHaveLength(3);
    const primero = grupoDe(resultado.horariosSinClase, 'BASICO', '07:00');
    expect(primero).toMatchObject({ nivel: 'BASICO', diaSemana: 1, horaInicio: '07:00', horaFin: '08:00' });
    expect(Object.keys(primero ?? {}).sort()).toEqual(['alumnos', 'diaSemana', 'horaFin', 'horaInicio', 'nivel']);
    expect(ids(primero)).toEqual([basico1.alumnoId, basico2.alumnoId].sort());
    expect(primero?.alumnos.find((a) => a.id === basico1.alumnoId)).toEqual({
      id: basico1.alumnoId,
      nombres: 'Ana',
      apellidos: 'Ríos',
      pagoPendiente: false,
    });
    expect(ids(grupoDe(resultado.horariosSinClase, 'INTERMEDIO', '07:00'))).toEqual([intermedio.alumnoId]);
    expect(grupoDe(resultado.horariosSinClase, 'BASICO', '20:00')).toMatchObject({ horaFin: '21:00' });
    expect(ids(grupoDe(resultado.horariosSinClase, 'BASICO', '20:00'))).toEqual([de20.alumnoId]);
    const enClases = resultado.clases.flatMap((c) => c.alumnos.map((a) => a.id));
    expect(enClases).toEqual([]);
  });

  it('criterio 10: una franja trae solo los que caen dentro; otro día, otra academia y una matrícula cerrada o de otro mes no salen', async () => {
    const afectado = await alumnoCon([lunes07]);
    await alumnoCon([{ dia: 1, hora: '10:00' }]);
    await alumnoCon([{ dia: 2, hora: '07:00' }]);
    await alumnoCon([lunes07], { academia: 'B' });
    const cerrada = await alumnoCon([lunes07]);
    await cambiarMatricula(A(), cerrada.matriculaId, { estado: 'CANCELADA' });
    const franja = await sembrarCierre(esc, { fecha: LUNES_23, horaInicio: '07:00', horaFin: '08:00' });
    const diciembre = await sembrarCierre(esc, { fecha: '2026-12-07', todoElDia: true });
    const martes = await sembrarCierre(esc, { fecha: MARTES_8_DIC, todoElDia: true });

    const deLaFranja = await detalle(franja.id);

    expect(deLaFranja.horariosSinClase.map((g) => [g.horaInicio, ids(g)])).toEqual([['07:00', [afectado.alumnoId]]]);
    expect((await detalle(diciembre.id)).horariosSinClase).toEqual([]);
    expect((await detalle(martes.id)).horariosSinClase).toEqual([]);
  });

  it('criterio 10: un cierre anulado no trae horarios sin clase', async () => {
    await alumnoCon([lunes07]);
    const anulado = await sembrarCierre(esc, { fecha: LUNES_23, todoElDia: true, estado: 'ANULADO' });

    expect((await detalle(anulado.id)).horariosSinClase).toEqual([]);
  });

  it('criterio 10: `clasesAfectadas` y `clasesSinRecuperacion` cuentan solo clases', async () => {
    const cierre = await todoElLunes();
    const antes = await resumenEnLaLista(cierre.id);

    await alumnoCon([lunes07]);

    expect((await detalle(cierre.id)).horariosSinClase).toHaveLength(1);
    expect(await resumenEnLaLista(cierre.id)).toEqual(antes);
  });

  it('criterio 10: al crear la clase, el grupo pasa a `clases` con sus alumnos y se le puede asignar la recuperación', async () => {
    const alumno = await alumnoCon([lunes07]);
    const cierre = await todoElLunes();
    const [antes] = await resumenEnLaLista(cierre.id);

    const creada = await ctx.http.post(
      '/api/clases',
      cuerpoClase(esc.e.entrenadorA.id, { diaSemana: 1, horaInicio: '07:00' }),
      { cookie: admin() },
    );
    expect(creada.status, creada.texto.slice(0, 300)).toBe(201);
    const claseId = (creada.body?.['clase'] as { id: string }).id;

    const resultado = await detalle(cierre.id);
    expect(resultado.horariosSinClase).toEqual([]);
    expect(resultado.clases.find((c) => c.id === claseId)?.alumnos.map((a) => a.id)).toEqual([alumno.alumnoId]);
    expect((await resumenEnLaLista(cierre.id))[0]).toBe((antes as number) + 1);

    const asignada = await asignarRecuperacionApi(
      ctx,
      admin(),
      cierre.id,
      claseId,
      cuerpoRecuperacion({ fecha: '2026-11-28', horaInicio: '09:00' }),
    );
    expect(asignada.status, asignada.texto.slice(0, 300)).toBe(200);
  });

  it('criterio 10: el alumno ve en su panel el cierre de su horario sin clase, con `recuperacion: null`', async () => {
    const alumno = await alumnoCon([lunes07]);
    await todoElLunes();

    const respuesta = await ctx.http.get('/api/mi-panel/cierres', {
      cookie: cookieDeUsuario({ id: alumno.usuarioId, academiaId: A(), rol: 'ALUMNO' }, AHORA_017),
    });

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const cierres = respuesta.body?.['cierres'] as { fecha: string; clase: unknown; recuperacion: unknown }[];
    expect(cierres.filter((c) => c.fecha === LUNES_23).map((c) => [c.clase, c.recuperacion])).toEqual([
      [{ diaSemana: 1, horaInicio: '07:00', horaFin: '08:00', nivel: 'BASICO' }, null],
    ]);
  });
});
