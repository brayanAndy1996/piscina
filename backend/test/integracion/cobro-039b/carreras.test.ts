// spec: 039-cobro (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerMovimientos } from '../../utilidades/caja';
import { type CobroSembrado, sembrarPagoPendiente, sembrarPagoRechazado } from '../../utilidades/cobros';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { codigoDeRespuesta, detallesDeRespuesta, instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import {
  AHORA,
  aprobar,
  cancelar,
  cobrar,
  type Escenario039b,
  estadosDe,
  FEBRERO,
  irA,
  llenarMes,
  MARZO,
  prepararEscenario039b,
  rechazar,
  sembrarC3,
  textosDeMes,
  VIAS,
  volverAPagar,
} from './escenario';

// Criterio 23 (crítico): ninguna ruta anula un pago confirmado. Dos aprobaciones a la vez, aprobar y rechazar, dos cobros, o un cobro y una cancelación sobre C3: gana una y las tres matrículas quedan con el mismo
// estado, sin 500 ni `40P01`; repetir con la misma clave es 200 sin escribir. Y el último cupo de febrero o marzo (criterios 21 y 23): de dos cobros que se cruzan solo en ese mes, entra exactamente uno.

const sinErrores = (respuestas: readonly RespuestaApi[]) => {
  for (const respuesta of respuestas) {
    expect(respuesta.status, respuesta.texto).toBeLessThan(500);
    expect(respuesta.texto).not.toMatch(/40P01|deadlock|interbloqueo/i);
  }
};

/** Lanza las peticiones a la vez: las filas de los alumnos quedan retenidas hasta que las dos esperan (o alguna respondió). */
async function aLaVez(
  cobros: readonly CobroSembrado[],
  enviar: readonly (() => Promise<RespuestaApi>)[],
): Promise<RespuestaApi[]> {
  const academiaId = cobros[0]?.academiaId as string;
  const { resultados } = await conRetencion({
    academiaId,
    retener: async (retenedor) => {
      await retenedor.consultar(
        'SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = ANY($2::uuid[]) FOR UPDATE',
        [academiaId, cobros.map((cobro) => cobro.alumnoId)],
      );
    },
    enviar,
    liberar: 'COMMIT',
  });
  return resultados;
}

describe('039b, criterio 23: carreras sobre un cobro de tres meses', () => {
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

  type Operacion = 'aprobar' | 'rechazar' | 'cobrar' | 'cancelar';

  it.each([
    ['aprobar', 'aprobar'],
    ['aprobar', 'rechazar'],
    ['cobrar', 'cobrar'],
    ['cobrar', 'cancelar'],
  ] as const)('%s y %s a la vez: gana una y los tres meses quedan iguales', async (una, otra) => {
    const cookies = await irA(ctx, esc);
    const c3 = await sembrarC3(esc);
    const conYape = una === 'aprobar';
    const pagoId = conYape ? (await sembrarPagoPendiente(c3)).pagoId : '';
    const movimientosAntes = (await leerMovimientos(esc.e.A.id)).length;
    const lanzar = (operacion: Operacion) => () => {
      if (operacion === 'aprobar') return aprobar(ctx, cookies.secretaria, pagoId);
      if (operacion === 'rechazar') return rechazar(ctx, cookies.secretaria, pagoId);
      if (operacion === 'cancelar') return cancelar(ctx, cookies.admin, c3);
      return cobrar(ctx, cookies.secretaria, c3);
    };

    const respuestas = await aLaVez([c3], [lanzar(una), lanzar(otra)]);

    sinErrores(respuestas);
    const estados = await estadosDe(c3);
    expect(new Set(estados).size, `los tres meses iguales: ${estados.join(', ')}`).toBe(1);
    const pagos = await leerPagos(esc.e.A.id);
    const movimientos = (await leerMovimientos(esc.e.A.id)).length - movimientosAntes;
    const confirmado = estados[0] === 'VIGENTE';
    expect(pagos.filter((p) => p.estado === 'CONFIRMADO')).toHaveLength(confirmado ? 1 : 0);
    expect(movimientos).toBe(confirmado ? 1 : 0);
    // Dos aprobaciones son el mismo pago: las dos responden 200. En las demás parejas, una sola.
    const exitos = respuestas.filter((r) => r.status < 300).length;
    expect(exitos, respuestas.map((r) => r.texto.slice(0, 200)).join(' | ')).toBe(otra === 'aprobar' ? 2 : 1);
  });

  it('cobrar dos veces con la misma clave: 201 y después 200, sin escribir otra vez', async () => {
    const cookies = await irA(ctx, esc);
    const c3 = await sembrarC3(esc);
    const sobre = { claveIdempotencia: randomUUID() };

    const primero = await cobrar(ctx, cookies.secretaria, c3, '300.00', sobre);
    const antes = await instantaneaDeLaAcademia(esc.e.A.id);
    const segundo = await cobrar(ctx, cookies.secretaria, c3, '300.00', sobre);

    expect([primero.status, segundo.status], `${primero.texto} ${segundo.texto}`).toEqual([201, 200]);
    expect(await instantaneaDeLaAcademia(esc.e.A.id)).toBe(antes);
    expect(await leerPagos(esc.e.A.id)).toHaveLength(1);
  });

  it.each(['rechazar', 'cancelar', 'cobrar'] as const)(
    'un pago confirmado no se deshace: %s después es 409 y nada cambia',
    async (operacion) => {
      const cookies = await irA(ctx, esc);
      const c3 = await sembrarC3(esc);
      const { pagoId } = await sembrarPagoPendiente(c3);
      expect((await aprobar(ctx, cookies.secretaria, pagoId)).status).toBe(200);
      const antes = await instantaneaDeLaAcademia(esc.e.A.id);

      const respuesta =
        operacion === 'rechazar'
          ? await rechazar(ctx, cookies.secretaria, pagoId)
          : operacion === 'cancelar'
            ? await cancelar(ctx, cookies.admin, c3)
            : await cobrar(ctx, cookies.secretaria, c3);

      expect(respuesta.status, respuesta.texto).toBe(409);
      expect(await instantaneaDeLaAcademia(esc.e.A.id)).toBe(antes);
    },
  );

  const PAREJAS = [
    ['efectivo', 'efectivo'],
    ['efectivo', 'comprobante público'],
    ['comprobante público', 'comprobante de recepción'],
  ] as const satisfies readonly (readonly [(typeof VIAS)[number], (typeof VIAS)[number]])[];

  describe.each([
    ['el tercer mes de uno y el primero del otro (marzo)', MARZO, 3],
    ['el segundo mes de uno y el primero del otro (febrero)', FEBRERO, 2],
  ])('el último cupo en %s', (_nombre, disputado, meses) => {
    it.each(PAREJAS)('%s y %s: entra exactamente uno', async (una, otra) => {
      const cookies = await irA(ctx, esc);
      const primero = await sembrarC3(esc);
      const segundo = await sembrarC3(esc, { desde: disputado, meses, nombres: 'Bruno' });
      for (const c of [primero, segundo]) await sembrarPagoRechazado(c, esc.e.secretariaA.id);
      await llenarMes(esc, disputado, 19);
      const intento = (c: CobroSembrado, via: (typeof VIAS)[number]) => () =>
        volverAPagar(ctx, cookies.secretaria, c, via);

      const respuestas = await aLaVez([primero, segundo], [intento(primero, una), intento(segundo, otra)]);

      sinErrores(respuestas);
      const gano = respuestas.map((r) => r.status < 300);
      expect(gano.filter(Boolean), respuestas.map((r) => r.texto.slice(0, 200)).join(' | ')).toHaveLength(1);
      const perdedor = respuestas[gano[0] ? 1 : 0] as RespuestaApi;
      expect([perdedor.status, codigoDeRespuesta(perdedor)]).toEqual([409, 'SIN_CUPO']);
      expect(detallesDeRespuesta(perdedor)['horas']).toEqual([
        { diaSemana: 1, horaInicio: '07:00', meses: textosDeMes([disputado]) },
      ]);
      const [ganador, vencido] = gano[0] ? [primero, segundo] : [segundo, primero];
      expect((await estadosDe(ganador)).every((e) => e !== 'CANCELADA')).toBe(true);
      expect((await estadosDe(vencido)).every((e) => e === 'CANCELADA')).toBe(true);
    });
  });
});
