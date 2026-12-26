import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import { alumnoCon, type Escenario039c, inscribir, irA, M, prepararEscenario039c, renovar } from './escenario';

// Spec 039, criterios 4 y 29 (ronda 1 de la 039c, F1): un monto mal escrito es un 400 con su campo en la inscripción y en las dos renovaciones, sin 500 y sin escribir.

const MAL_ESCRITOS = ['abc', '1,000', 'S/ 300', '1e3', 'NaN', '１２０'];

describe('039c, un monto mal escrito en una racha', () => {
  let ctx: AppCarnet;
  let esc: Escenario039c;
  let cookies: Awaited<ReturnType<typeof irA>>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario039c(ctx);
    cookies = await irA(ctx, esc, '2026-12-10');
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const esperar400 = (respuesta: RespuestaApi, campo: string): void => {
    expect([respuesta.status, respuesta.body?.['codigo']], respuesta.texto.slice(0, 400)).toEqual([
      400,
      'SOLICITUD_INVALIDA',
    ]);
    const { errores } = respuesta.body?.['detalles'] as { errores: { campo: string }[] };
    expect(errores.map((error) => error.campo)).toContain(campo);
  };

  it.each(MAL_ESCRITOS.flatMap((monto) => [1, 3].map((meses) => ({ monto, meses }))))(
    '$monto con $meses meses: 400 en las tres rutas y nada escrito',
    async ({ monto, meses }) => {
      const { alumnoId } = await alumnoCon(esc, { pagados: [M] });
      const antes = await instantaneaDeLaAcademia(esc.e.A.id);
      const sel = { mes: '2027-01', meses };

      esperar400(await inscribir(ctx, esc, { ...sel, monto }), 'inscripcion.montoMostrado');
      esperar400(await renovar(ctx, esc, cookies.secretaria, alumnoId, { ...sel, total: monto }), 'montoMostrado');
      esperar400(await renovar(ctx, esc, cookies.secretaria, alumnoId, { ...sel, total: monto, via: 'YAPE' }), 'monto');

      expect(await instantaneaDeLaAcademia(esc.e.A.id)).toEqual(antes);
    },
  );
});
