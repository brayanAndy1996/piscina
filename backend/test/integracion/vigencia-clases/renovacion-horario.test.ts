// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23 y 27 y «Pruebas protegidas que cambian»; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): las ofertas traen `horas` (renovación) y `horasDelPlan` (cambio de horario), sin mirar las clases, y un horario sin clase vigente ya no se rechaza: queda «sin entrenador». Reemplaza el criterio 7 de la 031a.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { vistaDe } from '../../utilidades/dia-y-hora';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cambiarHorario, leerHorario, lecturaDe } from '../../utilidades/escenario-horario';
import {
  cotizacionDelMes,
  type EscenarioMesSiguiente,
  prepararEscenarioDeMesSiguiente,
} from '../../utilidades/escenario-mes-siguiente';
import {
  abrirCajaPara,
  crearAlumnoVencido,
  DICIEMBRE,
  matriculaDelMes,
  pedirOferta,
  registrarRenovacion,
  sembrarTitulares,
  type Via,
} from '../../utilidades/escenario-renovacion';
import { cotizacionEsperada } from '../../utilidades/inscripciones';
import type { ClaseDePrueba, PlanDePrueba } from '../../utilidades/planes-clases';
import { crearClaseConVigencia, crearPlanDeVigencia, MES_ENE_2027, T27_DIC } from '../../utilidades/vigencia-clases';

// Criterio 27 (crítico, HU-12, HU-03, RN-08) sobre el escenario de la vigencia: `horas` de la oferta de la renovación (`GET /api/alumnos/{id}/renovacion`, 010a) y `horasDelPlan` del cambio de horario (`GET /api/alumnos/{id}/horario`, 010c) son las horas
// abiertas en los días y franjas del plan, vigentes o no sus clases. El registro de la renovación (efectivo y comprobante) y `POST /api/matriculas/{id}/horario` con la hora de una clase no vigente en ese mes entran y quedan sin clase.
// Lecturas elegidas: (1) con `RELOJ` fijo el 27/12/2026 (ventana abierta, N = 5): M es diciembre y M+1, enero; v (jueves 08:00, vigencia de 2027-01 a 2027-03), d (jueves 09:00, fin 2026-12) y una clase sin vigencia (jueves 11:00), todas BASICO; el plan es de una clase
// por semana (S/ 40.00); (2) la renovación es de un alumno `ALUMNO_VENCIDO` (sin prioridad), en efectivo (con la caja de hoy) y con Yape; (3) el cambio de horario se prueba con titulares sembrados, con la secretaria.

const ENERO = '2027-01';
const DICIEMBRE_TEXTO = '2026-12';

describe('la renovación y el cambio de horario con la vigencia de las clases (criterio 7)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;
  let plan: PlanDePrueba;
  let v: ClaseDePrueba;
  let d: ClaseDePrueba;
  let sinVigencia: ClaseDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    cookies = en(ctx, esc, T27_DIC);
    await abrirCajaPara(esc, T27_DIC);
    plan = await crearPlanDeVigencia(esc.e.A.id);
    v = await crearClaseConVigencia(esc.e.A.id, {
      dia: 4,
      hora: '08:00',
      aforo: 30,
      inicio: '2027-01-01',
      fin: '2027-03-31',
    });
    d = await crearClaseConVigencia(esc.e.A.id, { dia: 4, hora: '09:00', aforo: 30, fin: '2026-12-31' });
    sinVigencia = await crearClaseConVigencia(esc.e.A.id, { dia: 4, hora: '11:00', aforo: 30 });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  type Hora = { diaSemana: number; horaInicio: string };
  const clavesDelJueves = (horas: readonly Hora[]) => horas.filter((h) => h.diaSemana === 4).map((h) => h.horaInicio);
  const horasDeLaOferta = async (alumnoId: string, mes: string): Promise<string[]> => {
    const respuesta = await pedirOferta(ctx, cookies.secretaria, alumnoId, mes);
    expect(respuesta.status, respuesta.texto).toBe(200);
    return clavesDelJueves((respuesta.body?.['horas'] ?? []) as Hora[]);
  };
  const clasesUnidas = async (matriculaId: string) => (await vistaDe(A(), matriculaId)).map((f) => f.clase_id);
  /** El total de la cotización de la renovación: enero desde el día 1, diciembre desde «ahora» (27/12). */
  const totalDe = (clase: ClaseDePrueba, mes: string): string =>
    mes === ENERO ? cotizacionDelMes(plan, [clase], mes).monto : cotizacionEsperada(plan, [clase], T27_DIC).monto;
  const renovar = (via: Via, alumnoId: string, clase: ClaseDePrueba, mes: string) =>
    registrarRenovacion(ctx, esc, via, cookies.secretaria, alumnoId, {
      total: totalDe(clase, mes),
      fechaOperacion: '2026-12-27',
      seleccion: { mes, planId: plan.id, claseIds: [clase.id] },
    });
  describe('la oferta de la renovación (010a)', () => {
    it.each([ENERO, DICIEMBRE_TEXTO])(
      'criterio 27: la oferta de %s trae las horas de las tres clases, estén vigentes o no, y ninguna clase',
      async (mes) => {
        const alumno = await crearAlumnoVencido(ctx, esc);

        const horas = await horasDeLaOferta(alumno.alumnoId, mes);

        expect(horas).toEqual(expect.arrayContaining(['08:00', '09:00', '11:00']));
        const respuesta = await pedirOferta(ctx, cookies.secretaria, alumno.alumnoId, mes);
        expect(Object.keys(respuesta.body ?? {})).not.toContain('clases');
      },
    );
  });

  describe('el registro de la renovación (010a)', () => {
    it.each(['EFECTIVO', 'YAPE'] as const)(
      'criterio 27: %s para enero a la hora de d (que termina en diciembre) se registra (201) sin clase',
      async (via) => {
        const alumno = await crearAlumnoVencido(ctx, esc);

        const { respuesta } = await renovar(via, alumno.alumnoId, d, ENERO);

        expect(respuesta.status, respuesta.texto).toBe(201);
        const matricula = await matriculaDelMes(A(), alumno.alumnoId, MES_ENE_2027);
        expect(await clasesUnidas(matricula.id)).toEqual([null]);
      },
    );

    it.each(['EFECTIVO', 'YAPE'] as const)(
      'criterio 27: %s para diciembre a la hora de v (que empieza en enero) se registra (201) sin clase',
      async (via) => {
        const alumno = await crearAlumnoVencido(ctx, esc);

        const { respuesta } = await renovar(via, alumno.alumnoId, v, DICIEMBRE_TEXTO);

        expect(respuesta.status, respuesta.texto).toBe(201);
        const matricula = await matriculaDelMes(A(), alumno.alumnoId, DICIEMBRE);
        expect(await clasesUnidas(matricula.id)).toEqual([null]);
      },
    );

    it.each(['EFECTIVO', 'YAPE'] as const)(
      'criterio 27 (control): %s para enero a la hora de v (vigente en enero) se registra (201) y queda unido a v',
      async (via) => {
        const alumno = await crearAlumnoVencido(ctx, esc);

        const { respuesta } = await renovar(via, alumno.alumnoId, v, ENERO);

        expect(respuesta.status, respuesta.texto).toBe(201);
        const matricula = await matriculaDelMes(A(), alumno.alumnoId, MES_ENE_2027);
        expect(await clasesUnidas(matricula.id)).toEqual([v.id]);
      },
    );
  });

  describe('el cambio de horario (010c)', () => {
    /** Un titular con la matrícula del mes en la clase sin vigencia. */
    async function titularDe(mes: { anio: number; mes: number }) {
      const [alumnoId] = await sembrarTitulares(A(), plan.id, 1, { claseIds: [sinVigencia.id], mes });
      return { alumnoId: alumnoId as string, matricula: await matriculaDelMes(A(), alumnoId as string, mes) };
    }

    it('criterio 27: `horasDelPlan` de las matrículas de diciembre y de enero traen las horas de las tres clases', async () => {
      const dic = await titularDe(DICIEMBRE);
      const ene = await titularDe(MES_ENE_2027);

      for (const [titular, mes] of [
        [dic, DICIEMBRE_TEXTO],
        [ene, ENERO],
      ] as const) {
        const matricula = lecturaDe(await leerHorario(ctx, cookies.secretaria, titular.alumnoId)).matriculas.find(
          (m) => m.mes === mes,
        );
        expect(matricula, `la lectura debe traer la matrícula de ${mes}`).toBeDefined();
        expect(clavesDelJueves(matricula?.horasDelPlan ?? [])).toEqual(
          expect.arrayContaining(['08:00', '09:00', '11:00']),
        );
      }
    });

    it.each([
      ['la matrícula de enero a la hora de d', MES_ENE_2027, () => d],
      ['la matrícula de diciembre a la hora de v', DICIEMBRE, () => v],
    ])('criterio 27: llevar %s cambia el horario (200) y queda sin clase', async (_nombre, mes, clase) => {
      const titular = await titularDe(mes);

      const respuesta = await cambiarHorario(ctx, cookies.secretaria, titular.matricula.id, [clase().id]);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await clasesUnidas(titular.matricula.id)).toEqual([null]);
    });

    it('criterio 27 (control): llevar la matrícula de enero a la hora de v cambia el horario (200) y queda unida a v', async () => {
      const ene = await titularDe(MES_ENE_2027);

      const respuesta = await cambiarHorario(ctx, cookies.secretaria, ene.matricula.id, [v.id]);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await clasesUnidas(ene.matricula.id)).toEqual([v.id]);
    });
  });
});
