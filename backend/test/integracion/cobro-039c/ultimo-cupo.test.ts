// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { leerCobros, sembrarPagoRechazado, textoDeMes } from '../../utilidades/cobros';
import { retenerHoras } from '../../utilidades/cupos-por-hora';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import { cuerpoCobro, rutaCobro } from '../../utilidades/escenario-pagos';
import { conRetencion, leerMatriculas, type RespuestaApi } from '../../utilidades/inscripciones';
import { asegurarCajaDelDia } from '../../utilidades/escenario-faltas';
import {
  alumnoCon,
  cuerpoDeEnvio,
  enviar,
  enLimaDe,
  type Escenario039c,
  FEB,
  irA,
  llenar,
  mesDe,
  ocupacionDe,
  prepararEscenario039c,
  racha,
  renovar,
  sembrar,
  sinCupo,
} from './escenario';

// Spec 039, criterio 36 (crítico, D-06, RN-11): con un solo lugar en febrero entra exactamente una de dos rachas que se cruzan solo en febrero, por pares de vías, sin 500 ni 40P01, y la otra no ocupa
// ningún mes. «Ahora» es el 10/12/2026 (antes del día 15: el público puede empezar en diciembre). La prueba retiene la fila de cupo de las 07:00 para que las dos esperen y entren en orden.

const RACHA_A = { mes: '2026-12', meses: 3 }; // diciembre a febrero
const RACHA_B = { mes: '2027-02', meses: 3 }; // febrero a abril
const TODOS = racha('2026-12', 5);

type Racha = typeof RACHA_A;

interface Via {
  nombre: string;
  gana: number;
  preparar: (sel: Racha) => Promise<() => Promise<RespuestaApi>>;
}

describe('039c, el último cupo de febrero entre rachas que se cruzan', () => {
  let ctx: AppCarnet;
  let esc: Escenario039c;
  let cookies: Awaited<ReturnType<typeof irA>>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario039c(ctx);
    cookies = await irA(ctx, esc, '2026-12-10');
    await llenar(esc, FEB, 19);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const ahora = () => ctx.reloj.ahora();
  const ocupados = () => ocupacionDe(esc, TODOS, ahora());

  /** Un alumno sin prioridad (noviembre pagado) con los meses de la racha en el martes. */
  const conMeses = (sel: Racha) => alumnoCon(esc, { pagados: racha(sel.mes, sel.meses), clases: [esc.martes07] });

  const VIAS: Record<string, Via> = {
    publica: {
      nombre: 'la inscripción pública',
      gana: 201,
      preparar: async (sel) => {
        const cuerpo = await cuerpoDeEnvio(ctx, esc, sel);
        return () => enviar(ctx, cuerpo);
      },
    },
    recepcion: {
      nombre: 'la inscripción en recepción',
      gana: 201,
      preparar: async (sel) => {
        const cuerpo = await cuerpoDeEnvio(ctx, esc, sel);
        return () => enviar(ctx, cuerpo, cookies.secretaria);
      },
    },
    efectivo: {
      nombre: 'la renovación en efectivo',
      gana: 201,
      preparar: async (sel) => {
        const alumno = await alumnoCon(esc, { pagados: ['2026-11'] });
        return () => renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, sel);
      },
    },
    comprobante: {
      nombre: 'la renovación con comprobante',
      gana: 201,
      preparar: async (sel) => {
        const alumno = await alumnoCon(esc, { pagados: ['2026-11'] });
        return () => renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, { ...sel, via: 'YAPE' });
      },
    },
    nuevoIntento: {
      nombre: 'el nuevo intento tras un rechazo',
      gana: 201,
      preparar: async (sel) => {
        const c = await sembrar(esc, { desde: mesDe(sel.mes), meses: sel.meses, creadoEn: enLimaDe('2026-12-09') });
        await sembrarPagoRechazado(c, esc.e.secretariaA.id);
        return () => ctx.http.post(rutaCobro(c.solicitudId), cuerpoCobro('300.00'), { cookie: cookies.secretaria });
      },
    },
    horario: {
      nombre: 'el cambio de horario en adelante',
      gana: 200,
      preparar: async (sel) => {
        const alumno = await conMeses(sel);
        return () =>
          cambiarHorario(ctx, cookies.secretaria, alumno.matriculaIds[0] as string, [esc.lunes07.id], {
            aplicarA: 'DESDE_ESTE_MES',
          });
      },
    },
  };

  /** Lo que ocupa febrero y los demás meses después de que gane `sel`. */
  const esperado = (sel: Racha) => {
    const meses = racha(sel.mes, sel.meses);
    return TODOS.map((mes) => (mes === '2027-02' ? 20 : meses.includes(mes) ? 1 : 0));
  };

  const nombres = Object.keys(VIAS);
  // Cada par una vez (también consigo misma), alternando cuál racha llega primero.
  const pares = nombres.flatMap((primera, i) =>
    nombres.slice(i).map((segunda, j): [string, string, boolean] => [primera, segunda, (i + j) % 2 === 0]),
  );

  it.each(pares)(
    '%s contra %s (llega primero diciembre a febrero: %s): entra la primera y la otra recibe SIN_CUPO sin ocupar ningún mes',
    async (p, s, primeraEsA) => {
      const primera = VIAS[p] as Via;
      const segunda = VIAS[s] as Via;
      const selPrimera = primeraEsA ? RACHA_A : RACHA_B;
      const selSegunda = primeraEsA ? RACHA_B : RACHA_A;
      const enviarPrimera = await primera.preparar(selPrimera);
      const enviarSegunda = await segunda.preparar(selSegunda);
      await asegurarCajaDelDia(esc, '2026-12-10');
      ctx.reloj.fijar(enLimaDe('2026-12-10'));

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerHoras(['07:00'], A()),
        enviar: [enviarPrimera, enviarSegunda],
        enOrden: true,
        liberar: 'COMMIT',
      });

      const [gana, pierde] = resultados as [RespuestaApi, RespuestaApi];
      expect(todasEsperaron, `${gana.texto.slice(0, 200)} / ${pierde.texto.slice(0, 200)}`).toBe(true);
      for (const respuesta of resultados) {
        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBeLessThan(500);
        expect(respuesta.texto).not.toMatch(/40P01|deadlock/i);
      }
      expect(gana.status, `${primera.nombre}: ${gana.texto.slice(0, 300)}`).toBe(primera.gana);
      sinCupo(pierde);
      expect((pierde.body?.['detalles'] as { horas: unknown[] }).horas).toEqual([
        { diaSemana: 1, horaInicio: '07:00', meses: ['2027-02'] },
      ]);
      expect(await ocupados()).toEqual(esperado(selPrimera));
    },
  );

  it.each([
    ['diciembre a enero y febrero a abril', { mes: '2026-12', meses: 2 }, { mes: '2027-02', meses: 3 }],
    ['marzo a abril y diciembre a febrero', { mes: '2027-03', meses: 2 }, { mes: '2026-12', meses: 3 }],
  ])('dos rachas que no comparten mes (%s) entran las dos', async (_nombre, una, otra) => {
    const primera = await (VIAS['publica'] as Via).preparar(una);
    const segunda = await (VIAS['recepcion'] as Via).preparar(otra);

    const { resultados } = await conRetencion({
      academiaId: A(),
      retener: retenerHoras(['07:00'], A()),
      enviar: [primera, segunda],
      liberar: 'COMMIT',
    });

    expect(
      resultados.map((r) => r.status),
      resultados.map((r) => r.texto).join(' / '),
    ).toEqual([201, 201]);
    expect((await ocupacionDe(esc, TODOS, ahora())).every((n) => n <= 20)).toBe(true);
  });

  it.each(['el PUT primero', 'la inscripción primero'])(
    'un PUT que baja el cupo de la hora a la vez que una racha que cruza febrero (%s): gana uno de los dos',
    async (orden) => {
      // Febrero tiene 19 y el cupo baja a 19: los inscritos de una hora son la mayor ocupación de todos los meses desde M (038, «Definiciones»).
      const cuerpo = await cuerpoDeEnvio(ctx, esc, { mes: '2027-01', meses: 3 });
      const bajar = () =>
        ctx.http.enviar('PUT', '/api/configuracion/cupos-por-hora', {
          cuerpo: { cupos: [{ horaInicio: '07:00', cupo: 19 }] },
          cookie: cookies.admin,
        });
      const inscribir = () => enviar(ctx, cuerpo);
      const putPrimero = orden === 'el PUT primero';

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerHoras(['07:00'], A()),
        enviar: putPrimero ? [bajar, inscribir] : [inscribir, bajar],
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(todasEsperaron).toBe(true);
      expect(resultados.map((r) => [r.status, r.body?.['codigo']])).toEqual(
        putPrimero
          ? [
              [200, undefined],
              [409, 'SIN_CUPO'],
            ]
          : [
              [201, undefined],
              [409, 'CUPO_MENOR_QUE_INSCRITOS'],
            ],
      );
    },
  );

  it('sin retener nada: cuatro rachas que se cruzan en febrero a la vez dejan febrero en 20 y ganan una sola', async () => {
    const cuerpos = [
      await cuerpoDeEnvio(ctx, esc, RACHA_A),
      await cuerpoDeEnvio(ctx, esc, RACHA_B),
      await cuerpoDeEnvio(ctx, esc, { mes: '2027-01', meses: 3 }),
      await cuerpoDeEnvio(ctx, esc, { mes: '2027-02', meses: 1 }),
    ];

    const respuestas = await Promise.all(cuerpos.map((cuerpo) => enviar(ctx, cuerpo, cookies.secretaria)));

    expect(
      respuestas.filter((r) => r.status === 201),
      respuestas.map((r) => r.texto).join(' / '),
    ).toHaveLength(1);
    expect(respuestas.filter((r) => r.status === 409)).toHaveLength(3);
    expect((await ocupacionDe(esc, ['2027-02'], ahora()))[0]).toBe(20);
    const ganador = (await leerCobros(A()))[0];
    const meses = (await leerMatriculas(A())).filter((m) => m.cobro_id === ganador?.id).map((m) => textoDeMes(m));
    expect(meses).toContain('2027-02');
    const { rows } = await ejecutarComo(
      'propietario',
      'SELECT count(*)::int AS n FROM alumnos WHERE academia_id = $1::uuid AND nombres = $2',
      [A(), 'Camila'],
      { academiaId: A() },
    );
    expect((rows[0] as { n: number }).n).toBe(1);
  });
});
