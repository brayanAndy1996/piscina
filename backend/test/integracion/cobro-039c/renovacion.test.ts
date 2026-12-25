// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerMovimientos } from '../../utilidades/caja';
import { leerCobros, sembrarPagoPendiente, textoDeMes } from '../../utilidades/cobros';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import {
  conRetencion,
  leerAlumnos,
  leerMatriculas,
  type Objeto,
  type RespuestaApi,
} from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import { actualizarFila, type PlanDePrueba } from '../../utilidades/planes-clases';
import {
  alumnoCon,
  codigoDe,
  detalles,
  type Escenario039c,
  irA,
  M,
  mesDe,
  oferta,
  ocupacionDe,
  planDe,
  prepararEscenario039c,
  racha,
  renovar,
  sembrar,
} from './escenario';

// Spec 039, criterios 39 y 40 (críticos, HU-12, HU-19): renovar uno o varios meses, desde M, cualquier día, sin ventana; y quien ya tiene meses pagados.

describe('039c, renovar uno o varios meses', () => {
  let ctx: AppCarnet;
  let esc: Escenario039c;
  let cookies: Awaited<ReturnType<typeof irA>>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario039c(ctx);
    // Lunes 28 a las 06:00: a diciembre todavía le queda la clase de las 07:00 (con ninguna, sería SIN_CLASES_EN_EL_MES, criterio 5).
    cookies = await irA(ctx, esc, '2026-12-28', '06:00');
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const foto = () => instantaneaDeLaAcademia(A());
  /** Una persona que ya fue alumno (noviembre pagado) y no tiene ningún mes desde diciembre. */
  const vencido = () => alumnoCon(esc, { pagados: ['2026-11'], estadoAlumno: 'ALUMNO_VENCIDO' });
  /** Las matrículas sin la de noviembre de 2026 (la sembrada): noviembre de 2027 sí cuenta. */
  const nuevas = async () => (await leerMatriculas(A())).filter((m) => textoDeMes(m) !== '2026-11');
  const meses = async () => (await nuevas()).map((m) => textoDeMes(m)).sort();

  describe('criterio 39: cualquier día, desde M, también después del 15', () => {
    it('en efectivo cobra todo junto: un pago y un movimiento de S/ 300 y tres matrículas VIGENTE', async () => {
      const alumno = await vencido();

      const respuesta = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, { mes: M, meses: 3 });

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(respuesta.body?.['renovacion']).toMatchObject({
        periodo: { desde: M, hasta: '2027-02', cantidad: 3 },
        estado: 'VIGENTE',
        total: '300.00',
        clasesTotales: 4,
      });
      expect((await leerPagos(A())).map((p) => [p.estado, p.monto])).toEqual([['CONFIRMADO', '300.00']]);
      expect((await leerMovimientos(A())).map((m) => m.monto)).toEqual(['300.00']);
      expect(await meses()).toEqual(racha(M, 3));
      expect((await nuevas()).map((m) => m.estado)).toEqual(['VIGENTE', 'VIGENTE', 'VIGENTE']);
      const cobros = await leerCobros(A());
      expect(cobros.find((c) => c.meses === 3)).toMatchObject({ solicitud_id: null, monto_calculado: '300.00' });
    });

    it('por Yape queda en verificación por el total, sin movimiento de caja', async () => {
      const alumno = await vencido();

      const respuesta = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, {
        mes: '2027-01',
        meses: 3,
        via: 'YAPE',
      });

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerPagos(A())).map((p) => [p.estado, p.monto])).toEqual([['PENDIENTE_VERIFICACION', '300.00']]);
      expect(await leerMovimientos(A())).toEqual([]);
      expect(await meses()).toEqual(racha('2027-01', 3));
    });

    it('cuatro meses en cualquier día, desde un mes futuro lejano (M+9)', async () => {
      const alumno = await vencido();

      const respuesta = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, { mes: '2027-09', meses: 4 });

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await meses()).toEqual(racha('2027-09', 4));
    });

    it.each([
      ['el 1 de diciembre, el día 1 de M', '2026-12-01', 201],
      ['hoy (28 de diciembre)', '2026-12-28', 201],
      ['el 30 de noviembre, antes del día 1 de M', '2026-11-30', 409],
      ['mañana (29 de diciembre)', '2026-12-29', 409],
    ])(
      'la fecha de la operación, del día 1 de M a hoy, para una racha que empieza en M+3: %s',
      async (_n, fecha, estado) => {
        const alumno = await vencido();

        const respuesta = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, {
          mes: '2027-03',
          meses: 2,
          via: 'YAPE',
          fechaOperacion: fecha,
        });

        expect(respuesta.status, respuesta.texto).toBe(estado);
        if (estado === 409) expect(codigoDe(respuesta)[1]).toBe('FECHA_OPERACION_NO_VALIDA');
      },
    );

    it.each(['EFECTIVO', 'YAPE'] as const)(
      'el ajuste (%s) es sobre el total de la racha: S/ 250 en lugar de S/ 300',
      async (via) => {
        const alumno = await vencido();
        const ajuste = { montoAjustado: '250', motivo: 'Rebaja por varios meses' };

        const sinAjustar = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, {
          mes: M,
          meses: 3,
          via,
          total: '300.00',
          sobre: { ajuste },
        });
        const ajustado = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, {
          mes: M,
          meses: 3,
          via,
          total: '250.00',
          sobre: { ajuste },
        });

        expect(codigoDe(sinAjustar)[0], sinAjustar.texto).toBe(409);
        expect(ajustado.status, ajustado.texto).toBe(201);
        expect((await leerPagos(A())).map((p) => p.monto)).toEqual(['250.00']);
        const cobro = (await leerCobros(A())).find((c) => c.meses === 3);
        expect(cobro).toMatchObject({ monto_calculado: '300.00', monto_ajustado: '250.00' });
      },
    );
  });

  describe('criterio 39: la oferta', () => {
    const trece = racha(M, 13);

    it.each([
      ['sin nada registrado desde diciembre', [], M],
      ['con diciembre pagado', [M], '2027-01'],
      ['con diciembre a febrero pagados', racha(M, 3), '2027-03'],
      ['con enero pagado y diciembre no', ['2027-01'], M],
      ['con diciembre y febrero pagados y enero no', [M, '2027-02'], '2027-01'],
    ])('%s: mesesPermitidos son los no registrados de M a M+12 y propone el primero', async (_n, pagados, propone) => {
      const alumno = await alumnoCon(esc, { pagados: ['2026-11', ...pagados] });

      const respuesta = await oferta(ctx, cookies.secretaria, alumno.alumnoId);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.body?.['mes']).toBe(propone);
      expect(respuesta.body?.['mesesPermitidos']).toEqual(trece.filter((m) => !pagados.includes(m)));
      expect(Object.keys(respuesta.body ?? {})).not.toContain('ventana');
    });

    it('los planes de la oferta traen los meses en que se pueden elegir', async () => {
      const deMarzoAMayo = await planDe(A(), {
        nombre: 'De marzo a mayo',
        vigencia_inicio: '2027-03-01',
        vigencia_fin: '2027-05-31',
      });
      const alumno = await vencido();

      const respuesta = await oferta(ctx, cookies.secretaria, alumno.alumnoId, 'mes=2027-03');

      const planes = respuesta.body?.['planes'] as Objeto[];
      expect(planes.find((p) => p['id'] === deMarzoAMayo.id)?.['meses'], respuesta.texto).toEqual([
        '2027-03',
        '2027-04',
        '2027-05',
      ]);
      expect(planes.find((p) => p['id'] === esc.plan100.id)?.['meses']).toEqual(trece);
    });
  });

  describe('criterio 40: quien ya tiene meses pagados', () => {
    it('en enero de 2027, con enero a marzo pagados, la oferta propone abril', async () => {
      cookies = await irA(ctx, esc, '2027-01-10');
      const alumno = await alumnoCon(esc, { pagados: racha('2027-01', 3) });

      const respuesta = await oferta(ctx, cookies.secretaria, alumno.alumnoId);

      expect(respuesta.body?.['mes'], respuesta.texto).toBe('2027-04');
      expect(respuesta.body?.['pagadoHasta']).toBe('2027-03-31');
      expect(respuesta.body?.['proximoInicio']).toBeNull();
    });

    it('con enero y marzo pagados y febrero no, propone febrero; dos meses desde febrero es 409 con marzo, sin escribir', async () => {
      cookies = await irA(ctx, esc, '2027-01-10');
      const alumno = await alumnoCon(esc, { pagados: ['2027-01', '2027-03'] });
      const propuesta = await oferta(ctx, cookies.secretaria, alumno.alumnoId);
      const antes = await foto();

      const respuesta = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, { mes: '2027-02', meses: 2 });

      expect(propuesta.body?.['mes'], propuesta.texto).toBe('2027-02');
      expect(propuesta.body?.['pagadoHasta']).toBe('2027-01-31');
      expect(propuesta.body?.['proximoInicio']).toBe('2027-03-01');
      expect(codigoDe(respuesta), respuesta.texto).toEqual([409, 'MENSUALIDAD_YA_REGISTRADA']);
      expect(detalles(respuesta)['meses']).toEqual(['2027-03']);
      expect(await foto()).toBe(antes);
    });

    it('`detalles.meses` trae todos los meses de la racha que ya están registrados', async () => {
      const alumno = await alumnoCon(esc, { pagados: ['2027-01', '2027-03'] });
      const antes = await foto();

      const respuesta = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, { mes: M, meses: 4 });

      expect(codigoDe(respuesta), respuesta.texto).toEqual([409, 'MENSUALIDAD_YA_REGISTRADA']);
      expect(detalles(respuesta)['meses']).toEqual(['2027-01', '2027-03']);
      expect(await foto()).toBe(antes);
    });

    it('un mes en verificación cuenta como registrado', async () => {
      const alumno = await vencido();
      const c = await sembrar(esc, {
        desde: mesDe('2027-02'),
        meses: 1,
        conSolicitud: false,
        alumnoId: alumno.alumnoId,
      });
      await sembrarPagoPendiente(c);

      const oferta2 = await oferta(ctx, cookies.secretaria, alumno.alumnoId);
      const respuesta = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, { mes: '2027-01', meses: 3 });

      expect(oferta2.body?.['mesesPermitidos']).not.toContain('2027-02');
      expect(codigoDe(respuesta), respuesta.texto).toEqual([409, 'MENSUALIDAD_YA_REGISTRADA']);
      expect(detalles(respuesta)['meses']).toEqual(['2027-02']);
    });

    it('un mes cancelado no cuenta: se puede renovar', async () => {
      const alumno = await vencido();
      await sembrar(esc, {
        desde: mesDe('2027-02'),
        meses: 1,
        conSolicitud: false,
        alumnoId: alumno.alumnoId,
        estado: 'CANCELADA',
      });

      const respuesta = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, { mes: '2027-01', meses: 3 });

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it.each([
      ['diciembre a febrero y enero a marzo', { mes: M, meses: 3 }, { mes: '2027-01', meses: 3 }],
      ['enero a marzo y marzo a abril', { mes: '2027-01', meses: 3 }, { mes: '2027-03', meses: 2 }],
    ])('dos renovaciones a la vez de rachas que se cruzan (%s): una entra y la otra 409', async (_n, una, otra) => {
      const alumno = await vencido();

      // Las dos esperan la fila del alumno antes de decidir.
      const { resultados } = await conRetencion<RespuestaApi>({
        academiaId: A(),
        retener: async (retenedor) => {
          await retenedor.consultar(
            'SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE',
            [A(), alumno.alumnoId],
          );
        },
        enviar: [
          () => renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, una),
          () => renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, otra),
        ],
        liberar: 'COMMIT',
      });

      expect(resultados.map((r) => r.status).sort(), resultados.map((r) => r.texto).join(' / ')).toEqual([201, 409]);
      expect(codigoDe(resultados.find((r) => r.status === 409)!)).toEqual([409, 'MENSUALIDAD_YA_REGISTRADA']);
      expect((await leerCobros(A())).filter((c) => c.meses > 1)).toHaveLength(1);
      expect(await leerPagos(A())).toHaveLength(1);
    });

    it('un cambio posterior de precio o de días del plan, o desactivarlo, no toca los meses pagados', async () => {
      const alumno = await vencido();
      const respuesta = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, { mes: '2027-01', meses: 3 });
      expect(respuesta.status, respuesta.texto).toBe(201);
      const estado = async () => ({
        matriculas: await leerMatriculas(A()),
        cobros: await leerCobros(A()),
        pagos: await leerPagos(A()),
      });
      const antes = await estado();

      await actualizarFila('propietario', 'planes', A(), esc.plan100.id, {
        precio: '150.00',
        dias_permitidos: [3],
        activo: false,
      });

      expect(await estado()).toEqual(antes);
      expect(await ocupacionDe(esc, racha('2027-01', 3), ctx.reloj.ahora())).toEqual([1, 1, 1]);
    });

    it('el plan nuevo puede ser otro que el de los meses pagados', async () => {
      const alumno = await alumnoCon(esc, { pagados: [M, '2027-01'] });
      const otro: PlanDePrueba = await planDe(A(), { nombre: 'Otro plan', precio: '80.00' });

      const respuesta = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, {
        mes: '2027-02',
        meses: 2,
        plan: otro,
      });

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerCobros(A())).find((c) => c.plan_id === otro.id)).toMatchObject({ monto_calculado: '160.00' });
    });

    it('un alumno INACTIVO no renueva: ALUMNO_INACTIVO', async () => {
      const alumno = await alumnoCon(esc, { pagados: ['2026-11'], estadoAlumno: 'INACTIVO' });

      const respuesta = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, { mes: M, meses: 2 });

      expect(codigoDe(respuesta), respuesta.texto).toEqual([409, 'ALUMNO_INACTIVO']);
      expect((await leerAlumnos(A())).find((a) => a.id === alumno.alumnoId)?.estado).toBe('INACTIVO');
    });
  });
});
