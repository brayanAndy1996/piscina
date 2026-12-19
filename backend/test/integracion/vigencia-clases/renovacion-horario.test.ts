// spec: 031-inscripcion-anticipada (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  cambiarHorario,
  clasesDeLaMatricula,
  instantaneaDeHorario,
  leerHorario,
  lecturaDe,
} from '../../utilidades/escenario-horario';
import {
  cotizacionDelMes,
  type EscenarioMesSiguiente,
  prepararEscenarioDeMesSiguiente,
} from '../../utilidades/escenario-mes-siguiente';
import {
  abrirCajaPara,
  crearAlumnoVencido,
  DICIEMBRE,
  instantaneaDeRenovacion,
  matriculaDelMes,
  pedirOferta,
  registrarRenovacion,
  resumen,
  sembrarTitulares,
  type Via,
} from '../../utilidades/escenario-renovacion';
import { cotizacionEsperada } from '../../utilidades/inscripciones';
import type { ClaseDePrueba, PlanDePrueba } from '../../utilidades/planes-clases';
import {
  crearClaseConVigencia,
  crearPlanDeVigencia,
  erroresDe,
  MENSAJE_CLASE_NO_DISPONIBLE,
  MES_ENE_2027,
  T27_DIC,
} from '../../utilidades/vigencia-clases';

// Criterio 7 (crítico, HU-12, HU-03, RN-08, D-40): la oferta de la renovación (`GET /api/alumnos/{id}/renovacion`, 010a) y `clasesDelPlan` del cambio de horario (`GET /api/alumnos/{id}/horario`, 010c) solo traen clases vigentes en el mes destino o en el de la
// matrícula. El registro de la renovación (efectivo y comprobante) y `POST /api/matriculas/{id}/horario` con una clase no vigente en ese mes responden 409 `SELECCION_NO_VALIDA` en su posición, sin escribir, sin auditar y sin dejar archivo.
// Lecturas elegidas: (1) con `RELOJ` fijo el 27/12/2026 (ventana abierta, N = 5): M es diciembre y M+1, enero; v (jueves 08:00, vigencia de 2027-01 a 2027-03), d (jueves 09:00, fin 2026-12) y una clase sin vigencia (jueves 11:00), todas BASICO y aforo 30; el plan es de una clase
// por semana (S/ 40.00); (2) la renovación es de un alumno `ALUMNO_VENCIDO` (sin prioridad), en efectivo (con la caja de hoy) y con Yape (con `fechaOperacion` el 27/12, el primer día de la ventana), con el total correcto de la cotización para que el rechazo sea el de la selección; (3) «en su posición»:
// el error de selección trae el campo que termina en `claseIds.0` (la clase pedida es la primera) y el mensaje de una clase no disponible; (4) el cambio de horario se prueba con titulares sembrados (matrícula de diciembre y de enero con la clase sin vigencia), con la secretaria; (5) cada rechazo se compara con una
// instantánea de todo lo que no puede cambiar (las dos academias, la caja, la auditoría y los archivos); (6) los controles (la clase vigente entra) fijan que los rechazos son por la vigencia y no por otra regla.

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
  const idsDeLaOferta = async (alumnoId: string, mes: string): Promise<string[]> => {
    const respuesta = await pedirOferta(ctx, cookies.secretaria, alumnoId, mes);
    expect(respuesta.status, respuesta.texto).toBe(200);
    return ((respuesta.body?.['clases'] ?? []) as { id: string }[]).map((clase) => clase.id);
  };
  /** El total de la cotización de la renovación: enero desde el día 1, diciembre desde «ahora» (27/12). */
  const totalDe = (clase: ClaseDePrueba, mes: string): string =>
    mes === ENERO ? cotizacionDelMes(plan, [clase], mes).monto : cotizacionEsperada(plan, [clase], T27_DIC).monto;
  const renovar = (via: Via, alumnoId: string, clase: ClaseDePrueba, mes: string) =>
    registrarRenovacion(ctx, esc, via, cookies.secretaria, alumnoId, {
      total: totalDe(clase, mes),
      fechaOperacion: '2026-12-27',
      seleccion: { mes, planId: plan.id, claseIds: [clase.id] },
    });
  const campoDeLaPosicion = (respuesta: { body: Record<string, unknown> | null }) =>
    erroresDe(respuesta).map((error) => ({
      campo: error.campo.split('.').slice(-2).join('.'),
      mensaje: error.mensaje,
    }));

  describe('la oferta de la renovación (010a)', () => {
    it('criterio 7: la oferta de enero trae v y la clase sin vigencia, y no d; la de diciembre trae d y no v', async () => {
      const alumno = await crearAlumnoVencido(ctx, esc);

      const enero = await idsDeLaOferta(alumno.alumnoId, ENERO);
      const diciembre = await idsDeLaOferta(alumno.alumnoId, DICIEMBRE_TEXTO);

      expect(enero).toContain(v.id);
      expect(enero).toContain(sinVigencia.id);
      expect(enero).not.toContain(d.id);
      expect(diciembre).toContain(d.id);
      expect(diciembre).toContain(sinVigencia.id);
      expect(diciembre).not.toContain(v.id);
    });
  });

  describe('el registro de la renovación (010a)', () => {
    it.each(['EFECTIVO', 'YAPE'] as const)(
      'criterio 7: %s para enero con d (que termina en diciembre) responde 409 SELECCION_NO_VALIDA en claseIds.0, sin escribir, sin auditar y sin dejar archivo',
      async (via) => {
        const alumno = await crearAlumnoVencido(ctx, esc);
        const antes = await instantaneaDeRenovacion(ctx, esc);

        const { respuesta } = await renovar(via, alumno.alumnoId, d, ENERO);

        expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SELECCION_NO_VALIDA']);
        expect(campoDeLaPosicion(respuesta)).toEqual([{ campo: 'claseIds.0', mensaje: MENSAJE_CLASE_NO_DISPONIBLE }]);
        expect(await instantaneaDeRenovacion(ctx, esc)).toBe(antes);
      },
    );

    it.each(['EFECTIVO', 'YAPE'] as const)(
      'criterio 7: %s para diciembre con v (que empieza en enero) responde 409 SELECCION_NO_VALIDA en claseIds.0, sin escribir, sin auditar y sin dejar archivo',
      async (via) => {
        const alumno = await crearAlumnoVencido(ctx, esc);
        const antes = await instantaneaDeRenovacion(ctx, esc);

        const { respuesta } = await renovar(via, alumno.alumnoId, v, DICIEMBRE_TEXTO);

        expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SELECCION_NO_VALIDA']);
        expect(campoDeLaPosicion(respuesta)).toEqual([{ campo: 'claseIds.0', mensaje: MENSAJE_CLASE_NO_DISPONIBLE }]);
        expect(await instantaneaDeRenovacion(ctx, esc)).toBe(antes);
      },
    );

    it.each(['EFECTIVO', 'YAPE'] as const)(
      'criterio 7 (control): %s para enero con v (vigente en enero) se registra: 201',
      async (via) => {
        const alumno = await crearAlumnoVencido(ctx, esc);

        const { respuesta } = await renovar(via, alumno.alumnoId, v, ENERO);

        expect(respuesta.status, respuesta.texto).toBe(201);
      },
    );
  });

  describe('el cambio de horario (010c)', () => {
    /** Un titular con la matrícula del mes en la clase sin vigencia. */
    async function titularDe(mes: { anio: number; mes: number }) {
      const [alumnoId] = await sembrarTitulares(A(), plan.id, 1, { claseIds: [sinVigencia.id], mes });
      return { alumnoId: alumnoId as string, matricula: await matriculaDelMes(A(), alumnoId as string, mes) };
    }
    const estado = () => instantaneaDeHorario(esc);

    it('criterio 7: `clasesDelPlan` de la matrícula de enero trae v y no d; la de la matrícula de diciembre trae d y no v', async () => {
      const dic = await titularDe(DICIEMBRE);
      const ene = await titularDe(MES_ENE_2027);

      const deDic = lecturaDe(await leerHorario(ctx, cookies.secretaria, dic.alumnoId)).matriculas.find(
        (m) => m.mes === DICIEMBRE_TEXTO,
      );
      const deEne = lecturaDe(await leerHorario(ctx, cookies.secretaria, ene.alumnoId)).matriculas.find(
        (m) => m.mes === ENERO,
      );

      expect(deDic, 'la lectura debe traer la matrícula de diciembre').toBeDefined();
      expect(deEne, 'la lectura debe traer la matrícula de enero').toBeDefined();
      const idsDic = (deDic?.clasesDelPlan ?? []).map((clase) => clase.id);
      const idsEne = (deEne?.clasesDelPlan ?? []).map((clase) => clase.id);
      expect(idsDic).toContain(d.id);
      expect(idsDic).not.toContain(v.id);
      expect(idsEne).toContain(v.id);
      expect(idsEne).not.toContain(d.id);
    });

    it('criterio 7: llevar la matrícula de enero a d responde 409 SELECCION_NO_VALIDA en claseIds.0, sin escribir ni auditar', async () => {
      const ene = await titularDe(MES_ENE_2027);
      const antes = await estado();

      const respuesta = await cambiarHorario(ctx, cookies.secretaria, ene.matricula.id, [d.id]);

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SELECCION_NO_VALIDA']);
      expect(campoDeLaPosicion(respuesta)).toEqual([{ campo: 'claseIds.0', mensaje: MENSAJE_CLASE_NO_DISPONIBLE }]);
      expect(await estado()).toBe(antes);
      expect(await clasesDeLaMatricula(A(), ene.matricula.id)).toEqual([sinVigencia.id]);
    });

    it('criterio 7: llevar la matrícula de diciembre a v responde 409 SELECCION_NO_VALIDA en claseIds.0, sin escribir ni auditar', async () => {
      const dic = await titularDe(DICIEMBRE);
      const antes = await estado();

      const respuesta = await cambiarHorario(ctx, cookies.secretaria, dic.matricula.id, [v.id]);

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SELECCION_NO_VALIDA']);
      expect(campoDeLaPosicion(respuesta)).toEqual([{ campo: 'claseIds.0', mensaje: MENSAJE_CLASE_NO_DISPONIBLE }]);
      expect(await estado()).toBe(antes);
    });

    it('criterio 7 (control): llevar la matrícula de enero a v (vigente en enero) cambia el horario: 200', async () => {
      const ene = await titularDe(MES_ENE_2027);

      const respuesta = await cambiarHorario(ctx, cookies.secretaria, ene.matricula.id, [v.id]);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await clasesDeLaMatricula(A(), ene.matricula.id)).toEqual([v.id]);
    });
  });
});
