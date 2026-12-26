// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`; con un mes, `desde` y `hasta` son ese mes.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 22, 23 y 24; D-43 punto 9, aprobada por Bryan el 22/12/2026): las reservas de prioridad son por día y hora: el formulario trae `horas` (con 0 si no queda lugar) y `SIN_CUPO` informa `detalles.horas`.
// Actualizada por la 038c (spec 038-cupo-por-hora, criterio 44; D-43 punto 5, aprobada por Bryan el 22/12/2026): con enero cerrado `?mes=2027-01` sigue sin horas, pero trae los planes; ninguno ofrece enero en sus `meses`.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { horarioDeClases } from '../../utilidades/cupos-por-hora';
import { instantaneaDeAperturas, sembrarApertura, T01_ENE, T05_DIC } from '../../utilidades/aperturas-inscripcion';
import { en, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  horasDelFormulario,
  planesDelFormulario,
  cuerpoParaMes,
  cuposDe,
  enviarPublico,
  type EscenarioMesSiguiente,
  pedirFormulario,
  prepararEscenarioDeMesSiguiente,
} from '../../utilidades/escenario-mes-siguiente';
import { instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import {
  abrirCajaPara,
  crearAlumnoVencido,
  DICIEMBRE,
  MES_ENERO,
  registrarRenovacion,
  renovacionDe,
  resumen,
  sembrarMatriculaDelMes,
  sembrarTitulares,
} from '../../utilidades/escenario-renovacion';
import { codigoDe, detallesDe, leerSolicitudes, ocupacionDeClase } from '../../utilidades/inscripciones';
import { contarAuditoria } from '../../utilidades/usuarios';
import { periodoDe } from '../../utilidades/periodo';

// Criterio 18 (crítico, D-06, RN-11, P4): mientras M+1 está abierto, desde el inicio de la inscripción y no solo en la ventana, una inscripción nueva para M+1 solo usa los cupos libres: `aforo − ocupación(c, M+1) − reservas(c)`. El día 1 las reservas dejan de existir solas, como hoy. Con `RELOJ` fijo el 05/12/2026 a las 10:00 (N = 5, la ventana empieza el 27/12), la apertura de enero desde el 01/12 y c (aforo 20) con 18 titulares de diciembre:
// K1 y K2 se inscriben a c para enero (201 y 201); K3 recibe 409 `SIN_CUPO`; `?mes=2027-01` deja de traer c y `?mes=2026-12` la trae con 2 cupos; un titular renueva enero en c ese mismo día (criterio 20): 201; el 01/01/2027 a las 00:00:00.000, con 10 titulares sin renovar, c tiene 10 lugares libres en enero para cualquiera.
// Lecturas elegidas: (1) c es la clase de los sábados a las 10:00 (BASICO, aforo 20) del escenario de la 010d y el plan es el de una clase por semana (S/ 40.00); los 18 titulares se siembran con su matrícula de diciembre `VIGENTE`; (2) «con 10 titulares sin renovar» el 01/01 se prueba con 20 titulares de los que 10 ya renovaron enero (ocupación de enero 10) y 10 no (reservas 10): el 31/12 a las 23:59:59.999
// `aforo − 10 − 10` = 0 y el 01/01 a las 00:00:00.000 `aforo − 10` = 10; (3) un alumno sin prioridad que renueva (`ALUMNO_VENCIDO`) usa solo los cupos libres como un cliente nuevo; (4) la reserva de prioridad no resta al mes en curso (diciembre muestra `aforo − ocupación`); (5) sin la apertura, el 05/12 enero no se ofrece ni se acepta (`MES_CAMBIO`, como hoy).

describe('D-06 desde la apertura (criterio 18)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    ctx.correo.mensajes.length = 0;
    cookies = en(ctx, esc, T05_DIC);
    await abrirCajaPara(esc, T05_DIC);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const abrirEnero = (abreEl = '2026-12-01') => sembrarApertura(A(), '2027-01', abreEl, esc.e.adminA.id);
  /** El cuerpo de un cliente nuevo que pide c (plan de una clase por semana de S/ 40.00) para enero. */
  const paraC = (sobre: Record<string, unknown> = {}) =>
    cuerpoParaMes(esc.e, '2027-01', { plan: esc.planUnDia, clases: [esc.c], sobre });
  const inscribirAC = async () => enviarPublico(ctx, await paraC());
  const renovarC = async (alumnoId: string, cookie = cookies.secretaria) =>
    (
      await registrarRenovacion(ctx, esc, 'EFECTIVO', cookie, alumnoId, {
        total: '40.00',
        seleccion: { mes: MES_ENERO, planId: esc.planUnDia.id, claseIds: [esc.c.id] },
      })
    ).respuesta;
  const estado = async () => ({
    filas: await instantaneaDeLaAcademia(A()),
    aperturas: await instantaneaDeAperturas([A()]),
    auditoria: await contarAuditoria(A()),
    correos: ctx.correo.mensajes.length,
  });
  const ocupacion = (mes: { anio: number; mes: number }, ahora = T05_DIC) =>
    ocupacionDeClase(A(), esc.c.id, mes, ahora);
  const ENERO = { anio: 2027, mes: 1 } as const;

  describe('el ejemplo de la spec: c con 18 titulares de diciembre, el 05/12', () => {
    it('criterio 18: K1 y K2 se inscriben a c para enero (201 y 201); K3 recibe 409 SIN_CUPO con `detalles.horas` [c], sin escribir, auditar ni enviar correo', async () => {
      await abrirEnero();
      await sembrarTitulares(A(), esc.planUnDia.id, 18, { claseIds: [esc.c.id], mes: DICIEMBRE });

      const k1 = await inscribirAC();
      const k2 = await inscribirAC();
      const antes = await estado();
      const k3 = await enviarPublico(ctx, await paraC({ alumno: { correo: 'k3@ejemplo.test' } }));

      expect(k1.status, k1.texto).toBe(201);
      expect(k2.status, k2.texto).toBe(201);
      expect([k3.status, codigoDe(k3)], k3.texto).toEqual([409, 'SIN_CUPO']);
      expect(detallesDe(k3)['horas']).toEqual(horarioDeClases([esc.c.id]));
      expect(await estado()).toEqual(antes);
      expect(await ocupacion(ENERO)).toBe(2);
    });

    it('criterio 18: `?mes=2027-01` deja de traer c (20 − 2 − 18) y `?mes=2026-12` la trae con 2 cupos (20 − 18: las reservas de prioridad no restan al mes en curso)', async () => {
      await abrirEnero();
      await sembrarTitulares(A(), esc.planUnDia.id, 18, { claseIds: [esc.c.id], mes: DICIEMBRE });
      const k1 = await inscribirAC();
      const k2 = await inscribirAC();

      const enero = await pedirFormulario(ctx, '?mes=2027-01');
      const diciembre = await pedirFormulario(ctx, '?mes=2026-12');

      expect([k1.status, k2.status], `${k1.texto} ${k2.texto}`).toEqual([201, 201]);
      expect(cuposDe(enero, esc.c.id)).toBe(0);
      expect(cuposDe(diciembre, esc.c.id)).toBe(2);
    });

    it('criterio 18: antes de que nadie se inscriba, enero muestra c con 2 cupos (20 − 0 − 18) y la reserva de prioridad ya aparta los 18 lugares desde el 05/12 (no solo en la ventana, que empieza el 27/12)', async () => {
      await abrirEnero();
      await sembrarTitulares(A(), esc.planUnDia.id, 18, { claseIds: [esc.c.id], mes: DICIEMBRE });

      const enero = await pedirFormulario(ctx, '?mes=2027-01');

      expect(cuposDe(enero, esc.c.id)).toBe(2);
    });

    it('criterio 18: un titular renueva enero en c ese mismo día (201), y también los 18 titulares: enero queda en 20 de 20 y un cliente nuevo recibe SIN_CUPO', async () => {
      await abrirEnero();
      const titulares = await sembrarTitulares(A(), esc.planUnDia.id, 18, { claseIds: [esc.c.id], mes: DICIEMBRE });
      const k1 = await inscribirAC();
      const k2 = await inscribirAC();

      const respuestas = [];
      for (const titular of titulares) respuestas.push(await renovarC(titular));

      expect([k1.status, k2.status]).toEqual([201, 201]);
      respuestas.forEach((respuesta, indice) => {
        expect(renovacionDe(respuesta, 201).renovacion.periodo, `titular ${indice + 1}`).toEqual(periodoDe(MES_ENERO));
      });
      expect(await ocupacion(ENERO)).toBe(20);
      const otro = await inscribirAC();
      expect([otro.status, codigoDe(otro)], otro.texto).toEqual([409, 'SIN_CUPO']);
    });

    it('criterio 18: un alumno sin prioridad (ALUMNO_VENCIDO) que renueva enero en c usa solo los cupos libres: dos entran (201) y el tercero recibe SIN_CUPO', async () => {
      await abrirEnero();
      await sembrarTitulares(A(), esc.planUnDia.id, 18, { claseIds: [esc.c.id], mes: DICIEMBRE });
      const vencidos = [
        await crearAlumnoVencido(ctx, esc),
        await crearAlumnoVencido(ctx, esc),
        await crearAlumnoVencido(ctx, esc),
      ];

      const primero = await renovarC(vencidos[0]?.alumnoId as string);
      const segundo = await renovarC(vencidos[1]?.alumnoId as string);
      const tercero = await renovarC(vencidos[2]?.alumnoId as string);

      expect([primero.status, segundo.status], `${primero.texto} ${segundo.texto}`).toEqual([201, 201]);
      expect(resumen(tercero)).toEqual([409, 'SIN_CUPO']);
      expect(await ocupacion(ENERO)).toBe(2);
    });

    it('criterio 18: un titular que renovó enero en otra clase deja libre su lugar en c: con 18 titulares y uno renovado en otra clase, un cliente más entra a enero (tres lugares) y el siguiente recibe SIN_CUPO', async () => {
      await abrirEnero();
      const titulares = await sembrarTitulares(A(), esc.planUnDia.id, 18, { claseIds: [esc.c.id], mes: DICIEMBRE });
      await sembrarMatriculaDelMes(A(), esc.planUnDia.id, [titulares[0] as string], [esc.martes10.id], ENERO);

      const respuestas = [await inscribirAC(), await inscribirAC(), await inscribirAC(), await inscribirAC()];

      expect(respuestas.map((r) => r.status)).toEqual([201, 201, 201, 409]);
      expect(codigoDe(respuestas[3] as NonNullable<(typeof respuestas)[3]>)).toBe('SIN_CUPO');
    });
  });

  describe('sin la apertura, todo sigue como en la 010d', () => {
    it('criterio 18: el 05/12 sin apertura, enero no se ofrece (`?mes=2027-01` sin horas y ningún plan con enero en sus `meses`) y el envío responde 409 MES_CAMBIO sin escribir', async () => {
      await sembrarTitulares(A(), esc.planUnDia.id, 18, { claseIds: [esc.c.id], mes: DICIEMBRE });
      const antes = await estado();

      const formulario = await pedirFormulario(ctx, '?mes=2027-01');
      const envio = await inscribirAC();

      expect(horasDelFormulario(formulario)).toEqual([]);
      const mesesPorPlan = planesDelFormulario(formulario).map((plan) => plan['meses']);
      expect(mesesPorPlan.length).toBeGreaterThan(0);
      for (const meses of mesesPorPlan) expect(meses).toEqual(['2026-12']);
      expect([envio.status, codigoDe(envio)], envio.texto).toEqual([409, 'MES_CAMBIO']);
      expect(await estado()).toEqual(antes);
      expect((await leerSolicitudes(A())).length).toBe(0);
    });

    it('criterio 18: la apertura de enero para el 06/12 todavía no aparta nada el 05/12: enero sigue cerrado (MES_CAMBIO)', async () => {
      await abrirEnero('2026-12-06');

      const envio = await inscribirAC();

      expect([envio.status, codigoDe(envio)], envio.texto).toEqual([409, 'MES_CAMBIO']);
    });
  });

  describe('el día 1 se liberan los lugares apartados', () => {
    /** c con 20 titulares de diciembre, 10 de los cuales ya renovaron enero (ocupación de enero 10) y 10 sin renovar (reservas 10). */
    async function veinteTitularesConDiezRenovados(): Promise<void> {
      const titulares = await sembrarTitulares(A(), esc.planUnDia.id, 20, { claseIds: [esc.c.id], mes: DICIEMBRE });
      await sembrarMatriculaDelMes(A(), esc.planUnDia.id, titulares.slice(0, 10), [esc.c.id], ENERO);
    }

    it('criterio 18: el 31/12 a las 23:59:59.999 c no tiene lugar libre en enero (20 − 10 − 10) y un cliente recibe SIN_CUPO', async () => {
      await abrirEnero();
      await veinteTitularesConDiezRenovados();
      en(ctx, esc, enLima('2026-12-31', '23:59:59.999'));

      const formulario = await pedirFormulario(ctx, '?mes=2027-01');
      const envio = await inscribirAC();

      expect(cuposDe(formulario, esc.c.id)).toBe(0);
      expect([envio.status, codigoDe(envio)], envio.texto).toEqual([409, 'SIN_CUPO']);
    });

    it('criterio 18: el 01/01/2027 a las 00:00:00.000 c tiene 10 lugares libres en enero para cualquiera (ya es M: aforo − ocupación) y un cliente se inscribe (201)', async () => {
      await abrirEnero();
      await veinteTitularesConDiezRenovados();
      en(ctx, esc, T01_ENE);

      const sinMes = await pedirFormulario(ctx);
      const conMes = await pedirFormulario(ctx, '?mes=2027-01');
      const envio = await inscribirAC();

      expect(sinMes.body?.['mes']).toBe('2027-01');
      expect(cuposDe(sinMes, esc.c.id)).toBe(10);
      expect(cuposDe(conMes, esc.c.id)).toBe(10);
      expect(envio.status, envio.texto).toBe(201);
      expect(await ocupacion(ENERO, T01_ENE)).toBe(11);
    });

    it('criterio 18: un titular sin renovar ya no tiene su lugar apartado el 01/01: diez clientes entran a c y el undécimo recibe SIN_CUPO', async () => {
      await abrirEnero();
      await veinteTitularesConDiezRenovados();
      const el1 = en(ctx, esc, T01_ENE);

      // Desde recepción: el límite de 5 reservas sin pagar por conexión no cuenta a recepción y los once envíos salen de la misma conexión.
      const respuestas = [];
      for (let i = 0; i < 11; i++) respuestas.push(await enviarPublico(ctx, await paraC(), { cookie: el1.secretaria }));

      expect(respuestas.slice(0, 10).map((r) => r.status)).toEqual(Array(10).fill(201));
      expect(resumen(respuestas[10] as NonNullable<(typeof respuestas)[10]>)).toEqual([409, 'SIN_CUPO']);
      expect(await ocupacion(ENERO, T01_ENE)).toBe(20);
    });
  });
});
