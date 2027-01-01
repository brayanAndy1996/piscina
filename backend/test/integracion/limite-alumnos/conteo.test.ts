// spec: 049-limite-alumnos (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  activosDePlataforma,
  consumoDe,
  exigirRespuesta200,
  exigirRutas049,
  exigirTabla049,
  exigirTomados,
  MES_ANTERIOR,
  MES_M,
  MES_M1,
  MES_M2,
  MES_M3,
  ponerLimite,
  recibeInscripciones,
  RUTA_CONSUMO,
  rutaLimite,
  sembrarPersona,
} from '../../utilidades/escenario-limite-alumnos';
import {
  AHORA_007,
  cookiesDePagos,
  crearEscenarioDePagos,
  type EscenarioPagos,
  rutaCancelar,
  sembrarCobrable,
} from '../../utilidades/escenario-pagos';
import { rutaAprobacion, sembrarEnVerificacion, sembrarRechazada } from '../../utilidades/escenario-pagos-007b';
import {
  type AppInscripciones,
  crearAppInscripciones,
  cuerpoInscripcion,
  type OpcionesSembrado,
  rutaPublica,
  sembrarSolicitud,
  VEINTICUATRO_HORAS,
} from '../../utilidades/inscripciones';
import { crearCajaDePrueba } from '../../utilidades/caja';
import { enLima } from '../../utilidades/escenario-asistencia';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { dniInventado } from '../../utilidades/usuarios';

// Criterios 6 a 9 (críticos, D-45.5, D-45.6, D-47.1): quién es alumno activo (lo que se muestra), qué lugares se toman (lo que bloquea), el cambio de mes en Lima y el
// aislamiento entre academias. «Activos» se lee por las dos rutas; los «lugares tomados» no se muestran, así que se miden con el límite: con `n` tomados, una
// academia de límite `n` no recibe personas nuevas y una de límite `n + 1`, sí.

describe('el conteo de alumnos del límite (criterios 6 a 9)', () => {
  let ctx: AppInscripciones;
  let e: EscenarioPagos;

  beforeAll(async () => {
    ctx = await crearAppInscripciones();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_007);
    e = await crearEscenarioDePagos();
    exigirRutas049(ctx.app);
    await exigirTabla049();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const A = () => e.A.id;
  const superadmin = () => cookieDeSesion(e.superadmin, ctx.reloj.ahora());
  const admin = () => cookiesDePagos(e, ctx.reloj.ahora()).admin;

  /** Los activos según las dos rutas (deben coincidir). */
  async function activos(): Promise<unknown> {
    const dePlataforma = await activosDePlataforma(ctx, A(), superadmin());
    expect((await consumoDe(ctx, admin()))['activos'], 'las dos rutas cuentan lo mismo').toBe(dePlataforma);
    return dePlataforma;
  }

  const persona = (opciones: Parameters<typeof sembrarPersona>[2]) => sembrarPersona(A(), e.plan.id, opciones);
  const vigente = (mes: typeof MES_M) => ({ ...mes, estado: 'VIGENTE' as const });
  const reserva = (sobre: Partial<OpcionesSembrado> = {}) =>
    sembrarSolicitud(A(), { planId: e.plan.id, claseIds: [e.lunes.id], ...sobre });

  describe('criterio 6: quién cuenta en `activos`', () => {
    it('a) con el mes en curso VIGENTE, aunque su primera clase sea después o ya haya usado todas', async () => {
      await persona({ matriculas: [{ ...vigente(MES_M), fechaInicio: '2026-11-28' }] });
      await persona({ matriculas: [{ ...vigente(MES_M), clasesUsadas: 10, clasesTotales: 10 }] });

      expect(await activos()).toBe(2);
      await exigirTomados(ctx, A(), 2);
    });

    it('b) con solo el mes siguiente VIGENTE', async () => {
      await persona({ matriculas: [vigente(MES_M1)] });

      expect(await activos()).toBe(1);
      await exigirTomados(ctx, A(), 1);
    });

    it('c) con el mes en curso y el siguiente VIGENTE: una vez', async () => {
      await persona({ matriculas: [vigente(MES_M), vigente(MES_M1)] });

      expect(await activos()).toBe(1);
      await exigirTomados(ctx, A(), 1);
    });

    it('d) con una matrícula del mes en curso CANCELADA y otra VIGENTE: una vez', async () => {
      await persona({ matriculas: [{ ...MES_M, estado: 'CANCELADA' }, vigente(MES_M)] });

      expect(await activos()).toBe(1);
    });

    it('e) con solo un mes anterior, aunque la matrícula siga VIGENTE: no', async () => {
      await persona({ matriculas: [vigente(MES_ANTERIOR)] });

      expect(await activos()).toBe(0);
      await exigirTomados(ctx, A(), 0);
    });

    it('f) con solo un mes posterior al siguiente: no', async () => {
      await persona({ matriculas: [vigente(MES_M2)] });

      expect(await activos()).toBe(0);
    });

    it('g) con solo una matrícula RESERVADA, sea cliente o alumno que renueva: no', async () => {
      await reserva({ estadoAlumno: 'CLIENTE' });
      await reserva({ estadoAlumno: 'ALUMNO_ACTIVO', reservaVenceEn: null, mes: MES_M1 });
      await reserva({ estadoAlumno: 'ALUMNO_VENCIDO', reservaVenceEn: null });

      expect(await activos()).toBe(0);
    });

    it('h) que solo asiste con permiso sin pago: no', async () => {
      const alumnoId = await persona({ estado: 'ALUMNO_VENCIDO', matriculas: [vigente(MES_ANTERIOR)] });
      await ejecutarComo(
        'propietario',
        `INSERT INTO public.permisos_sin_pago (id, academia_id, alumno_id, anio, mes, tope, usadas, concedido_por, concedido_en, actualizado_en)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 2026, 11, 4, 1, $4::uuid, TIMESTAMPTZ '2026-11-02 10:00:00-05', TIMESTAMPTZ '2026-11-02 10:00:00-05')`,
        [randomUUID(), A(), alumnoId, e.adminA.id],
        { academiaId: A() },
      );

      expect(await activos()).toBe(0);
      await exigirTomados(ctx, A(), 0);
    });

    it('i) INACTIVO con meses pagados: no', async () => {
      await persona({ estado: 'INACTIVO', matriculas: [vigente(MES_M), vigente(MES_M1)] });

      expect(await activos()).toBe(0);
      await exigirTomados(ctx, A(), 0);
    });

    it('j) con estado ALUMNO_VENCIDO pero el mes siguiente pagado: sí', async () => {
      await persona({ estado: 'ALUMNO_VENCIDO', matriculas: [vigente(MES_M1)] });

      expect(await activos()).toBe(1);
    });

    it('k) entrenadores, secretarias, administradores y cuentas sin alumno: nunca', async () => {
      expect(await activos()).toBe(0);
      await exigirTomados(ctx, A(), 0);
    });

    it('varios casos mezclados suman solo a quienes corresponde', async () => {
      await persona({ matriculas: [vigente(MES_M)] });
      await persona({ matriculas: [vigente(MES_M), vigente(MES_M1)] });
      await persona({ estado: 'ALUMNO_VENCIDO', matriculas: [vigente(MES_M1)] });
      await persona({ matriculas: [vigente(MES_ANTERIOR)] });
      await persona({ matriculas: [vigente(MES_M2)] });
      await persona({ estado: 'INACTIVO', matriculas: [vigente(MES_M)] });
      await persona({ matriculas: [{ ...MES_M, estado: 'CANCELADA' }] });
      await reserva();

      expect(await activos()).toBe(3);
    });
  });

  describe('criterio 7: el cambio de mes en Lima', () => {
    const FIN_DE_ANIO = enLima('2026-12-31', '23:59:59.000');
    const ANIO_NUEVO = enLima('2027-01-01', '00:00:00.000');
    const diciembre = vigente(MES_M1);
    const enero = vigente(MES_M2);
    const febrero = vigente(MES_M3);

    /** p1 diciembre y enero; p2 y p3 solo diciembre; p4 solo enero; p5 solo febrero. */
    async function sembrar(): Promise<void> {
      await persona({ matriculas: [diciembre, enero] });
      await persona({ matriculas: [diciembre] });
      await persona({ matriculas: [diciembre] });
      await persona({ matriculas: [enero] });
      await persona({ matriculas: [febrero] });
    }

    it('a las 23:59:59 del 31/12 el mes es diciembre; un segundo después, enero (sin que haya corrido el cierre de mes)', async () => {
      await sembrar();

      ctx.reloj.fijar(FIN_DE_ANIO);
      expect(await activos(), 'M diciembre, M+1 enero: p1 a p4').toBe(4);
      ctx.reloj.fijar(ANIO_NUEVO);
      expect(await activos(), 'M enero, M+1 febrero: p1, p4 y p5').toBe(3);
      await exigirTomados(ctx, A(), 3);
    });

    it('quien tenía diciembre y enero pagados cuenta en los dos instantes', async () => {
      await persona({ matriculas: [diciembre, enero] });

      for (const instante of [FIN_DE_ANIO, ANIO_NUEVO]) {
        ctx.reloj.fijar(instante);
        expect(await activos(), instante.toISOString()).toBe(1);
      }
    });

    it('el resultado es el mismo con el servidor en otra zona horaria', async () => {
      await sembrar();
      const zona = process.env['TZ'];
      try {
        for (const otra of ['Asia/Tokyo', 'America/Los_Angeles']) {
          process.env['TZ'] = otra;
          ctx.reloj.fijar(FIN_DE_ANIO);
          expect(await activos(), otra).toBe(4);
          ctx.reloj.fijar(ANIO_NUEVO);
          expect(await activos(), otra).toBe(3);
        }
      } finally {
        process.env['TZ'] = zona;
      }
    });

    it('una reserva del mes que termina, con el comprobante en verificación, deja de contar al empezar el siguiente', async () => {
      ctx.reloj.fijar(FIN_DE_ANIO);
      await reserva({ reservaVenceEn: null, mes: MES_M1, ahora: FIN_DE_ANIO });

      await exigirTomados(ctx, A(), 1);
      ctx.reloj.fijar(ANIO_NUEVO);
      await exigirTomados(ctx, A(), 0);
    });
  });

  describe('criterio 8: los lugares tomados', () => {
    it('a) el CLIENTE con una reserva de 24 horas cuenta hasta el instante exacto del vencimiento, sin esperar ninguna tarea', async () => {
      const vence = new Date(AHORA_007.getTime() + VEINTICUATRO_HORAS);
      await reserva({ reservaVenceEn: vence });

      await exigirTomados(ctx, A(), 1);
      ctx.reloj.fijar(new Date(vence.getTime() - 1));
      await exigirTomados(ctx, A(), 1);
      ctx.reloj.fijar(vence);
      await exigirTomados(ctx, A(), 0);
    });

    it('b) el CLIENTE con el comprobante en verificación', async () => {
      await sembrarEnVerificacion(e);
      ctx.reloj.fijar(new Date(AHORA_007.getTime() + 10 * VEINTICUATRO_HORAS));

      await exigirTomados(ctx, A(), 1);
      expect(await activos()).toBe(0);
    });

    it('c) el CLIENTE con una solicitud de varios meses: una persona, no una por mes', async () => {
      const envio = await ctx.http.post(
        rutaPublica('academia-a', '/inscripcion'),
        await cuerpoInscripcion(e, { sobre: { inscripcion: { meses: 3, montoMostrado: '360.00' } } }),
      );
      expect(envio.status, envio.texto).toBe(201);

      await exigirTomados(ctx, A(), 1);
    });

    it('d) quien pagó y solo tiene meses posteriores al siguiente: cuenta para bloquear y no se suma al consumo (D-47.1)', async () => {
      await persona({ matriculas: [vigente(MES_M2)] });
      await persona({ estado: 'CLIENTE', matriculas: [vigente(MES_M3)] });
      await persona({ estado: 'INACTIVO', matriculas: [vigente(MES_M2)] });

      expect(await activos()).toBe(0);
      await exigirTomados(ctx, A(), 2);
    });

    it('cuenta a la persona una sola vez aunque tenga meses pagados y lejanos a la vez', async () => {
      await persona({ matriculas: [vigente(MES_M), vigente(MES_M1), vigente(MES_M2), vigente(MES_M3)] });

      await exigirTomados(ctx, A(), 1);
      expect(await activos()).toBe(1);
    });

    it('una reserva de un mes posterior de una persona nueva cuenta; una de un mes anterior, no', async () => {
      await reserva({ mes: MES_M3, reservaVenceEn: null });
      await reserva({ mes: MES_ANTERIOR, reservaVenceEn: null });

      await exigirTomados(ctx, A(), 1);
    });

    it('no cuentan la reserva de un alumno que renueva o regresa, la solicitud cancelada, la vencida ni la de pago rechazado', async () => {
      await reserva({ estadoAlumno: 'ALUMNO_ACTIVO', reservaVenceEn: null, mes: MES_M1 });
      await reserva({ estadoAlumno: 'ALUMNO_VENCIDO' });
      await reserva({ estado: 'CANCELADA' });
      await reserva({ estado: 'VENCIDA' });
      await reserva({ estado: 'PENDIENTE_PAGO_VENCIDA' });
      await sembrarRechazada(e);

      await exigirTomados(ctx, A(), 0);
      expect(await activos()).toBe(0);
    });

    it('al aprobar el pago, la persona pasa de reserva a activa sin cambiar los lugares tomados', async () => {
      await crearCajaDePrueba(A(), e.secretariaA.id, { monto_inicial: '100.00' });
      const cliente = await sembrarEnVerificacion(e);
      await exigirTomados(ctx, A(), 1);
      expect(await activos()).toBe(0);

      // Aprueba quien tiene la caja abierta: un Yape entra a la caja de quien lo verifica (D-39).
      const { secretaria } = cookiesDePagos(e, ctx.reloj.ahora());
      const aprobacion = await ctx.http.post(rutaAprobacion(cliente.pagoId), {}, { cookie: secretaria });

      expect(aprobacion.status, aprobacion.texto).toBe(200);
      await exigirTomados(ctx, A(), 1);
      expect(await activos()).toBe(1);
    });

    it('cancelar una solicitud libera su lugar', async () => {
      const cliente = await sembrarCobrable(e);
      await exigirTomados(ctx, A(), 1);

      const cancelada = await ctx.http.post(
        rutaCancelar(cliente.solicitudId),
        { motivo: 'Pidió que la cancelen por teléfono' },
        { cookie: admin() },
      );

      expect(cancelada.status, cancelada.texto).toBe(200);
      await exigirTomados(ctx, A(), 0);
    });
  });

  describe('criterio 9: cada academia cuenta solo lo suyo', () => {
    const enB = (opciones: Parameters<typeof sembrarPersona>[2]) => sembrarPersona(e.B.id, e.planB.id, opciones);
    const adminDeB = () => cookiesDePagos(e, ctx.reloj.ahora()).adminB;

    it('agregar activos, reservas o un límite en B no cambia el consumo ni el bloqueo de A, y al revés', async () => {
      await persona({ matriculas: [vigente(MES_M)] });
      await persona({ matriculas: [vigente(MES_M1)] });
      await ponerLimite(A(), 2);
      await enB({ matriculas: [vigente(MES_M)] });
      await ponerLimite(e.B.id, 10);
      expect(await recibeInscripciones(ctx), 'A llena').toBe(false);
      expect(await recibeInscripciones(ctx, { nombreCorto: 'academia-b' }), 'B con lugar').toBe(true);

      for (let i = 0; i < 4; i++) await enB({ matriculas: [vigente(MES_M)] });
      await sembrarSolicitud(e.B.id, { planId: e.planB.id, claseIds: [e.lunesB.id] });
      await ponerLimite(e.B.id, 1);

      expect(await activos()).toBe(2);
      expect((await consumoDe(ctx, adminDeB()))['activos']).toBe(5);
      expect(await recibeInscripciones(ctx)).toBe(false);
      await ponerLimite(A(), 3);
      expect(await recibeInscripciones(ctx), 'A con lugar aunque B esté llena').toBe(true);
      expect(await recibeInscripciones(ctx, { nombreCorto: 'academia-b' })).toBe(false);
      expect((await consumoDe(ctx, admin()))['limite']).toBe(3);
      expect((await consumoDe(ctx, adminDeB()))['limite']).toBe(1);
    });

    it('una persona con el mismo DNI en las dos cuenta por separado en cada una', async () => {
      const dni = dniInventado();
      await persona({ dni, matriculas: [vigente(MES_M)] });
      await enB({ dni, matriculas: [vigente(MES_M)] });

      expect(await activos()).toBe(1);
      expect((await consumoDe(ctx, adminDeB()))['activos']).toBe(1);
      expect(await activosDePlataforma(ctx, e.B.id, superadmin())).toBe(1);
    });

    it('un academiaId en la consulta no cambia de academia', async () => {
      await enB({ matriculas: [vigente(MES_M)] });

      const propio = exigirRespuesta200(
        await ctx.http.get(`${RUTA_CONSUMO}?academiaId=${e.B.id}`, { cookie: admin() }),
      );
      const deA = await ctx.http.get(`${rutaLimite(A())}?academiaId=${e.B.id}`, { cookie: superadmin() });

      expect(propio['activos']).toBe(0);
      expect(exigirRespuesta200(deA)['activos']).toBe(0);
    });
  });
});
