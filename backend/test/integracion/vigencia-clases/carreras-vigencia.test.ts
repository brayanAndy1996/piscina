// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 24, 26, 27 y 31 y «Pruebas protegidas que cambian»; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): con el `PATCH` primero, la operación ya no se rechaza por la vigencia: entra y queda «sin entrenador» (5 a). Las demás comprobaciones no cambian.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import {
  cuerpoParaMes,
  enviarPublico,
  type EscenarioMesSiguiente,
  prepararEscenarioDeMesSiguiente,
} from '../../utilidades/escenario-mes-siguiente';
import {
  abrirCajaPara,
  crearAlumnoVencido,
  matriculaDelMes,
  registrarRenovacion,
  resumen,
  sembrarTitulares,
} from '../../utilidades/escenario-renovacion';
import {
  conRetencion,
  detallesDe,
  ocupacionDeClase,
  type RespuestaApi,
  retenerClases,
} from '../../utilidades/inscripciones';
import type { ClaseDePrueba, PlanDePrueba } from '../../utilidades/planes-clases';
import {
  crearClaseConVigencia,
  crearPlanDeVigencia,
  leerVigencia,
  MES_ENE_2027,
  T27_DIC,
} from '../../utilidades/vigencia-clases';

// Criterio 5 (crítico, RN-11): pruebas deterministas (espera comprobada con `pg_blocking_pids`), sin `40P01` ni 500, con `RELOJ` fijo el 27/12/2026 (ventana abierta, N = 5; M es diciembre y M+1, enero): a) un `PATCH` que pone `vigenciaFin` = M sobre c
// llega primero; un envío público para M+1 a la hora de c espera; el `PATCH` confirma; el envío entra y queda sin clase; b) un envío público para M+1 con c confirma su reserva mientras el `PATCH` espera; el `PATCH` responde 409
// `VIGENCIA_CON_INSCRITOS` con `meses: [M+1]`; c) lo mismo que b con la renovación de M+1 (010a) y con un cambio de horario (010c) que lleva una matrícula de M+1 a c (y, como a, con las dos operaciones después del `PATCH`). Después de cada prueba, ninguna matrícula de X
// queda unida a una clase no vigente en X.
// Cómo se prueba (como el criterio 42 de la 005): la prueba retiene con `SELECT … FOR UPDATE` la fila de c (la que toma `bloquearClasesParaCupo`), envía las dos operaciones en orden (cada una cuando la anterior ya quedó esperando), comprueba que las dos esperan y
// recién entonces confirma: la primera en llegar a la cola gana. Lecturas elegidas: (1) c es una clase BASICO de los jueves a las 10:00 con aforo 30, sin vigencia; (2) el `PATCH` que corta en diciembre es `{ vigenciaFin: '2026-12' }`; (3) la renovación es de un
// alumno `ALUMNO_VENCIDO` (sin prioridad) en efectivo, con la caja de hoy; el cambio de horario lleva la matrícula `VIGENTE` de enero de un titular de otra clase (jueves 11:00) a c; (4) cada operación tiene antes una prueba de control sin carrera.

const INTERBLOQUEO = /40P01|deadlock|interbloqueo/i;

type Operacion = 'envio' | 'renovacion' | 'horario';

describe('el cambio de vigencia y el cupo a la vez (criterio 5)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;
  let plan: PlanDePrueba;
  let c: ClaseDePrueba;
  let origen: ClaseDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    ctx.correo.mensajes.length = 0;
    cookies = en(ctx, esc, T27_DIC);
    await abrirCajaPara(esc, T27_DIC);
    plan = await crearPlanDeVigencia(esc.e.A.id);
    c = await crearClaseConVigencia(esc.e.A.id, { dia: 4, hora: '10:00' });
    origen = await crearClaseConVigencia(esc.e.A.id, { dia: 4, hora: '11:00' });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const patchCortaEnDiciembre = (): Promise<RespuestaApi> =>
    ctx.http.enviar('PATCH', `/api/clases/${c.id}`, { cookie: cookies.admin, cuerpo: { vigenciaFin: '2026-12' } });

  /** Prepara lo que cada operación necesita y devuelve la operación (sin enviarla). */
  async function preparar(operacion: Operacion): Promise<() => Promise<RespuestaApi>> {
    if (operacion === 'envio') {
      const cuerpo = await cuerpoParaMes(esc.e, '2027-01', { plan, clases: [c] });
      return () => enviarPublico(ctx, cuerpo);
    }
    if (operacion === 'renovacion') {
      const alumno = await crearAlumnoVencido(ctx, esc);
      return async () =>
        (
          await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumno.alumnoId, {
            total: '40.00',
            seleccion: { mes: '2027-01', planId: plan.id, claseIds: [c.id] },
          })
        ).respuesta;
    }
    const [alumnoId] = await sembrarTitulares(A(), plan.id, 1, { claseIds: [origen.id], mes: MES_ENE_2027 });
    const matricula = await matriculaDelMes(A(), alumnoId as string, MES_ENE_2027);
    return () => cambiarHorario(ctx, cookies.secretaria, matricula.id, [c.id]);
  }

  const ocupacionDeEnero = () => ocupacionDeClase(A(), c.id, MES_ENE_2027, T27_DIC);
  /** Las matrículas de enero que ocupan cupo en el jueves a las 10:00 (la hora de c), tengan clase o no. */
  const enLaHoraDeC = async (): Promise<(string | null)[]> => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT h.clase_id FROM horarios_con_clase h JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
        WHERE h.academia_id = $1::uuid AND h.dia_semana = 4 AND h.hora_inicio = '10:00' AND m.anio = 2027 AND m.mes = 1
          AND m.estado IN ('VIGENTE', 'RESERVADA')`,
      [A()],
      { academiaId: A() },
    );
    return (rows as { clase_id: string | null }[]).map((fila) => fila.clase_id);
  };
  const OK_DE: Record<Operacion, number> = { envio: 201, renovacion: 201, horario: 200 };
  const NOMBRE: Record<Operacion, string> = {
    envio: 'un envío público para enero',
    renovacion: 'la renovación de enero (010a)',
    horario: 'un cambio de horario (010c) que lleva una matrícula de enero a c',
  };
  const OPERACIONES: Operacion[] = ['envio', 'renovacion', 'horario'];

  describe.each(OPERACIONES)('%s', (operacion) => {
    it(`criterio 5 (control): sin carrera, ${NOMBRE[operacion]} entra en c, que no tiene vigencia`, async () => {
      const enviar = await preparar(operacion);

      const respuesta = await enviar();

      expect(respuesta.status, respuesta.texto).toBe(OK_DE[operacion]);
      expect(await ocupacionDeEnero()).toBe(1);
      expect(await enLaHoraDeC()).toEqual([c.id]);
    });

    it(`criterio 5 a: el PATCH que corta en diciembre llega primero y ${NOMBRE[operacion]} espera: el PATCH confirma (200) y la operación entra, sin clase`, async () => {
      const enviar = await preparar(operacion);

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerClases([c.id], A()),
        enviar: [patchCortaEnDiciembre, enviar],
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(todasEsperaron, 'las dos peticiones debían quedar esperando el bloqueo de la prueba').toBe(true);
      const [parche, op] = resultados as [RespuestaApi, RespuestaApi];
      expect(parche.status, parche.texto).toBe(200);
      expect(op.status, op.texto).toBe(OK_DE[operacion]);
      expect(await leerVigencia(A(), c.id)).toEqual({ vigencia_inicio: null, vigencia_fin: '2026-12-31' });
      expect(await ocupacionDeEnero(), 'nadie queda unido a c en enero').toBe(0);
      expect(await enLaHoraDeC()).toEqual([null]);
      for (const respuesta of resultados) expect(respuesta.texto).not.toMatch(INTERBLOQUEO);
    });

    it(`criterio 5 b: ${NOMBRE[operacion]} llega primero y confirma mientras el PATCH espera: la operación entra y el PATCH responde 409 VIGENCIA_CON_INSCRITOS con meses [2027-01]`, async () => {
      const enviar = await preparar(operacion);

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerClases([c.id], A()),
        enviar: [enviar, patchCortaEnDiciembre],
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(todasEsperaron, 'las dos peticiones debían quedar esperando el bloqueo de c').toBe(true);
      const [op, parche] = resultados as [RespuestaApi, RespuestaApi];
      expect(op.status, op.texto).toBe(OK_DE[operacion]);
      expect(resumen(parche), parche.texto).toEqual([409, 'VIGENCIA_CON_INSCRITOS']);
      expect(detallesDe(parche)['meses']).toEqual(['2027-01']);
      expect(await leerVigencia(A(), c.id)).toEqual({ vigencia_inicio: null, vigencia_fin: null });
      expect(await ocupacionDeEnero()).toBe(1);
      expect(await enLaHoraDeC()).toEqual([c.id]);
      for (const respuesta of resultados) expect(respuesta.texto).not.toMatch(INTERBLOQUEO);
    });
  });

  it('criterio 5: dos PATCH de vigencia contrapuestos sobre c (uno corta en diciembre y otro empieza en febrero) terminan sin 40P01 ni 500 y con una vigencia coherente', async () => {
    const cortar = patchCortaEnDiciembre;
    const empezar = (): Promise<RespuestaApi> =>
      ctx.http.enviar('PATCH', `/api/clases/${c.id}`, { cookie: cookies.admin, cuerpo: { vigenciaInicio: '2027-02' } });

    const { resultados, todasEsperaron } = await conRetencion({
      academiaId: A(),
      retener: retenerClases([c.id], A()),
      enviar: [cortar, empezar],
      enOrden: true,
      liberar: 'COMMIT',
    });

    expect(todasEsperaron).toBe(true);
    const [primero, segundo] = resultados as [RespuestaApi, RespuestaApi];
    expect(primero.status, primero.texto).toBe(200);
    expect([segundo.status, resumen(segundo)[1]], segundo.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(await leerVigencia(A(), c.id)).toEqual({ vigencia_inicio: null, vigencia_fin: '2026-12-31' });
  });
});
