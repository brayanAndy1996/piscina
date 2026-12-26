// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23 y 27): el horario es de días y horas (igual para todos los niveles) y las ofertas traen horas, no clases.
// Actualizada por la 039c (spec 039-cobro, criterio 29; D-43 punto 6, aprobada por Bryan el 23/12/2026): la cotización, el envío y la renovación piden `meses`; los cuerpos llevan 1.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { asistenciasDe, enLima, marcarManual } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet, RUTA_MI_CARNET } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  fichaDelEntrenadorDe,
  horarioDe,
  idsDeLaClase,
  prepararEscenarioDelEntrenador,
  rutaMiAlumno,
  RUTA_MI_HORARIO,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  crearEvaluacionSembrada,
  crearRecomendacionPendiente,
  nivelDelAlumno,
  rutaAprobar,
  rutaEvaluaciones,
  soloTablas,
} from '../../utilidades/escenario-evaluaciones';
import { cambiarHorario, codigoDeRespuesta } from '../../utilidades/escenario-horario';
import { RUTA_MI_PANEL, codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { horarioDeClases } from '../../utilidades/cupos-por-hora';
import { cotizarRenovacion, INSTANTES, MES_DICIEMBRE, pedirOferta } from '../../utilidades/escenario-renovacion';
import { crearClaseDePrueba, crearPlanDePrueba } from '../../utilidades/planes-clases';

// Criterio 20 de la 013 (prueba obligatoria, no crítica, D-15, DR-7, DT-20 de 010): después de aprobar un cambio de nivel, la matrícula no cambia y el alumno sigue marcando asistencia en sus clases y el entrenador lo sigue viendo; el
// horario de la 010c ofrece clases del nivel nuevo y no las viejas; el cambio de horario que deja una clase vieja es `SELECCION_NO_VALIDA` y el que pasa todas a clases del nivel nuevo con cupo es 200; la renovación (010a) solo acepta
// un plan que aplique al nivel nuevo y clases del nivel nuevo; el panel (011), el carnet (008) y la lista del entrenador (012) muestran el nivel nuevo; los niveles por estilo no cambian. Sin cambios de código en 008 a 012.
// Lecturas elegidas: el escenario de la 012 solo tiene clases `AVANZADO` de E1 (c1, lunes 18:00, y c1b, miércoles 18:00), así que el alumno baja de `AVANZADO` a `INTERMEDIO` (la regla es la misma que de `BASICO` a `INTERMEDIO`) y las clases nuevas son
// `INTERMEDIO`: el lunes de las 18:00 del escenario de pagos y el miércoles y el viernes a las 18:00 de E3 (que no tiene clases); la matrícula del alumno es de dos clases por semana en c1 y c1b.

const LUNES_16_A_LAS_18_05 = enLima('2026-11-16', '18:05');

describe('después del cambio de nivel (criterio 20)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let nuevas: { lunes: { id: string }; miercoles: { id: string }; viernes: { id: string } };
  let alumno: Awaited<ReturnType<typeof crearAlumnoDe012>>;
  let solicitudId: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    const intermedia = (dia: number) =>
      crearClaseDePrueba(esc.e.A.id, esc.E3.id, {
        nivel: 'INTERMEDIO',
        dia_semana: dia,
        hora_inicio: '18:00',
      });
    // El lunes de las 18:00 `INTERMEDIO` ya existe en el escenario de pagos (de otro entrenador): el miércoles y el viernes los crea esta prueba.
    nuevas = { lunes: esc.e.intermedioLunes, miercoles: await intermedia(3), viernes: await intermedia(5) };
    alumno = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id, esc.c1b.id],
      plan: esc.planDos,
      clasesTotales: 8,
      nombres: 'Ana',
      apellidos: 'CambiaDeNivelZq',
    });
    await crearEvaluacionSembrada(
      esc.e.A.id,
      { alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id },
      { nivel_crol: 'BASICO', nivel_pecho: 'INTERMEDIO', observaciones: 'Sus estilos' },
    );
    solicitudId = await crearRecomendacionPendiente(esc.e.A.id, { alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const aprobar = () => pedirCrudo(ctx.app, 'POST', rutaAprobar(solicitudId), { cookie: sesiones.secretaria });
  const tablasDeLaMatricula = async () =>
    soloTablas(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]), ['matriculas', 'matricula_horarios', 'clases']);

  it('aprobar no cambia la matrícula ni las clases, y el alumno sigue marcando asistencia en c1 el lunes 16/11 a las 18:05', async () => {
    const antes = await tablasDeLaMatricula();
    expect((await aprobar()).status).toBe(200);
    expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
    expect(await tablasDeLaMatricula(), 'matrículas, clases del alumno y clases: idénticas').toEqual(antes);

    const lunes = sesionesDe012(ctx, esc, LUNES_16_A_LAS_18_05);
    const marcado = await marcarManual(ctx, lunes.secretaria, alumno.alumnoId);

    expect(marcado.status, marcado.texto.slice(0, 300)).toBe(201);
    expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
  });

  it('el entrenador de c1 lo sigue viendo, con el nivel nuevo en su lista y en su ficha', async () => {
    expect((await aprobar()).status).toBe(200);

    const horario = horarioDe(await pedirCrudo(ctx.app, 'GET', RUTA_MI_HORARIO, { cookie: sesiones.e1 }));
    const ficha = fichaDelEntrenadorDe(
      await pedirCrudo(ctx.app, 'GET', rutaMiAlumno(alumno.alumnoId), { cookie: sesiones.e1 }),
    );

    expect(idsDeLaClase(horario, esc.c1.id)).toContain(alumno.alumnoId);
    expect(idsDeLaClase(horario, esc.c1b.id)).toContain(alumno.alumnoId);
    expect(
      horario.clases.find((clase) => clase.id === esc.c1.id)?.alumnos.find((a) => a.id === alumno.alumnoId)?.nivel,
    ).toBe('INTERMEDIO');
    expect(ficha.alumno.nivel).toBe('INTERMEDIO');
    expect(ficha.clases.map((clase) => clase.id).sort()).toEqual([esc.c1.id, esc.c1b.id].sort());
  });

  it('el panel del alumno y el carnet muestran el nivel nuevo', async () => {
    expect((await aprobar()).status).toBe(200);

    const panel = await pedirCrudo(ctx.app, 'GET', RUTA_MI_PANEL, { cookie: alumno.cookie });
    const carnet = await pedirCrudo(ctx.app, 'GET', RUTA_MI_CARNET, { cookie: alumno.cookie });

    expect((panel.body?.['alumno'] as { nivel: string }).nivel).toBe('INTERMEDIO');
    expect((carnet.body?.['alumno'] as { nivel: string }).nivel).toBe('INTERMEDIO');
  });

  it('los niveles por estilo no cambian (D-15): el progreso del entrenador dice lo mismo antes y después, y el nivel general es el nuevo', async () => {
    const antes = await pedirCrudo(ctx.app, 'GET', rutaEvaluaciones(alumno.alumnoId), { cookie: sesiones.e1 });
    expect((await aprobar()).status).toBe(200);

    const despues = await pedirCrudo(ctx.app, 'GET', rutaEvaluaciones(alumno.alumnoId), { cookie: sesiones.e1 });

    expect(antes.body?.['estilos']).toEqual({ crol: 'BASICO', espalda: null, pecho: 'INTERMEDIO', mariposa: null });
    expect(despues.body?.['estilos']).toEqual(antes.body?.['estilos']);
    expect((antes.body?.['alumno'] as { nivel: string }).nivel).toBe('AVANZADO');
    expect((despues.body?.['alumno'] as { nivel: string }).nivel).toBe('INTERMEDIO');
  });

  /** Los días (1, 3 y 5) a las 18:00 que tienen esas horas en una oferta. */
  const diasALas18 = (horas: readonly { diaSemana: number; horaInicio: string }[]) =>
    horas.filter((h) => h.horaInicio === '18:00' && [1, 3, 5].includes(h.diaSemana)).map((h) => h.diaSemana);

  it('GET /api/alumnos/{id}/horario trae las horas del plan, y sus clases actuales no cambian al aprobar', async () => {
    expect((await aprobar()).status).toBe(200);

    const respuesta = await pedirCrudo(ctx.app, 'GET', `/api/alumnos/${alumno.alumnoId}/horario`, {
      cookie: sesiones.secretaria,
    });

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const horario = respuesta.body as {
      alumno: { nivel: string };
      matriculas: { clases: { id: string }[]; horasDelPlan: { diaSemana: number; horaInicio: string }[] }[];
    };
    expect(horario.alumno.nivel).toBe('INTERMEDIO');
    expect(diasALas18(horario.matriculas[0]?.horasDelPlan ?? [])).toEqual([1, 3, 5]);
    expect(
      horario.matriculas[0]?.clases.map((clase) => clase.id).sort(),
      'sus clases actuales siguen siendo c1 y c1b',
    ).toEqual([esc.c1.id, esc.c1b.id].sort());
  });

  it('el cambio de horario se valida con el plan (409 sin escribir) y deja las filas con el nivel nuevo, unidas a sus clases', async () => {
    expect((await aprobar()).status).toBe(200);
    const antes = await tablasDeLaMatricula();

    const unSoloDia = await cambiarHorario(ctx, sesiones.secretaria, alumno.matriculaId, [nuevas.lunes.id]);

    expect([unSoloDia.status, codigoDeRespuesta(unSoloDia)]).toEqual([409, 'SELECCION_NO_VALIDA']);
    expect(await tablasDeLaMatricula(), 'los rechazos no escriben').toEqual(antes);

    const cambiado = await cambiarHorario(ctx, sesiones.secretaria, alumno.matriculaId, [
      nuevas.lunes.id,
      nuevas.viernes.id,
    ]);

    expect(cambiado.status, cambiado.texto.slice(0, 300)).toBe(200);
    const { matricula } = cambiado.body as { matricula: { clases: { id: string }[] } };
    expect(matricula.clases.map((clase) => clase.id).sort()).toEqual([nuevas.lunes.id, nuevas.viernes.id].sort());
  });

  it('la renovación de diciembre solo acepta un plan que aplique al nivel nuevo (oferta y cotización), con las horas del plan', async () => {
    const soloAvanzado = await crearPlanDePrueba(A(), {
      nombre: 'Plan solo para avanzados (013)',
      veces_por_semana: 2,
      clases_por_mes: 8,
      precio: '90.00',
      dias_permitidos: [1, 2, 3, 4, 5],
      franjas_permitidas: ['17:00', '18:00', '19:00'],
      niveles_aplicables: ['AVANZADO'],
    });
    expect((await aprobar()).status).toBe(200);
    const ventana = sesionesDe012(ctx, esc, INSTANTES.jueves26);

    const oferta = await pedirOferta(ctx, ventana.secretaria, alumno.alumnoId, MES_DICIEMBRE);

    expect(oferta.status, oferta.texto.slice(0, 300)).toBe(200);
    const cuerpo = oferta.body as { planes: { id: string }[]; horas: { diaSemana: number; horaInicio: string }[] };
    expect(cuerpo.planes.map((plan) => plan.id)).toContain(esc.planDos.id);
    expect(
      cuerpo.planes.map((plan) => plan.id),
      'el plan solo de avanzados no se ofrece',
    ).not.toContain(soloAvanzado.id);
    expect(diasALas18(cuerpo.horas)).toEqual([1, 3, 5]);

    const conPlanDeAvanzados = await cotizarRenovacion(ctx, ventana.secretaria, alumno.alumnoId, {
      mes: MES_DICIEMBRE,
      meses: 1,
      planId: soloAvanzado.id,
      horario: horarioDeClases([nuevas.lunes.id, nuevas.miercoles.id]),
    });
    const conUnSoloDia = await cotizarRenovacion(ctx, ventana.secretaria, alumno.alumnoId, {
      mes: MES_DICIEMBRE,
      meses: 1,
      planId: esc.planDos.id,
      horario: horarioDeClases([nuevas.lunes.id]),
    });
    const conLoNuevo = await cotizarRenovacion(ctx, ventana.secretaria, alumno.alumnoId, {
      mes: MES_DICIEMBRE,
      meses: 1,
      planId: esc.planDos.id,
      horario: horarioDeClases([nuevas.lunes.id, nuevas.miercoles.id]),
    });

    expect([conPlanDeAvanzados.status, codigoDe(conPlanDeAvanzados)]).toEqual([409, 'PLAN_NO_DISPONIBLE']);
    expect([conUnSoloDia.status, codigoDe(conUnSoloDia)]).toEqual([409, 'SELECCION_NO_VALIDA']);
    expect(conLoNuevo.status, conLoNuevo.texto.slice(0, 300)).toBe(200);
  });
});
