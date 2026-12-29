// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima, leerMovimientos } from '../../utilidades/caja';
import { type CobroSembrado, matriculasDelCobro, sembrarPagoPendiente } from '../../utilidades/cobros';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet, leerQr } from '../../utilidades/escenario-carnet';
import { codigoDeRespuesta, instantaneaDeLaAcademia, rutaTicket } from '../../utilidades/escenario-pagos';
import { ponerCorreos } from '../../utilidades/escenario-renovacion';
import { leerAlumnos, leerSolicitudes } from '../../utilidades/inscripciones';
import { dejarPasarEventos } from '../../utilidades/inscripciones-ronda1';
import { esperarHasta } from '../../utilidades/modulos';
import { leerPagos } from '../../utilidades/pagos';
import { leerUsuarioPorDni } from '../../utilidades/usuarios';
import {
  AHORA,
  aprobar,
  cobrar,
  type Escenario039b,
  estadosDe,
  irA,
  PERIODO_DE_C3,
  prepararEscenario039b,
  sembrarC3,
} from './escenario';

// Criterio 19 (crítico, HU-04, HU-07, HU-09, RN-17, D-04, D-39): cobrar C3 en efectivo, o aprobar su Yape, hace en una sola transacción un pago de S/ 300, un movimiento de caja de S/ 300 en la caja abierta de quien cobra,
// un ticket, las tres matrículas `VIGENTE` sin vencimiento, la solicitud `CONFIRMADA`, una cuenta y un QR si era cliente, y una auditoría con `cobroId` y el periodo. Sin caja, 409 y nada escrito en ningún mes. Un
// `ALUMNO_VENCIDO` pasa a `ALUMNO_ACTIVO` si M es uno de los meses. Criterio 18: el correo dice el periodo.

const VIAS = ['EFECTIVO', 'YAPE'] as const;

describe('039b, criterio 19: confirmar un cobro de tres meses', () => {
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

  async function preparar(via: (typeof VIAS)[number], sobre: Parameters<typeof sembrarC3>[1] = {}) {
    const c3 = await sembrarC3(esc, sobre);
    const pagoId = via === 'YAPE' ? (await sembrarPagoPendiente(c3)).pagoId : undefined;
    return { c3, pagoId };
  }
  const confirmar = (cookie: string, c3: CobroSembrado, pagoId?: string) =>
    pagoId === undefined ? cobrar(ctx, cookie, c3) : aprobar(ctx, cookie, pagoId);

  it.each(VIAS)(
    'por %s: un pago de S/ 300, un movimiento, un ticket, las tres matrículas vigentes, la cuenta y el QR, y una auditoría con el cobro y el periodo',
    async (via) => {
      const cookies = await irA(ctx, esc);
      const { c3, pagoId } = await preparar(via);
      const movimientosAntes = (await leerMovimientos(esc.e.A.id)).length;

      const respuesta = await confirmar(cookies.secretaria, c3, pagoId);

      expect(respuesta.status, respuesta.texto).toBe(via === 'EFECTIVO' ? 201 : 200);
      expect(respuesta.body?.['pago']).toMatchObject({ monto: '300.00', estado: 'CONFIRMADO' });
      // Aprobar responde exactamente `{ pago }` (007b); cobrar en efectivo trae además la solicitud. El panel la muestra por las dos vías.
      if (via === 'YAPE') expect(Object.keys(respuesta.body ?? {})).toEqual(['pago']);
      const panel = await ctx.http.get('/api/solicitudes?estado=TODAS', { cookie: cookies.admin });
      expect((panel.body?.['solicitudes'] as { id: string }[]).find((s) => s.id === c3.solicitudId)).toMatchObject({
        monto: '300.00',
        periodo: PERIODO_DE_C3,
      });
      const pagos = await leerPagos(esc.e.A.id);
      expect(pagos.map((p) => [p.cobro_id, p.estado, p.monto, p.numero_ticket])).toEqual([
        [c3.cobroId, 'CONFIRMADO', '300.00', 1],
      ]);
      const movimientos = (await leerMovimientos(esc.e.A.id)).slice(movimientosAntes);
      expect(movimientos.map((m) => [m.monto, m.pago_id, m.registrado_por])).toEqual([
        ['300.00', pagos[0]?.id, esc.e.secretariaA.id],
      ]);
      expect((await matriculasDelCobro(esc.e.A.id, c3.cobroId)).map((m) => [m.estado, m.reserva_vence_en])).toEqual([
        ['VIGENTE', null],
        ['VIGENTE', null],
        ['VIGENTE', null],
      ]);
      expect((await leerSolicitudes(esc.e.A.id)).find((s) => s.id === c3.solicitudId)?.estado).toBe('CONFIRMADA');
      expect((await leerAlumnos(esc.e.A.id)).find((a) => a.id === c3.alumnoId)?.estado).toBe('ALUMNO_ACTIVO');
      expect(await leerUsuarioPorDni(esc.e.A.id, c3.dni)).toBeTruthy();
      expect((await leerQr(esc.e.A.id, c3.alumnoId)).qr_token).not.toBeNull();
      const auditoria = await leerAuditoriaDeAcademia(
        esc.e.A.id,
        via === 'EFECTIVO' ? 'PAGO_REGISTRADO' : 'PAGO_APROBADO',
      );
      expect(auditoria).toHaveLength(1);
      expect(auditoria[0]?.datos_despues).toMatchObject({ cobroId: c3.cobroId, periodo: PERIODO_DE_C3 });

      const ticket = await ctx.http.get(rutaTicket(pagos[0]?.id as string), { cookie: cookies.secretaria });
      expect(ticket.status, ticket.texto).toBe(200);
      expect(ticket.body?.['ticket']).toMatchObject({
        numero: 1,
        monto: '300.00',
        plan: { nombre: esc.plan100.nombre },
        periodo: PERIODO_DE_C3,
      });
    },
  );

  it('doce meses, de diciembre de 2026 a noviembre de 2027: un pago de S/ 1200 deja las doce vigentes', async () => {
    const cookies = await irA(ctx, esc);
    const c12 = await sembrarC3(esc, { desde: { anio: 2026, mes: 12 }, meses: 12 });
    const periodo = { desde: '2026-12', hasta: '2027-11', cantidad: 12 };

    const respuesta = await cobrar(ctx, cookies.secretaria, c12);

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect(respuesta.body?.['solicitud']).toMatchObject({ monto: '1200.00', periodo });
    expect(await estadosDe(c12)).toEqual(Array.from({ length: 12 }, () => 'VIGENTE'));
    const pagos = await leerPagos(esc.e.A.id);
    expect(pagos.map((p) => [p.cobro_id, p.monto])).toEqual([[c12.cobroId, '1200.00']]);
    const ticket = await ctx.http.get(rutaTicket(pagos[0]?.id as string), { cookie: cookies.secretaria });
    expect(ticket.body?.['ticket']).toMatchObject({ monto: '1200.00', periodo });
  });

  it.each(VIAS)('por %s sin la caja de hoy abierta: 409 y nada escrito en ningún mes', async (via) => {
    const { c3, pagoId } = await preparar(via);
    // La única caja abierta es la del 11/11: hoy, 28/12, no hay.
    const cookies = en(ctx, esc, AHORA);
    const antes = await instantaneaDeLaAcademia(esc.e.A.id);

    const respuesta = await confirmar(cookies.secretaria, c3, pagoId);

    expect(respuesta.status, respuesta.texto).toBe(409);
    expect(codigoDeRespuesta(respuesta)).toMatch(/CAJA/);
    expect(await instantaneaDeLaAcademia(esc.e.A.id)).toBe(antes);
    expect(new Set(await estadosDe(c3))).toEqual(new Set(['RESERVADA']));
  });

  it.each([
    ['el primero', '2027-01-15'],
    ['el del medio', '2027-02-15'],
    ['el último', '2027-03-15'],
  ])('un ALUMNO_VENCIDO pasa a ALUMNO_ACTIVO cuando M es %s de los meses del cobro (%s)', async (_cual, dia) => {
    const c3 = await sembrarC3(esc, { conSolicitud: false, estadoAlumno: 'ALUMNO_VENCIDO' });
    const { pagoId } = await sembrarPagoPendiente(c3);
    const cookies = await irA(ctx, esc, dia);

    const respuesta = await aprobar(ctx, cookies.secretaria, pagoId);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect((await leerAlumnos(esc.e.A.id)).find((a) => a.id === c3.alumnoId)?.estado).toBe('ALUMNO_ACTIVO');
    expect(await estadosDe(c3)).toEqual(['VIGENTE', 'VIGENTE', 'VIGENTE']);
  });

  it('el correo del pago confirmado dice el periodo, de enero a marzo, y sale una sola vez', async () => {
    const cookies = await irA(ctx, esc);
    const c3 = await sembrarC3(esc);
    await ponerCorreos(esc.e.A.id, c3.alumnoId, { alumno: 'ana.torres@ejemplo.test' });
    ctx.correo.mensajes.length = 0;

    const respuesta = await cobrar(ctx, cookies.secretaria, c3);

    expect(respuesta.status, respuesta.texto).toBe(201);
    await esperarHasta(() => ctx.correo.mensajes.length >= 1);
    await dejarPasarEventos();
    expect(ctx.correo.mensajes).toHaveLength(1);
    const texto = JSON.stringify(ctx.correo.mensajes[0]);
    expect(texto, 'el primer mes').toMatch(/enero|2027-01/i);
    expect(texto, 'el último mes').toMatch(/marzo|2027-03/i);
  });

  it('el Yape aprobado cuando el primer mes ya terminó deja los tres vigentes en sus meses', async () => {
    const c3 = await sembrarC3(esc);
    const { pagoId } = await sembrarPagoPendiente(c3);
    const cookies = await irA(ctx, esc, '2027-02-01', '08:00');

    const respuesta = await aprobar(ctx, cookies.secretaria, pagoId);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(await estadosDe(c3)).toEqual(['VIGENTE', 'VIGENTE', 'VIGENTE']);
    expect((await leerPagos(esc.e.A.id))[0]?.verificado_en).toEqual(enLima('2027-02-01', '08:00'));
  });
});
