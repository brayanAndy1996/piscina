// spec: 038-cupo-por-hora (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import { agendarApi, crearAlumnoDeAgenda, cuerpoAgendar } from '../../utilidades/escenario-agenda';
import { cambiarMatricula, en } from '../../utilidades/escenario-asistencia';
import { cambiarNivelConHorario } from '../../utilidades/escenario-cambio-nivel';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { cambiarHorario, crearAlumnoDeHorario } from '../../utilidades/escenario-horario';
import { type EscenarioMesSiguiente, prepararEscenarioDeMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { rutaRechazo } from '../../utilidades/escenario-pagos-007b';
import { asignarRecuperacionApi, cuerpoRecuperacion } from '../../utilidades/escenario-recuperaciones';
import {
  abrirCajaPara,
  cuerpoEfectivoRenovacion,
  datosComprobanteRenovacion,
  renovacionDe,
  renovarConComprobante,
  renovarEnEfectivo,
} from '../../utilidades/escenario-renovacion';
import { cuerpoInscripcion, type RespuestaApi, rutaPublica } from '../../utilidades/inscripciones';
import {
  abrirRetenedor,
  type ClaseDePrueba,
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  crearPlanDePrueba,
  type PlanDePrueba,
} from '../../utilidades/planes-clases';

// Criterio 30 b (crítico, D-06; ronda 3). R3-F1: toda vía lee matrículas, reservas y extras en una sola sentencia después de bloquear: un alumno que pasa de una cuenta a otra en ese instante (se rechaza su
// pago) nunca queda fuera de todas. R3-F2: quien ya renovó y cambia de horario o de nivel hacia una hora que recibe la recuperación de un cierre de ese mes se mide como alguien nuevo (también se le
// restan las reservas); en las demás horas sigue la regla de 010.
// «Ahora» es el lunes 28/12/2026 a las 10:00 de Lima (diciembre es M). El miércoles 06/01/2027 se cierra de 12:00 a 13:00 y se recupera el jueves 07/01 a las 10:00.

const AHORA = enLima('2026-12-28', '10:00');
const ENERO = '2027-01';
const DESTINO = { fecha: '2027-01-07', horaInicio: '10:00' };
const JUEVES_10 = { diaSemana: 4, horaInicio: '10:00' };
const SIN_CUPO = [409, 'SIN_CUPO', { horas: [JUEVES_10] }];

describe('una sola lectura y quien vuelve a su hora (criterio 30 b, ronda 3)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;
  let plan: PlanDePrueba;
  let planDos: PlanDePrueba;
  let miercoles12: ClaseDePrueba;
  let jueves10: ClaseDePrueba;

  const A = () => esc.e.A.id;
  /** Cada clase con su entrenador: nadie tiene dos en el mismo bloque. */
  const clase = async (dia: number, hora: string) =>
    crearClaseDePrueba(A(), (await crearEntrenadorDePrueba(A())).id, { dia_semana: dia, hora_inicio: hora });
  const planDe = (veces: number) =>
    crearPlanDePrueba(A(), {
      nombre: `${veces} por semana a cualquier hora`,
      veces_por_semana: veces,
      clases_por_mes: veces * 4,
      precio: `${veces * 40}.00`,
      dias_permitidos: [1, 2, 3, 4, 5, 6],
      franjas_permitidas: ['08:00', '10:00', '12:00'],
      niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
    });

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    plan = await planDe(1);
    planDos = await planDe(2);
    await ponerCupo(A(), '08:00', 20);
    await ponerCupo(A(), '12:00', 20);
    miercoles12 = await clase(3, '12:00');
    jueves10 = await clase(4, '10:00');
    ctx.reloj.fijar(AHORA);
    cookies = en(ctx, esc, AHORA);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  /** Un titular: alumno con su matrícula de diciembre `VIGENTE` en esas clases. */
  async function titular(clases: ClaseDePrueba[], suPlan: PlanDePrueba = plan) {
    const alumno = await crearAlumnoDeHorario(ctx, esc, { plan: suPlan, claseIds: clases.map((c) => c.id) });
    await cambiarMatricula(A(), alumno.matriculaId, {
      anio: 2026,
      mes: 12,
      fecha_inicio: '2026-12-01',
      fecha_fin: '2026-12-31',
      estado: 'VIGENTE',
    });
    return alumno;
  }

  const detalle = (r: Pick<RespuestaApi, 'status' | 'body'>) => [r.status, r.body?.['codigo'], r.body?.['detalles']];

  async function renovar(alumnoId: string, clases: ClaseDePrueba[], suPlan = plan) {
    ctx.reloj.fijar(AHORA);
    return renovarEnEfectivo(
      ctx,
      cookies.secretaria,
      alumnoId,
      cuerpoEfectivoRenovacion(
        { mes: ENERO, planId: suPlan.id, claseIds: clases.map((c) => c.id) },
        suPlan === planDos ? '80.00' : '40.00',
      ),
    );
  }
  /** Renueva y devuelve la matrícula de enero. */
  async function renovado(alumnoId: string, clases: ClaseDePrueba[], suPlan = plan) {
    return renovacionDe(await renovar(alumnoId, clases, suPlan)).renovacion.matriculaId;
  }

  /** Cierra ese día de 12:00 a 13:00 y manda la recuperación de la clase del miércoles a `destino`. */
  async function recuperar(fechaCerrada: string, destino: object) {
    const cierre = await sembrarCierre(esc, { fecha: fechaCerrada, horaInicio: '12:00', horaFin: '13:00' });
    const respuesta = await asignarRecuperacionApi(
      ctx,
      cookies.admin,
      cierre.id,
      miercoles12.id,
      cuerpoRecuperacion({ ...destino }),
    );
    expect(respuesta.status, respuesta.texto).toBe(200);
  }

  describe('(a) R3-F1: el pago de enero de un titular se rechaza mientras otra persona pide su lugar', () => {
    let deAgenda: Awaited<ReturnType<typeof crearAlumnoDeAgenda>> | undefined;

    /**
     * Cupo 1 a las 10:00. T tiene miércoles 12:00 y jueves 10:00 y ya pidió enero por Yape solo con el miércoles (pendiente de verificación): el 07/01 va como afectado. Con el rechazo vuelve a ser reserva
     * del jueves 10:00. Antes y después del rechazo ocupa ese lugar. El rechazo solo mueve las 12:00.
     */
    async function preparar(via: string) {
      // El alumno de la agenda se crea con un pago por la API (caja del 11/11): antes de abrir la del 28/12.
      deAgenda = via.startsWith('agenda')
        ? await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { fechaLimite: '2027-01-31' } })
        : undefined;
      ctx.reloj.fijar(AHORA);
      await ponerCupo(A(), '10:00', 1);
      const t = await titular([miercoles12, jueves10], planDos);
      await abrirCajaPara(esc, AHORA);
      ctx.reloj.fijar(AHORA);
      const yape = await renovarConComprobante(ctx, t.alumnoId, {
        cookie: cookies.secretaria,
        datos: datosComprobanteRenovacion(
          { mes: ENERO, planId: plan.id, claseIds: [miercoles12.id] },
          '40.00',
          '2026-12-28',
        ),
      });
      const pagoId = renovacionDe(yape).pago.id;
      await recuperar('2027-01-06', DESTINO);
      const rechazar = () =>
        ctx.http.enviar('POST', rutaRechazo(pagoId), { cookie: cookies.admin, cuerpo: { motivo: 'No se lee' } });
      return { t, rechazar };
    }

    /** Las vías que piden el jueves 10:00 de enero; cada una deja lista su petición. */
    const VIAS: Record<string, () => Promise<() => Promise<RespuestaApi>>> = {
      'inscripción pública': async () => {
        const cuerpo = await cuerpoInscripcion(esc.e, {
          plan,
          clases: [jueves10],
          ahora: AHORA,
          sobre: { inscripcion: { mes: ENERO, montoMostrado: '40.00' } },
        });
        return () => ctx.http.enviar('POST', rutaPublica('academia-a', '/inscripcion'), { cuerpo });
      },
      'renovación de quien no es titular': async () => {
        const otro = await titular([esc.martes08]);
        return () => renovar(otro.alumnoId, [jueves10]);
      },
      'cambio de horario': async () => {
        const otro = await titular([esc.martes08]);
        const matriculaId = await renovado(otro.alumnoId, [esc.martes08]);
        return () => cambiarHorario(ctx, cookies.secretaria, matriculaId, [jueves10.id]);
      },
      'agenda de una recuperación': () => {
        const otro = deAgenda!;
        return Promise.resolve(() =>
          agendarApi(ctx, cookies.secretaria, otro.h.id, cuerpoAgendar(jueves10.id, DESTINO.fecha)),
        );
      },
    };

    /**
     * Con `tabla` tomada en exclusiva, envía la petición, espera a que quede detenida (o responda), lanza el rechazo y suelta la tabla en cuanto el rechazo responde o queda detenido también. No depende de
     * qué lea la vía ni en qué orden: la tabla se suelta siempre, así que nada puede quedarse colgado.
     */
    async function conBarrera(
      tabla: string,
      pedir: () => Promise<RespuestaApi>,
      rechazar: () => Promise<RespuestaApi>,
    ) {
      const retenedor = await abrirRetenedor(A());
      const observar = <T>(promesa: Promise<T>) => {
        const estado = { terminada: false, promesa };
        void promesa.then(
          () => (estado.terminada = true),
          () => (estado.terminada = true),
        );
        return estado;
      };
      const esperar = async (condicion: () => Promise<boolean>) => {
        for (let i = 0; i < 500 && !(await condicion()); i += 1) await new Promise((r) => setTimeout(r, 20));
      };
      try {
        await retenedor.consultar(`LOCK TABLE ${tabla} IN ACCESS EXCLUSIVE MODE`);
        const peticion = observar(pedir());
        await esperar(async () => peticion.terminada || (await retenedor.sesionesEsperando()) >= 1);
        const rechazo = observar(rechazar());
        await esperar(async () => rechazo.terminada || (await retenedor.sesionesEsperando()) >= 2);
        await retenedor.liberar('COMMIT');
        return { respuesta: await peticion.promesa, rechazo: await rechazo.promesa };
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    }

    async function comprobar(respuesta: RespuestaApi, rechazo: RespuestaApi, t: { alumnoId: string }): Promise<void> {
      expect(rechazo.status, rechazo.texto).toBe(200);
      expect([respuesta.status, respuesta.body?.['codigo']], respuesta.texto).toEqual([409, 'SIN_CUPO']);
      const suya = await renovar(t.alumnoId, [miercoles12, jueves10], planDos);
      expect(suya.status, suya.texto).toBe(201);
    }

    describe.each(Object.keys(VIAS))('%s', (via) => {
      it('sin cruzarse (el rechazo ya está hecho): 409 SIN_CUPO y el titular renueva sus dos días', async () => {
        const { t, rechazar } = await preparar(via);
        const pedir = await VIAS[via]!();

        const rechazo = await rechazar();
        const respuesta = await pedir();

        await comprobar(respuesta, rechazo, t);
      });

      it.each(['recuperaciones_agendadas', 'asistencias', 'recuperaciones_cierre'])(
        'con el rechazo en medio de su lectura (detenida en %s): 409 SIN_CUPO y el titular renueva sus dos días',
        async (tabla) => {
          const { t, rechazar } = await preparar(via);
          const pedir = await VIAS[via]!();

          const { respuesta, rechazo } = await conBarrera(tabla, pedir, rechazar);

          await comprobar(respuesta, rechazo, t);
        },
      );
    });
  });

  /** El ex titular del jueves 10:00: su matrícula de diciembre lo tiene y ya renovó enero el martes a las 08:00. Devuelve cómo vuelve. */
  async function exTitular() {
    const alumno = await titular([jueves10]);
    await abrirCajaPara(esc, AHORA);
    const matriculaId = await renovado(alumno.alumnoId, [esc.martes08]);
    return (via: 'horario' | 'nivel') => {
      ctx.reloj.fijar(AHORA);
      return via === 'horario'
        ? cambiarHorario(ctx, cookies.secretaria, matriculaId, [jueves10.id])
        : cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, matriculaId, [jueves10.id]);
    };
  }

  describe.each(['horario', 'nivel'] as const)('(b) R3-F2: quien ya renovó vuelve por cambio de %s', (via) => {
    it.each([
      [2, 409],
      [3, 200],
    ])('con un titular del jueves sin renovar y un pendiente del cierre, cupo %s: %s', async (cupo, estado) => {
      await ponerCupo(A(), '10:00', cupo);
      const volver = await exTitular();
      await titular([jueves10]);
      await titular([miercoles12]);
      await recuperar('2027-01-06', DESTINO);

      const cambio = await volver(via);

      if (estado === 409) expect(detalle(cambio), cambio.texto).toEqual(SIN_CUPO);
      else expect(cambio.status, cambio.texto).toBe(200);
    });

    it.each([
      [1, 409],
      [2, 200],
    ])(
      'con un pendiente del cierre que además es reserva del jueves (cuenta una vez), cupo %s: %s',
      async (cupo, estado) => {
        await ponerCupo(A(), '10:00', cupo);
        const volver = await exTitular();
        await titular([miercoles12, jueves10], planDos);
        await recuperar('2027-01-06', DESTINO);

        const cambio = await volver(via);

        if (estado === 409) expect(detalle(cambio), cambio.texto).toEqual(SIN_CUPO);
        else expect(cambio.status, cambio.texto).toBe(200);
      },
    );
  });

  describe.each(['horario', 'nivel'] as const)(
    '(c) sin recuperación de cierre de enero en esa hora, quien vuelve por cambio de %s sigue la regla de 010',
    (via) => {
      const CASOS: [string, () => Promise<void>][] = [
        ['sin ninguna recuperación', () => Promise.resolve()],
        [
          'con la recuperación de enero en otra hora',
          () => recuperar('2027-01-06', { ...DESTINO, horaInicio: '08:00' }),
        ],
        [
          'con una recuperación a esa hora de un cierre de diciembre',
          () => recuperar('2026-12-30', { fecha: '2026-12-31', horaInicio: '10:00' }),
        ],
      ];

      it.each(CASOS)('%s: no se le restan las reservas y entra con cupo 1', async (_caso, preparar) => {
        await ponerCupo(A(), '10:00', 20);
        const volver = await exTitular();
        await titular([jueves10]);
        await titular([miercoles12]);
        await preparar();
        await ponerCupo(A(), '10:00', 1);

        const cambio = await volver(via);

        expect(cambio.status, cambio.texto).toBe(200);
      });
    },
  );
});
