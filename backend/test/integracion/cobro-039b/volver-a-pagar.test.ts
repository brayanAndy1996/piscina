// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import { matriculasDelCobro, mesMas, sembrarPagoPendiente, sembrarPagoRechazado } from '../../utilidades/cobros';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { codigoDeRespuesta, detallesDeRespuesta, instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import { vistaDeRespuesta } from '../../utilidades/escenario-pagos-007b';
import { cuerpoEfectivoRenovacion, renovacionDe, renovarEnEfectivo } from '../../utilidades/escenario-renovacion';
import { cuerpoInscripcion, leerMatriculas, leerSolicitudes, rutaPublica } from '../../utilidades/inscripciones';
import { archivosBajo } from '../../utilidades/inscripciones-005b';
import { leerPagos } from '../../utilidades/pagos';
import {
  AHORA,
  aprobar,
  cancelar,
  cobrar,
  comprobanteDeRecepcion,
  comprobantePublico,
  ENERO,
  type Escenario039b,
  estadosDe,
  FEBRERO,
  irA,
  llenarMes,
  MARZO,
  PERIODO_DE_C3,
  prepararEscenario039b,
  rechazar,
  sembrarC3,
  textosDeMes,
  VIAS,
  volverAPagar,
} from './escenario';

// Criterios 20 a 22 (críticos; RN-28, 007b, DR-1 de 005): rechazar el Yape de C3 cancela las tres matrículas y libera los tres meses; se puede volver a pagar hasta el fin del PRIMER mes. Volver a pagar pide el cupo de los
// tres meses (`SIN_CUPO` con `detalles.horas: [{ diaSemana, horaInicio, meses }]`), y cada mes el de su horario. Sin pagar, las tres vencen juntas; cancelar la solicitud cancela las tres. No existe un estado en que solo una
// parte de un cobro sin pagar siga reservada.

const RECHAZADAS = ['CANCELADA', 'CANCELADA', 'CANCELADA'];

describe('039b, criterios 20 a 22: rechazar, volver a pagar, vencer y cancelar un cobro de tres meses', () => {
  let ctx: AppCarnet;
  let esc: Escenario039b;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ ahora: AHORA });
  });
  beforeEach(async () => {
    esc = await prepararEscenario039b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const vista = async (token: string) =>
    vistaDeRespuesta(await ctx.http.post(rutaPublica('academia-a', '/solicitudes/consulta'), { token }));

  async function rechazadoC3(sobre: Parameters<typeof sembrarC3>[1] = {}) {
    const c3 = await sembrarC3(esc, sobre);
    await sembrarPagoRechazado(c3, esc.e.secretariaA.id);
    return c3;
  }

  describe('criterio 20: rechazar', () => {
    it('rechazar el Yape cancela las tres matrículas a la vez y la solicitud se ve PAGO_RECHAZADO, pagable hasta el fin de enero', async () => {
      const c3 = await sembrarC3(esc);
      const { pagoId } = await sembrarPagoPendiente(c3);
      const cookies = await irA(ctx, esc);

      const respuesta = await rechazar(ctx, cookies.secretaria, pagoId);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await estadosDe(c3)).toEqual(RECHAZADAS);
      expect((await matriculasDelCobro(esc.e.A.id, c3.cobroId)).map((m) => m.reserva_vence_en)).toEqual([
        null,
        null,
        null,
      ]);
      expect((await leerPagos(esc.e.A.id)).map((p) => p.estado)).toEqual(['RECHAZADO']);
      expect(await vista(c3.token)).toMatchObject({
        estado: 'PAGO_RECHAZADO',
        periodo: PERIODO_DE_C3,
        monto: '300.00',
        pagableHasta: '2027-02-01T04:59:59.999Z',
      });
    });

    it.each([
      ['el último instante de enero', enLima('2027-01-31', '23:59:59.999'), 'PAGO_RECHAZADO'],
      ['el 1 de febrero, aunque febrero y marzo no hayan llegado', enLima('2027-02-01', '00:00:00.000'), 'VENCIDA'],
    ])('en %s se ve %s', async (_cuando, instante, estado) => {
      const c3 = await rechazadoC3();
      ctx.reloj.fijar(instante);

      expect((await vista(c3.token))['estado']).toBe(estado);
    });

    it('desde el 1 de febrero ya no se cobra: 409 SOLICITUD_NO_COBRABLE, sin escribir', async () => {
      const c3 = await rechazadoC3();
      const cookies = await irA(ctx, esc, '2027-02-01', '00:00');
      const antes = await instantaneaDeLaAcademia(esc.e.A.id);

      const respuesta = await cobrar(ctx, cookies.secretaria, c3);

      expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([409, 'SOLICITUD_NO_COBRABLE']);
      expect(await instantaneaDeLaAcademia(esc.e.A.id)).toBe(antes);
    });

    it('una renovación de tres meses rechazada se registra otra vez: enero vuelve a estar libre para el alumno', async () => {
      const c3 = await sembrarC3(esc, { conSolicitud: false });
      const { pagoId } = await sembrarPagoPendiente(c3);
      const cookies = await irA(ctx, esc, '2027-01-05');
      expect((await rechazar(ctx, cookies.secretaria, pagoId)).status).toBe(200);
      expect(await estadosDe(c3)).toEqual(RECHAZADAS);

      const respuesta = await renovarEnEfectivo(
        ctx,
        cookies.secretaria,
        c3.alumnoId,
        cuerpoEfectivoRenovacion({ mes: '2027-01', planId: esc.plan100.id, claseIds: [esc.lunes07.id] }, '100.00'),
      );

      expect(renovacionDe(respuesta, 201).renovacion.periodo).toEqual({
        desde: '2027-01',
        hasta: '2027-01',
        cantidad: 1,
      });
    });
  });

  describe('criterio 21: volver a pagar pide el cupo de los tres meses', () => {
    /** Nada escrito: ni pago, ni archivo, ni caja, ni auditoría, ni un solo mes reservado. */
    async function esperarSinCupo(
      intento: () => ReturnType<typeof volverAPagar>,
      horas: { diaSemana: number; horaInicio: string; meses: string[] }[],
      c3: Awaited<ReturnType<typeof rechazadoC3>>,
    ) {
      const antes = await instantaneaDeLaAcademia(esc.e.A.id);
      const archivos = archivosBajo(ctx.raiz).length;

      const respuesta = await intento();

      expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(detallesDeRespuesta(respuesta)['horas']).toEqual(horas);
      expect(await instantaneaDeLaAcademia(esc.e.A.id)).toBe(antes);
      expect(archivosBajo(ctx.raiz)).toHaveLength(archivos);
      expect(await estadosDe(c3)).toEqual(RECHAZADAS);
    }

    it.each([[[ENERO]], [[FEBRERO]], [[MARZO]], [[FEBRERO, MARZO]]])(
      'con %j lleno, cobrar en efectivo responde SIN_CUPO con esos meses y no reserva ninguno',
      async (llenos) => {
        const cookies = await irA(ctx, esc);
        const c3 = await rechazadoC3();
        for (const mes of llenos) await llenarMes(esc, mes);

        await esperarSinCupo(
          () => cobrar(ctx, cookies.secretaria, c3),
          [{ diaSemana: 1, horaInicio: '07:00', meses: textosDeMes(llenos) }],
          c3,
        );
      },
    );

    it.each(VIAS.filter((via) => via !== 'efectivo'))(
      'por %s con febrero lleno responde SIN_CUPO y no guarda el archivo',
      async (via) => {
        const cookies = await irA(ctx, esc);
        const c3 = await rechazadoC3();
        await llenarMes(esc, FEBRERO);

        await esperarSinCupo(
          () => volverAPagar(ctx, cookies.secretaria, c3, via),
          [{ diaSemana: 1, horaInicio: '07:00', meses: ['2027-02'] }],
          c3,
        );
      },
    );

    it.each(VIAS)('por %s con un lugar en cada uno de los tres meses, los tres vuelven', async (via) => {
      const cookies = await irA(ctx, esc);
      const c3 = await rechazadoC3();
      for (const i of [0, 1, 2]) await llenarMes(esc, mesMas(ENERO, i), 19);

      const respuesta = await volverAPagar(ctx, cookies.secretaria, c3, via);

      expect(respuesta.status, respuesta.texto).toBeLessThan(300);
      const esperado = via === 'efectivo' ? 'VIGENTE' : 'RESERVADA';
      expect(await estadosDe(c3)).toEqual([esperado, esperado, esperado]);
      expect((await matriculasDelCobro(esc.e.A.id, c3.cobroId)).map((m) => m.reserva_vence_en)).toEqual([
        null,
        null,
        null,
      ]);
    });

    it.each([
      ['el martes de febrero', 'martes' as const, true],
      ['el lunes de febrero, que febrero ya no usa', 'lunes' as const, false],
    ])(
      'con el horario de febrero cambiado al martes, cada mes pide el suyo: lleno %s',
      async (_nombre, lleno, rechaza) => {
        const cookies = await irA(ctx, esc);
        const c3 = await rechazadoC3({ clasesPorMes: { 1: [esc.martes07.id] } });
        await llenarMes(esc, FEBRERO, 20, lleno === 'martes' ? esc.martes07 : esc.lunes07);

        if (rechaza) {
          await esperarSinCupo(
            () => cobrar(ctx, cookies.secretaria, c3),
            [{ diaSemana: 2, horaInicio: '07:00', meses: ['2027-02'] }],
            c3,
          );
        } else {
          const respuesta = await cobrar(ctx, cookies.secretaria, c3);
          expect(respuesta.status, respuesta.texto).toBe(201);
          expect(await estadosDe(c3)).toEqual(['VIGENTE', 'VIGENTE', 'VIGENTE']);
        }
      },
    );
  });

  describe('criterio 22: vencer y cancelar', () => {
    const VENCE = enLima('2026-12-29', '10:00');

    it.each([
      ['un milisegundo antes', new Date(VENCE.getTime() - 1), 201],
      ['en el instante del vencimiento', VENCE, 409],
    ])('cobrar %s responde %i, para los tres meses o para ninguno', async (_cuando, instante, estado) => {
      const c3 = await sembrarC3(esc, { reservaVenceEn: VENCE });
      await irA(ctx, esc, '2026-12-29', '09:00');
      const cookies = en(ctx, esc, instante);
      const antes = await instantaneaDeLaAcademia(esc.e.A.id);

      const respuesta = await cobrar(ctx, cookies.secretaria, c3);

      expect(respuesta.status, respuesta.texto).toBe(estado);
      if (estado === 409) {
        expect(codigoDeRespuesta(respuesta)).toBe('SOLICITUD_NO_COBRABLE');
        expect(await instantaneaDeLaAcademia(esc.e.A.id)).toBe(antes);
        expect((await vista(c3.token))['estado']).toBe('VENCIDA');
      } else {
        expect(await estadosDe(c3)).toEqual(['VIGENTE', 'VIGENTE', 'VIGENTE']);
      }
    });

    it.each([
      ['antes de que venza, C3 ocupa febrero', '2026-12-29', '09:59', 409],
      ['desde que vence, ya no ocupa', '2026-12-29', '10:00', 201],
    ])('%s: otro cobro de febrero con 19 inscritos más', async (_nombre, dia, hora, estado) => {
      await sembrarC3(esc, { reservaVenceEn: VENCE });
      const otro = await sembrarC3(esc, { desde: FEBRERO, meses: 1, nombres: 'Bruno' });
      await sembrarPagoRechazado(otro, esc.e.secretariaA.id);
      await llenarMes(esc, FEBRERO, 19);
      const cookies = await irA(ctx, esc, dia, hora);

      const respuesta = await cobrar(ctx, cookies.secretaria, otro);

      expect(respuesta.status, respuesta.texto).toBe(estado);
    });

    it('mientras no vence, la misma persona no se inscribe otra vez, aunque sus meses sean futuros', async () => {
      const c3 = await sembrarC3(esc, { reservaVenceEn: VENCE });
      const antes = await instantaneaDeLaAcademia(esc.e.A.id);

      const respuesta = await ctx.http.post(
        rutaPublica('academia-a', '/inscripcion'),
        await cuerpoInscripcion(esc.e, { ahora: ctx.reloj.ahora(), sobre: { alumno: { dni: c3.dni } } }),
      );

      expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([409, 'DNI_YA_REGISTRADO']);
      expect(await instantaneaDeLaAcademia(esc.e.A.id)).toBe(antes);
    });

    it('la misma persona que se inscribe de nuevo tras el vencimiento deja canceladas las tres, no solo la de ese mes', async () => {
      const c3 = await sembrarC3(esc, { reservaVenceEn: enLima('2027-01-04', '10:00') });
      ctx.reloj.fijar(enLima('2027-01-05', '10:00'));

      const respuesta = await ctx.http.post(
        rutaPublica('academia-a', '/inscripcion'),
        await cuerpoInscripcion(esc.e, {
          ahora: ctx.reloj.ahora(),
          sobre: { alumno: { dni: c3.dni } },
        }),
      );

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await estadosDe(c3)).toEqual(RECHAZADAS);
      expect((await leerSolicitudes(esc.e.A.id)).find((s) => s.id === c3.solicitudId)?.estado).toBe('VENCIDA');
      expect((await leerMatriculas(esc.e.A.id)).filter((m) => m.estado === 'RESERVADA')).toHaveLength(1);
    });

    it('«Cancelar solicitud» cancela las tres matrículas', async () => {
      const cookies = await irA(ctx, esc);
      const c3 = await sembrarC3(esc);

      const respuesta = await cancelar(ctx, cookies.admin, c3);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await estadosDe(c3)).toEqual(RECHAZADAS);
      expect((await leerSolicitudes(esc.e.A.id))[0]?.estado).toBe('CANCELADA');
    });

    it('con el pago en verificación no se cancela: 409 y nada cambia en ningún mes', async () => {
      const cookies = await irA(ctx, esc);
      const c3 = await sembrarC3(esc);
      await sembrarPagoPendiente(c3);
      const antes = await instantaneaDeLaAcademia(esc.e.A.id);

      const respuesta = await cancelar(ctx, cookies.admin, c3);

      expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([
        409,
        'SOLICITUD_CON_PAGO_PENDIENTE',
      ]);
      expect(await instantaneaDeLaAcademia(esc.e.A.id)).toBe(antes);
    });

    it('el comprobante subido tras un rechazo se aprueba y deja los tres meses vigentes', async () => {
      const cookies = await irA(ctx, esc);
      const c3 = await rechazadoC3();
      expect((await comprobantePublico(ctx, c3)).status).toBe(200);
      const pendiente = (await leerPagos(esc.e.A.id)).find((p) => p.estado === 'PENDIENTE_VERIFICACION');
      expect(pendiente).toMatchObject({ cobro_id: c3.cobroId, monto: '300.00' });

      const respuesta = await aprobar(ctx, cookies.secretaria, pendiente?.id as string);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await estadosDe(c3)).toEqual(['VIGENTE', 'VIGENTE', 'VIGENTE']);
    });

    it('el comprobante registrado en recepción es un pago de S/ 300 del cobro', async () => {
      const cookies = await irA(ctx, esc);
      const c3 = await sembrarC3(esc);

      const respuesta = await comprobanteDeRecepcion(ctx, cookies.secretaria, c3);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerPagos(esc.e.A.id)).map((p) => [p.cobro_id, p.monto, p.estado])).toEqual([
        [c3.cobroId, '300.00', 'PENDIENTE_VERIFICACION'],
      ]);
      expect(await estadosDe(c3)).toEqual(['RESERVADA', 'RESERVADA', 'RESERVADA']);
    });
  });
});
