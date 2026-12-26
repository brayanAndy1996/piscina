// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerMovimientos } from '../../utilidades/caja';
import { leerCobros, sembrarPagoPendiente } from '../../utilidades/cobros';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaDeLaAcademia, rutaTicket } from '../../utilidades/escenario-pagos';
import { rutaRechazo } from '../../utilidades/escenario-pagos-007b';
import { leerMatriculas, type Objeto, type RespuestaApi } from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import {
  alumnoCon,
  codigoDe,
  type Escenario039c,
  fijarCupo,
  inscribir,
  irA,
  M,
  mesDe,
  ocupacionDe,
  prepararEscenario039c,
  racha,
  renovar,
  sembrar,
  sinCupo,
} from './escenario';

// Spec 039, criterio 45 (crítico, P-4): el administrador libera desde un mes posterior a M: cada matrícula VIGENTE desde ese mes queda CANCELADA; el dinero no cambia. «Ahora» es el lunes 28/12/2026 a las 06:00: a diciembre le queda la clase de las 07:00 (criterio 5, P-6).

const rutaLiberar = (alumnoId: string) => `/api/alumnos/${alumnoId}/meses-pagados/liberacion`;
const ACCION = 'MESES_PAGADOS_LIBERADOS';
const MOTIVO = 'Se retira de la academia';
const RACHA = racha(M, 4); // diciembre a marzo

describe('039c, liberar meses pagados', () => {
  let ctx: AppCarnet;
  let esc: Escenario039c;
  let cookies: Awaited<ReturnType<typeof irA>>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario039c(ctx);
    cookies = await irA(ctx, esc, '2026-12-28', '06:00');
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const foto = () => instantaneaDeLaAcademia(A());
  const liberar = (
    alumnoId: string,
    desde: unknown,
    sobre: Objeto = {},
    cookie = cookies.admin,
  ): Promise<RespuestaApi> => ctx.http.post(rutaLiberar(alumnoId), { desde, motivo: MOTIVO, ...sobre }, { cookie });
  const liberados = (r: RespuestaApi) => {
    expect(r.status, r.texto).toBe(200);
    return r.body?.['mesesLiberados'];
  };
  const estados = async (alumnoId: string) =>
    Object.fromEntries(
      (await leerMatriculas(A()))
        .filter((m) => m.alumno_id === alumnoId)
        .map((m) => [`${m.anio}-${String(m.mes).padStart(2, '0')}`, m.estado]),
    );

  /** Diciembre a marzo pagados de verdad (renovación en efectivo), con su ticket y su caja. */
  async function alumnoQuePago() {
    const alumno = await alumnoCon(esc, { pagados: ['2026-11'] });
    const respuesta = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, { mes: M, meses: 4 });
    expect(respuesta.status, respuesta.texto).toBe(201);
    return { alumnoId: alumno.alumnoId, pagoId: (respuesta.body?.['pago'] as { id: string }).id };
  }

  it('desde febrero cancela febrero y marzo; diciembre y enero siguen pagados y el lugar queda libre en los dos', async () => {
    const { alumnoId } = await alumnoQuePago();

    const respuesta = await liberar(alumnoId, '2027-02');

    expect(liberados(respuesta)).toEqual(['2027-02', '2027-03']);
    expect(await estados(alumnoId)).toMatchObject({
      [M]: 'VIGENTE',
      '2027-01': 'VIGENTE',
      '2027-02': 'CANCELADA',
      '2027-03': 'CANCELADA',
    });
    expect(await ocupacionDe(esc, RACHA, ctx.reloj.ahora())).toEqual([1, 1, 0, 0]);
  });

  it('desde un mes lejano libera todos los que hay desde ese mes, también de otro cobro', async () => {
    const alumno = await alumnoCon(esc, { pagados: [...RACHA, '2027-06', '2027-09'] });

    const respuesta = await liberar(alumno.alumnoId, '2027-05');

    expect(liberados(respuesta)).toEqual(['2027-06', '2027-09']);
    expect((await estados(alumno.alumnoId))['2027-03']).toBe('VIGENTE');
  });

  it('el pago, el ticket, los movimientos de caja y el cobro no cambian', async () => {
    const { alumnoId, pagoId } = await alumnoQuePago();
    const estado = async () => ({
      pagos: await leerPagos(A()),
      movimientos: await leerMovimientos(A()),
      cobros: await leerCobros(A()),
      ticket: (await ctx.http.get(rutaTicket(pagoId), { cookie: cookies.secretaria })).texto,
    });
    const antes = await estado();

    const respuesta = await liberar(alumnoId, '2027-01');

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(await estado()).toEqual(antes);
  });

  it('los meses en verificación no se tocan', async () => {
    const alumno = await alumnoCon(esc, { pagados: [M, '2027-01'] });
    const c = await sembrar(esc, { desde: mesDe('2027-02'), meses: 1, conSolicitud: false, alumnoId: alumno.alumnoId });
    await sembrarPagoPendiente(c);

    const respuesta = await liberar(alumno.alumnoId, '2027-01');

    expect(liberados(respuesta)).toEqual(['2027-01']);
    expect((await estados(alumno.alumnoId))['2027-02']).toBe('RESERVADA');
  });

  it('audita MESES_PAGADOS_LIBERADOS con los meses y el motivo', async () => {
    const { alumnoId } = await alumnoQuePago();

    await liberar(alumnoId, '2027-02');

    const filas = await leerAuditoriaDeAcademia(A(), ACCION);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ actor_tipo: 'USUARIO', actor_id: esc.e.adminA.id });
    const texto = JSON.stringify(filas[0]);
    expect(texto).toContain('2027-02');
    expect(texto).toContain('2027-03');
    expect(texto).toContain(MOTIVO);
  });

  it('repetirlo responde 200 con `mesesLiberados: []`, sin escribir ni auditar', async () => {
    const { alumnoId } = await alumnoQuePago();
    await liberar(alumnoId, '2027-02');
    const antes = await foto();
    const auditoria = (await leerAuditoriaDeAcademia(A(), ACCION)).length;

    const otra = await liberar(alumnoId, '2027-02');

    expect(liberados(otra)).toEqual([]);
    expect(await foto()).toBe(antes);
    expect(await leerAuditoriaDeAcademia(A(), ACCION)).toHaveLength(auditoria);
  });

  it('dos a la vez: una libera y la otra no libera nada, con una sola auditoría', async () => {
    const { alumnoId } = await alumnoQuePago();

    const respuestas = await Promise.all([liberar(alumnoId, '2027-02'), liberar(alumnoId, '2027-02')]);

    expect(respuestas.map((r) => liberados(r)).sort((a, b) => (a as []).length - (b as []).length)).toEqual([
      [],
      ['2027-02', '2027-03'],
    ]);
    expect(await leerAuditoriaDeAcademia(A(), ACCION)).toHaveLength(1);
  });

  it.each([
    ['solo tiene diciembre pagado (M)', [M]],
    ['no tiene nada desde ese mes', ['2026-11', M]],
  ])('%s: 409 SIN_MESES_PAGADOS sin escribir', async (_nombre, pagados) => {
    const alumno = await alumnoCon(esc, { pagados });
    const antes = await foto();

    const respuesta = await liberar(alumno.alumnoId, '2027-01');

    expect(codigoDe(respuesta), respuesta.texto).toEqual([409, 'SIN_MESES_PAGADOS']);
    expect(await foto()).toBe(antes);
  });

  it('solo un mes en verificación desde ese mes: 409 SIN_MESES_PAGADOS', async () => {
    const alumno = await alumnoCon(esc, { pagados: [M] });
    const c = await sembrar(esc, { desde: mesDe('2027-01'), meses: 1, conSolicitud: false, alumnoId: alumno.alumnoId });
    await sembrarPagoPendiente(c);

    const respuesta = await liberar(alumno.alumnoId, '2027-01');

    expect(codigoDe(respuesta), respuesta.texto).toEqual([409, 'SIN_MESES_PAGADOS']);
  });

  it.each([
    ['el mes en curso (M)', M],
    ['un mes pasado', '2026-11'],
    ['sin guion', '202702'],
    ['el mes 13', '2027-13'],
    ['un número', 202702],
    ['nulo', null],
    ['ausente', undefined],
  ])('`desde` %s es 400 SOLICITUD_INVALIDA sin escribir', async (_nombre, desde) => {
    const { alumnoId } = await alumnoQuePago();
    const antes = await foto();

    const respuesta = await liberar(alumnoId, desde);

    expect(codigoDe(respuesta), respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(await foto()).toBe(antes);
  });

  it.each([
    ['sin motivo', { motivo: undefined }],
    ['con un motivo vacío', { motivo: '   ' }],
    ['con una clave de más', { academiaId: '00000000-0000-4000-8000-00000000000b' }],
  ])('%s es 400 SOLICITUD_INVALIDA', async (_nombre, sobre) => {
    const { alumnoId } = await alumnoQuePago();
    const antes = await foto();

    const respuesta = await liberar(alumnoId, '2027-02', sobre);

    expect(codigoDe(respuesta), respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(await foto()).toBe(antes);
  });

  it('después de liberar se pueden volver a renovar esos meses', async () => {
    const { alumnoId } = await alumnoQuePago();
    await liberar(alumnoId, '2027-02');

    const vuelta = await renovar(ctx, esc, cookies.secretaria, alumnoId, { mes: '2027-02', meses: 2 });

    expect(vuelta.status, vuelta.texto).toBe(201);
    expect(await ocupacionDe(esc, RACHA, ctx.reloj.ahora())).toEqual([1, 1, 1, 1]);
  });

  // Criterio 45: «el lugar se libera en esos meses» (P-4: «su lugar queda para otra persona»), también para quien tiene el mes en curso pagado: liberar le quita la prioridad en los meses liberados.
  describe('el lugar liberado queda para otra persona', () => {
    it.each(['2027-01', '2027-02', '2027-05'])(
      'con diciembre pagado y todo liberado desde enero, en %s entra una persona nueva aunque el cupo sea 1',
      async (mes) => {
        const { alumnoId } = await alumnoQuePago();
        await fijarCupo(A(), '07:00', 1);
        const liberacion = await liberar(alumnoId, '2027-01');
        expect(liberados(liberacion)).toEqual(['2027-01', '2027-02', '2027-03']);

        const nueva = await inscribir(ctx, esc, { mes, meses: 1, cookie: cookies.secretaria });

        expect(nueva.status, nueva.texto).toBe(201);
      },
    );

    it('quien no tiene el mes en curso pagado tampoco retiene nada', async () => {
      const alumno = await alumnoCon(esc, { pagados: ['2027-02', '2027-03'] });
      await fijarCupo(A(), '07:00', 1);
      await liberar(alumno.alumnoId, '2027-02');

      const nueva = await inscribir(ctx, esc, { mes: '2027-02', meses: 2, cookie: cookies.secretaria });

      expect(nueva.status, nueva.texto).toBe(201);
    });

    // Definiciones, «Base de la prioridad», y DT-15: una liberación posterior a la base quita la prioridad desde el mes liberado; una renovación posterior la devuelve; un rechazo no la quita; es de cada alumno.
    // El reloj avanza entre un paso y otro, para que «después de crearse la base» no sea un empate.
    const aLas = async (hora: string) => {
      cookies = await irA(ctx, esc, '2026-12-28', hora);
    };
    const personaNueva = (mes: string) => inscribir(ctx, esc, { mes, meses: 1, cookie: cookies.secretaria });

    /** Diciembre a marzo pagados, cupo 1 y, una hora después, liberado desde `desde`; luego pasa otra hora. */
    async function liberadoDesde(desde: string, liberadosEsperados: string[]) {
      const { alumnoId } = await alumnoQuePago();
      await fijarCupo(A(), '07:00', 1);
      await aLas('11:00');
      expect(liberados(await liberar(alumnoId, desde))).toEqual(liberadosEsperados);
      await aLas('12:00');
      return alumnoId;
    }

    it('liberado desde febrero, enero sigue ocupado por el alumno: una persona nueva recibe SIN_CUPO', async () => {
      await liberadoDesde('2027-02', ['2027-02', '2027-03']);

      sinCupo(await personaNueva('2027-01'));
    });

    it.each(['2027-02', '2027-03', '2027-05'])('liberado desde febrero, en %s entra una persona nueva', async (mes) => {
      await liberadoDesde('2027-02', ['2027-02', '2027-03']);

      const nueva = await personaNueva(mes);

      expect(nueva.status, nueva.texto).toBe(201);
    });

    /** Todo liberado desde enero y, después, renovado solo febrero. */
    async function liberadoYRenovadoFebrero() {
      const alumnoId = await liberadoDesde('2027-01', ['2027-01', '2027-02', '2027-03']);
      const vuelta = await renovar(ctx, esc, cookies.secretaria, alumnoId, { mes: '2027-02', meses: 1 });
      expect(vuelta.status, vuelta.texto).toBe(201);
      await aLas('13:00');
    }

    it('liberado desde enero y renovado después solo febrero: en enero entra una persona nueva', async () => {
      await liberadoYRenovadoFebrero();

      const nueva = await personaNueva('2027-01');

      expect(nueva.status, nueva.texto).toBe(201);
    });

    it.each(['2027-03', '2027-05'])(
      'liberado desde enero y renovado después solo febrero: en %s su hora vuelve a estar apartada (SIN_CUPO)',
      async (mes) => {
        await liberadoYRenovadoFebrero();

        sinCupo(await personaNueva(mes));
      },
    );

    it('el rechazo de enero y febrero en verificación no quita la prioridad: una persona nueva recibe SIN_CUPO en enero y el alumno puede renovar', async () => {
      const alumno = await alumnoCon(esc, { pagados: [M] });
      await fijarCupo(A(), '07:00', 1);
      const envio = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, {
        mes: '2027-01',
        meses: 2,
        via: 'YAPE',
      });
      expect(envio.status, envio.texto).toBe(201);
      const pendiente = (await leerPagos(A())).find((p) => p.estado === 'PENDIENTE_VERIFICACION');
      expect(pendiente).toBeDefined();
      await aLas('11:00');
      const rechazo = await ctx.http.post(
        rutaRechazo(pendiente?.id as string),
        { motivo: 'La imagen no se lee' },
        { cookie: cookies.admin },
      );
      expect(rechazo.status, rechazo.texto).toBe(200);
      expect(await ocupacionDe(esc, [M, '2027-01', '2027-02'], ctx.reloj.ahora())).toEqual([1, 0, 0]);

      sinCupo(await personaNueva('2027-01'));

      const otraVez = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, { mes: '2027-01', meses: 2 });
      expect(otraVez.status, otraVez.texto).toBe(201);
    });

    it.each(['2027-01', '2027-05'])(
      'liberar a un alumno no quita la prioridad de otro de la misma hora: en %s, con cupo 2, entra una sola persona nueva',
      async (mes) => {
        const { alumnoId } = await alumnoQuePago();
        await alumnoCon(esc, { pagados: [M] });
        await fijarCupo(A(), '07:00', 2);
        await aLas('11:00');
        expect(liberados(await liberar(alumnoId, '2027-01'))).toEqual(['2027-01', '2027-02', '2027-03']);
        await aLas('12:00');

        const primera = await personaNueva(mes);
        const segunda = await personaNueva(mes);

        expect(primera.status, primera.texto).toBe(201);
        sinCupo(segunda);
      },
    );
  });
});
