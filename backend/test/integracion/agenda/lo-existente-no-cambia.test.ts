// spec: 018-clases-recuperables (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AlumnoDeAsistencia,
  CLAVES_DEL_RESULTADO,
  en,
  enLima,
  type EscenarioDeAsistencia,
  marcar,
  resultadoDe,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  CLAVES_DE_LA_CLASE_DEL_HORARIO,
  CLAVES_DEL_ALUMNO_DE_LA_CLASE,
  CLAVES_DEL_HORARIO,
  horarioDe,
  RUTA_MI_HORARIO,
} from '../../utilidades/escenario-entrenador';
import {
  CLAVES_DE_LA_CONSULTA,
  CLAVES_DE_LA_MATRICULA_DEL_MES,
  CLAVES_DE_UN_REGISTRO_DE_ASISTENCIA,
  CLAVES_DE_UN_REGISTRO_DE_FALTA,
  consultaDe,
  consultarMes,
  ejecutarFaltas,
  leerInasistencias,
} from '../../utilidades/escenario-faltas';
import {
  AHORA_AGENDA,
  agendadaDe,
  agendarApi,
  crearAlumnoDeAgenda,
  cuerpoAgendar,
  LUNES_14_DIC,
  prepararEscenarioDe018b,
  SABADO_5_DIC,
  sembrarAgendada,
} from '../../utilidades/escenario-agenda';
import {
  cotizarPublico,
  cuerpoDeCotizacion,
  type EscenarioMesSiguiente,
} from '../../utilidades/escenario-mes-siguiente';
import { CLAVES_DEL_PANEL, pedirCrudo, RUTA_MI_PANEL } from '../../utilidades/escenario-panel';
import {
  CLAVES_DE_LA_CLASE_RECUPERABLE,
  CLAVES_DE_LA_FICHA_DE_RECUPERABLES,
  CLAVES_DE_MIS_RECUPERABLES,
  CLAVES_DE_UNA_DE_MIS_RECUPERABLES,
  DICIEMBRE,
  fichaDe,
  fichaDeRecuperablesApi,
  misRecuperablesApi,
  OCTUBRE,
  sembrarAlumnoDeRecuperables,
  sembrarHabilitacion,
} from '../../utilidades/escenario-recuperables';
import {
  abrirCajaPara,
  crearAlumnoVencido,
  INSTANTES,
  matriculaDelMes,
  registrarRenovacion,
  renovacionDe,
} from '../../utilidades/escenario-renovacion';
import { crearPlanYClaseSabado, type RespuestaApi } from '../../utilidades/inscripciones';
import { cookieDelAlumnoEn } from '../../utilidades/panel-alumno-lima';
import type { ClaseDePrueba, PlanDePrueba } from '../../utilidades/planes-clases';

// Criterio 42 (prueba obligatoria, 018b): sin agendadas, la ocupación, los cupos, el marcado, la tarea, la consulta y los paneles responden lo de hoy, sin claves nuevas. Con agendadas, el cobro y las clases de la inscripción y la renovación no cambian (solo el cupo, criterio 21).
// Lecturas estrictas elegidas: (1) «lo de hoy» son las claves exactas de los contratos de la 009a, 009b, 011, 012 y 018a (`CLAVES_*` de las utilidades de esas historias), el contador de la matrícula (`{ usadas: 1, totales: 12, restantes: 11 }` tras un marcado normal) y las faltas de la tarea; ninguna respuesta nombra `recuperacionAgendada`; (2) el marcado, la consulta del mes y la tarea de faltas se prueban el lunes 14/12/2026 en la clase de los lunes de las 18:00 con dos alumnos de diciembre sin habilitación
// (uno asiste y el otro no); (3) los paneles, el 9/12/2026 a las 10:00; (4) «el cobro y las clases» de la renovación se comparan entre dos alumnos que renuevan en la misma clase con y sin una agendada ese mes: mismo `total`, mismo `clasesTotales`, mismas clases, mismo pago (monto, método, estado y concepto) y la misma matrícula guardada; (5) la cotización pública de la inscripción no cambia por una agendada de la clase.

describe('sin agendadas, lo existente responde lo de hoy (criterio 42)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('el marcado normal responde con las claves de la 009a y el contador de la matrícula, sin recuperacionAgendada', async () => {
    const alumno = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true, habilitacion: false });

    const respuesta = await marcar(ctx, 'QR', en(ctx, esc, enLima(LUNES_14_DIC, '18:05')).secretaria, alumno);

    const resultado = resultadoDe(respuesta, 201);
    expect(Object.keys(respuesta.body ?? {}).sort()).toEqual([...CLAVES_DEL_RESULTADO].sort());
    expect(resultado.clases).toEqual({ usadas: 1, totales: 12, restantes: 11 });
    expect(respuesta.texto).not.toContain('recuperacionAgendada');
  });

  it('la tarea de faltas registra la falta del que no vino y la consulta del mes trae las claves de la 009b, sin recuperacionAgendada', async () => {
    const vino = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true, habilitacion: false });
    const ausente = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true, habilitacion: false });
    const marcado = await marcar(ctx, 'QR', en(ctx, esc, enLima(LUNES_14_DIC, '18:05')).secretaria, vino);
    expect(marcado.status, marcado.texto).toBe(201);

    await ejecutarFaltas(ctx, enLima(LUNES_14_DIC, '20:30'));

    const faltas = await leerInasistencias(esc.e.A.id);
    expect(faltas.filter((f) => f.alumno_id === ausente.alumnoId)).toHaveLength(1);
    expect(faltas.filter((f) => f.alumno_id === vino.alumnoId)).toHaveLength(0);
    const cookie = en(ctx, esc, enLima(LUNES_14_DIC, '21:00')).secretaria;
    const delQueVino = await consultarMes(ctx, cookie, vino.alumnoId, '2026-12');
    const delAusente = await consultarMes(ctx, cookie, ausente.alumnoId, '2026-12');
    for (const respuesta of [delQueVino, delAusente]) {
      expect(Object.keys(respuesta.body ?? {}).sort()).toEqual([...CLAVES_DE_LA_CONSULTA].sort());
      expect(respuesta.texto).not.toContain('recuperacionAgendada');
    }
    const consultaDelQueVino = consultaDe(delQueVino);
    expect(Object.keys(consultaDelQueVino.matricula ?? {}).sort()).toEqual([...CLAVES_DE_LA_MATRICULA_DEL_MES].sort());
    expect(consultaDelQueVino.registros.map((r) => Object.keys(r).sort())).toEqual([
      [...CLAVES_DE_UN_REGISTRO_DE_ASISTENCIA].sort(),
    ]);
    expect(consultaDe(delAusente).registros.map((r) => Object.keys(r).sort())).toEqual([
      [...CLAVES_DE_UN_REGISTRO_DE_FALTA].sort(),
    ]);
  });

  it('los paneles del alumno y del entrenador y las fichas de recuperables conservan sus claves, y los disponibles son cantidad menos usadas', async () => {
    ctx.reloj.fijar(AHORA_AGENDA);
    const alumno = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { cantidad: 3, usadas: 1 } });
    const cookies = en(ctx, esc, AHORA_AGENDA);

    const panel = await pedirCrudo(ctx.app, 'GET', RUTA_MI_PANEL, { cookie: cookieDelAlumnoEn(alumno, AHORA_AGENDA) });
    const horario = await pedirCrudo(ctx.app, 'GET', RUTA_MI_HORARIO, { cookie: cookies.entrenador });
    const delPanel = await misRecuperablesApi(ctx, cookieDelAlumnoEn(alumno, AHORA_AGENDA));
    const ficha = await fichaDeRecuperablesApi(ctx, cookies.admin, alumno.alumnoId);

    expect(Object.keys(panel.body ?? {}).sort()).toEqual([...CLAVES_DEL_PANEL].sort());
    expect(Object.keys(horario.body ?? {}).sort()).toEqual([...CLAVES_DEL_HORARIO].sort());
    for (const clase of horarioDe(horario).clases) {
      expect(Object.keys(clase).sort()).toEqual([...CLAVES_DE_LA_CLASE_DEL_HORARIO].sort());
      for (const delAlumno of clase.alumnos) {
        expect(Object.keys(delAlumno).sort()).toEqual([...CLAVES_DEL_ALUMNO_DE_LA_CLASE].sort());
      }
    }
    expect(Object.keys(delPanel.body ?? {}).sort()).toEqual([...CLAVES_DE_MIS_RECUPERABLES].sort());
    const [delAlumno, ...resto] = delPanel.body?.['claseRecuperables'] as { disponibles: number }[];
    expect(resto).toEqual([]);
    expect(Object.keys(delAlumno ?? {}).sort()).toEqual([...CLAVES_DE_UNA_DE_MIS_RECUPERABLES].sort());
    expect(delAlumno?.disponibles).toBe(2);
    expect(Object.keys(ficha.body ?? {}).sort()).toEqual([...CLAVES_DE_LA_FICHA_DE_RECUPERABLES].sort());
    const [laDeLaFicha, ...otras] = fichaDe(ficha).claseRecuperables;
    expect(otras).toEqual([]);
    expect(Object.keys(laDeLaFicha ?? {}).sort()).toEqual([...CLAVES_DE_LA_CLASE_RECUPERABLE].sort());
    expect(laDeLaFicha?.disponibles).toBe(2);
  });
});

describe('con agendadas, el cobro y las clases de la inscripción y la renovación no cambian (criterio 42)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia & EscenarioMesSiguiente;
  let plan: PlanDePrueba;
  let clase: ClaseDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018b(ctx);
    ({ plan, clase } = await crearPlanYClaseSabado(esc.e));
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function alumnoConHabilitacion() {
    const alumno = await sembrarAlumnoDeRecuperables(esc, { mes: OCTUBRE });
    const h = await sembrarHabilitacion(esc, {
      alumnoId: alumno.alumnoId,
      matriculaOrigenId: alumno.matriculaId,
      fechaLimite: '2026-12-31',
      autorizadoEn: enLima('2026-11-26', '10:00'),
    });
    return { alumno, h };
  }

  it('la renovación en efectivo de diciembre da el mismo total, las mismas clases, el mismo pago y la misma matrícula con una agendada en esa clase que sin ella', async () => {
    await abrirCajaPara(esc, INSTANTES.viernes27);
    const cookies = en(ctx, esc, INSTANTES.viernes27);
    const renovar = async (): Promise<{ respuesta: RespuestaApi; alumno: AlumnoDeAsistencia }> => {
      const alumno = await crearAlumnoVencido(ctx, esc);
      const { respuesta } = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumno.alumnoId, {
        total: '40.00',
        seleccion: { planId: plan.id, claseIds: [clase.id] },
      });
      return { respuesta, alumno };
    };
    const lo = async (hecha: { respuesta: RespuestaApi; alumno: AlumnoDeAsistencia }) => {
      const { renovacion, pago } = renovacionDe(hecha.respuesta, 201);
      const matricula = await matriculaDelMes(esc.e.A.id, hecha.alumno.alumnoId, DICIEMBRE);
      return {
        total: renovacion.total,
        clasesTotales: renovacion.clasesTotales,
        estado: renovacion.estado,
        plan: renovacion.plan.id,
        clases: renovacion.clases.map((c) => [c.id, c.diaSemana, c.horaInicio, c.horaFin]),
        conPrioridad: renovacion.conPrioridad.length,
        pago: [pago.monto, pago.metodo, pago.estado, pago.concepto],
        matricula: [matricula.clases_totales, matricula.clases_usadas, matricula.estado, matricula.clases],
      };
    };

    const sinAgendada = await lo(await renovar());
    const { h } = await alumnoConHabilitacion();
    agendadaDe(await agendarApi(ctx, cookies.secretaria, h.id, cuerpoAgendar(clase.id, SABADO_5_DIC)));
    const conAgendada = await lo(await renovar());

    expect(conAgendada).toEqual(sinAgendada);
  });

  it('la cotización pública de la inscripción no cambia por una agendada de la clase', async () => {
    const ahora = enLima('2026-11-11', '10:00');
    en(ctx, esc, ahora);
    const cotizar = () => cotizarPublico(ctx, cuerpoDeCotizacion({ planId: plan.id, claseIds: [clase.id] }));
    const antes = await cotizar();
    const { alumno, h } = await alumnoConHabilitacion();
    await sembrarAgendada(esc, {
      habilitacionId: h.id,
      alumnoId: alumno.alumnoId,
      claseId: clase.id,
      fecha: '2026-11-14',
    });

    const despues = await cotizar();

    expect(antes.status, antes.texto).toBe(200);
    expect(despues.status, despues.texto).toBe(200);
    expect(despues.texto).toBe(antes.texto);
  });
});
