// spec: 033-reportes-dinero (pruebas protegidas)
// Actualizada por la 040 (spec 040-cierre-caja, criterios 18 y 20): el cuadre de R3 con el resumen del día compara además los declarados y diferencias de Yape y transferencia, la diferencia total, quién recibió y las cajas que no cuadran. No se quitó ni se cambió nada más.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cajaDe, HOY, type Objeto, sumarMontos } from '../../utilidades/caja';
import { listaDe } from '../../utilidades/caja-historial';
import { resumenDe, rutaResumen, type ResumenDelDiaApi } from '../../utilidades/caja-resumen-del-dia';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  type AppReportes,
  AHORA_033,
  crearAppReportes,
  cuerpoJson,
  diasDe,
  exigirRutasDeReportes,
  ingreso,
  montoDeEgreso,
  RANGO_DE_NOVIEMBRE,
  rutaDe,
  sembrarCajasDe,
  sembrarIngresosMasivos,
  sembrarReportes,
  type ReportesSembrados,
} from '../../utilidades/reportes';
import { crearAlumnoDeCaja } from '../../utilidades/caja';

// Criterios 21, 23 y 25 (críticos; HU-27, HU-28, D-39): los reportes cuadran con la caja. En el mismo instante y sin filtros (o solo con `personaId`):
//   21. a) cada fila de `porDia` de R1 es igual a `totales.ingresos` de `GET /api/cajas/resumen-del-dia?fecha=` de la misma persona que lee (AD o S), por método; b) el total del rango es igual a la suma de `totalIngresos` de las cajas de
//       `GET /api/cajas?desde=&hasta=` (historial) de quien lee y a los ingresos de R3 con el mismo rango; c) céntimos exactos: ingresos de 0.10 y 0.20 suman "0.30" y 5 000 ingresos de 0.01 suman "50.00"; d) `egresos.total` es igual a la
//       suma de `egresos.efectivo` del resumen del día de cada día del rango.
//   23. R2: cada fila de `porDia` es igual a `totales.ingresos` del resumen del día de quien lee y `totales` es igual al total de R1 con el mismo rango y persona.
//   25. R3: para cada caja, los montos son los de `GET /api/cajas/resumen-del-dia` para su fecha y de `GET /api/cajas/{id}`; para cada día, la suma de sus filas es igual a los `totales` del resumen del día de quien lee. Una caja abierta
//       sale con `cierre: null` y marcada «Abierta».
// Lecturas elegidas: (1) «en el mismo instante» es el reloj fijo de las pruebas (11/11/2026, 10:00 de Lima): la base no cambia entre las lecturas; (2) los montos se comparan como texto; las sumas de la prueba van en céntimos enteros;
// (3) R3 trae `egresos` como un monto (el contrato lo lista suelto) y los totales como montos o `{ efectivo }`: se aceptan las dos formas de un egreso; (4) los 5 000 ingresos se siembran en una sola sentencia SQL y no tienen cierre.

type Persona = { nombres: string; apellidos: string };
/** Lo que la 040 suma a cada cierre del resumen del día y de R3. */
const CAMPOS_DEL_CIERRE_040 = [
  'declaradoYape',
  'declaradoTransferencia',
  'diferenciaYape',
  'diferenciaTransferencia',
  'diferenciaTotal',
  'recibidoPor',
] as const;

describe('los reportes cuadran con el resumen del día y el historial de caja (criterios 21, 23 y 25)', () => {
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

  const dias = diasDe('2026-11-01', HOY);
  const lectores = () =>
    [
      ['AD', () => cookies.admin],
      ['S', () => cookies.secretaria],
      ['S2', () => cookies.secretaria2],
    ] as const;

  /** El resumen del día de cada día del rango, con la cookie dada. */
  async function resumenes(cookie: string): Promise<Map<string, ResumenDelDiaApi>> {
    const porDia = new Map<string, ResumenDelDiaApi>();
    for (const dia of dias) porDia.set(dia, resumenDe(await ctx.http.get(rutaResumen(dia), cookie)));
    return porDia;
  }
  const metodos = (valor: { efectivo: string; yape: string; transferencia: string }) => ({
    efectivo: valor.efectivo,
    yape: valor.yape,
    transferencia: valor.transferencia,
  });

  describe.each(lectores())('lee %s', (_nombre, cookieDe) => {
    it('criterio 21 a y d: cada día de R1 es igual al resumen del día de quien lee, por método, y los egresos del rango son la suma de los del resumen de cada día', async () => {
      const r1 = cuerpoJson(await ctx.http.get(rutaDe('ingresos', undefined, RANGO_DE_NOVIEMBRE), cookieDe()));
      const delDia = await resumenes(cookieDe());

      const porDia = r1['porDia'] as Objeto[];
      expect(porDia.map((fila) => fila['fecha'])).toEqual(dias);
      for (const fila of porDia) {
        const resumen = delDia.get(String(fila['fecha'])) as ResumenDelDiaApi;
        expect(
          metodos({
            efectivo: String(fila['efectivo']),
            yape: String(fila['yape']),
            transferencia: String(fila['transferencia']),
          }),
          `R1 del ${String(fila['fecha'])} contra el resumen del día`,
        ).toEqual(metodos(resumen.totales.ingresos));
        expect(fila['total']).toBe(sumarMontos(...Object.values(metodos(resumen.totales.ingresos))));
      }
      const egresos = [...delDia.values()].map((resumen) => resumen.totales.egresos.efectivo);
      expect((r1['egresos'] as Objeto)['total']).toBe(sumarMontos('0.00', ...egresos));
    });

    it('criterio 21 b: el total del rango de R1 es la suma de totalIngresos de las cajas del historial de quien lee y los ingresos de R3', async () => {
      const r1 = cuerpoJson(await ctx.http.get(rutaDe('ingresos', undefined, RANGO_DE_NOVIEMBRE), cookieDe()));
      const r3 = cuerpoJson(await ctx.http.get(rutaDe('cierres-caja', undefined, RANGO_DE_NOVIEMBRE), cookieDe()));
      const historial = listaDe(await ctx.http.get(`/api/cajas?desde=2026-11-01&hasta=${HOY}`, cookieDe()));

      const total = (r1['ingresos'] as Objeto)['total'] as Objeto;
      const delHistorial = {
        efectivo: sumarMontos('0.00', ...historial.cajas.map((caja) => caja.totalIngresos.efectivo)),
        yape: sumarMontos('0.00', ...historial.cajas.map((caja) => caja.totalIngresos.yape)),
        transferencia: sumarMontos('0.00', ...historial.cajas.map((caja) => caja.totalIngresos.transferencia)),
      };
      expect(
        metodos({
          efectivo: String(total['efectivo']),
          yape: String(total['yape']),
          transferencia: String(total['transferencia']),
        }),
      ).toEqual(delHistorial);
      const deR3 = (r3['totales'] as Objeto)['ingresos'] as Objeto;
      expect(
        metodos({
          efectivo: String(deR3['efectivo']),
          yape: String(deR3['yape']),
          transferencia: String(deR3['transferencia']),
        }),
      ).toEqual(delHistorial);
      expect(total['total']).toBe(sumarMontos(...Object.values(delHistorial)));
      expect((r3['cajas'] as Objeto[]).map((caja) => caja['id']).sort()).toEqual(
        historial.cajas.map((caja) => caja.id).sort(),
      );
    });

    it('criterio 23: cada día de R2 es igual al resumen del día de quien lee y el total de R2 es el de R1 con el mismo rango', async () => {
      const r1 = cuerpoJson(await ctx.http.get(rutaDe('ingresos', undefined, RANGO_DE_NOVIEMBRE), cookieDe()));
      const r2 = cuerpoJson(await ctx.http.get(rutaDe('ingresos-diarios', undefined, RANGO_DE_NOVIEMBRE), cookieDe()));
      const delDia = await resumenes(cookieDe());

      for (const fila of r2['porDia'] as Objeto[]) {
        const resumen = delDia.get(String(fila['fecha'])) as ResumenDelDiaApi;
        expect(
          metodos({
            efectivo: String(fila['efectivo']),
            yape: String(fila['yape']),
            transferencia: String(fila['transferencia']),
          }),
          `R2 del ${String(fila['fecha'])} contra el resumen del día`,
        ).toEqual(metodos(resumen.totales.ingresos));
      }
      expect(r2['totales']).toEqual((r1['ingresos'] as Objeto)['total']);
      expect((r2['cobros'] as Objeto[]).length).toBe(((r1['ingresos'] as Objeto)['total'] as Objeto)['cantidad']);
    });

    it('criterio 23: con personaId (el de la persona que lee), R2 sigue cuadrando con su resumen del día y con R1 del mismo rango y persona', async () => {
      const persona =
        cookieDe() === cookies.admin
          ? e.adminA.id
          : cookieDe() === cookies.secretaria
            ? e.secretariaA.id
            : e.secretariaA2.id;
      const consulta = `${RANGO_DE_NOVIEMBRE}&personaId=${persona}`;
      const r1 = cuerpoJson(await ctx.http.get(rutaDe('ingresos', undefined, consulta), cookieDe()));
      const r2 = cuerpoJson(await ctx.http.get(rutaDe('ingresos-diarios', undefined, consulta), cookieDe()));

      expect(r2['totales']).toEqual((r1['ingresos'] as Objeto)['total']);
    });

    it('criterio 25: cada caja de R3 tiene los montos y el cierre del resumen del día de su fecha y del detalle de la caja, y la suma de sus filas de cada día es el total del resumen del día', async () => {
      const r3 = cuerpoJson(await ctx.http.get(rutaDe('cierres-caja', undefined, RANGO_DE_NOVIEMBRE), cookieDe()));
      const delDia = await resumenes(cookieDe());
      const cajas = r3['cajas'] as Objeto[];

      for (const caja of cajas) {
        const resumen = delDia.get(String(caja['fecha'])) as ResumenDelDiaApi;
        const delResumen = resumen.cajas.find((c) => c.id === caja['id']);
        expect(delResumen, `la caja ${String(caja['id'])} está en el resumen del día de su fecha`).toBeDefined();
        const esperada = delResumen as NonNullable<typeof delResumen>;
        const contexto = `caja ${String(caja['id'])} del ${String(caja['fecha'])}`;
        expect(caja['estado'], contexto).toBe(esperada.estado);
        expect(caja['montoInicial'], contexto).toBe(esperada.montoInicial);
        expect(metodos(caja['ingresos'] as ResumenDelDiaApi['totales']['ingresos']), contexto).toEqual(
          metodos(esperada.ingresos),
        );
        expect(montoDeEgreso(caja['egresos']), contexto).toBe(esperada.egresos.efectivo);
        expect(metodos(caja['esperado'] as ResumenDelDiaApi['totales']['ingresos']), contexto).toEqual(
          metodos(esperada.esperado),
        );
        if (esperada.cierre === null) {
          expect(caja['cierre'], `${contexto}: abierta, sin cierre`).toBeNull();
        } else {
          const cierre = caja['cierre'] as Objeto;
          expect(
            [cierre['montoDeclarado'], cierre['diferencia'], cierre['resultado'], cierre['tardio']],
            contexto,
          ).toEqual([
            esperada.cierre.montoDeclarado,
            esperada.cierre.diferencia,
            esperada.cierre.resultado,
            esperada.cierre.tardio,
          ]);
          expect(
            CAMPOS_DEL_CIERRE_040.map((campo) => cierre[campo]),
            `${contexto}: Yape, transferencia y quién recibió, contra el resumen del día`,
          ).toEqual(CAMPOS_DEL_CIERRE_040.map((campo) => esperada.cierre?.[campo]));
          const cerradoPor = cierre['cerradoPor'] as Persona;
          expect([cerradoPor.nombres, cerradoPor.apellidos], contexto).toEqual([
            esperada.cierre.cerradoPor.nombres,
            esperada.cierre.cerradoPor.apellidos,
          ]);
        }
        const detalle = cajaDe(await ctx.http.get(`/api/cajas/${String(caja['id'])}`, cookieDe()));
        expect(metodos(detalle.resumen.ingresos), `${contexto}: contra el detalle`).toEqual(
          metodos(caja['ingresos'] as ResumenDelDiaApi['totales']['ingresos']),
        );
        expect(detalle.resumen.egresos.efectivo, `${contexto}: contra el detalle`).toBe(montoDeEgreso(caja['egresos']));
        expect(metodos(detalle.resumen.esperado), `${contexto}: contra el detalle`).toEqual(
          metodos(caja['esperado'] as ResumenDelDiaApi['totales']['ingresos']),
        );
      }
      for (const dia of dias) {
        const resumen = delDia.get(dia) as ResumenDelDiaApi;
        const delDeDia = cajas.filter((caja) => caja['fecha'] === dia);
        const suma = (campo: (caja: Objeto) => string) => sumarMontos('0.00', ...delDeDia.map(campo));
        const total = resumen.totales;
        expect(delDeDia.length, `${dia}: las mismas cajas`).toBe(resumen.cajas.length);
        expect(
          suma((c) => String(c['montoInicial'])),
          dia,
        ).toBe(total.montoInicial);
        expect(
          suma((c) => String((c['ingresos'] as Objeto)['efectivo'])),
          dia,
        ).toBe(total.ingresos.efectivo);
        expect(
          suma((c) => String((c['ingresos'] as Objeto)['yape'])),
          dia,
        ).toBe(total.ingresos.yape);
        expect(
          suma((c) => String((c['ingresos'] as Objeto)['transferencia'])),
          dia,
        ).toBe(total.ingresos.transferencia);
        expect(
          suma((c) => montoDeEgreso(c['egresos'])),
          dia,
        ).toBe(total.egresos.efectivo);
        expect(
          suma((c) => String((c['esperado'] as Objeto)['efectivo'])),
          dia,
        ).toBe(total.esperado.efectivo);
        expect(
          sumarMontos(
            '0.00',
            ...delDeDia
              .filter((c) => c['cierre'] !== null)
              .map((c) => String((c['cierre'] as Objeto)['montoDeclarado'])),
          ),
          dia,
        ).toBe(total.declarado);
        expect(
          sumarMontos(
            '0.00',
            ...delDeDia.filter((c) => c['cierre'] !== null).map((c) => String((c['cierre'] as Objeto)['diferencia'])),
          ),
          dia,
        ).toBe(total.diferencia);
        const cierresDelDia = delDeDia.filter((c) => c['cierre'] !== null).map((c) => c['cierre'] as Objeto);
        for (const campo of [
          'declaradoYape',
          'declaradoTransferencia',
          'diferenciaYape',
          'diferenciaTransferencia',
          'diferenciaTotal',
        ] as const) {
          expect(sumarMontos('0.00', ...cierresDelDia.map((c) => String(c[campo]))), `${dia}: ${campo}`).toBe(
            total[campo],
          );
        }
        expect(cierresDelDia.filter((c) => c['resultado'] !== 'CUADRA').length, dia).toBe(total.cajasConDiferencia);
        expect(delDeDia.filter((c) => c['estado'] === 'ABIERTA').length, dia).toBe(total.cajasAbiertas);
        expect(delDeDia.filter((c) => c['estado'] === 'CERRADA').length, dia).toBe(total.cajasCerradas);
      }
    });
  });

  it('criterio 25: la caja de ayer que sigue abierta sale con cierre null y estado ABIERTA, y sus ingresos suman a ayer y no a hoy', async () => {
    const r3 = cuerpoJson(await ctx.http.get(rutaDe('cierres-caja', undefined, RANGO_DE_NOVIEMBRE), cookies.admin));
    const r1 = cuerpoJson(await ctx.http.get(rutaDe('ingresos', undefined, RANGO_DE_NOVIEMBRE), cookies.admin));

    const caja = (r3['cajas'] as Objeto[]).find((c) => c['id'] === sembrado.A.cajas['S2d']?.id) as Objeto;
    expect(caja).toMatchObject({ estado: 'ABIERTA', fecha: '2026-11-10', cierre: null });
    const ayer = (r1['porDia'] as Objeto[]).find((fila) => fila['fecha'] === '2026-11-10') as Objeto;
    expect(ayer).toMatchObject({ efectivo: '3.33', cantidad: 1 });
  });
});

describe('céntimos exactos (criterio 21 c)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_033);
    const alumno = await crearAlumnoDeCaja(e.A.id, 'Cajera', 'Del cobro');
    await sembrarCajasDe(e.A.id, alumno, [
      {
        clave: 'CENTIMOS',
        persona: e.adminA.id,
        fecha: '2026-11-10',
        abiertaA: '08:00',
        ingresos: [
          ingreso('0.10', 'EFECTIVO', 'MENSUALIDAD'),
          ingreso('0.20', 'EFECTIVO', 'MENSUALIDAD'),
          ingreso('0.10', 'YAPE', 'MENSUALIDAD'),
          ingreso('0.20', 'YAPE', 'MENSUALIDAD'),
        ],
        egresos: ['0.10', '0.20'],
        cierre: { por: e.adminA.id },
      },
    ]);
  });
  beforeEach(() => {
    exigirRutasDeReportes(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it('criterio 21 c: ingresos de 0.10 y 0.20 suman "0.30" en R1, R2 y R3, por método y en total, y los egresos y el esperado también son exactos (sin coma flotante)', async () => {
    const consulta = 'desde=2026-11-10&hasta=2026-11-10';

    const r1 = cuerpoJson(await ctx.http.get(rutaDe('ingresos', undefined, consulta), cookies.admin));
    const r2 = cuerpoJson(await ctx.http.get(rutaDe('ingresos-diarios', undefined, consulta), cookies.admin));
    const r3 = cuerpoJson(await ctx.http.get(rutaDe('cierres-caja', undefined, consulta), cookies.admin));
    const resumen = resumenDe(await ctx.http.get(rutaResumen('2026-11-10'), cookies.admin));

    expect((r1['ingresos'] as Objeto)['total']).toEqual({
      efectivo: '0.30',
      yape: '0.30',
      transferencia: '0.00',
      total: '0.60',
      cantidad: 4,
    });
    expect((r1['egresos'] as Objeto)['total']).toBe('0.30');
    expect(r1['neto']).toBe('0.30');
    expect(r2['totales']).toEqual({
      efectivo: '0.30',
      yape: '0.30',
      transferencia: '0.00',
      total: '0.60',
      cantidad: 4,
    });
    const caja = (r3['cajas'] as Objeto[])[0] as Objeto;
    expect(caja['ingresos']).toEqual({ efectivo: '0.30', yape: '0.30', transferencia: '0.00' });
    expect(montoDeEgreso(caja['egresos'])).toBe('0.30');
    expect(caja['esperado']).toEqual({ efectivo: '100.00', yape: '0.30', transferencia: '0.00' });
    expect(resumen.totales.ingresos).toEqual({ efectivo: '0.30', yape: '0.30', transferencia: '0.00' });
  });
});

describe('cinco mil ingresos de 0.01 (criterio 21 c, y el tope exacto del criterio 12)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let cajaId: string;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_033);
    const alumno = await crearAlumnoDeCaja(e.A.id, 'Cajera', 'Del cobro');
    cajaId = (await sembrarIngresosMasivos(e.A.id, e.adminA.id, alumno.id, '2026-11-08', 5000, '0.01')).id;
  }, 120_000);
  beforeEach(() => {
    exigirRutasDeReportes(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it('criterio 21 c: 5 000 ingresos de 0.01 suman "50.00" en R1, R2 y R3, igual que el resumen del día, y R2 con 5 000 cobros exactos responde 200', async () => {
    const consulta = 'desde=2026-11-08&hasta=2026-11-08';

    const r1 = await ctx.http.get(rutaDe('ingresos', undefined, consulta), cookies.admin);
    const r2 = await ctx.http.get(rutaDe('ingresos-diarios', undefined, consulta), cookies.admin);
    const r3 = await ctx.http.get(rutaDe('cierres-caja', undefined, consulta), cookies.admin);
    const resumen = resumenDe(await ctx.http.get(rutaResumen('2026-11-08'), cookies.admin));

    const montos = { efectivo: '50.00', yape: '0.00', transferencia: '0.00', total: '50.00', cantidad: 5000 };
    expect(cuerpoJson(r1)['ingresos']).toMatchObject({ total: montos });
    expect((cuerpoJson(r1)['porDia'] as Objeto[])[0]).toMatchObject({ fecha: '2026-11-08', ...montos });
    expect(cuerpoJson(r2)['totales']).toEqual(montos);
    expect(cuerpoJson(r2)['cobros'] as Objeto[]).toHaveLength(5000);
    const caja = (cuerpoJson(r3)['cajas'] as Objeto[])[0] as Objeto;
    expect(caja['id']).toBe(cajaId);
    expect(caja['ingresos']).toEqual({ efectivo: '50.00', yape: '0.00', transferencia: '0.00' });
    expect(caja['esperado']).toEqual({ efectivo: '150.00', yape: '0.00', transferencia: '0.00' });
    expect(resumen.totales.ingresos.efectivo).toBe('50.00');
  }, 120_000);
});
