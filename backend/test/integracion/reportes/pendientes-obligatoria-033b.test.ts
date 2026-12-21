import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAlumnoDeCaja, type Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { crearMatriculaDeApoyo, filaPagoValida, insertarPago } from '../../utilidades/pagos';
import { type AppReportes, AHORA_033, crearAppReportes, cuerpoJson, rutaDe } from '../../utilidades/reportes';
import { exigirRutasDe033b } from '../../utilidades/reportes-033b';

// Spec 033b, criterio 28 (prueba obligatoria no protegida, contra PostgreSQL real): para el administrador y con un rango que cubre todos los envíos, los pendientes de R8 son los mismos
// pagos de `GET /api/pagos/pendientes` (la bandeja de la 007) y su monto es `pagosPorVerificar.monto` del dashboard (032). La bandeja muestra como mucho 200: con 201 pendientes, R8 lista los
// 201, la bandeja 200 y el dashboard cuenta 201. La secretaria ve los mismos pendientes. Un pago confirmado o en efectivo no entra.

describe('R8 contra la bandeja de verificación y el dashboard con 201 pendientes (criterio 28)', () => {
  const TOTAL = 201;
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_033);
    const alumno = await crearAlumnoDeCaja(e.A.id, 'Con muchos', 'Pagos pendientes');
    const lotes = 20;
    for (let desde = 0; desde < TOTAL; desde += lotes) {
      await Promise.all(
        Array.from({ length: Math.min(lotes, TOTAL - desde) }, async () => {
          const apoyo = await crearMatriculaDeApoyo(e.A.id, alumno.id);
          await insertarPago(
            'propietario',
            e.A.id,
            filaPagoValida(e.A.id, { alumnoId: alumno.id, matriculaId: apoyo.matriculaId }, { monto: '0.10' }),
          );
        }),
      );
    }
  }, 120_000);
  beforeEach(() => {
    exigirRutasDe033b(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const r8 = (cookie: string, consulta = 'desde=2026-11-01&hasta=2026-11-11') =>
    ctx.http.get(rutaDe('pagos-yape-transferencia', undefined, consulta), cookie);

  it('R8 lista los 201 pendientes y suma 20.10, la bandeja muestra 200 y el dashboard cuenta 201 con el mismo monto', async () => {
    const reporte = cuerpoJson(await r8(cookies.admin));
    const bandeja = await ctx.http.get('/api/pagos/pendientes', cookies.admin);
    const dashboard = await ctx.http.get('/api/dashboard', cookies.admin);

    expect(bandeja.status, bandeja.texto.slice(0, 300)).toBe(200);
    expect(dashboard.status, dashboard.texto.slice(0, 300)).toBe(200);
    expect(reporte['pagos'] as unknown[]).toHaveLength(TOTAL);
    expect(reporte['totales']).toEqual({
      pendientes: { cantidad: TOTAL, monto: '20.10' },
      rechazados: { cantidad: 0, monto: '0.00' },
    });
    const enBandeja = (bandeja.body as { pagos: Objeto[] }).pagos;
    expect(enBandeja).toHaveLength(200);
    const pagosPorVerificar = (dashboard.body as { pagosPorVerificar: Objeto }).pagosPorVerificar;
    expect(pagosPorVerificar['cantidad']).toBe(TOTAL);
    const pendientes = (reporte['totales'] as { pendientes: Objeto }).pendientes;
    expect(pagosPorVerificar['monto'], 'el monto del dashboard es el de los pendientes de R8').toBe(
      pendientes['monto'],
    );
  });

  it('los 200 pagos de la bandeja son los primeros 200 de R8, en el mismo orden (el más antiguo primero) y con los mismos números de operación, montos y envíos', async () => {
    const reporte = cuerpoJson(await r8(cookies.admin));
    const bandeja = await ctx.http.get('/api/pagos/pendientes', cookies.admin);

    const deLaBandeja = (bandeja.body as { pagos: Objeto[] }).pagos.map((pago) => [
      pago['numeroOperacion'],
      pago['monto'],
      pago['enviadoEn'],
    ]);
    const delReporte = (reporte['pagos'] as Objeto[])
      .slice(0, 200)
      .map((pago) => [pago['numeroOperacion'], pago['monto'], pago['enviadoEn']]);
    expect(delReporte).toEqual(deLaBandeja);
    const operaciones = (reporte['pagos'] as Objeto[]).map((pago) => pago['numeroOperacion']);
    expect(new Set(operaciones).size).toBe(TOTAL);
  });

  it('la secretaria ve los mismos 201 pendientes (los ve en su bandeja), y el estado PENDIENTE_VERIFICACION no cambia nada; RECHAZADO da cero', async () => {
    const deS = cuerpoJson(await r8(cookies.secretaria));
    const pendientes = cuerpoJson(
      await r8(cookies.secretaria, 'desde=2026-11-01&hasta=2026-11-11&estado=PENDIENTE_VERIFICACION'),
    );
    const rechazados = cuerpoJson(await r8(cookies.secretaria, 'desde=2026-11-01&hasta=2026-11-11&estado=RECHAZADO'));

    expect(deS['alcance']).toBe('SU_CAJA');
    expect((deS['totales'] as Objeto)['pendientes']).toEqual({ cantidad: TOTAL, monto: '20.10' });
    expect((pendientes['pagos'] as unknown[]).length).toBe(TOTAL);
    expect(pendientes['filtros']).toEqual({ estado: 'PENDIENTE_VERIFICACION' });
    expect(rechazados['pagos']).toEqual([]);
  });

  it('un rango que no cubre el envío (de octubre) no trae ningún pendiente aunque la bandeja y el dashboard sí', async () => {
    const reporte = cuerpoJson(await r8(cookies.admin, 'desde=2026-10-01&hasta=2026-10-31'));
    const bandeja = await ctx.http.get('/api/pagos/pendientes', cookies.admin);

    expect(reporte['pagos']).toEqual([]);
    expect(reporte['totales']).toEqual({
      pendientes: { cantidad: 0, monto: '0.00' },
      rechazados: { cantidad: 0, monto: '0.00' },
    });
    expect((bandeja.body as { pagos: unknown[] }).pagos).toHaveLength(200);
  });
});
