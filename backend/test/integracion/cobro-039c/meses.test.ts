// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import { sembrarPagoRechazado } from '../../utilidades/cobros';
import { datosDeComprobante, subirComprobante } from '../../utilidades/escenario-pagos-007b';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cuerpoCobro, rutaCobro } from '../../utilidades/escenario-pagos';
import { dniInventado } from '../../utilidades/usuarios';
import { leerAlumnos, leerMatriculas, leerSolicitudes } from '../../utilidades/inscripciones';
import {
  codigoDe,
  cotizar,
  detalles,
  DIC,
  enLimaDe,
  enviar,
  cuerpoDeEnvio,
  type Escenario039c,
  formulario,
  inscribir,
  irA,
  M,
  planDe,
  prepararEscenario039c,
  racha,
  renovar,
  sembrar,
  alumnoCon,
} from './escenario';

// Spec 039, criterios 28 a 30 (críticos; D-43 puntos 6 y 7, P-3): qué meses se pueden elegir, la racha `mes` y `meses` en la cotización, el envío y la renovación, y desde el día 15.

const ZONA_ORIGINAL = process.env['TZ'];

describe.each(['UTC', 'Asia/Tokyo'])('039c, meses elegibles y día 15 con el proceso en TZ=%s', (zona) => {
  let ctx: AppCarnet;
  let esc: Escenario039c;

  beforeAll(async () => {
    process.env['TZ'] = zona;
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    process.env['TZ'] = zona;
    esc = await prepararEscenario039c(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => esc.e.A.id;
  const foto = () => instantaneaDeLaAcademia(A());

  describe('criterio 29: la racha', () => {
    const INVALIDOS: [string, unknown][] = [
      ['0', 0],
      ['13', 13],
      ['1.5', 1.5],
      ['-1', -1],
      ['el texto "3"', '3'],
      ['nulo', null],
      ['ausente', undefined],
    ];

    it.each(INVALIDOS)(
      '`meses` %s responde 400 SOLICITUD_INVALIDA en la cotización, el envío y la renovación, sin escribir',
      async (_nombre, meses) => {
        const cookies = await irA(ctx, esc, '2026-12-10');
        const alumno = await alumnoCon(esc, { pagados: ['2026-11'] });
        const antes = await foto();

        const cotizacion = await cotizar(ctx, esc, { mes: M }, { meses });
        const envio = await enviar(ctx, await cuerpoDeEnvio(ctx, esc, { mes: M, sobre: { inscripcion: { meses } } }));
        const efectivo = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, {
          mes: M,
          sobre: { meses },
        });
        const yape = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, {
          mes: M,
          via: 'YAPE',
          sobre: { meses },
        });

        for (const [via, respuesta] of [
          ['cotización', cotizacion],
          ['envío', envio],
          ['efectivo', efectivo],
          ['comprobante', yape],
        ] as const) {
          expect(codigoDe(respuesta), `${via}: ${respuesta.texto.slice(0, 300)}`).toEqual([400, 'SOLICITUD_INVALIDA']);
        }
        expect(await foto(), 'un rechazo no escribe').toBe(antes);
      },
    );

    it.each([1, 2, 12])(
      'con %i meses la cotización da el periodo y el total de la racha, de calendario',
      async (meses) => {
        await irA(ctx, esc, '2026-12-10');

        const respuesta = await cotizar(ctx, esc, { mes: M, meses });

        expect(respuesta.status, respuesta.texto).toBe(200);
        const periodo = racha(M, meses);
        expect(respuesta.body?.['cotizacion']).toMatchObject({
          periodo: { desde: M, hasta: periodo.at(-1), cantidad: meses },
          precioPlan: '100.00',
          monto: `${100 * meses}.00`,
        });
      },
    );

    it('la racha se cuenta por meses de calendario: de enero por tres meses termina el 31 de marzo (febrero entero)', async () => {
      await irA(ctx, esc, '2026-12-10');

      const respuesta = await cotizar(ctx, esc, { mes: '2027-01', meses: 3 });

      expect(respuesta.body?.['cotizacion'], respuesta.texto).toMatchObject({
        fechaInicio: '2027-01-01',
        fechaFin: '2027-03-31',
      });
    });

    it('el precio con céntimos se redondea sobre el total, no por mes: S/ 100.50 por 3 meses es S/ 302', async () => {
      await irA(ctx, esc, '2026-12-10');
      const conCentimos = await planDe(A(), { nombre: 'Con céntimos', precio: '100.50' });

      const respuesta = await cotizar(ctx, esc, { mes: '2027-01', meses: 3, plan: conCentimos });

      expect(respuesta.body?.['cotizacion'], respuesta.texto).toMatchObject({ monto: '302.00' });
    });

    it.each([
      // [desde, meses, meses del plan que faltan]
      ['2027-04', 3, ['2027-06']],
      ['2027-02', 3, ['2027-02']],
      ['2027-05', 3, ['2027-06', '2027-07']],
      ['2027-06', 2, ['2027-06', '2027-07']],
    ])(
      'con un plan de marzo a mayo, desde %s por %i meses: 409 PLAN_NO_DISPONIBLE con `detalles.meses` en la cotización, el envío y la renovación, sin escribir',
      async (desde, meses, faltan) => {
        const cookies = await irA(ctx, esc, '2026-12-10');
        const plan = await planDe(A(), {
          nombre: 'De marzo a mayo',
          vigencia_inicio: '2027-03-01',
          vigencia_fin: '2027-05-31',
        });
        const alumno = await alumnoCon(esc, { pagados: ['2026-11'] });
        const antes = await foto();
        const sel = { mes: desde, meses, plan };

        const respuestas = [
          await cotizar(ctx, esc, sel),
          await inscribir(ctx, esc, sel),
          await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, sel),
          await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, { ...sel, via: 'YAPE' }),
        ];

        for (const respuesta of respuestas) {
          expect(codigoDe(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'PLAN_NO_DISPONIBLE']);
          expect(detalles(respuesta)['meses']).toEqual(faltan);
        }
        expect(await foto()).toBe(antes);
      },
    );

    it('un mes que empieza en M+12 con dos meses se sale de los elegibles: PLAN_NO_DISPONIBLE por M+13', async () => {
      await irA(ctx, esc, '2026-12-10');

      const respuesta = await cotizar(ctx, esc, { mes: '2027-12', meses: 2 });

      expect(codigoDe(respuesta), respuesta.texto).toEqual([409, 'PLAN_NO_DISPONIBLE']);
      expect(detalles(respuesta)['meses']).toEqual(['2028-01']);
    });

    it.each([
      ['en M+13', '2028-01', 1],
      ['en un mes anterior a M', '2026-11', 3],
    ])(
      'una racha que empieza %s: MES_CAMBIO en la inscripción y MES_NO_PERMITIDO en la renovación',
      async (_nombre, mes, meses) => {
        const cookies = await irA(ctx, esc, '2026-12-10');
        const alumno = await alumnoCon(esc, { pagados: ['2026-11'] });
        const antes = await foto();

        const envio = await inscribir(ctx, esc, { mes, meses });
        const renovacion = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, { mes, meses });

        expect(codigoDe(envio), envio.texto).toEqual([409, 'MES_CAMBIO']);
        expect(codigoDe(renovacion), renovacion.texto).toEqual([409, 'MES_NO_PERMITIDO']);
        expect(await foto()).toBe(antes);
      },
    );

    // El máximo de un total: S/ 99 999 con dos meses o más (DT-12).
    it.each([
      ['S/ 49 999.50 por 2 meses (99 999) se acepta', '49999.50', 2, true],
      ['S/ 50 000 por 2 meses (100 000) no', '50000.00', 2, false],
      ['S/ 9 000 por 11 meses (99 000) se acepta', '9000.00', 11, true],
      ['S/ 9 000 por 12 meses (108 000) no', '9000.00', 12, false],
      ['S/ 99 999.99 por 1 mes se acepta como hoy', '99999.99', 1, true],
    ])('%s', async (_nombre, precio, meses, vale) => {
      const cookies = await irA(ctx, esc, '2026-12-10');
      const caro = await planDe(A(), { nombre: 'Muy caro', precio });
      const alumno = await alumnoCon(esc, { pagados: ['2026-11'] });
      const antes = await foto();

      const cotizacion = await cotizar(ctx, esc, { mes: M, meses, plan: caro });
      const envio = await inscribir(ctx, esc, { mes: M, meses, plan: caro });
      // Con un solo mes la spec no pone el tope; el cobro de ese total no es de esta entrega.
      const efectivo =
        meses === 1
          ? undefined
          : await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, { mes: M, meses, plan: caro });

      if (vale) {
        expect([cotizacion.status, envio.status], envio.texto).toEqual([200, 201]);
        if (efectivo) expect(efectivo.status, efectivo.texto).toBe(201);
        return;
      }
      for (const respuesta of [cotizacion, envio, efectivo!]) {
        expect(codigoDe(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'SELECCION_NO_VALIDA']);
        const errores = detalles(respuesta)['errores'] as { campo: string }[];
        expect(
          errores.some((error) => /(^|\.)meses$/.test(error.campo)),
          JSON.stringify(errores),
        ).toBe(true);
      }
      expect(await foto()).toBe(antes);
    });
  });

  describe('criterio 30: desde el día 15, el mes en curso se inscribe en recepción', () => {
    it.each([
      ['el 14/12 a las 23:59:59.999', '2026-12-14', '23:59:59.999', M, 1, 201],
      ['el 15/12 a las 00:00:00.000', '2026-12-15', '00:00:00.000', M, 1, 409],
      ['el 15/12 con tres meses', '2026-12-15', '00:00:00.000', M, 3, 409],
      ['el 31/12 a las 23:59:59.999', '2026-12-31', '23:59:59.999', M, 1, 409],
      ['el 14/02 a las 23:59:59.999 (febrero)', '2027-02-14', '23:59:59.999', '2027-02', 2, 201],
      ['el 15/02 a las 00:00:00.000 (febrero)', '2027-02-15', '00:00:00.000', '2027-02', 2, 409],
      ['el 28/12 con el mes siguiente', '2026-12-28', '10:00:00', '2027-01', 3, 201],
    ])('%s', async (_nombre, dia, hora, mes, meses, estado) => {
      ctx.reloj.fijar(enLimaDe(dia, hora));
      const antes = await foto();

      const respuesta = await inscribir(ctx, esc, { mes, meses });

      if (estado === 201) {
        expect(respuesta.status, respuesta.texto).toBe(201);
        return;
      }
      expect(codigoDe(respuesta), respuesta.texto).toEqual([409, 'MES_SOLO_EN_RECEPCION']);
      expect(await foto(), 'sin escribir').toBe(antes);
    });

    it.each(['admin', 'secretaria'] as const)(
      'con sesión de %s de la academia se inscribe el mes en curso cualquier día, al precio completo',
      async (rol) => {
        // Lunes 28 a las 06:00: a diciembre todavía le queda la clase de las 07:00 (con ninguna, sería SIN_CLASES_EN_EL_MES, criterio 5).
        const cookies = await irA(ctx, esc, '2026-12-28', '06:00');

        const respuesta = await inscribir(ctx, esc, { mes: M, meses: 3, cookie: cookies[rol] });

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect((respuesta.body?.['solicitud'] as { cotizacion: { monto: string } }).cotizacion.monto).toBe('300.00');
      },
    );

    it.each(['secretariaB', 'adminB', 'entrenador', 'alumno'] as const)(
      'con la sesión de %s se trata como público: 409 MES_SOLO_EN_RECEPCION sin escribir',
      async (rol) => {
        const cookies = await irA(ctx, esc, '2026-12-28');
        const antes = await foto();

        const respuesta = await inscribir(ctx, esc, { mes: M, cookie: cookies[rol] });

        expect(codigoDe(respuesta), respuesta.texto).toEqual([409, 'MES_SOLO_EN_RECEPCION']);
        expect(await foto()).toBe(antes);
      },
    );

    it('la cotización no lo comprueba: el 28/12 cotiza diciembre', async () => {
      ctx.reloj.fijar(enLimaDe('2026-12-28', '06:00'));

      const respuesta = await cotizar(ctx, esc, { mes: M });

      expect(respuesta.status, respuesta.texto).toBe(200);
    });

    it.each([
      ['2026-12-01', '00:00:00', M, true, null],
      ['2026-12-14', '23:59:59.999', M, true, null],
      ['2026-12-15', '00:00:00.000', M, false, 'DOS_SEMANAS'],
      ['2026-12-21', '23:59:59.999', M, false, 'DOS_SEMANAS'],
      ['2026-12-22', '00:00:00.000', M, false, 'UNA_SEMANA'],
      ['2026-12-31', '23:59:59.999', M, false, 'UNA_SEMANA'],
      ['2027-01-01', '00:00:00.000', '2027-01', true, null],
      ['2027-02-14', '23:59:59.999', '2027-02', true, null],
      ['2027-02-15', '00:00:00.000', '2027-02', false, 'DOS_SEMANAS'],
      ['2027-02-21', '23:59:59.999', '2027-02', false, 'DOS_SEMANAS'],
      ['2027-02-22', '00:00:00.000', '2027-02', false, 'UNA_SEMANA'],
      ['2027-02-28', '23:59:59.999', '2027-02', false, 'UNA_SEMANA'],
    ])(
      'el GET del %s a las %s dice mesEnCurso %s, enLinea %s y aviso %s, igual con sesión de recepción',
      async (dia, hora, mes, enLinea, aviso) => {
        const cookies = await irA(ctx, esc, dia, hora);

        const publico = await formulario(ctx);
        const conSesion = await ctx.http.get('/api/a/academia-a/inscripcion', { cookie: cookies.secretaria });

        expect(publico.status, publico.texto.slice(0, 300)).toBe(200);
        expect(publico.body?.['mesEnCurso']).toEqual({ mes, enLinea, aviso });
        expect(conSesion.body?.['mesEnCurso']).toEqual({ mes, enLinea, aviso });
      },
    );

    it('una solicitud creada el 14 se cobra en efectivo el 15 (dentro de sus 24 horas), con sus reglas de siempre', async () => {
      ctx.reloj.fijar(enLimaDe('2026-12-14', '20:00'));
      const creada = await inscribir(ctx, esc, { mes: M, meses: 2 });
      expect(creada.status, creada.texto).toBe(201);
      const solicitud = (await leerSolicitudes(A()))[0];
      const cookies = await irA(ctx, esc, '2026-12-15', '09:00');

      const cobro = await ctx.http.post(rutaCobro(solicitud?.id as string), cuerpoCobro('200.00'), {
        cookie: cookies.secretaria,
      });

      expect(cobro.status, cobro.texto).toBe(201);
      expect((await leerMatriculas(A())).map((m) => m.estado)).toEqual(['VIGENTE', 'VIGENTE']);
    });

    it('una solicitud de diciembre rechazada se vuelve a pagar en línea después del 15', async () => {
      ctx.reloj.fijar(enLimaDe('2026-12-28'));
      const c = await sembrar(esc, {
        desde: DIC,
        meses: 2,
        creadoEn: enLimaDe('2026-12-14', '10:00'),
        reservaVenceEn: enLimaDe('2026-12-15', '10:00'),
      });
      await sembrarPagoRechazado(c, esc.e.secretariaA.id);

      const respuesta = await subirComprobante(ctx, 'academia-a', {
        token: c.token,
        datos: datosDeComprobante({ monto: '200.00', fechaOperacion: '2026-12-28' }),
      });

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it('el día 15 no le crea a la persona ningún alumno ni deja su DNI registrado', async () => {
      ctx.reloj.fijar(enLimaDe('2026-12-20'));
      const dni = dniInventado();

      const rechazado = await inscribir(ctx, esc, { mes: M, sobre: { alumno: { dni } } });
      const siguiente = await inscribir(ctx, esc, { mes: '2027-01', sobre: { alumno: { dni } } });

      expect(codigoDe(rechazado)).toEqual([409, 'MES_SOLO_EN_RECEPCION']);
      expect(siguiente.status, siguiente.texto).toBe(201);
      expect((await leerAlumnos(A())).filter((a) => a.dni === dni)).toHaveLength(1);
    });
  });
});
