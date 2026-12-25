// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerCobros, matriculasDelCobro, textoDeMes } from '../../utilidades/cobros';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cuerpoCobro, rutaCobro } from '../../utilidades/escenario-pagos';
import {
  ACCION_SOLICITUD_CREADA,
  leerAlumnos,
  leerMatriculaClases,
  leerMatriculas,
  leerSolicitudes,
  type Objeto,
  rutaPublica,
  solicitudDe,
} from '../../utilidades/inscripciones';
import { dniInventado } from '../../utilidades/usuarios';
import {
  claseDe,
  codigoDe,
  cotizar,
  cuerpoDeEnvio,
  enLimaDe,
  enviar,
  type Escenario039c,
  inscribir,
  irA,
  M,
  ocupacionDe,
  planDe,
  prepararEscenario039c,
  racha,
} from './escenario';

// Spec 039, criterio 38 (crítico, HU-01, RN-28): un envío de varios meses crea un alumno, una solicitud, un cobro y una matrícula por mes con el mismo vencimiento y horario.

describe('039c, el envío de varios meses', () => {
  let ctx: AppCarnet;
  let esc: Escenario039c;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario039c(ctx);
    ctx.correo.mensajes.length = 0;
    await irA(ctx, esc, '2026-12-22');
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;

  it('de enero a marzo: un alumno, una solicitud, un cobro de S/ 300 y tres matrículas RESERVADA con el mismo vencimiento, horario y clases', async () => {
    const dni = dniInventado();

    const respuesta = await inscribir(ctx, esc, { mes: '2027-01', meses: 3, sobre: { alumno: { dni } } });

    expect(respuesta.status, respuesta.texto).toBe(201);
    const solicitud = solicitudDe(respuesta);
    expect(solicitud.cotizacion).toMatchObject({
      periodo: { desde: '2027-01', hasta: '2027-03', cantidad: 3 },
      fechaInicio: '2027-01-01',
      fechaFin: '2027-03-31',
      precioPlan: '100.00',
      monto: '300.00',
    });
    expect((await leerAlumnos(A())).filter((a) => a.dni === dni)).toHaveLength(1);
    expect(await leerSolicitudes(A())).toHaveLength(1);
    const cobros = await leerCobros(A());
    expect(cobros).toHaveLength(1);
    expect(cobros[0]).toMatchObject({ anio: 2027, mes: 1, meses: 3, precio_plan: '100.00', monto_calculado: '300.00' });
    const matriculas = await matriculasDelCobro(A(), cobros[0]!.id);
    expect(matriculas.map((m) => textoDeMes(m))).toEqual(racha('2027-01', 3));
    expect(matriculas.map((m) => m.estado)).toEqual(['RESERVADA', 'RESERVADA', 'RESERVADA']);
    expect(matriculas.map((m) => [m.clases_totales, m.clases_usadas])).toEqual([
      [4, 0],
      [4, 0],
      [4, 0],
    ]);
    const vencimientos = new Set(matriculas.map((m) => m.reserva_vence_en?.toISOString()));
    expect([...vencimientos]).toEqual([solicitud.reservaVenceEn]);
    const horarios = await leerMatriculaClases(A());
    for (const m of matriculas) {
      expect(horarios.filter((h) => h.matricula_id === m.id).map((h) => h.clase_id)).toEqual([esc.lunes07.id]);
    }
  });

  it('la reserva es de 24 horas desde el envío', async () => {
    ctx.reloj.fijar(enLimaDe('2026-12-22', '15:30'));

    const respuesta = await inscribir(ctx, esc, { mes: '2027-01', meses: 3 });

    expect(solicitudDe(respuesta).reservaVenceEn, respuesta.texto).toBe(enLimaDe('2026-12-23', '15:30').toISOString());
  });

  it('el último día del mes para M y siguientes, el fin del primer mes manda: vence a las 23:59:59.999 en todos', async () => {
    // El jueves 31 a las 19:00 (en UTC ya es 1 de enero): la racha que empieza en M necesita una clase aún por delante (criterio 5), la de las 20:00.
    const cookies = await irA(ctx, esc, '2026-12-31', '19:00');
    const jueves = await claseDe(A(), 4, '20:00');
    const plan = await planDe(A(), { nombre: 'Jueves de noche', dias_permitidos: [4], franjas_permitidas: ['20:00'] });

    const respuesta = await inscribir(ctx, esc, {
      mes: M,
      meses: 3,
      plan,
      clases: [jueves],
      cookie: cookies.secretaria,
    });

    expect(respuesta.status, respuesta.texto).toBe(201);
    const esperado = enLimaDe('2026-12-31', '23:59:59.999').toISOString();
    expect(solicitudDe(respuesta).reservaVenceEn).toBe(esperado);
    expect((await leerMatriculas(A())).map((m) => m.reserva_vence_en?.toISOString())).toEqual([
      esperado,
      esperado,
      esperado,
    ]);
  });

  it('el último día del mes con una racha que empieza el mes siguiente: son las 24 horas completas', async () => {
    await irA(ctx, esc, '2026-12-31', '20:00');

    const respuesta = await inscribir(ctx, esc, { mes: '2027-01', meses: 2 });

    expect(solicitudDe(respuesta).reservaVenceEn, respuesta.texto).toBe(enLimaDe('2027-01-01', '20:00').toISOString());
  });

  it('repetir la misma clave no crea nada más: 409 SOLICITUD_YA_REGISTRADA', async () => {
    const cuerpo = await cuerpoDeEnvio(ctx, esc, { mes: '2027-01', meses: 3 });

    const primera = await enviar(ctx, cuerpo);
    const segunda = await enviar(ctx, cuerpo);

    expect(primera.status, primera.texto).toBe(201);
    expect(codigoDe(segunda), segunda.texto).toEqual([409, 'SOLICITUD_YA_REGISTRADA']);
    expect(await leerCobros(A())).toHaveLength(1);
    expect(await leerMatriculas(A())).toHaveLength(3);
  });

  it('un doble clic a la vez crea un solo cobro', async () => {
    const cuerpo = await cuerpoDeEnvio(ctx, esc, { mes: '2027-01', meses: 3 });

    const respuestas = await Promise.all([enviar(ctx, cuerpo), enviar(ctx, cuerpo)]);

    expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await leerCobros(A())).toHaveLength(1);
    expect(await leerMatriculas(A())).toHaveLength(3);
  });

  it('la auditoría SOLICITUD_INSCRIPCION_CREADA lleva el periodo y el monto de la racha', async () => {
    const respuesta = await inscribir(ctx, esc, { mes: '2027-01', meses: 3 });
    expect(respuesta.status, respuesta.texto).toBe(201);

    const [fila] = await leerAuditoriaDeAcademia(A(), ACCION_SOLICITUD_CREADA);

    expect(fila?.datos_despues).toMatchObject({
      periodo: { desde: '2027-01', hasta: '2027-03', cantidad: 3 },
      montoCalculado: '300.00',
    });
  });

  it('el correo de seguimiento dice el total de la racha', async () => {
    const respuesta = await inscribir(ctx, esc, {
      mes: '2027-01',
      meses: 3,
      sobre: { alumno: { correo: 'camila@ejemplo.test' } },
    });

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect(ctx.correo.mensajes).toHaveLength(1);
    expect(JSON.stringify(ctx.correo.mensajes[0]?.datos)).toContain('300.00');
  });

  it('el seguimiento muestra el periodo entero y el total', async () => {
    const respuesta = await inscribir(ctx, esc, { mes: '2027-01', meses: 3 });

    const vista = await ctx.http.post(rutaPublica('academia-a', '/solicitudes/consulta'), {
      token: solicitudDe(respuesta).token,
    });

    expect(vista.status, vista.texto).toBe(200);
    expect(vista.texto).toContain('"periodo":{"desde":"2027-01","hasta":"2027-03","cantidad":3}');
    expect(vista.texto).toContain('300.00');
  });

  it('se cobra de una vez: un solo pago de S/ 300 y las tres matrículas quedan VIGENTE', async () => {
    const cookies = await irA(ctx, esc, '2026-12-22');
    const respuesta = await inscribir(ctx, esc, { mes: '2027-01', meses: 3, cookie: cookies.secretaria });
    expect(respuesta.status, respuesta.texto).toBe(201);
    const [solicitud] = await leerSolicitudes(A());

    const cobro = await ctx.http.post(rutaCobro(solicitud!.id), cuerpoCobro('300.00'), { cookie: cookies.secretaria });

    expect(cobro.status, cobro.texto).toBe(201);
    expect((cobro.body?.['pago'] as Objeto)['monto']).toBe('300.00');
    expect((await leerMatriculas(A())).map((m) => m.estado)).toEqual(['VIGENTE', 'VIGENTE', 'VIGENTE']);
  });

  it.each([
    [M, 3, ['2026-12', '2027-01', '2027-02']],
    ['2027-01', 1, ['2027-01']],
    ['2027-03', 2, ['2027-03', '2027-04']],
    ['2027-11', 2, ['2027-11', '2027-12']],
    ['2027-12', 1, ['2027-12']],
  ])('el mes que se cotiza es el que se crea y se cobra: desde %s por %i meses', async (mes, meses, esperados) => {
    const cookies = await irA(ctx, esc, '2026-12-22');

    const cotizacion = await cotizar(ctx, esc, { mes, meses });
    const respuesta = await inscribir(ctx, esc, { mes, meses, cookie: cookies.secretaria });

    expect(cotizacion.status, cotizacion.texto).toBe(200);
    expect(respuesta.status, respuesta.texto).toBe(201);
    const periodo = { desde: esperados[0], hasta: esperados.at(-1), cantidad: meses };
    expect((cotizacion.body?.['cotizacion'] as Objeto)['periodo']).toEqual(periodo);
    expect(solicitudDe(respuesta).cotizacion['periodo']).toEqual(periodo);
    expect((await leerMatriculas(A())).map((m) => textoDeMes(m))).toEqual(esperados);
  });

  it('una racha de doce meses cubre de enero a diciembre y ocupa los doce', async () => {
    const respuesta = await inscribir(ctx, esc, { mes: '2027-01', meses: 12 });

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect(solicitudDe(respuesta).cotizacion['monto']).toBe('1200.00');
    expect(await ocupacionDe(esc, racha('2027-01', 12), ctx.reloj.ahora())).toEqual(Array(12).fill(1));
  });

  it('dos horas por semana se eligen una sola vez para toda la racha', async () => {
    const dos = await planDe(A(), {
      nombre: 'Lunes y martes',
      veces_por_semana: 2,
      clases_por_mes: 8,
      precio: '200.00',
    });

    const respuesta = await inscribir(ctx, esc, {
      mes: '2027-01',
      meses: 2,
      plan: dos,
      clases: [esc.lunes07, esc.martes07],
    });

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect((await leerMatriculas(A())).map((m) => m.clases_totales)).toEqual([8, 8]);
    expect(await leerMatriculaClases(A())).toHaveLength(4);
  });
});
