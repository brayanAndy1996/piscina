// spec: 039-cobro (pruebas protegidas)
// Actualizada por la 039c (spec 039-cobro, criterios 28 a 30; D-43 puntos 6 y 7, aprobada por Bryan el 23/12/2026): las inscripciones en línea del límite por conexión son para enero. No cambia lo que comprueba.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import { type CobroSembrado, sembrarPagoConfirmado, sembrarPagoPendiente, totalDeMeses } from '../../utilidades/cobros';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, carnetDe, crearAppCarnet, fijarQr, rutaCarnet } from '../../utilidades/escenario-carnet';
import { listadoDe, rutaListado } from '../../utilidades/escenario-cierre';
import { panelDe, RUTA_MI_PANEL } from '../../utilidades/escenario-panel';
import { codigoDeRespuesta } from '../../utilidades/escenario-pagos';
import { pagosPendientesDe, RUTA_PENDIENTES, vistaDeRespuesta } from '../../utilidades/escenario-pagos-007b';
import { cuerpoEfectivoRenovacion, pedirOferta, renovarEnEfectivo } from '../../utilidades/escenario-renovacion';
import { cuerpoInscripcion, leerSolicitudes, type Objeto, rutaPublica } from '../../utilidades/inscripciones';
import { actualizarUsuario, cookieDeUsuario, leerUsuarioPorDni } from '../../utilidades/usuarios';
import { AHORA, cancelar, cobrar, ENERO, type Escenario039b, irA, prepararEscenario039b, sembrarC3 } from './escenario';

// Criterio 25 (crítico): el carnet muestra la matrícula de hoy; si no hay, la PRÓXIMA pagada y, si tampoco, la última pasada. Una solicitud sale una vez en el panel, el seguimiento y la bandeja. El límite de 5 solicitudes
// por conexión cuenta solicitudes, no matrículas. Un plan con matrículas en meses futuros no se elimina (037). Y las lecturas de la tabla «Quién lee» del plan (mensualidades, renovación y panel del alumno) miran el pago del
// cobro en todos sus meses, no solo en el primero.

describe('039b, criterio 25: las lecturas con un cobro de varios meses', () => {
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

  async function pagado(c: CobroSembrado) {
    await sembrarPagoConfirmado(c, {
      cajaId: esc.cajaA,
      usuarioId: esc.e.secretariaA.id,
      registradoEn: enLima('2026-11-11', '10:05'),
    });
    return c;
  }
  const c3Pagado = async (sobre: Parameters<typeof sembrarC3>[1] = {}) =>
    pagado(await sembrarC3(esc, { estado: 'VIGENTE', estadoAlumno: 'ALUMNO_ACTIVO', ...sobre }));

  describe('el carnet', () => {
    const noviembrePagado = async (alumnoId: string) =>
      pagado(
        await sembrarC3(esc, {
          alumnoId,
          conSolicitud: false,
          desde: { anio: 2026, mes: 11 },
          meses: 1,
          estado: 'FINALIZADA',
        }),
      );

    async function carnetEn(c: CobroSembrado, dia: string) {
      await fijarQr(esc.e.A.id, c.alumnoId, { token: 'A'.repeat(43) });
      const cookies = en(ctx, esc, enLima(dia, '10:00'));
      return carnetDe(await ctx.http.get(rutaCarnet(c.alumnoId), { cookie: cookies.secretaria })).matricula;
    }

    it.each([
      ['la de hoy (febrero)', '2027-02-10', '2027-02-01', true],
      ['la de hoy (marzo)', '2027-03-10', '2027-03-01', true],
      ['antes de enero, la PRÓXIMA pagada (enero), no la más lejana', '2026-12-28', '2027-01-01', false],
    ])('muestra %s', async (_nombre, dia, desde, vigenteHoy) => {
      const c3 = await c3Pagado();
      await noviembrePagado(c3.alumnoId);

      expect(await carnetEn(c3, dia)).toMatchObject({ desde, vigenteHoy });
    });

    it('pasados los tres meses, la última pasada (marzo)', async () => {
      const c3 = await c3Pagado({ estado: 'FINALIZADA' });
      await noviembrePagado(c3.alumnoId);

      expect(await carnetEn(c3, '2027-05-10')).toMatchObject({ desde: '2027-03-01', vigenteHoy: false });
    });
  });

  describe('una solicitud sale una sola vez', () => {
    it.each([
      ['de tres meses', ENERO, 3],
      ['de doce meses, que cruza el año', { anio: 2026, mes: 12 }, 12],
    ])('%s: en el panel, el seguimiento y la bandeja, con su periodo y su total', async (_nombre, desde, meses) => {
      const c = await sembrarC3(esc, { desde, meses, clasesPorMes: { 1: [esc.martes07.id] } });
      const hasta = c.meses[c.meses.length - 1] as { anio: number; mes: number };
      const texto = (m: { anio: number; mes: number }) => `${m.anio}-${String(m.mes).padStart(2, '0')}`;
      const periodo = { desde: texto(desde), hasta: texto(hasta), cantidad: meses };
      const total = totalDeMeses('100.00', meses);
      const cookies = en(ctx, esc, AHORA);
      const delPanel = async () => {
        const respuesta = await ctx.http.get('/api/solicitudes?estado=TODAS', { cookie: cookies.admin });
        expect(respuesta.status, respuesta.texto).toBe(200);
        return (respuesta.body?.['solicitudes'] as Objeto[]).filter((s) => s['id'] === c.solicitudId);
      };

      const panel = await delPanel();
      const vista = vistaDeRespuesta(
        await ctx.http.post(rutaPublica('academia-a', '/solicitudes/consulta'), { token: c.token }),
      );
      await sembrarPagoPendiente(c);
      const bandeja = pagosPendientesDe(await ctx.http.get(RUTA_PENDIENTES, { cookie: cookies.secretaria }));
      const enVerificacion = await delPanel();

      expect(panel).toHaveLength(1);
      expect(panel[0]).toMatchObject({ periodo, monto: total });
      // El horario de la fila es el del primer mes (el lunes), no el del segundo (el martes).
      expect((panel[0]?.['clases'] as Objeto[]).map((clase) => clase['diaSemana'])).toEqual([1]);
      expect(vista).toMatchObject({ estado: 'PENDIENTE_PAGO', periodo, monto: total });
      expect(bandeja.filter((p) => p.solicitud?.id === c.solicitudId)).toHaveLength(1);
      expect(bandeja).toHaveLength(1);
      expect(bandeja[0]).toMatchObject({ periodo, monto: total });
      expect(enVerificacion).toHaveLength(1);
      expect(enVerificacion[0]).toMatchObject({ estado: 'EN_VERIFICACION', periodo });
    });
  });

  describe('el límite de 5 solicitudes por conexión cuenta solicitudes, no matrículas', () => {
    // El 28/12 el mes en curso solo se inscribe en recepción (039, criterio 30), que no tiene este límite: la inscripción en línea es para enero.
    const inscribir = async () => {
      ctx.reloj.fijar(AHORA);
      return ctx.http.post(
        rutaPublica('academia-a', '/inscripcion'),
        await cuerpoInscripcion(esc.e, { ahora: AHORA, sobre: { inscripcion: { mes: '2027-01' } } }),
      );
    };

    /** La IP con la que la API ve a estas pruebas: la de una inscripción real, que después se cancela. */
    async function ipDeLasPruebas(): Promise<string> {
      expect((await inscribir()).status).toBe(201);
      const [solicitud] = await leerSolicitudes(esc.e.A.id);
      const cookie = en(ctx, esc, AHORA).admin;
      const cancelada = await cancelar(ctx, cookie, { solicitudId: solicitud?.id as string } as CobroSembrado);
      expect(cancelada.status, cancelada.texto).toBe(200);
      return solicitud?.ip_origen as string;
    }

    const deDoce = (ip: string) => sembrarC3(esc, { desde: ENERO, meses: 12, ipOrigen: ip });

    it('con 5 solicitudes de 12 meses, la sexta no pasa', async () => {
      const ip = await ipDeLasPruebas();
      for (let i = 0; i < 5; i++) await deDoce(ip);

      const sexta = await inscribir();

      expect([sexta.status, codigoDeRespuesta(sexta)], sexta.texto).toEqual([409, 'LIMITE_DE_RESERVAS_PENDIENTES']);
    });

    it('con 1 solicitud de 12 meses pasan cuatro más, y la siguiente no', async () => {
      const ip = await ipDeLasPruebas();
      await deDoce(ip);

      for (let i = 0; i < 4; i++) {
        const respuesta = await inscribir();
        expect(respuesta.status, `la ${i + 2}.ª: ${respuesta.texto}`).toBe(201);
      }
      const sexta = await inscribir();

      expect([sexta.status, codigoDeRespuesta(sexta)], sexta.texto).toEqual([409, 'LIMITE_DE_RESERVAS_PENDIENTES']);
    });
  });

  it('un plan con matrículas en meses futuros no se elimina', async () => {
    await c3Pagado();
    const cookie = en(ctx, esc, AHORA).admin;

    const respuesta = await ctx.http.enviar('DELETE', `/api/planes/${esc.plan100.id}`, { cookie });

    expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([409, 'PLAN_CON_MATRICULAS']);
  });

  describe('las mensualidades miran el pago del cobro en el segundo y el tercer mes', () => {
    const enFebrero = enLima('2027-02-10', '10:00');

    it.each([
      ['pagado', 'PAGADA'],
      ['en verificación', 'EN_VERIFICACION'],
    ] as const)('listado de febrero con C3 %s: marzo sale %s', async (como, siguiente) => {
      const c3 = como === 'pagado' ? await c3Pagado() : await sembrarC3(esc, { estadoAlumno: 'ALUMNO_ACTIVO' });
      if (como !== 'pagado') await sembrarPagoPendiente(c3);
      const cookie = en(ctx, esc, enFebrero).admin;

      const listado = listadoDe(await ctx.http.get(rutaListado({ mes: '2027-02' }), { cookie }));

      const fila = listado.alumnos.find((a) => a.alumnoId === c3.alumnoId);
      expect(fila?.siguiente).toEqual({ mes: '2027-03', estado: siguiente });
      expect(fila?.mensualidad?.mes).toBe('2027-02');
      if (como === 'en verificación') expect(fila?.estado).toBe('PENDIENTE_VERIFICACION');
      else expect(['AL_DIA', 'POR_VENCER']).toContain(fila?.estado);
    });

    it.each([
      ['pagado', 'PAGADA', true],
      ['en verificación', 'EN_VERIFICACION', false],
    ] as const)(
      'el reporte de mensualidades de febrero con C3 %s: marzo sale %s',
      async (como, siguiente, mesPagado) => {
        const c3 = como === 'pagado' ? await c3Pagado() : await sembrarC3(esc, { estadoAlumno: 'ALUMNO_ACTIVO' });
        if (como !== 'pagado') await sembrarPagoPendiente(c3);
        const cookie = en(ctx, esc, enFebrero).admin;

        const respuesta = await ctx.http.get('/api/reportes/mensualidades?mes=2027-02', { cookie });

        expect(respuesta.status, respuesta.texto).toBe(200);
        const fila = (respuesta.body?.['alumnos'] as Objeto[]).find((a) => a['alumnoId'] === c3.alumnoId);
        expect(fila).toMatchObject({ mesPagado, mensualidad: { mes: '2027-02' } });
        expect(fila?.['siguiente']).toEqual({ mes: '2027-03', estado: siguiente });
      },
    );

    it('la renovación ve febrero y marzo registrados: no se vuelven a cobrar', async () => {
      const c3 = await c3Pagado();
      const cookies = await irA(ctx, esc, '2027-02-10');

      const oferta = await pedirOferta(ctx, cookies.secretaria, c3.alumnoId);
      const renovar = await renovarEnEfectivo(
        ctx,
        cookies.secretaria,
        c3.alumnoId,
        cuerpoEfectivoRenovacion({ mes: '2027-02', planId: esc.plan100.id, claseIds: [esc.lunes07.id] }, '100.00'),
      );

      expect(oferta.status, oferta.texto).toBe(200);
      expect(oferta.body?.['mensualidadActual']).toMatchObject({ mes: '2027-02' });
      expect(oferta.body?.['mesesPermitidos']).not.toContain('2027-02');
      expect(oferta.body?.['mesesPermitidos']).not.toContain('2027-03');
      expect([renovar.status, codigoDeRespuesta(renovar)], renovar.texto).toEqual([409, 'MENSUALIDAD_YA_REGISTRADA']);
    });

    it('el panel del alumno muestra febrero como actual y marzo como siguiente', async () => {
      const cookies = await irA(ctx, esc);
      const c3 = await sembrarC3(esc);
      expect((await cobrar(ctx, cookies.secretaria, c3)).status).toBe(201);
      const usuario = await leerUsuarioPorDni(esc.e.A.id, c3.dni);
      await actualizarUsuario(esc.e.A.id, usuario?.id as string, { debe_cambiar_clave: false });
      ctx.reloj.fijar(enFebrero);
      const cookie = cookieDeUsuario({ id: usuario?.id as string, academiaId: esc.e.A.id, rol: 'ALUMNO' }, enFebrero);

      const panel = panelDe(await ctx.http.get(RUTA_MI_PANEL, { cookie }));

      expect(panel.mensualidad.actual?.mes).toBe('2027-02');
      expect(panel.mensualidad.siguiente).toMatchObject({ mes: '2027-03' });
    });
  });
});
