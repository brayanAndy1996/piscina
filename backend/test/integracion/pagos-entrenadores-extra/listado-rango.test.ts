import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCaja, crearAppCaja } from '../../utilidades/caja';
import { camposConError, codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';
import {
  type Escenario019,
  prepararEscenario019,
  RUTA_PAGOS_ENTRENADORES,
} from '../../utilidades/pagos-entrenadores-api-2';
import { sembrarPagoExterno } from '../../utilidades/pagos-entrenadores';

// Spec 019, criterio 19, ronda adversarial 1, R1-1 (prueba no protegida): `GET /api/pagos-entrenadores` con `desde` o `hasta` anteriores a `2000-01` responde 400
// SOLICITUD_INVALIDA en el campo del extremo (antes, `0000-01..0000-02` pasaba el esquema y la lectura reventaba con un 500 por `'0000-01-01'::date`). Decisión: `1999-12..2000-01`,
// que antes daba 200, ahora es 400 en `desde` (el primer periodo del listado es `2000-01`, el mismo límite que el del pago, DR-4). Un `hasta` muy lejano (`9999-12`) sigue dando 200.

describe('el listado de pagos a entrenadores rechaza meses anteriores a 2000-01 (R1-1)', () => {
  let ctx: AppCaja;
  let x: Escenario019;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    x = await prepararEscenario019(ctx);
    await sembrarPagoExterno(x.e.A.id, x.e1.id, x.e.adminA.id, { concepto: 'Sueldo de noviembre' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const pedir = (consulta: string) =>
    pedirCrudo(ctx.app, 'GET', `${RUTA_PAGOS_ENTRENADORES}?${consulta}`, { cookie: x.cookies.admin });

  it.each([
    ['desde=0000-01&hasta=0000-02', ['desde']],
    ['desde=1999-12&hasta=2000-01', ['desde']],
    ['desde=0000-01', ['desde']],
    ['hasta=1999-12', ['hasta']],
    ['desde=2026-01&hasta=0000-02', ['hasta']],
  ])('%s responde 400 SOLICITUD_INVALIDA en %j', async (consulta, campos) => {
    const respuesta = await pedir(consulta);

    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(camposConError(respuesta)).toEqual(expect.arrayContaining(campos));
  });

  it('control: 2000-01..2000-02 y un rango de hoy responden 200', async () => {
    const antiguo = await pedir('desde=2000-01&hasta=2000-02');
    expect([antiguo.status, antiguo.body?.['desde'], antiguo.body?.['hasta'], antiguo.body?.['pagos']]).toEqual([
      200,
      '2000-01',
      '2000-02',
      [],
    ]);

    const hoy = await pedir('desde=2026-01&hasta=2026-12');
    expect(hoy.status, hoy.texto.slice(0, 300)).toBe(200);
    expect((hoy.body?.['pagos'] as unknown[]).length).toBe(1);
  });

  it('un hasta muy lejano como 9999-12 sigue respondiendo 200, con la lista vacía', async () => {
    const respuesta = await pedir('hasta=9999-12');

    expect([respuesta.status, respuesta.body?.['pagos']], respuesta.texto.slice(0, 300)).toEqual([200, []]);
  });
});
