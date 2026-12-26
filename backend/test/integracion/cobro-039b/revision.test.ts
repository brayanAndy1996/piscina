// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import { type CobroSembrado, sembrarPagoPendiente, sembrarPagoRechazado } from '../../utilidades/cobros';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { ejecutarFaltas, inasistenciasDe } from '../../utilidades/escenario-faltas';
import { codigoDeRespuesta, detallesDeRespuesta } from '../../utilidades/escenario-pagos';
import { sembrarRecuperacion } from '../../utilidades/escenario-recuperaciones';
import { ponerCorreos } from '../../utilidades/escenario-renovacion';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import { dejarPasarEventos } from '../../utilidades/inscripciones-ronda1';
import { esperarHasta } from '../../utilidades/modulos';
import { retenerHoras } from '../../utilidades/cupos-por-hora';
import { type ClaseDePrueba, crearPlanDePrueba } from '../../utilidades/planes-clases';
import { clasesUsadasDe } from '../../utilidades/escenario-asistencia';
import {
  AHORA,
  aprobar,
  cobrar,
  type Escenario039b,
  estadosDe,
  FEBRERO,
  irA,
  llenarMes,
  prepararEscenario039b,
  rechazar,
  sembrarC3,
  VIAS,
  volverAPagar,
} from './escenario';

// Criterios 18, 20, 21 y 44 (críticos), lo que la revisión de la 039b echó en falta:
// - cada mes pide la hora de SU horario: con febrero a las 08:00 (enero y marzo a las 07:00), volver a pagar, aprobar y rechazar se ordenan con quien cuenta las 08:00 de febrero;
// - el correo del rechazo y el de la renovación confirmada o rechazada de tres meses dicen el periodo;
// - la recuperación de un cierre en el segundo o el tercer mes de un cobro pagado genera su falta.

describe('039b: horas distintas por mes, correos con el periodo y faltas de los meses siguientes', () => {
  let ctx: AppCarnet;
  let esc: Escenario039b;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ ahora: AHORA });
  });
  beforeEach(async () => {
    esc = await prepararEscenario039b(ctx);
    ctx.correo.mensajes.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  describe('criterios 20 y 21: el segundo mes a otra hora (las 08:00)', () => {
    let lunes08: ClaseDePrueba;
    let planId: string;

    beforeEach(async () => {
      lunes08 = esc.e.lunes08;
      planId = (
        await crearPlanDePrueba(esc.e.A.id, {
          nombre: 'Plan de S/ 100 a las siete y a las ocho',
          veces_por_semana: 1,
          clases_por_mes: 4,
          precio: '100.00',
          dias_permitidos: [1],
          franjas_permitidas: ['07:00', '08:00'],
          niveles_aplicables: ['BASICO'],
        })
      ).id;
    });

    /** C3 con enero y marzo a las 07:00 y febrero a las 08:00. */
    const c3ConFebreroALasOcho = () => sembrarC3(esc, { planId, clasesPorMes: { 1: [lunes08.id] } });
    /** Otro cobro, de febrero a las 08:00, rechazado: se puede volver a pagar. */
    async function otroDeFebreroALasOcho(): Promise<CobroSembrado> {
      const otro = await sembrarC3(esc, {
        planId,
        claseIds: [lunes08.id],
        desde: FEBRERO,
        meses: 1,
        nombres: 'Bruno',
      });
      await sembrarPagoRechazado(otro, esc.e.secretariaA.id);
      return otro;
    }

    /** Retiene la fila de cupo de las 08:00 y envía en orden: las dos peticiones deben quedar esperándola. */
    const enColaDeLasOcho = (enviar: readonly (() => Promise<RespuestaApi>)[]) =>
      conRetencion({
        academiaId: esc.e.A.id,
        retener: retenerHoras(['08:00'], esc.e.A.id),
        enviar,
        liberar: 'COMMIT',
        enOrden: true,
      });

    it.each(VIAS)('volver a pagar por %s con un lugar en febrero a las 08:00: entran los tres meses', async (via) => {
      const cookies = await irA(ctx, esc);
      const c3 = await c3ConFebreroALasOcho();
      await sembrarPagoRechazado(c3, esc.e.secretariaA.id);
      await llenarMes(esc, FEBRERO, 19, lunes08);

      const respuesta = await volverAPagar(ctx, cookies.secretaria, c3, via);

      expect(respuesta.status, respuesta.texto).toBe(201);
      const estado = via === 'efectivo' ? 'VIGENTE' : 'RESERVADA';
      expect(await estadosDe(c3)).toEqual([estado, estado, estado]);
    });

    it('volver a pagar con febrero a las 08:00 lleno: SIN_CUPO dice las 08:00 de febrero', async () => {
      const cookies = await irA(ctx, esc);
      const c3 = await c3ConFebreroALasOcho();
      await sembrarPagoRechazado(c3, esc.e.secretariaA.id);
      await llenarMes(esc, FEBRERO, 20, lunes08);

      const respuesta = await cobrar(ctx, cookies.secretaria, c3);

      expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(detallesDeRespuesta(respuesta)['horas']).toEqual([
        { diaSemana: 1, horaInicio: '08:00', meses: ['2027-02'] },
      ]);
    });

    it('aprobar C3 y cobrar a otro el último lugar de las 08:00 de febrero: los dos esperan esa hora y el lugar es de C3', async () => {
      const cookies = await irA(ctx, esc);
      const c3 = await c3ConFebreroALasOcho();
      const otro = await otroDeFebreroALasOcho();
      const { pagoId } = await sembrarPagoPendiente(c3);
      await llenarMes(esc, FEBRERO, 19, lunes08);

      const { resultados, todasEsperaron } = await enColaDeLasOcho([
        () => aprobar(ctx, cookies.secretaria, pagoId),
        () => cobrar(ctx, cookies.secretaria, otro),
      ]);

      const texto = resultados.map((r) => r.texto.slice(0, 200)).join(' | ');
      expect(todasEsperaron, `la aprobación también espera la hora del segundo mes: ${texto}`).toBe(true);
      expect(
        resultados.map((r) => r.status),
        texto,
      ).toEqual([200, 409]);
      expect(codigoDeRespuesta(resultados[1] as RespuestaApi)).toBe('SIN_CUPO');
      expect(await estadosDe(c3)).toEqual(['VIGENTE', 'VIGENTE', 'VIGENTE']);
      expect(await estadosDe(otro)).toEqual(['CANCELADA']);
    });

    it('rechazar C3 y cobrar a otro el lugar que libera a las 08:00 de febrero: el cobro espera al rechazo y entra', async () => {
      const cookies = await irA(ctx, esc);
      const c3 = await c3ConFebreroALasOcho();
      const otro = await otroDeFebreroALasOcho();
      const { pagoId } = await sembrarPagoPendiente(c3);
      await llenarMes(esc, FEBRERO, 19, lunes08);

      const { resultados, todasEsperaron } = await enColaDeLasOcho([
        () => rechazar(ctx, cookies.secretaria, pagoId),
        () => cobrar(ctx, cookies.secretaria, otro),
      ]);

      const texto = resultados.map((r) => r.texto.slice(0, 200)).join(' | ');
      expect(todasEsperaron, `el rechazo también espera la hora del segundo mes: ${texto}`).toBe(true);
      expect(
        resultados.map((r) => r.status),
        texto,
      ).toEqual([200, 201]);
      expect(await estadosDe(c3)).toEqual(['CANCELADA', 'CANCELADA', 'CANCELADA']);
      expect(await estadosDe(otro)).toEqual(['VIGENTE']);
    });
  });

  describe('criterio 18: el correo de tres meses dice el periodo', () => {
    const CORREO = 'ana.torres@ejemplo.test';
    const MOTIVO = 'La imagen no se lee';
    const PERIODO_EN_PALABRAS = /enero\b.*\bmarzo\b.*2027/i;

    async function unicoCorreo() {
      await esperarHasta(() => ctx.correo.mensajes.length >= 1);
      await dejarPasarEventos();
      expect(ctx.correo.mensajes).toHaveLength(1);
      return ctx.correo.mensajes[0] as (typeof ctx.correo.mensajes)[number];
    }

    async function pendienteConCorreo(conSolicitud: boolean): Promise<{ pagoId: string; cookie: string }> {
      const cookies = await irA(ctx, esc);
      const c3 = await sembrarC3(esc, { conSolicitud });
      await ponerCorreos(esc.e.A.id, c3.alumnoId, { alumno: CORREO });
      const { pagoId } = await sembrarPagoPendiente(c3);
      ctx.correo.mensajes.length = 0;
      return { pagoId, cookie: cookies.secretaria };
    }

    it('rechazar el pago de una inscripción de enero a marzo', async () => {
      const { pagoId, cookie } = await pendienteConCorreo(true);

      expect((await rechazar(ctx, cookie, pagoId)).status).toBe(200);

      const mensaje = await unicoCorreo();
      expect(mensaje).toMatchObject({ para: CORREO, plantilla: 'PAGO_RECHAZADO' });
      const valores = Object.values(mensaje.datos);
      expect(
        valores.some((v) => PERIODO_EN_PALABRAS.test(v)),
        JSON.stringify(mensaje.datos),
      ).toBe(true);
      expect(valores.some((v) => v.includes(MOTIVO))).toBe(true);
    });

    it.each([
      ['confirmada', 'RENOVACION_CONFIRMADA', aprobar],
      ['rechazada', 'RENOVACION_RECHAZADA', rechazar],
    ] as const)('renovación %s de enero a marzo', async (_nombre, plantilla, accion) => {
      const { pagoId, cookie } = await pendienteConCorreo(false);

      const respuesta = await accion(ctx, cookie, pagoId);

      expect(respuesta.status, respuesta.texto).toBe(200);
      const mensaje = await unicoCorreo();
      expect(mensaje).toMatchObject({ para: CORREO, plantilla });
      expect(mensaje.datos['mesTexto']).toMatch(PERIODO_EN_PALABRAS);
      expect(mensaje.datos['plan']).toBe(esc.plan100.nombre);
    });
  });

  describe('criterio 44: la recuperación de un cierre en un mes siguiente del cobro', () => {
    it.each([
      ['segundo', 1, '2027-02-01', '2027-02-06'],
      ['tercer', 2, '2027-03-01', '2027-03-06'],
    ])(
      'quien no va a la recuperación del %s mes tiene su falta, en la matrícula de ese mes',
      async (_nombre, indice, lunesCerrado, sabado) => {
        const cookies = await irA(ctx, esc);
        const c3 = await sembrarC3(esc);
        expect((await cobrar(ctx, cookies.secretaria, c3)).status).toBe(201);
        const cierre = await sembrarCierre(esc, { fecha: lunesCerrado, horaInicio: '07:00', horaFin: '08:00' });
        await sembrarRecuperacion(esc, {
          cierreId: cierre.id,
          claseId: esc.lunes07.id,
          fecha: sabado,
          horaInicio: '07:00',
        });
        const faltas = () => inasistenciasDe(esc.e.A.id, c3.alumnoId);

        await ejecutarFaltas(ctx, enLima(lunesCerrado, '08:00'));
        await ejecutarFaltas(ctx, new Date(enLima(sabado, '08:00').getTime() - 1));
        expect(await faltas(), 'ni por el lunes cerrado ni antes de que termine la recuperación').toEqual([]);

        await ejecutarFaltas(ctx, enLima(sabado, '08:00'));

        const registradas = await faltas();
        expect(registradas).toHaveLength(1);
        expect(registradas[0]).toMatchObject({
          alumno_id: c3.alumnoId,
          matricula_id: c3.matriculaIds[indice],
          clase_id: esc.lunes07.id,
          fecha: sabado,
          asistencia_id: null,
          cubierta_en: null,
        });
        expect(await clasesUsadasDe(esc.e.A.id, c3.matriculaIds[indice] as string)).toBe(0);
      },
    );
  });
});
