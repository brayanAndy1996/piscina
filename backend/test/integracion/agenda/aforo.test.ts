// spec: 018-clases-recuperables (pruebas protegidas)
// A4/A5 aprobado por Bryan el 06/12/2026 (montaje de la caja; la clase llena fuera del formulario y detalles.horas de la 005).
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 19, 29 y 38; D-43 punto 9, aprobada por Bryan el 22/12/2026): el cupo es el de la hora: `SIN_CUPO` informa `detalles.horas`, la grilla da `clases` y `horas`, y bajar el aforo pasa a ser bajar el cupo (`CUPO_MENOR_QUE_INSCRITOS`).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { diaYHoraDeClase, horarioDeClases, ponerCupo } from '../../utilidades/cupos-por-hora';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en, enLima, type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cambiarHorario, clasesDeLaMatricula, crearAlumnoDeHorario } from '../../utilidades/escenario-horario';
import {
  type EscenarioMesSiguiente,
  cuposDe,
  enviarPublico,
  pedirFormulario,
} from '../../utilidades/escenario-mes-siguiente';
import { cuerpoCobro, rutaCobro } from '../../utilidades/escenario-pagos';
import { sembrarRechazada } from '../../utilidades/escenario-pagos-007b';
import {
  abrirCajaPara,
  crearAlumnoVencido,
  DICIEMBRE,
  INSTANTES,
  registrarRenovacion,
  sembrarTitulares,
} from '../../utilidades/escenario-renovacion';
import {
  agendadaDe,
  agendarApi,
  cancelarAgendadaApi,
  codigoDe,
  cuerpoAgendar,
  detallesDe,
  leerAgendadas,
  ocupacionDelDia,
  prepararEscenarioDe018b,
  resumen,
  sembrarAgendada,
  sembrarAgendadaAsistida,
  SABADO_5_DIC,
} from '../../utilidades/escenario-agenda';
import { OCTUBRE, sembrarAlumnoDeRecuperables, sembrarHabilitacion } from '../../utilidades/escenario-recuperables';
import {
  crearPlanYClaseSabado,
  cuerpoInscripcion,
  llenarClase,
  type RespuestaApi,
} from '../../utilidades/inscripciones';
import { type ClaseDePrueba, type PlanDePrueba } from '../../utilidades/planes-clases';

// Criterio 21 (crítico, HU-36, RN-11, D-06): la recuperación cuenta para el aforo, en los dos sentidos. Nunca hay más alumnos que el aforo en una clase un día. Agendar en C el día D exige `aforo − matrículas que ocupan cupo en el mes de D − agendadas de C en D ≥ 1`, restando además, si D es de M+1, las
// reservas de prioridad de C (D-06). `contarOcupacion` suma a cada clase sus recuperaciones del mes (el mayor número de agendadas `AGENDADA` de la clase en un mismo día del mes con fecha ≥ hoy; las de días pasados no ocupan) y `contarInscritos` hace lo mismo con cada mes: así lo usan, sin otro cambio, la oferta y el envío
// de la inscripción pública (005, 010d), el cobro tras un rechazo, la oferta y el registro de la renovación (010a), la lectura y el cambio de horario (010c), la grilla de ocupación, el aforo menor que los inscritos y la desactivación con inscritos (DR-5 de 004). Pruebas con aforo 20: con 19 matrículas del mes en C y una agendada
// en C, una inscripción del mes responde `SIN_CUPO` (o el código de cada flujo) y otra agendada otro día en C sí entra; con la agendada cancelada, la inscripción entra; una agendada asistida de ayer no ocupa.
// Lecturas estrictas elegidas: (1) el «ahora» es el miércoles 11/11/2026 (M noviembre); C es la clase de los sábados de las 18:00 de A (aforo 20, nivel BASICO) con su plan de un día por semana, y las agendadas son del sábado 14/11 y el 21/11, de alumnos distintos (cada uno con su origen de octubre `FINALIZADA` y su
// habilitación de 2 clases); (2) «el mayor número de agendadas en un mismo día» se prueba con dos agendadas del 14/11 (cuentan 2) y con una el 14/11 y otra el 21/11 (cuenta 1); (3) la renovación de diciembre se prueba el viernes 27/11 (la ventana de la 010a) con la agendada del sábado 5/12 (M+1) y sus reservas de prioridad
// (D-06, `sembrarTitulares`); (4) lo que `contarInscritos` ve se prueba por sus dos consumidores de la API: la grilla `GET /api/clases/ocupacion` (`inscritos`, `cuposRestantes`) y el 409 de bajar el aforo o desactivar la clase con `detalles.inscritos`; (5) cada flujo responde su código de cupo de hoy (`SIN_CUPO`), sin cambiar.

/** El «ahora» de este archivo: el miércoles 11/11/2026 a las 10:00 de Lima (el de las demás pruebas de la 005 a la 010). */
const AHORA_AGENDA_DEL_MES = enLima('2026-11-11', '10:00');
const SABADO_14 = '2026-11-14';
const SABADO_21 = '2026-11-21';
const SABADO_7 = '2026-11-07';

describe('la agendada ocupa un lugar en la clase solo ese día, en todas las operaciones de cupo (criterio 21)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let plan: PlanDePrueba;
  let clase: ClaseDePrueba;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018b(ctx);
    ({ plan, clase } = await crearPlanYClaseSabado(esc.e));
    cookies = en(ctx, esc, AHORA_AGENDA_DEL_MES);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  /** Un alumno con su origen de octubre `FINALIZADA` y una habilitación de 2 clases hasta el 31/12/2026 (autorizada el 10/11). */
  async function alumnoConHabilitacion() {
    const alumno = await sembrarAlumnoDeRecuperables(esc, { mes: OCTUBRE });
    const h = await sembrarHabilitacion(esc, {
      alumnoId: alumno.alumnoId,
      matriculaOrigenId: alumno.matriculaId,
      fechaLimite: '2026-12-31',
      autorizadoEn: enLima('2026-11-10', '10:00'),
    });
    return { alumno, h };
  }
  /** Una agendada sembrada de la clase `claseId` (por defecto, el sábado de las 18:00) en `fecha`, de un alumno nuevo. */
  async function agendada(fecha: string, estado: 'AGENDADA' | 'CANCELADA' = 'AGENDADA', claseId = clase.id) {
    const { alumno, h } = await alumnoConHabilitacion();
    return sembrarAgendada(esc, { habilitacionId: h.id, alumnoId: alumno.alumnoId, claseId, fecha, estado });
  }
  const llenar = (cantidad: number) => llenarClase(A(), clase.id, plan.id, cantidad, { ahora: AHORA_AGENDA_DEL_MES });
  /** Una clase llena no aparece en el formulario público (criterio 6 de la 005): sin la clase, 0 cupos. */
  const cuposDelFormulario = async (): Promise<number> => cuposDe(await pedirFormulario(ctx), clase.id) ?? 0;
  const inscribir = async (): Promise<RespuestaApi> =>
    enviarPublico(ctx, await cuerpoInscripcion(esc.e, { plan, clases: [clase], ahora: AHORA_AGENDA_DEL_MES }));

  describe('contarOcupacion: la oferta y el envío de la inscripción pública', () => {
    it('con 19 matrículas del mes, una agendada del 14/11 deja 0 cupos en la oferta y el envío responde 409 SIN_CUPO con la clase en detalles.horas, sin escribir', async () => {
      await llenar(19);
      await agendada(SABADO_14);
      const antes = (await leerAgendadas(A())).length;

      const cupos = await cuposDelFormulario();
      const respuesta = await inscribir();

      expect(cupos, 'la oferta resta la agendada').toBe(0);
      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(detallesDe(respuesta)['horas']).toEqual(horarioDeClases([clase.id]));
      expect(await ocupacionDelDia(A(), clase.id, SABADO_14, AHORA_AGENDA_DEL_MES)).toBe(20);
      expect(await leerAgendadas(A())).toHaveLength(antes);
    });

    it('con la agendada del 14/11 cancelada, la oferta tiene 1 cupo y el envío entra (201)', async () => {
      await llenar(19);
      await agendada(SABADO_14, 'CANCELADA');

      const cupos = await cuposDelFormulario();
      const respuesta = await inscribir();

      expect(cupos).toBe(1);
      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it('una agendada asistida de ayer (una fecha anterior a hoy) no ocupa: la oferta sigue en 1 cupo y el envío entra', async () => {
      await llenar(19);
      const { alumno, h } = await alumnoConHabilitacion();
      await sembrarAgendadaAsistida(esc, {
        habilitacionId: h.id,
        alumnoId: alumno.alumnoId,
        claseId: clase.id,
        fecha: SABADO_7,
        matriculaOrigenId: alumno.matriculaId,
        llegadaEn: enLima(SABADO_7, '18:05'),
      });

      const cupos = await cuposDelFormulario();
      const respuesta = await inscribir();

      expect(cupos, 'una agendada de un día pasado no ocupa').toBe(1);
      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it('una agendada del 14/11 y otra del 21/11 cuentan como una (el mayor número de agendadas en un mismo día): con 18 matrículas quedan 1 cupo y el envío entra; con dos el mismo día quedan 0', async () => {
      await llenar(18);
      await agendada(SABADO_14);
      await agendada(SABADO_21);
      const enDiasDistintos = await cuposDelFormulario();

      await agendada(SABADO_14);
      const enElMismoDia = await cuposDelFormulario();
      const respuesta = await inscribir();

      expect(enDiasDistintos, 'dos días distintos cuentan 1').toBe(1);
      expect(enElMismoDia, 'dos agendadas el 14/11 cuentan 2').toBe(0);
      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
    });

    it('sin agendadas, la oferta y el envío responden lo de hoy: con 19 matrículas queda 1 cupo y el envío entra', async () => {
      await llenar(19);

      expect(await cuposDelFormulario()).toBe(1);
      expect((await inscribir()).status).toBe(201);
    });
  });

  describe('agendar: ocupación del día ≤ aforo y el cupo de otro día sigue libre', () => {
    it('con 19 matrículas y una agendada del 14/11 en C: otra agendada del 14/11 responde 409 SIN_CUPO y otra del 21/11 entra (201)', async () => {
      await llenar(19);
      await agendada(SABADO_14);
      const otro = await alumnoConHabilitacion();
      const delOtroDia = await alumnoConHabilitacion();

      const mismoDia = await agendarApi(ctx, cookies.secretaria, otro.h.id, cuerpoAgendar(clase.id, SABADO_14));
      const otroDia = await agendarApi(ctx, cookies.secretaria, delOtroDia.h.id, cuerpoAgendar(clase.id, SABADO_21));

      expect(resumen(mismoDia), mismoDia.texto).toEqual([409, 'SIN_CUPO']);
      expect(detallesDe(mismoDia)['horas']).toEqual(horarioDeClases([clase.id]));
      expect(agendadaDe(otroDia).fecha).toBe(SABADO_21);
      expect(await ocupacionDelDia(A(), clase.id, SABADO_14, AHORA_AGENDA_DEL_MES)).toBe(20);
      expect(await ocupacionDelDia(A(), clase.id, SABADO_21, AHORA_AGENDA_DEL_MES)).toBe(20);
    });

    it('cancelar la agendada libera el lugar: la agendada que había recibido SIN_CUPO ahora entra', async () => {
      await llenar(19);
      const primera = await agendada(SABADO_14);
      const otro = await alumnoConHabilitacion();
      const rechazada = await agendarApi(ctx, cookies.secretaria, otro.h.id, cuerpoAgendar(clase.id, SABADO_14));

      const cancelada = await cancelarAgendadaApi(ctx, cookies.secretaria, primera.id);
      const reintento = await agendarApi(ctx, cookies.secretaria, otro.h.id, cuerpoAgendar(clase.id, SABADO_14));

      expect(resumen(rechazada)[1]).toBe('SIN_CUPO');
      expect(cancelada.status, cancelada.texto).toBe(200);
      expect(reintento.status, reintento.texto).toBe(201);
    });

    it('un día de M+1 resta las reservas de prioridad de los titulares (D-06): con 19 titulares que no han renovado queda 1 lugar para el 5/12 (entra) y con 20 no queda ninguno (SIN_CUPO)', async () => {
      const viernes27 = en(ctx, esc, INSTANTES.viernes27);
      await sembrarTitulares(A(), plan.id, 19, { claseIds: [clase.id] });
      const a = await alumnoConHabilitacion();

      const entra = await agendarApi(ctx, viernes27.secretaria, a.h.id, cuerpoAgendar(clase.id, SABADO_5_DIC));
      await sembrarTitulares(A(), plan.id, 1, { claseIds: [clase.id] });
      const b = await alumnoConHabilitacion();
      const llena = await agendarApi(ctx, viernes27.secretaria, b.h.id, cuerpoAgendar(clase.id, '2026-12-12'));

      expect(entra.status, entra.texto).toBe(201);
      expect(resumen(llena), llena.texto).toEqual([409, 'SIN_CUPO']);
    });
  });

  describe('cambio de horario (010c)', () => {
    it('con 19 matrículas y una agendada del 14/11, el cambio al sábado de las 18:00 responde 409 SIN_CUPO con la clase y no cambia nada; con la agendada cancelada, entra (200)', async () => {
      await llenar(19);
      const x = await agendada(SABADO_14);
      const alumno = await crearAlumnoDeHorario(ctx, esc, { plan: esc.planUnDia, claseIds: [esc.sabado17.id] });

      const sinCupo = await cambiarHorario(ctx, cookies.secretaria, alumno.matriculaId, [clase.id]);
      const sigue = await clasesDeLaMatricula(A(), alumno.matriculaId);
      await cancelarAgendadaApi(ctx, cookies.secretaria, x.id);
      const conCupo = await cambiarHorario(ctx, cookies.secretaria, alumno.matriculaId, [clase.id]);

      expect(resumen(sinCupo), sinCupo.texto).toEqual([409, 'SIN_CUPO']);
      expect(detallesDe(sinCupo)['horas']).toEqual(horarioDeClases([clase.id]));
      expect(sigue).toEqual([esc.sabado17.id]);
      expect(conCupo.status, conCupo.texto).toBe(200);
      expect(await clasesDeLaMatricula(A(), alumno.matriculaId)).toEqual([clase.id]);
    });
  });

  describe('cobro tras un rechazo (007b)', () => {
    it('con 19 matrículas y una agendada del 14/11, el cobro en efectivo de una solicitud con el pago rechazado vuelve a pedir cupo y responde 409 SIN_CUPO; con la agendada cancelada, se cobra (201)', async () => {
      await llenar(19);
      const x = await agendada(SABADO_14);
      const rechazada = await sembrarRechazada(esc.e, {
        planId: plan.id,
        claseIds: [clase.id],
        ahora: AHORA_AGENDA_DEL_MES,
      });
      const cobrar = (): Promise<RespuestaApi> =>
        ctx.http.post(rutaCobro(rechazada.solicitudId), cuerpoCobro('42.00'), { cookie: cookies.secretaria });

      const sinCupo = await cobrar();
      await cancelarAgendadaApi(ctx, cookies.secretaria, x.id);
      const conCupo = await cobrar();

      expect(resumen(sinCupo), sinCupo.texto).toEqual([409, 'SIN_CUPO']);
      expect(conCupo.status, conCupo.texto).toBe(201);
    });
  });

  describe('la grilla de ocupación, el aforo menor que los inscritos y la desactivación (DR-5 de 004)', () => {
    const grilla = async (): Promise<{ inscritos: number; cuposRestantes: number }> => {
      const respuesta = await ctx.http.get('/api/clases/ocupacion', { cookie: cookies.admin });
      expect(respuesta.status, respuesta.texto).toBe(200);
      // 038b (criterio 38): `inscritos` es de la clase; los lugares que quedan son los de su hora ese día.
      const fila = (respuesta.body?.['clases'] as { claseId: string; inscritos: number }[]).find(
        (x) => x.claseId === clase.id,
      );
      expect(fila, 'la clase está en la grilla').toBeDefined();
      const { diaSemana, horaInicio } = diaYHoraDeClase(clase.id);
      const hora = (respuesta.body?.['horas'] as { diaSemana: number; horaInicio: string; libres: number }[]).find(
        (h) => h.diaSemana === diaSemana && h.horaInicio === horaInicio,
      );
      return { inscritos: fila?.inscritos ?? -1, cuposRestantes: hora?.libres ?? -1 };
    };
    const cambiarClase = (cuerpo: Record<string, unknown>): Promise<RespuestaApi> =>
      ctx.http.enviar('PATCH', `/api/clases/${clase.id}`, { cookie: cookies.admin, cuerpo });
    const horaDeLaClase = () => diaYHoraDeClase(clase.id).horaInicio;
    const cambiarCupo = (cupo: number, confirmarCupoMenor?: boolean): Promise<RespuestaApi> =>
      ctx.http.enviar('PUT', '/api/configuracion/cupos-por-hora', {
        cookie: cookies.admin,
        cuerpo: {
          cupos: [{ horaInicio: horaDeLaClase(), cupo }],
          confirmarCupoMenor,
        },
      });

    it('la grilla suma la agendada del mes: con 19 matrículas y una agendada del 14/11, inscritos 20 y 0 cupos restantes; cancelada, 19 y 1', async () => {
      await llenar(19);
      const x = await agendada(SABADO_14);
      const conAgendada = await grilla();

      await cancelarAgendadaApi(ctx, cookies.secretaria, x.id);
      const sinAgendada = await grilla();

      expect(conAgendada).toEqual({ inscritos: 20, cuposRestantes: 0 });
      expect(sinAgendada).toEqual({ inscritos: 19, cuposRestantes: 1 });
    });

    it('inscritos es la mayor ocupación entre los meses y cuposRestantes solo mira el mes en curso: una agendada del 5/12 pesa 1 en diciembre y no sube de las 19 matrículas de noviembre; con 19 matrículas de diciembre, inscritos 20 y los cupos de noviembre siguen en 1', async () => {
      await llenar(19);
      await agendada(SABADO_5_DIC);
      const soloLaAgendada = await grilla();
      await llenarClase(A(), clase.id, plan.id, 19, { ahora: AHORA_AGENDA_DEL_MES, mes: DICIEMBRE });
      const conDiciembre = await grilla();

      expect(soloLaAgendada).toEqual({ inscritos: 19, cuposRestantes: 1 });
      expect(conDiciembre).toEqual({ inscritos: 20, cuposRestantes: 1 });
    });

    describe('con el cupo de la hora en 30 para poder bajarlo (038b, criterio 19)', () => {
      beforeEach(async () => {
        await ponerCupo(A(), horaDeLaClase(), 30);
      });

      it('con 20 matrículas y una agendada, bajar el cupo a 20 sin confirmar responde 409 CUPO_MENOR_QUE_INSCRITOS con 21 inscritos y no audita; con la agendada cancelada se guarda (200) y audita una vez', async () => {
        await llenar(20);
        const x = await agendada(SABADO_14);

        const rechazada = await cambiarCupo(20);
        const auditadasAntes = await leerAuditoriaDeAcademia(A(), 'CUPOS_POR_HORA_ACTUALIZADOS');
        await cancelarAgendadaApi(ctx, cookies.secretaria, x.id);
        const guardada = await cambiarCupo(20);

        expect(resumen(rechazada), rechazada.texto).toEqual([409, 'CUPO_MENOR_QUE_INSCRITOS']);
        expect(detallesDe(rechazada)['horas']).toEqual([{ horaInicio: horaDeLaClase(), inscritos: 21 }]);
        expect(auditadasAntes).toHaveLength(0);
        expect(guardada.status, guardada.texto).toBe(200);
        expect(await leerAuditoriaDeAcademia(A(), 'CUPOS_POR_HORA_ACTUALIZADOS')).toHaveLength(1);
      });

      it('con la confirmación se guarda aunque haya una agendada: la agendada sigue AGENDADA, nadie pierde su lugar y la hora no recibe inscripciones nuevas (SIN_CUPO)', async () => {
        await llenar(20);
        const x = await agendada(SABADO_14);

        const guardada = await cambiarCupo(20, true);
        const envio = await inscribir();

        expect(guardada.status, guardada.texto).toBe(200);
        expect((await leerAgendadas(A())).find((f) => f.id === x.id)?.estado).toBe('AGENDADA');
        expect(resumen(envio)[1]).toBe('SIN_CUPO');
      });
    });

    it('una clase con solo una agendada cuenta como «con inscritos»: desactivarla responde 409 CLASE_CON_INSCRITOS con detalles.inscritos 1; cancelada la agendada, se desactiva (200)', async () => {
      const x = await agendada(SABADO_14);

      const rechazada = await cambiarClase({ activo: false });
      await cancelarAgendadaApi(ctx, cookies.secretaria, x.id);
      const desactivada = await cambiarClase({ activo: false });

      expect(resumen(rechazada), rechazada.texto).toEqual([409, 'CLASE_CON_INSCRITOS']);
      expect(detallesDe(rechazada)['inscritos']).toBe(1);
      expect(desactivada.status, desactivada.texto).toBe(200);
    });

    it('una agendada de un día pasado o cancelada no impide desactivar la clase', async () => {
      const { alumno, h } = await alumnoConHabilitacion();
      await sembrarAgendadaAsistida(esc, {
        habilitacionId: h.id,
        alumnoId: alumno.alumnoId,
        claseId: clase.id,
        fecha: SABADO_7,
        matriculaOrigenId: alumno.matriculaId,
        llegadaEn: enLima(SABADO_7, '18:05'),
      });
      await agendada(SABADO_14, 'CANCELADA');

      const desactivada = await cambiarClase({ activo: false });

      expect(desactivada.status, desactivada.texto).toBe(200);
    });
  });
});

describe('la renovación en efectivo del mes de la agendada (criterio 21)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia & EscenarioMesSiguiente;
  let plan: PlanDePrueba;
  let clase: ClaseDePrueba;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018b(ctx);
    ({ plan, clase } = await crearPlanYClaseSabado(esc.e));
    await abrirCajaPara(esc, INSTANTES.viernes27);
    cookies = en(ctx, esc, INSTANTES.viernes27);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const renovar = async (): Promise<RespuestaApi> => {
    const alumno = await crearAlumnoVencido(ctx, esc);
    const { respuesta } = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumno.alumnoId, {
      total: '40.00',
      seleccion: { planId: plan.id, claseIds: [clase.id] },
    });
    return respuesta;
  };

  it('con 19 matrículas de diciembre y una agendada del sábado 5/12, la renovación de diciembre responde 409 SIN_CUPO; con la agendada cancelada, entra (201)', async () => {
    await llenarClase(A(), clase.id, plan.id, 19, { ahora: INSTANTES.viernes27, mes: DICIEMBRE });
    const alumno = await sembrarAlumnoDeRecuperables(esc, { mes: OCTUBRE });
    const h = await sembrarHabilitacion(esc, {
      alumnoId: alumno.alumnoId,
      matriculaOrigenId: alumno.matriculaId,
      fechaLimite: '2026-12-31',
      autorizadoEn: enLima('2026-11-26', '10:00'),
    });
    const x = await agendarApi(ctx, cookies.secretaria, h.id, cuerpoAgendar(clase.id, SABADO_5_DIC));
    const agendadaId = agendadaDe(x).id;

    const sinCupo = await renovar();
    const cancelada = await cancelarAgendadaApi(ctx, cookies.secretaria, agendadaId);
    const conCupo = await renovar();

    expect(resumen(sinCupo), sinCupo.texto).toEqual([409, 'SIN_CUPO']);
    expect(cancelada.status, cancelada.texto).toBe(200);
    expect(conCupo.status, conCupo.texto).toBe(201);
    expect(codigoDe(sinCupo)).toBe('SIN_CUPO');
  });

  it('la agendada de otro sábado de diciembre cuenta como una: con 18 matrículas de diciembre y dos agendadas (5/12 y 12/12) todavía queda 1 lugar y la renovación entra', async () => {
    await llenarClase(A(), clase.id, plan.id, 18, { ahora: INSTANTES.viernes27, mes: DICIEMBRE });
    for (const fecha of [SABADO_5_DIC, '2026-12-12']) {
      const alumno = await sembrarAlumnoDeRecuperables(esc, { mes: OCTUBRE });
      const h = await sembrarHabilitacion(esc, {
        alumnoId: alumno.alumnoId,
        matriculaOrigenId: alumno.matriculaId,
        fechaLimite: '2026-12-31',
        autorizadoEn: enLima('2026-11-26', '10:00'),
      });
      agendadaDe(await agendarApi(ctx, cookies.secretaria, h.id, cuerpoAgendar(clase.id, fecha)));
    }

    const respuesta = await renovar();

    expect(respuesta.status, respuesta.texto).toBe(201);
  });
});
