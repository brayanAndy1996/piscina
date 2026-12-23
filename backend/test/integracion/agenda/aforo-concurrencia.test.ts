// spec: 018-clases-recuperables (pruebas protegidas)
// A4 aprobado por Bryan el 06/12/2026 (solo montaje: lo que se esperaba no cambia).
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 19, 29 y 32; D-43 punto 9, aprobada por Bryan el 22/12/2026): el último cupo es el de la hora (`detalles.horas`) y el `PATCH` del aforo pasa a ser el `PUT` del cupo.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { diaYHoraDeClase, horarioDeClases, ponerCupo } from '../../utilidades/cupos-por-hora';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en, enLima, type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cambiarHorario, clasesDeLaMatricula, crearAlumnoDeHorario } from '../../utilidades/escenario-horario';
import { enviarPublico, type EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { cuerpoCobro, rutaCobro } from '../../utilidades/escenario-pagos';
import { sembrarRechazada } from '../../utilidades/escenario-pagos-007b';
import {
  abrirCajaPara,
  crearAlumnoVencido,
  DICIEMBRE,
  INSTANTES,
  registrarRenovacion,
} from '../../utilidades/escenario-renovacion';
import {
  agendadaDe,
  agendarApi,
  cuerpoAgendar,
  detallesDe,
  leerAgendadas,
  ocupacionDelDia,
  prepararEscenarioDe018b,
  resumen,
  SABADO_5_DIC,
} from '../../utilidades/escenario-agenda';
import { OCTUBRE, sembrarAlumnoDeRecuperables, sembrarHabilitacion } from '../../utilidades/escenario-recuperables';
import {
  conRetencion,
  crearPlanYClaseSabado,
  cuerpoInscripcion,
  llenarClase,
  type RespuestaApi,
  retenerClases,
} from '../../utilidades/inscripciones';
import { lineasJson } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import { type ClaseDePrueba, type PlanDePrueba } from '../../utilidades/planes-clases';

// Criterio 22 (crítico, RN-11, regla «Cupo de una clase» de 004): pruebas deterministas (espera comprobada en `pg_locks`, con `pg_blocking_pids`), sin `40P01` ni 500, con un solo lugar libre en C el día D: dos agendadas de alumnos distintos (201 y `SIN_CUPO`); una agendada y el envío de una inscripción pública; una agendada y una
// renovación en efectivo del mes de D; una agendada y un cambio de horario que agrega C; una agendada y el cobro tras un rechazo; una agendada y un `PATCH` que baja el aforo sin confirmar. En cada caso, uno de los dos gana y el otro responde su código de cupo; nunca la ocupación del día pasa del aforo.
// Cómo se prueba: la prueba retiene con `SELECT … FOR UPDATE` la fila de la clase (la que toma `bloquearClasesParaCupo`), envía las dos operaciones en orden de llegada, comprueba que las dos esperan y recién entonces suelta; gana la primera en llegar a la cola. Cada pareja se prueba en los dos órdenes de llegada. Una implementación que decida el cupo
// antes de bloquear la clase deja pasar a las dos.
// Lecturas estrictas elegidas: (1) los casos de noviembre usan el miércoles 11/11/2026 10:00 (Lima) como «ahora», la clase C del sábado de las 18:00 con aforo 20 y 19 matrículas de noviembre, y la agendada del sábado 14/11; la renovación en efectivo es de diciembre (viernes 27/11 10:00, la ventana de la 010a) con 19 matrículas de diciembre y
// la agendada del sábado 5/12; (2) el `PATCH` se prueba con aforo 21 y 20 matrículas (un solo lugar libre): si la agendada entra primero, bajar el aforo a 20 sin confirmar responde 409 `AFORO_MENOR_QUE_INSCRITOS` con `detalles.inscritos` 21 y no escribe; si el `PATCH` entra primero (200, aforo 20), la agendada responde `SIN_CUPO`;
// (3) «sin `40P01` ni 500» se comprueba también en el registro técnico (ninguna línea con `40P01`, `deadlock` ni `interbloqueo` y ninguna de nivel de error) y porque ninguna respuesta es 5xx; (4) el resultado de cada operación en el orden de llegada se compara con su código de cupo de hoy (`SIN_CUPO`; el cambio de horario y el cobro, el mismo).

const INTERBLOQUEO = /40P01|deadlock|interbloqueo/i;
const AHORA = enLima('2026-11-11', '10:00');
const SABADO_14 = '2026-11-14';

type Orden = readonly [string, boolean];
const ORDENES: readonly Orden[] = [
  ['la agendada llega primero', true],
  ['la otra operación llega primero', false],
];

describe('el último cupo de un día: la agendada frente a las demás operaciones de cupo (criterio 22)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let plan: PlanDePrueba;
  let clase: ClaseDePrueba;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018b(ctx);
    ({ plan, clase } = await crearPlanYClaseSabado(esc.e));
    cookies = en(ctx, esc, AHORA);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const sinInterbloqueo = (respuestas: readonly Pick<RespuestaApi, 'status' | 'texto'>[]) => {
    for (const r of respuestas) expect(r.status, r.texto).toBeLessThan(500);
    expect(lineas.join('\n'), 'el registro técnico no menciona un interbloqueo').not.toMatch(INTERBLOQUEO);
    const errores = lineasJson(lineas).filter(
      (registro) => typeof registro['level'] === 'number' && registro['level'] >= 50,
    );
    expect(errores, 'ninguna línea de nivel de error').toEqual([]);
  };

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
  const agendarDe =
    (habilitacionId: string, fecha = SABADO_14, sesion = cookies.secretaria) =>
    () =>
      agendarApi(ctx, sesion, habilitacionId, cuerpoAgendar(clase.id, fecha));
  const ocupacionDelSabado = (fecha = SABADO_14) => ocupacionDelDia(A(), clase.id, fecha, AHORA);

  /** Envía las dos operaciones en el orden dado con la clase retenida y comprueba que las dos esperaron. */
  async function cruzar(enviar: readonly (() => Promise<RespuestaApi>)[]): Promise<[RespuestaApi, RespuestaApi]> {
    const { resultados, todasEsperaron } = await conRetencion({
      academiaId: A(),
      retener: retenerClases([clase.id], A()),
      enviar,
      enOrden: true,
      liberar: 'COMMIT',
    });
    expect(todasEsperaron, 'las dos operaciones debían quedar esperando el bloqueo de la clase').toBe(true);
    return resultados as [RespuestaApi, RespuestaApi];
  }

  describe.each(ORDENES)('%s', (_nombre, agendadaPrimero) => {
    const orden = <T>(agendada: T, otra: T): readonly [T, T] => (agendadaPrimero ? [agendada, otra] : [otra, agendada]);

    it('dos agendadas de alumnos distintos con un lugar libre: la primera en llegar 201 y la otra 409 SIN_CUPO con la clase en detalles.horas; una sola fila AGENDADA nueva y la ocupación del día en 20', async () => {
      await llenarClase(A(), clase.id, plan.id, 19, { ahora: AHORA });
      const uno = await alumnoConHabilitacion();
      const otro = await alumnoConHabilitacion();
      const antes = (await leerAgendadas(A())).length;

      const [primera, segunda] = await cruzar(orden(agendarDe(uno.h.id), agendarDe(otro.h.id)));

      expect(agendadaDe(primera).fecha).toBe(SABADO_14);
      expect(resumen(segunda), segunda.texto).toEqual([409, 'SIN_CUPO']);
      expect(detallesDe(segunda)['horas']).toEqual(horarioDeClases([clase.id]));
      expect(await leerAgendadas(A())).toHaveLength(antes + 1);
      expect(await ocupacionDelSabado()).toBe(20);
      sinInterbloqueo([primera, segunda]);
    });

    it('una agendada y el envío de una inscripción pública: gana la primera en llegar y la otra responde 409 SIN_CUPO; la ocupación del día queda en 20', async () => {
      await llenarClase(A(), clase.id, plan.id, 19, { ahora: AHORA });
      const { h } = await alumnoConHabilitacion();
      const cuerpo = await cuerpoInscripcion(esc.e, { plan, clases: [clase], ahora: AHORA });

      const [primera, segunda] = await cruzar(orden(agendarDe(h.id), () => enviarPublico(ctx, cuerpo)));

      expect(primera.status, primera.texto).toBe(201);
      expect(resumen(segunda), segunda.texto).toEqual([409, 'SIN_CUPO']);
      expect(await ocupacionDelSabado()).toBe(20);
      sinInterbloqueo([primera, segunda]);
    });

    it('una agendada y un cambio de horario que agrega C: gana la primera en llegar y la otra responde 409 SIN_CUPO; el cambio perdido no escribe', async () => {
      await llenarClase(A(), clase.id, plan.id, 19, { ahora: AHORA });
      const { h } = await alumnoConHabilitacion();
      const alumno = await crearAlumnoDeHorario(ctx, esc, { plan: esc.planUnDia, claseIds: [esc.sabado17.id] });
      const cambio = () => cambiarHorario(ctx, cookies.secretaria, alumno.matriculaId, [clase.id]);

      const [primera, segunda] = await cruzar(orden(agendarDe(h.id), cambio));

      const ganoLaAgendada = agendadaPrimero;
      expect(primera.status, primera.texto).toBe(ganoLaAgendada ? 201 : 200);
      expect(resumen(segunda), segunda.texto).toEqual([409, 'SIN_CUPO']);
      expect(await clasesDeLaMatricula(A(), alumno.matriculaId)).toEqual(
        ganoLaAgendada ? [esc.sabado17.id] : [clase.id],
      );
      expect(await ocupacionDelSabado()).toBe(20);
      sinInterbloqueo([primera, segunda]);
    });

    it('una agendada y el cobro tras un rechazo: gana la primera en llegar y la otra responde 409 SIN_CUPO; la ocupación del día queda en 20', async () => {
      await llenarClase(A(), clase.id, plan.id, 19, { ahora: AHORA });
      const { h } = await alumnoConHabilitacion();
      const rechazada = await sembrarRechazada(esc.e, { planId: plan.id, claseIds: [clase.id], ahora: AHORA });
      const cobro = () =>
        ctx.http.post(rutaCobro(rechazada.solicitudId), cuerpoCobro('42.00'), { cookie: cookies.secretaria });

      const [primera, segunda] = await cruzar(orden(agendarDe(h.id), cobro));

      expect(primera.status, primera.texto).toBe(201);
      expect(resumen(segunda), segunda.texto).toEqual([409, 'SIN_CUPO']);
      expect(await ocupacionDelSabado()).toBe(20);
      sinInterbloqueo([primera, segunda]);
    });

    it('una agendada y un PUT que baja el cupo sin confirmar (cupo 21, 20 matrículas): si la agendada entra primero, el PUT responde 409 CUPO_MENOR_QUE_INSCRITOS con inscritos 21 y no escribe; si el PUT entra primero (200), la agendada responde 409 SIN_CUPO', async () => {
      const { horaInicio } = diaYHoraDeClase(clase.id);
      await ponerCupo(A(), horaInicio, 21);
      await llenarClase(A(), clase.id, plan.id, 20, { ahora: AHORA });
      const { h } = await alumnoConHabilitacion();
      const bajar = () =>
        ctx.http.enviar('PUT', '/api/configuracion/cupos-por-hora', {
          cookie: cookies.admin,
          cuerpo: { cupos: [{ horaInicio, cupo: 20 }] },
        });

      const [primera, segunda] = await cruzar(orden(agendarDe(h.id), bajar));

      if (agendadaPrimero) {
        expect(primera.status, primera.texto).toBe(201);
        expect(resumen(segunda), segunda.texto).toEqual([409, 'CUPO_MENOR_QUE_INSCRITOS']);
        expect(detallesDe(segunda)['horas']).toEqual([{ horaInicio, inscritos: 21 }]);
        expect(await leerAuditoriaDeAcademia(A(), 'CUPOS_POR_HORA_ACTUALIZADOS')).toHaveLength(0);
      } else {
        expect(primera.status, primera.texto).toBe(200);
        expect(resumen(segunda), segunda.texto).toEqual([409, 'SIN_CUPO']);
        expect(await leerAuditoriaDeAcademia(A(), 'CUPOS_POR_HORA_ACTUALIZADOS')).toHaveLength(1);
      }
      const cupo = agendadaPrimero ? 21 : 20;
      expect(await ocupacionDelSabado(), 'la ocupación del día no pasa del cupo vigente').toBeLessThanOrEqual(cupo);
      sinInterbloqueo([primera, segunda]);
    });
  });

  describe('sin retener nada: varias operaciones a la vez por los últimos lugares', () => {
    it('cinco agendadas de alumnos distintos por tres lugares libres: exactamente tres 201 y dos 409 SIN_CUPO, sin 5xx, y la ocupación del día en 20', async () => {
      await llenarClase(A(), clase.id, plan.id, 17, { ahora: AHORA });
      const alumnos = [];
      for (let i = 0; i < 5; i++) alumnos.push(await alumnoConHabilitacion());

      const respuestas = await Promise.all(alumnos.map((a) => agendarDe(a.h.id)()));

      expect(respuestas.filter((r) => r.status === 201)).toHaveLength(3);
      expect(respuestas.filter((r) => r.status !== 201).map((r) => resumen(r))).toEqual([
        [409, 'SIN_CUPO'],
        [409, 'SIN_CUPO'],
      ]);
      expect(await ocupacionDelSabado()).toBe(20);
      sinInterbloqueo(respuestas);
    });

    it('dos agendadas y dos envíos de la inscripción pública por tres lugares libres: tres ganan y uno recibe SIN_CUPO, sin 5xx, y la ocupación del día no pasa de 20', async () => {
      await llenarClase(A(), clase.id, plan.id, 17, { ahora: AHORA });
      const a = await alumnoConHabilitacion();
      const b = await alumnoConHabilitacion();
      const cuerpos = [
        await cuerpoInscripcion(esc.e, { plan, clases: [clase], ahora: AHORA }),
        await cuerpoInscripcion(esc.e, { plan, clases: [clase], ahora: AHORA }),
      ];

      const respuestas = await Promise.all([
        agendarDe(a.h.id)(),
        enviarPublico(ctx, cuerpos[0]),
        agendarDe(b.h.id)(),
        enviarPublico(ctx, cuerpos[1]),
      ]);

      expect(respuestas.filter((r) => r.status === 201)).toHaveLength(3);
      expect(respuestas.filter((r) => r.status !== 201).map((r) => resumen(r))).toEqual([[409, 'SIN_CUPO']]);
      expect(await ocupacionDelSabado()).toBeLessThanOrEqual(20);
      sinInterbloqueo(respuestas);
    });
  });
});

describe('el último cupo de diciembre: la agendada frente a la renovación en efectivo (criterio 22)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia & EscenarioMesSiguiente;
  let plan: PlanDePrueba;
  let clase: ClaseDePrueba;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018b(ctx);
    ({ plan, clase } = await crearPlanYClaseSabado(esc.e));
    await abrirCajaPara(esc, INSTANTES.viernes27);
    cookies = en(ctx, esc, INSTANTES.viernes27);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;

  it.each(ORDENES)(
    'con 19 matrículas de diciembre y %s: gana la primera en llegar (201) y la otra responde 409 SIN_CUPO; la ocupación del 5/12 queda en 20 y no hay 40P01 ni 5xx',
    async (_nombre, agendadaPrimero) => {
      await llenarClase(A(), clase.id, plan.id, 19, { ahora: INSTANTES.viernes27, mes: DICIEMBRE });
      const alumno = await sembrarAlumnoDeRecuperables(esc, { mes: OCTUBRE });
      const h = await sembrarHabilitacion(esc, {
        alumnoId: alumno.alumnoId,
        matriculaOrigenId: alumno.matriculaId,
        fechaLimite: '2026-12-31',
        autorizadoEn: enLima('2026-11-26', '10:00'),
      });
      const vencido = await crearAlumnoVencido(ctx, esc);
      const agendar = () => agendarApi(ctx, cookies.secretaria, h.id, cuerpoAgendar(clase.id, SABADO_5_DIC));
      const renovar = async (): Promise<RespuestaApi> =>
        (
          await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, vencido.alumnoId, {
            total: '40.00',
            seleccion: { planId: plan.id, claseIds: [clase.id] },
          })
        ).respuesta;

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerClases([clase.id], A()),
        enviar: agendadaPrimero ? [agendar, renovar] : [renovar, agendar],
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(todasEsperaron, 'las dos operaciones debían quedar esperando el bloqueo de la clase').toBe(true);
      const [primera, segunda] = resultados as [RespuestaApi, RespuestaApi];
      expect(primera.status, primera.texto).toBe(201);
      expect(resumen(segunda), segunda.texto).toEqual([409, 'SIN_CUPO']);
      expect(await ocupacionDelDia(A(), clase.id, SABADO_5_DIC, INSTANTES.viernes27)).toBe(20);
      for (const r of resultados) expect(r.status, r.texto).toBeLessThan(500);
      expect(lineas.join('\n')).not.toMatch(INTERBLOQUEO);
    },
  );
});
