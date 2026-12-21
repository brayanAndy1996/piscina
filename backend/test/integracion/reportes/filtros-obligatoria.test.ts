import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { HOY, type Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  type AppReportes,
  AHORA_033,
  camposDelError,
  crearAppReportes,
  cuerpoJson,
  exigirRutasDeReportes,
  RANGO_DE_NOVIEMBRE,
  type ReportesSembrados,
  rutaDe,
  sembrarReportes,
} from '../../utilidades/reportes';

// Spec 033, criterios 16, 18, 19, 20, 22, 24 y 26 (pruebas obligatorias no protegidas, contra PostgreSQL real): los filtros de R1 y su combinación, los egresos y el neto
// según el filtro, los descuentos, las cajas de varios turnos y «por omisión, hoy» de R2. Las cifras del sembrado de `sembrarReportes` son las de los modelos de referencia.

describe('los filtros de R1, los egresos y los descuentos (criterios 16, 18, 19, 20 y 22)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let sembrado: ReportesSembrados;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let planDelYape: string;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    sembrado = await sembrarReportes(e);
    cookies = cookiesDePagos(e, AHORA_033);
    const filas = await ejecutarComo(
      'propietario',
      `SELECT mt.plan_id::text AS plan_id
         FROM pagos p JOIN matriculas mt ON mt.academia_id = p.academia_id AND mt.id = p.matricula_id
        WHERE p.academia_id = $1::uuid AND p.metodo = 'YAPE' AND p.monto = 40.00`,
      [e.A.id],
      { academiaId: e.A.id },
    );
    planDelYape = (filas.rows[0] as { plan_id: string }).plan_id;
  });
  beforeEach(() => {
    exigirRutasDeReportes(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const r1 = async (consulta: string): Promise<Objeto> =>
    cuerpoJson(await ctx.http.get(rutaDe('ingresos', undefined, `${RANGO_DE_NOVIEMBRE}&${consulta}`), cookies.admin));
  const total = (cuerpo: Objeto): Objeto => (cuerpo['ingresos'] as Objeto)['total'] as Objeto;

  it('el escenario es válido: hay un Yape de 40.00 de un plan propio', () => {
    expect(planDelYape).toMatch(/^[0-9a-f-]{36}$/);
    expect(sembrado.A.movimientos.some((m) => m.metodo === 'YAPE' && m.monto === '40.00')).toBe(true);
  });

  it('metodo, concepto, planId y personaId filtran los ingresos a la vez; los egresos solo aplican con efectivo y sin plan ni código', async () => {
    const combinado = await r1(`metodo=YAPE&concepto=MENSUALIDAD&planId=${planDelYape}`);
    expect(total(combinado)).toEqual({
      efectivo: '0.00',
      yape: '40.00',
      transferencia: '0.00',
      total: '40.00',
      cantidad: 1,
    });
    expect([combinado['egresos'], combinado['neto']]).toEqual([null, null]);

    const soloYape = await r1('metodo=YAPE');
    expect(total(soloYape)).toMatchObject({ yape: '130.40', efectivo: '0.00', transferencia: '0.00', cantidad: 4 });
    expect([soloYape['egresos'], soloYape['neto']], 'un método que no es efectivo anula los egresos').toEqual([
      null,
      null,
    ]);

    const efectivo = await r1('metodo=EFECTIVO');
    expect(efectivo['egresos'], 'con efectivo los egresos aplican').not.toBeNull();

    const plan = await r1(`planId=${planDelYape}`);
    expect(total(plan)).toMatchObject({ total: '40.00', cantidad: 1 });
    expect(plan['egresos']).toBeNull();

    const deS = await r1(`personaId=${e.secretariaA.id}`);
    expect((deS['egresos'] as Objeto)['total'], 'los egresos de las cajas de S').toBe('7.50');
  });

  it('un concepto solo de ingreso anula los egresos y el neto; un concepto de egreso deja los ingresos en cero; AJUSTE cuenta los dos lados', async () => {
    const mensualidad = await r1('concepto=MENSUALIDAD');
    expect([mensualidad['egresos'], mensualidad['neto']]).toEqual([null, null]);

    const egresoMenor = await r1('concepto=EGRESO_MENOR');
    expect(total(egresoMenor)).toMatchObject({ total: '0.00', cantidad: 0 });
    expect((egresoMenor['egresos'] as Objeto)['total']).toBe('19.50');
    expect(egresoMenor['neto']).toBe('-19.50');

    const ajuste = await r1('concepto=AJUSTE');
    expect(total(ajuste)).toMatchObject({ efectivo: '20.00', total: '20.00', cantidad: 1 });
    expect((ajuste['egresos'] as Objeto)['total']).toBe('4.00');
    expect(ajuste['neto']).toBe('16.00');
  });

  it('el código se normaliza (mayúsculas y sin espacios), filtra los ingresos con ese código y los egresos no aplican; uno con símbolos o de largo fuera de 4 a 20 es un 400 en codigo', async () => {
    for (const codigo of ['VERANO26', 'verano26', '%20verano26%20', 'Verano-26']) {
      const cuerpo = await r1(`codigo=${codigo}`);
      expect(total(cuerpo), codigo).toMatchObject({ total: '108.00', cantidad: 1 });
      expect(cuerpo['descuentos'], codigo).toEqual({
        cantidad: 1,
        totalSinDescuento: '120.00',
        montoDescontado: '12.00',
        totalCobrado: '108.00',
      });
      expect((cuerpo['filtros'] as Objeto)['codigo'], 'el código se devuelve normalizado').toBe('VERANO26');
    }
    for (const codigo of ['abc', 'ABC%24%25', `${'A'.repeat(21)}`]) {
      const respuesta = await ctx.http.get(
        rutaDe('ingresos', undefined, `${RANGO_DE_NOVIEMBRE}&codigo=${codigo}`),
        cookies.admin,
      );
      expect(respuesta.status, codigo).toBe(400);
      expect(camposDelError(respuesta), codigo).toEqual(['codigo']);
    }
  });

  it('sin filtros, los descuentos son los de los ingresos con código (uno) y R1 trae siempre los cuatro conceptos en su orden', async () => {
    const cuerpo = await r1('');

    expect(cuerpo['descuentos']).toMatchObject({ cantidad: 1, montoDescontado: '12.00', totalCobrado: '108.00' });
    expect(((cuerpo['ingresos'] as Objeto)['porConcepto'] as Objeto[]).map((fila) => fila['concepto'])).toEqual([
      'INSCRIPCION',
      'MENSUALIDAD',
      'CLASE_PARTICULAR',
      'AJUSTE',
    ]);
    expect(cuerpo['filtros']).toBeNull();
  });
});

describe('las cajas de varios turnos y «por omisión, hoy» (criterios 24 y 26)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let sembrado: ReportesSembrados;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    sembrado = await sembrarReportes(e);
    cookies = cookiesDePagos(e, AHORA_033);
  });
  beforeEach(() => {
    exigirRutasDeReportes(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it('R3 lista las dos cajas de S del 09/11 (turnos); con personaId=S el administrador lista solo las de S; la cerrada por el administrador sale con persona S y cerradoPor el administrador', async () => {
    const todas = cuerpoJson(
      await ctx.http.get(rutaDe('cierres-caja', undefined, 'desde=2026-11-09&hasta=2026-11-09'), cookies.admin),
    );
    const deS = cuerpoJson(
      await ctx.http.get(
        rutaDe('cierres-caja', undefined, `desde=2026-11-01&hasta=${HOY}&personaId=${e.secretariaA.id}`),
        cookies.admin,
      ),
    );

    expect((todas['cajas'] as Objeto[]).map((caja) => caja['id'])).toEqual([
      sembrado.A.cajas['S1b']?.id,
      sembrado.A.cajas['S1c']?.id,
    ]);
    expect((deS['cajas'] as Objeto[]).map((caja) => (caja['persona'] as Objeto)['nombres'])).toEqual([
      'Lucia',
      'Lucia',
      'Lucia',
      'Lucia',
    ]);
    const cerradaPorElAdmin = (deS['cajas'] as Objeto[]).find(
      (caja) => caja['id'] === sembrado.A.cajas['S1c']?.id,
    ) as Objeto;
    expect(cerradaPorElAdmin['persona']).toEqual({ nombres: 'Lucia', apellidos: 'Benites' });
    expect((cerradaPorElAdmin['cierre'] as Objeto)['cerradoPor']).toEqual({ nombres: 'Rosa', apellidos: 'Alvarez' });
  });

  it('R2 sin parámetros es el día de hoy: solo los cobros de hoy, no los de la caja de ayer que sigue abierta', async () => {
    const r2 = cuerpoJson(await ctx.http.get(rutaDe('ingresos-diarios'), cookies.admin));

    expect([r2['desde'], r2['hasta']]).toEqual([HOY, HOY]);
    const cobros = r2['cobros'] as Objeto[];
    expect(cobros.map((cobro) => cobro['fecha'])).toEqual(Array.from({ length: cobros.length }, () => HOY));
    expect(cobros.map((cobro) => cobro['monto'])).toEqual([
      '50.00',
      '5.55',
      '108.00',
      '20.00',
      '10.10',
      '20.20',
      '30.30',
    ]);
    expect(
      cobros.map((cobro) => cobro['monto']),
      'la caja de ayer que sigue abierta (3.33)',
    ).not.toContain('3.33');
  });
});
