// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mesDe } from './escenario';
import { sembrarCobro } from '../../utilidades/cobros';
import { enLima } from '../../utilidades/caja';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import { agendarApi, crearAlumnoDeAgenda, cuerpoAgendar } from '../../utilidades/escenario-agenda';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { type EscenarioMesSiguiente, prepararEscenarioDeMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { asignarRecuperacionApi, cuerpoRecuperacion } from '../../utilidades/escenario-recuperaciones';
import { abrirCajaPara, cuerpoEfectivoRenovacion, renovarEnEfectivo } from '../../utilidades/escenario-renovacion';
import { cuerpoInscripcion, llenarClase, type RespuestaApi, rutaPublica } from '../../utilidades/inscripciones';
import {
  type ClaseDePrueba,
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  crearPlanDePrueba,
  type PlanDePrueba,
} from '../../utilidades/planes-clases';

// Spec 039, criterio 44 (crítico, RN-33, P-1 de 038): un cierre de cualquier mes futuro afecta a sus matrículas y a los titulares de la clase cerrada que aún no la tienen; la recuperación exige lugar contando las
// reservas de ese mes; un titular que renueva su propia hora no paga esos afectados. «Ahora» es el 28/12/2026 (diciembre es M). El miércoles 03/03/2027 se cierra de 12:00 a 13:00 y se recupera el jueves 04/03 a las 10:00.

const AHORA = enLima('2026-12-28', '10:00');
const CIERRE = '2027-03-03';
const RECUPERA = { fecha: '2027-03-04', horaInicio: '10:00' };
const JUEVES_10 = { diaSemana: 4, horaInicio: '10:00' };

describe('039c, cierres en meses futuros', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;
  let plan: PlanDePrueba;
  let miercoles12: ClaseDePrueba;
  let jueves10: ClaseDePrueba;

  const A = () => esc.e.A.id;
  const clase = async (dia: number, hora: string) =>
    crearClaseDePrueba(A(), (await crearEntrenadorDePrueba(A())).id, { dia_semana: dia, hora_inicio: hora });

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    plan = await crearPlanDePrueba(A(), {
      nombre: 'Una vez por semana',
      veces_por_semana: 1,
      clases_por_mes: 4,
      precio: '40.00',
      dias_permitidos: [3, 4],
      franjas_permitidas: ['10:00', '12:00'],
      niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
    });
    await ponerCupo(A(), '12:00', 20);
    miercoles12 = await clase(3, '12:00');
    jueves10 = await clase(4, '10:00');
    ctx.reloj.fijar(AHORA);
    cookies = en(ctx, esc, AHORA);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function titular(clases: ClaseDePrueba[], meses: string[] = ['2026-12'], suPlan = plan) {
    let alumnoId: string | undefined;
    for (const mes of meses) {
      const c = await sembrarCobro({
        academiaId: A(),
        planId: suPlan.id,
        claseIds: clases.map((x) => x.id),
        desde: mesDe(mes),
        meses: 1,
        conSolicitud: false,
        estado: 'VIGENTE',
        ...(alumnoId ? { alumnoId } : {}),
      });
      alumnoId = c.alumnoId;
    }
    return alumnoId as string;
  }
  const titulares = async (cantidad: number, clases: ClaseDePrueba[]) => {
    for (let i = 0; i < cantidad; i += 1) await titular(clases);
  };

  async function asignar(): Promise<RespuestaApi> {
    const cierre = await sembrarCierre(esc, {
      fecha: CIERRE,
      horaInicio: '12:00',
      horaFin: '13:00',
      registradoEn: enLima('2026-12-28', '09:00'),
    });
    ctx.reloj.fijar(AHORA);
    return asignarRecuperacionApi(ctx, cookies.admin, cierre.id, miercoles12.id, cuerpoRecuperacion(RECUPERA));
  }

  const sinCupo = (r: RespuestaApi) =>
    expect([r.status, r.body?.['codigo'], (r.body?.['detalles'] as { horas?: unknown })?.horas], r.texto).toEqual([
      409,
      'SIN_CUPO',
      [JUEVES_10],
    ]);

  async function inscribirJueves(mes: string): Promise<RespuestaApi> {
    ctx.reloj.fijar(AHORA);
    const cuerpo = await cuerpoInscripcion(esc.e, {
      plan,
      clases: [jueves10],
      ahora: AHORA,
      sobre: { inscripcion: { mes, meses: 1, montoMostrado: '40.00' } },
    });
    return ctx.http.post(rutaPublica('academia-a', '/inscripcion'), cuerpo, { cookie: cookies.secretaria });
  }

  describe('los afectados de marzo', () => {
    it.each([
      [1, 409],
      [2, 200],
    ])('dos titulares del miércoles (sin matrícula de marzo) cuentan: con cupo %i, %i', async (cupo, estado) => {
      await ponerCupo(A(), '10:00', cupo);
      await titulares(2, [miercoles12]);

      const respuesta = await asignar();

      expect(respuesta.status, respuesta.texto).toBe(estado);
      if (estado === 409) sinCupo(respuesta);
    });

    it('con dos titulares del jueves apartados y dos del miércoles, cupo 2: 409 SIN_CUPO', async () => {
      await ponerCupo(A(), '10:00', 2);
      await titulares(2, [jueves10]);
      await titulares(2, [miercoles12]);

      sinCupo(await asignar());
    });

    it('el titular cuyo plan ya no vale en marzo no es afectado ni reserva: cupo 1 con un afectado matriculado: 200', async () => {
      const deDiciembre = await crearPlanDePrueba(A(), {
        nombre: 'Solo diciembre',
        veces_por_semana: 1,
        clases_por_mes: 4,
        precio: '40.00',
        dias_permitidos: [3, 4],
        franjas_permitidas: ['10:00', '12:00'],
        niveles_aplicables: ['BASICO'],
        vigencia_fin: '2026-12-31',
      });
      await ponerCupo(A(), '10:00', 1);
      await titular([miercoles12], ['2026-12'], deDiciembre);
      await titular([miercoles12], ['2027-03']);

      const respuesta = await asignar();

      expect(respuesta.status, respuesta.texto).toBe(200);
    });

    it('las matrículas de marzo de quien no es titular también cuentan', async () => {
      await ponerCupo(A(), '10:00', 2);
      await llenarClase(A(), miercoles12.id, plan.id, 3, { mes: { anio: 2027, mes: 3 } });

      sinCupo(await asignar());
    });

    it('asignada, los extras pesan en marzo y no en abril: una inscripción nueva al jueves 10:00 recibe SIN_CUPO en marzo y entra en abril', async () => {
      await ponerCupo(A(), '10:00', 2);
      await titulares(2, [miercoles12]);
      const asignada = await asignar();
      expect(asignada.status, asignada.texto).toBe(200);

      const marzo = await inscribirJueves('2027-03');
      const abril = await inscribirJueves('2027-04');

      expect([marzo.status, marzo.body?.['codigo']], marzo.texto).toEqual([409, 'SIN_CUPO']);
      expect(abril.status, abril.texto).toBe(201);
    });
  });

  describe('el titular que renueva una racha', () => {
    it('no recibe SIN_CUPO por los afectados de un cierre en su propia hora, aunque entren dos matrículas más a la clase cerrada', async () => {
      await ponerCupo(A(), '10:00', 4);
      const yo = await titular([jueves10]);
      await titular([jueves10]);
      await titulares(2, [miercoles12]);
      const asignada = await asignar();
      expect(asignada.status, asignada.texto).toBe(200);
      await llenarClase(A(), miercoles12.id, plan.id, 2, { mes: { anio: 2027, mes: 3 } });
      await abrirCajaPara(esc, AHORA);
      ctx.reloj.fijar(AHORA);

      const renovacion = await renovarEnEfectivo(
        ctx,
        cookies.secretaria,
        yo,
        cuerpoEfectivoRenovacion({ mes: '2027-01', meses: 3, planId: plan.id, claseIds: [jueves10.id] }, '120.00'),
      );
      const nuevo = await inscribirJueves('2027-03');

      expect(renovacion.status, renovacion.texto).toBe(201);
      expect((renovacion.body?.['renovacion'] as { periodo: { cantidad: number } }).periodo.cantidad).toBe(3);
      expect([nuevo.status, nuevo.body?.['codigo']], nuevo.texto).toEqual([409, 'SIN_CUPO']);
    });
  });

  describe('la recuperación agendada usa las mismas reservas', () => {
    it.each([
      ['sin reservas del jueves', 0, 201],
      ['con el único lugar apartado para un titular del jueves', 1, 409],
    ])('en un jueves de marzo, %s', async (_nombre, reservas, estado) => {
      await ponerCupo(A(), '10:00', 1);
      const agenda = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { fechaLimite: '2027-03-31' } });
      await titulares(reservas, [jueves10]);
      ctx.reloj.fijar(AHORA);

      const respuesta = await agendarApi(
        ctx,
        cookies.secretaria,
        agenda.h.id,
        cuerpoAgendar(jueves10.id, '2027-03-11'),
      );

      expect(respuesta.status, respuesta.texto).toBe(estado);
      if (estado === 409) expect(respuesta.body?.['codigo']).toBe('SIN_CUPO');
    });
  });
});
