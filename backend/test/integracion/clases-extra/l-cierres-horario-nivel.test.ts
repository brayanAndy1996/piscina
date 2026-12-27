// spec: 045-clases-extra (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { agendarApi, cuerpoAgendar } from '../../utilidades/escenario-agenda';
import { cambiarNivel, cambiarNivelConHorario } from '../../utilidades/escenario-cambio-nivel';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { anularCierreApi, cierreDe, cuerpoCierre, registrarCierreApi } from '../../utilidades/escenario-cierres';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import { abrirCajaPara, registrarRenovacion } from '../../utilidades/escenario-renovacion';
import { sembrarHabilitacion, sembrarMatriculaDeOrigen } from '../../utilidades/escenario-recuperables';
import { llenarClase } from '../../utilidades/inscripciones';
import {
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  crearPlanDePrueba,
  type PlanDePrueba,
} from '../../utilidades/planes-clases';
import {
  ACCION_QUITADAS,
  alumnoDeMarzo,
  type AlumnoExtra,
  auditoriasDe,
  cambiarExtras,
  detallesDe,
  enLima,
  type Escenario045,
  extrasDe,
  extrasVigentesDe,
  JUE25,
  LUN22,
  MARZO,
  mesDe,
  pedir,
  prepararEscenarioDe045,
  resumen,
  SAB27,
  sembrarExtra,
  sesiones,
  verExtras,
} from './utilidades';

// Criterio 22 (crítico, RN-33, HU-03, HU-36): a) registrar un cierre quita las extras de su franja, como las agendadas, y F sube; anularlo no las devuelve. b) Un cambio de horario o de nivel con horario que agrega un día y hora en
// que ya tenía una extra la quita en la misma transacción y no cuenta contra él al mirar el cupo; las demás siguen. c) Cambiar solo el nivel no quita ninguna; las nuevas son del nivel nuevo. d) Una clase con extras por venir no se
// puede desactivar. e) Liberar meses futuros y renovar no tocan las extras de M. f) La agenda de recuperables admite otra clase el mismo día a otra hora (`ALUMNO_CON_SESION_A_ESA_HORA`; los demás casos, en `agenda/agendar.test.ts`).
// Lectura de la spec (criterio 21): las que quita el sistema quedan auditadas en `CLASES_EXTRA_QUITADAS`.

const AHORA = enLima(LUN22, '10:00');

describe('cierres, horario y nivel frente a las clases extra (criterio 22)', () => {
  let ctx: AppCarnet;
  let esc: Escenario045;
  /** Una clase por semana: martes, jueves y sábado; 08:00 y 18:00; todos los niveles. */
  let plan: PlanDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe045(ctx);
    plan = await crearPlanDePrueba(esc.e.A.id, {
      nombre: 'Una por semana de martes a sábado',
      veces_por_semana: 1,
      clases_por_mes: 4,
      precio: '40.00',
      dias_permitidos: [2, 4, 6],
      franjas_permitidas: ['08:00', '18:00'],
      niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
    });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cookies = () => sesiones(ctx, esc, AHORA);
  const delMartes = (usadas = 0) => alumnoDeMarzo(esc, { claseIds: [esc.martes08.id], planId: plan.id, usadas });
  const porAsignar = async (a: AlumnoExtra) => mesDe(await verExtras(ctx, cookies().secretaria, a.alumnoId)).porAsignar;
  const estadoDe = async (a: AlumnoExtra, id: string) => (await extrasDe(a)).find((f) => f.id === id)?.estado;

  describe('a) los cierres', () => {
    it('un cierre quita las extras de su franja, F sube, queda auditado y anularlo no las devuelve', async () => {
      const a = await delMartes(8);
      const delJueves = await sembrarExtra(esc, a, esc.jueves18.id, JUE25);
      const delSabado = await sembrarExtra(esc, a, esc.sabado18.id, SAB27);
      const antes = await porAsignar(a);

      const cierre = cierreDe(
        await registrarCierreApi(
          ctx,
          cookies().admin,
          cuerpoCierre({ fecha: JUE25, horaInicio: '18:00', horaFin: '19:00' }),
        ),
      );

      expect([await estadoDe(a, delJueves), await estadoDe(a, delSabado)]).toEqual(['CANCELADA', 'AGENDADA']);
      const [quitada] = (await extrasDe(a)).filter((f) => f.id === delJueves);
      expect(quitada?.motivo_cancelacion).toBeTruthy();
      expect(await porAsignar(a)).toBe(antes + 1);
      expect(JSON.stringify(await auditoriasDe(A(), ACCION_QUITADAS))).toContain(JUE25);

      const anulado = await anularCierreApi(ctx, cookies().admin, cierre.id);

      expect(anulado.status, anulado.texto).toBe(200);
      expect(await estadoDe(a, delJueves)).toBe('CANCELADA');
    });

    it('un cierre de todo el día quita todas las del día', async () => {
      const a = await delMartes(8);
      await sembrarExtra(esc, a, esc.c.id, SAB27);
      await sembrarExtra(esc, a, esc.sabado18.id, SAB27);
      await sembrarExtra(esc, a, esc.jueves18.id, JUE25);

      cierreDe(
        await registrarCierreApi(
          ctx,
          cookies().admin,
          cuerpoCierre({ fecha: SAB27, todoElDia: true, horaInicio: undefined, horaFin: undefined }),
        ),
      );

      expect((await extrasVigentesDe(a)).map((f) => f.fecha)).toEqual([JUE25]);
    });
  });

  describe('b) el horario y el nivel con horario', () => {
    it('el cambio de horario a un día y hora con extra la quita y no la cuenta contra él: con 19 más su extra entra (200); las demás siguen', async () => {
      await llenarClase(A(), esc.jueves18.id, esc.e.plan.id, 19, { mes: MARZO, ahora: AHORA });
      const a = await delMartes();
      const coincide = await sembrarExtra(esc, a, esc.jueves18.id, JUE25);
      const otra = await sembrarExtra(esc, a, esc.c.id, SAB27);

      const respuesta = await cambiarHorario(ctx, cookies().secretaria, a.matriculaId, [esc.jueves18.id]);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect([await estadoDe(a, coincide), await estadoDe(a, otra)]).toEqual(['CANCELADA', 'AGENDADA']);
      expect((await auditoriasDe(A(), ACCION_QUITADAS)).map((f) => f.entidad_id)).toContain(a.matriculaId);
    });

    it('un cambio de horario que se rechaza (hora llena por otros) no quita nada', async () => {
      await llenarClase(A(), esc.jueves18.id, esc.e.plan.id, 20, { mes: MARZO, ahora: AHORA });
      const a = await delMartes();
      const sabado = await sembrarExtra(esc, a, esc.sabado18.id, SAB27);

      const respuesta = await cambiarHorario(ctx, cookies().secretaria, a.matriculaId, [esc.jueves18.id]);

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(await estadoDe(a, sabado)).toBe('AGENDADA');
    });

    it('el cambio de nivel con horario quita la extra del día y hora que agrega', async () => {
      const a = await delMartes();
      const coincide = await sembrarExtra(esc, a, esc.jueves18.id, JUE25);
      const otra = await sembrarExtra(esc, a, esc.c.id, SAB27);

      const respuesta = await cambiarNivelConHorario(ctx, cookies().secretaria, a.alumnoId, a.matriculaId, [
        esc.interJueves18.id,
      ]);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect([await estadoDe(a, coincide), await estadoDe(a, otra)]).toEqual(['CANCELADA', 'AGENDADA']);
    });
  });

  describe('c) solo el nivel', () => {
    it('no quita ninguna extra; las nuevas son del nivel nuevo', async () => {
      const a = await delMartes();
      const extra = await sembrarExtra(esc, a, esc.jueves18.id, JUE25);

      const cambio = await cambiarNivel(ctx, cookies().secretaria, a.alumnoId);

      expect(cambio.status, cambio.texto).toBe(200);
      expect(await estadoDe(a, extra)).toBe('AGENDADA');
      const basica = await cambiarExtras(ctx, cookies().secretaria, a.alumnoId, {
        asignar: [pedir(esc.c.id, SAB27)],
      });
      const intermedia = await cambiarExtras(ctx, cookies().secretaria, a.alumnoId, {
        asignar: [pedir(esc.interJueves18.id, '2027-03-25')],
      });
      expect(resumen(basica), basica.texto).toEqual([409, 'NIVEL_DISTINTO']);
      // El jueves 25 a las 18:00 ya tiene su extra: la del nivel nuevo choca con ella, no por el nivel.
      expect(resumen(intermedia), intermedia.texto).toEqual([409, 'ALUMNO_CON_SESION_A_ESA_HORA']);
      const otra = await cambiarExtras(ctx, cookies().secretaria, a.alumnoId, {
        asignar: [pedir(esc.interLunes19.id, '2027-03-29')],
      });
      expect(otra.status, otra.texto).toBe(201);
    });
  });

  describe('d) desactivar una clase', () => {
    const desactivar = () =>
      ctx.http.enviar('PATCH', `/api/clases/${esc.jueves18.id}`, {
        cookie: cookies().admin,
        cuerpo: { activo: false },
      });

    it('con una extra por venir responde CLASE_CON_INSCRITOS; quitada, se desactiva', async () => {
      const a = await delMartes();
      const extra = await sembrarExtra(esc, a, esc.jueves18.id, JUE25);

      const rechazada = await desactivar();
      const quitada = await cambiarExtras(ctx, cookies().secretaria, a.alumnoId, { quitar: [extra] });
      const desactivada = await desactivar();

      expect(resumen(rechazada), rechazada.texto).toEqual([409, 'CLASE_CON_INSCRITOS']);
      expect(detallesDe(rechazada)['inscritos']).toBe(1);
      expect([quitada.status, desactivada.status], desactivada.texto).toEqual([200, 200]);
    });

    it('una extra ya pasada no lo impide', async () => {
      const a = await delMartes();
      await sembrarExtra(esc, a, esc.jueves18.id, '2027-03-18');

      const desactivada = await desactivar();

      expect(desactivada.status, desactivada.texto).toBe(200);
    });
  });

  describe('e) liberar meses y renovar no tocan las extras de M', () => {
    it('liberar abril deja las extras de marzo', async () => {
      const a = await alumnoDeMarzo(esc, { claseIds: [esc.martes08.id], planId: plan.id, meses: 2, pagado: true });
      const extra = await sembrarExtra(esc, a, esc.jueves18.id, JUE25);

      const respuesta = await ctx.http.post(
        `/api/alumnos/${a.alumnoId}/meses-pagados/liberacion`,
        { desde: '2027-04', motivo: 'La familia pidió liberar abril' },
        { cookie: cookies().admin },
      );

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await estadoDe(a, extra)).toBe('AGENDADA');
    });

    it('renovar abril deja las extras de marzo', async () => {
      const a = await alumnoDeMarzo(esc);
      const extra = await sembrarExtra(esc, a, esc.jueves18.id, JUE25);
      await abrirCajaPara(esc, AHORA);

      const { respuesta } = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies().secretaria, a.alumnoId, {
        seleccion: { mes: '2027-04' },
      });

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await estadoDe(a, extra)).toBe('AGENDADA');
    });
  });

  describe('f) la agenda de recuperables frente a una extra', () => {
    it('a la hora de la extra responde ALUMNO_CON_SESION_A_ESA_HORA con su hora; a otra hora de ese día, 201', async () => {
      const a = await delMartes();
      const origenId = await sembrarMatriculaDeOrigen(esc, { alumnoId: a.alumnoId, mes: { anio: 2027, mes: 2 } });
      const h = await sembrarHabilitacion(esc, {
        alumnoId: a.alumnoId,
        matriculaOrigenId: origenId,
        fechaLimite: '2027-03-31',
        autorizadoEn: enLima('2027-03-01', '10:00'),
      });
      await sembrarExtra(esc, a, esc.jueves18.id, JUE25);

      const misma = await agendarApi(ctx, cookies().secretaria, h.id, cuerpoAgendar(esc.jueves18.id, JUE25));

      expect(resumen(misma), misma.texto).toEqual([409, 'ALUMNO_CON_SESION_A_ESA_HORA']);
      expect(detallesDe(misma)['sesion']).toMatchObject({ horaInicio: '18:00', horaFin: '19:00' });
      const jueves17 = await crearClaseDePrueba(
        A(),
        (await crearEntrenadorDePrueba(A())).id,
        { nivel: 'BASICO', dia_semana: 4, hora_inicio: '17:00' },
        { cupo: 20 },
      );
      const otraHora = await agendarApi(ctx, cookies().secretaria, h.id, cuerpoAgendar(jueves17.id, JUE25));
      expect(otraHora.status, otraHora.texto).toBe(201);
    });
  });
});
