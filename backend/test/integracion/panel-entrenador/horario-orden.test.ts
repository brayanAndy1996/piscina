import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  horarioDe,
  prepararEscenarioDelEntrenador,
  RUTA_MI_HORARIO,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { pedirCrudo } from '../../utilidades/escenario-panel';
import { crearClaseDePrueba } from '../../utilidades/planes-clases';

// Criterio 10 de la 012 (prueba obligatoria, HU-18): `GET /api/mi-horario` trae las clases del entrenador ordenadas por día, hora de inicio e id, cada una con sus alumnos ordenados por
// apellidos, nombres e id; `inscritos` es el largo de `alumnos`; una clase sin alumnos sale con `inscritos: 0`; las clases inactivas y las de otros entrenadores no salen; un entrenador sin
// clases recibe `clases: []`.

describe('el horario del entrenador y su orden (criterio 10)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const horario = (cookie: string) => pedirCrudo(ctx.app, 'GET', RUTA_MI_HORARIO, { cookie });
  const claseDeE1 = (dia: number, hora: string, activo = true) =>
    crearClaseDePrueba(esc.e.A.id, esc.E1.id, {
      nivel: 'AVANZADO',
      dia_semana: dia,
      hora_inicio: hora,
      aforo: 20,
      activo,
    });

  it('las clases salen por día y hora de inicio, no por el orden en que se crearon, y las inactivas no salen', async () => {
    // Se crean desordenadas: viernes 19:00, lunes 17:00, viernes 17:00 y una inactiva el martes.
    const viernes19 = await claseDeE1(5, '19:00');
    const lunes17 = await claseDeE1(1, '17:00');
    const viernes17 = await claseDeE1(5, '17:00');
    const inactiva = await claseDeE1(2, '18:00', false);

    const respuesta = await horario(sesiones.e1);

    const cuerpo = horarioDe(respuesta);
    expect(cuerpo.clases.map((clase) => [clase.diaSemana, clase.horaInicio])).toEqual([
      [1, '17:00'],
      [1, '18:00'],
      [3, '18:00'],
      [5, '17:00'],
      [5, '19:00'],
    ]);
    expect(cuerpo.clases.map((clase) => clase.id)).toEqual([
      lunes17.id,
      esc.c1.id,
      esc.c1b.id,
      viernes17.id,
      viernes19.id,
    ]);
    expect(cuerpo.clases.map((clase) => clase.horaFin)).toEqual(['18:00', '19:00', '19:00', '18:00', '20:00']);
    expect(respuesta.texto, 'la clase inactiva no sale').not.toContain(inactiva.id);
  });

  it('los alumnos de cada clase salen por apellidos, nombres e id, e `inscritos` es el largo de la lista', async () => {
    const alumno = (nombres: string, apellidos: string, clase = esc.c1.id) =>
      crearAlumnoDe012(esc, { claseIds: [clase], nombres, apellidos });
    // Se crean desordenados; dos con el mismo apellido y nombre se ordenan por id.
    const zeta = await alumno('Ana', 'Zeta');
    const alfa = await alumno('Zoe', 'Alfa');
    const mismoB = await alumno('Berta', 'Mismo');
    const mismoA = await alumno('Abel', 'Mismo');
    const igual1 = await alumno('Pat', 'Igual');
    const igual2 = await alumno('Pat', 'Igual');
    const [primeroIgual, segundoIgual] = [igual1.alumnoId, igual2.alumnoId].sort();

    const cuerpo = horarioDe(await horario(sesiones.e1));

    const c1 = cuerpo.clases.find((clase) => clase.id === esc.c1.id);
    expect(c1?.alumnos.map((uno) => [uno.apellidos, uno.nombres])).toEqual([
      ['Alfa', 'Zoe'],
      ['Igual', 'Pat'],
      ['Igual', 'Pat'],
      ['Mismo', 'Abel'],
      ['Mismo', 'Berta'],
      ['Zeta', 'Ana'],
    ]);
    expect(c1?.alumnos.map((uno) => uno.id)).toEqual([
      alfa.alumnoId,
      primeroIgual,
      segundoIgual,
      mismoA.alumnoId,
      mismoB.alumnoId,
      zeta.alumnoId,
    ]);
    expect(c1?.inscritos).toBe(6);
  });

  it('una clase sin alumnos sale con inscritos 0 y la lista vacía; un alumno en dos clases sale en las dos y cuenta en cada una', async () => {
    const enLasDos = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id, esc.c1b.id],
      nombres: 'Dos',
      apellidos: 'ClasesZq',
    });
    const soloC1 = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Uno', apellidos: 'ClaseZq' });
    const vacia = await claseDeE1(5, '17:00');

    const cuerpo = horarioDe(await horario(sesiones.e1));

    const por = (id: string) => cuerpo.clases.find((clase) => clase.id === id);
    expect(por(vacia.id)).toMatchObject({ inscritos: 0, alumnos: [] });
    expect(por(esc.c1.id)?.inscritos).toBe(2);
    expect(
      por(esc.c1.id)
        ?.alumnos.map((uno) => uno.id)
        .sort(),
    ).toEqual([enLasDos.alumnoId, soloC1.alumnoId].sort());
    expect(por(esc.c1b.id)).toMatchObject({ inscritos: 1 });
    expect(por(esc.c1b.id)?.alumnos.map((uno) => uno.id)).toEqual([enLasDos.alumnoId]);
    for (const clase of cuerpo.clases) expect(clase.inscritos).toBe(clase.alumnos.length);
  });

  it('las clases de otros entrenadores no salen; un entrenador sin clases, o con todas inactivas, recibe clases: []', async () => {
    const deE2 = await crearAlumnoDe012(esc, { claseIds: [esc.c2.id], nombres: 'Otra', apellidos: 'DeE2Zq' });
    await crearClaseDePrueba(esc.e.A.id, esc.E3.id, {
      nivel: 'AVANZADO',
      dia_semana: 5,
      hora_inicio: '18:00',
      aforo: 20,
      activo: false,
    });

    const deE1 = await horario(sesiones.e1);
    const deE3 = await horario(sesiones.e3);

    expect(horarioDe(deE1).clases.map((clase) => clase.id)).toEqual([esc.c1.id, esc.c1b.id]);
    expect(deE1.texto).not.toContain(deE2.alumnoId);
    expect(horarioDe(deE3).clases).toEqual([]);
  });
});
