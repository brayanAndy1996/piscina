// spec: 049-limite-alumnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  CODIGO_CERRADAS,
  consumoDe,
  exigirAcademiaLlena,
  exigirRutas049,
  exigirTabla049,
  MES_M,
  ponerLimite,
  sembrarPersona,
} from '../../utilidades/escenario-limite-alumnos';
import {
  abrirCajaDeHoy,
  AHORA_007,
  cookiesDePagos,
  crearEscenarioDePagos,
  cuerpoCobro,
  type EscenarioPagos,
  rutaCobro,
  sembrarCobrable,
} from '../../utilidades/escenario-pagos';
import {
  comprobanteDe,
  rutaAprobacion,
  rutaRechazo,
  sembrarEnVerificacion,
  sembrarRechazada,
} from '../../utilidades/escenario-pagos-007b';
import { registrar } from '../../utilidades/escenario-recepcion-023';
import {
  type AppInscripciones,
  codigoDe,
  crearAppInscripciones,
  cuerpoInscripcion,
  leerAlumnoPorDni,
  rutaPublica,
} from '../../utilidades/inscripciones';
import { leerUsuarios } from '../../utilidades/usuarios';

// Criterio 14 (crítico, D-44.10, D-45.7, D-47.2): el límite nunca bloquea un pago hecho ni a quien ya estaba. Cada caso comprueba primero que la academia está llena
// (y pasada del límite), para que no pase en vacío.

const MOTIVO = { motivo: 'La imagen no se lee' };

describe('con la academia llena, los pagos siguen igual (criterio 14, a a d)', () => {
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
    await abrirCajaDeHoy(e);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const A = () => e.A.id;
  const cookies = () => cookiesDePagos(e);
  const activo = () => sembrarPersona(A(), e.plan.id, { matriculas: [MES_M] });

  /** Dos activos con límite 1: la academia está llena y el consumo pasa del límite. */
  async function pasarDelLimite(): Promise<void> {
    await activo();
    await activo();
    await ponerLimite(A(), 1);
  }

  const cobrar = (solicitudId: string, monto = '42.00') =>
    ctx.http.post(rutaCobro(solicitudId), cuerpoCobro(monto), { cookie: cookies().secretaria });
  const aprobar = (pagoId: string) => ctx.http.post(rutaAprobacion(pagoId), {}, { cookie: cookies().secretaria });
  const rechazar = (pagoId: string) => ctx.http.post(rutaRechazo(pagoId), MOTIVO, { cookie: cookies().secretaria });
  const nueva = async () => ctx.http.post(rutaPublica('academia-a', '/inscripcion'), await cuerpoInscripcion(e));
  const estadoDe = async (dni: string) => (await leerAlumnoPorDni(A(), dni))?.estado;

  it('a) se cobra en efectivo una solicitud vigente: el cliente pasa a alumno y el consumo pasa del límite', async () => {
    const cliente = await sembrarCobrable(e);
    await pasarDelLimite();
    await exigirAcademiaLlena(ctx);

    const respuesta = await cobrar(cliente.solicitudId);

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect(await estadoDe(cliente.dni)).toBe('ALUMNO_ACTIVO');
    const consumo = await consumoDe(ctx, cookies().secretaria);
    expect(consumo).toEqual({ limite: 1, activos: 3, aviso: 'COMPLETO' });
  });

  it('b) se sube el comprobante de una solicitud vigente desde el seguimiento (público)', async () => {
    const cliente = await sembrarCobrable(e);
    await pasarDelLimite();
    await exigirAcademiaLlena(ctx);

    const respuesta = await comprobanteDe(ctx, cliente);

    expect(respuesta.status, respuesta.texto).toBe(201);
  });

  it('b) se registra desde recepción el comprobante de una solicitud vigente', async () => {
    const cliente = await sembrarCobrable(e);
    await pasarDelLimite();
    await exigirAcademiaLlena(ctx);

    const respuesta = await registrar(ctx, cookies().secretaria, cliente.solicitudId);

    expect(respuesta.status, respuesta.texto).toBe(201);
  });

  it('c) se aprueba un pago: de CLIENTE a alumno, con su usuario y su carnet', async () => {
    const cliente = await sembrarEnVerificacion(e);
    await pasarDelLimite();
    await exigirAcademiaLlena(ctx);

    const respuesta = await aprobar(cliente.pagoId);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(await estadoDe(cliente.dni)).toBe('ALUMNO_ACTIVO');
    expect((await leerUsuarios(A())).some((usuario) => usuario.dni === cliente.dni)).toBe(true);
    const carnet = await ctx.http.get(`/api/alumnos/${cliente.alumnoId}/carnet`, { cookie: cookies().secretaria });
    expect(carnet.status, carnet.texto).toBe(200);
  });

  it('c) se rechaza un pago con la academia llena', async () => {
    const cliente = await sembrarEnVerificacion(e);
    await pasarDelLimite();
    await exigirAcademiaLlena(ctx);

    const respuesta = await rechazar(cliente.pagoId);

    expect(respuesta.status, respuesta.texto).toBe(200);
  });

  it('d) un rechazo libera el lugar, otra persona lo toma, y la misma solicitud se reintenta con otro comprobante y se aprueba', async () => {
    const cliente = await sembrarEnVerificacion(e);
    await ponerLimite(A(), 1);
    await exigirAcademiaLlena(ctx);
    expect((await rechazar(cliente.pagoId)).status).toBe(200);
    expect((await nueva()).status, 'otra persona toma el lugar').toBe(201);
    await exigirAcademiaLlena(ctx);

    const reintento = await comprobanteDe(ctx, cliente);

    expect(reintento.status, reintento.texto).toBe(201);
    const pagos = await ctx.http.get('/api/pagos/pendientes', { cookie: cookies().secretaria });
    const pendiente = (pagos.body?.['pagos'] as { id: string; cliente: { dni: string } }[] | undefined)?.find(
      (pago) => pago.cliente.dni === cliente.dni,
    );
    expect(pendiente, pagos.texto).toBeDefined();
    const aprobado = await aprobar(pendiente?.id as string);
    expect(aprobado.status, aprobado.texto).toBe(200);
    expect(await estadoDe(cliente.dni)).toBe('ALUMNO_ACTIVO');
  });

  it('d) el reintento de una solicitud rechazada en efectivo funciona con la academia llena y pasada', async () => {
    const cliente = await sembrarRechazada(e);
    await pasarDelLimite();
    await exigirAcademiaLlena(ctx);

    const respuesta = await cobrar(cliente.solicitudId);

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect(await estadoDe(cliente.dni)).toBe('ALUMNO_ACTIVO');
  });

  it('d) el reintento desde recepción con otro comprobante funciona con la academia llena', async () => {
    const cliente = await sembrarRechazada(e);
    await pasarDelLimite();
    await exigirAcademiaLlena(ctx);

    const respuesta = await registrar(ctx, cookies().secretaria, cliente.solicitudId);

    expect(respuesta.status, respuesta.texto).toBe(201);
  });

  it('d) un formulario nuevo con el mismo DNI, en cambio, es una persona nueva (D-47.2)', async () => {
    const cliente = await sembrarRechazada(e);
    await pasarDelLimite();
    await exigirAcademiaLlena(ctx);

    const respuesta = await ctx.http.post(
      rutaPublica('academia-a', '/inscripcion'),
      await cuerpoInscripcion(e, { sobre: { alumno: { dni: cliente.dni } } }),
    );

    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, CODIGO_CERRADAS]);
  });
});
