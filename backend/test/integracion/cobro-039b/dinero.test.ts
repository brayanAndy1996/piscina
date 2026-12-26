// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import {
  type CobroSembrado,
  matriculasDelCobro,
  sembrarPagoPendiente,
  sembrarPagoRechazado,
} from '../../utilidades/cobros';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { codigoDeRespuesta, instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import type { Objeto } from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import {
  ajustar,
  AHORA,
  cobrar,
  type Escenario039b,
  estadosDe,
  HOY,
  irA,
  PERIODO_DE_C3,
  prepararEscenario039b,
  sembrarC3,
} from './escenario';

// Criterio 26 (crítico el cuadre; 033, criterios 21 y 23): en R1, R2, el dashboard y el cierre de caja, el ingreso de C3 cuenta entero, una sola vez, el día de la caja en que entró. R2, R8 y R9 traen el periodo. R1 sigue
// cuadrando con el resumen del día. R13 lista el ajuste de un cobro una vez, no una por mes. Y el ajuste es del cobro entero (criterios 18 y 26, DT-4).

describe('039b, criterio 26: caja, reportes y ajuste de un cobro de tres meses', () => {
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

  async function leer(ruta: string, instante: Date = AHORA): Promise<Objeto> {
    const cookie = en(ctx, esc, instante).admin;
    const respuesta = await ctx.http.get(ruta, { cookie });
    expect(respuesta.status, `${ruta}: ${respuesta.texto.slice(0, 500)}`).toBe(200);
    return respuesta.body as Objeto;
  }
  const delDia = `desde=${HOY}&hasta=${HOY}`;
  const reporte = (nombre: string, instante?: Date, rango = delDia) =>
    leer(`/api/reportes/${nombre}?${rango}`, instante);

  async function cobradoHoy(montoDeAjuste?: string): Promise<CobroSembrado> {
    const cookies = await irA(ctx, esc);
    const c3 = await sembrarC3(esc);
    if (montoDeAjuste !== undefined) {
      expect((await ajustar(ctx, cookies.admin, c3, montoDeAjuste)).status).toBe(200);
    }
    const respuesta = await cobrar(ctx, cookies.secretaria, c3, montoDeAjuste ? `${montoDeAjuste}.00` : '300.00');
    expect(respuesta.status, respuesta.texto).toBe(201);
    return c3;
  }

  it('R1, R2, el dashboard y el resumen de la caja cuentan S/ 300 una sola vez, hoy', async () => {
    await cobradoHoy();

    const r1 = await reporte('ingresos');
    const r2 = await reporte('ingresos-diarios');
    const tablero = await leer('/api/dashboard');
    const caja = await leer(`/api/cajas/resumen-del-dia?fecha=${HOY}`);

    expect((r1['ingresos'] as Objeto)['total']).toMatchObject({ total: '300.00', cantidad: 1 });
    expect((r1['porDia'] as Objeto[]).filter((d) => d['total'] !== '0.00')).toMatchObject([
      { fecha: HOY, total: '300.00', cantidad: 1 },
    ]);
    expect(r2['cobros']).toMatchObject([{ fecha: HOY, monto: '300.00', periodo: PERIODO_DE_C3 }]);
    expect(r2['totales']).toMatchObject({ total: '300.00', cantidad: 1 });
    expect((tablero['ingresos'] as Objeto)['dia']).toMatchObject({ total: '300.00' });
    expect((caja['totales'] as Objeto)['ingresos']).toMatchObject({ efectivo: '300.00' });
    expect((caja['totales'] as Objeto)['esperado']).toMatchObject({ efectivo: '400.00' });
  });

  it.each([
    ['en enero, el primer mes', '2027-01-20', 'desde=2027-01-01&hasta=2027-01-20'],
    ['en marzo, el último', '2027-03-20', 'desde=2027-01-01&hasta=2027-03-20'],
  ])('no se reparte entre los meses: %s no hay ningún ingreso', async (_nombre, dia, rango) => {
    await cobradoHoy();

    const r1 = await reporte('ingresos', enLima(dia, '10:00'), rango);

    expect((r1['ingresos'] as Objeto)['total']).toMatchObject({ total: '0.00', cantidad: 0 });
  });

  it('R8 trae el Yape de tres meses una vez, con su periodo', async () => {
    await irA(ctx, esc);
    await sembrarPagoPendiente(await sembrarC3(esc));

    const r8 = await reporte('pagos-yape-transferencia');

    expect(r8['pagos']).toMatchObject([{ monto: '300.00', periodo: PERIODO_DE_C3 }]);
    expect((r8['totales'] as Objeto)['pendientes']).toEqual({ cantidad: 1, monto: '300.00' });
  });

  it('el dashboard cuenta un solo pago por verificar, de S/ 300', async () => {
    await irA(ctx, esc);
    await sembrarPagoPendiente(await sembrarC3(esc));

    const tablero = await leer('/api/dashboard');

    expect(tablero['pagosPorVerificar']).toMatchObject({ cantidad: 1, monto: '300.00' });
  });

  it('con un ajuste a S/ 250: R9, R1 y R13 lo cuentan una sola vez, sobre S/ 300', async () => {
    await cobradoHoy('250');

    const r9 = await reporte('ajustes-de-monto');
    const r1 = await reporte('ingresos');
    const r13 = await reporte('excepciones');

    const totales = {
      cantidad: 1,
      montoCalculado: '300.00',
      rebajas: '50.00',
      recargos: '0.00',
      montoCobrado: '250.00',
    };
    expect(r9['cobros']).toMatchObject([
      { periodo: PERIODO_DE_C3, montoCalculado: '300.00', montoCobrado: '250.00', diferencia: '-50.00' },
    ]);
    expect(r9['totales']).toEqual(totales);
    expect(r1['ajustes']).toEqual(totales);
    expect((r1['ingresos'] as Objeto)['total']).toMatchObject({ total: '250.00', cantidad: 1 });
    expect((r13['totales'] as Objeto)['AJUSTE_MONTO']).toBe(1);
    expect((r13['excepciones'] as Objeto[]).filter((x) => x['tipo'] === 'AJUSTE_MONTO')).toHaveLength(1);
  });

  describe('el ajuste es del cobro entero', () => {
    it('cambia el total del cobro, no el de un mes, y se audita una vez sobre el cobro', async () => {
      const cookies = await irA(ctx, esc);
      const c3 = await sembrarC3(esc);
      const antes = await matriculasDelCobro(esc.e.A.id, c3.cobroId);

      const respuesta = await ajustar(ctx, cookies.secretaria, c3, '250');

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.body?.['solicitud']).toMatchObject({ monto: '250.00', periodo: PERIODO_DE_C3 });
      const despues = await matriculasDelCobro(esc.e.A.id, c3.cobroId);
      expect(despues.map((m) => [m.monto_calculado, m.monto_ajustado])).toEqual([
        ['300.00', '250.00'],
        ['300.00', '250.00'],
        ['300.00', '250.00'],
      ]);
      expect(despues.map((m) => m.clases_totales)).toEqual(antes.map((m) => m.clases_totales));
      const auditoria = await leerAuditoriaDeAcademia(esc.e.A.id, 'MATRICULA_MONTO_AJUSTADO');
      expect(auditoria).toHaveLength(1);
      expect(auditoria[0]).toMatchObject({ entidad: 'cobro', entidad_id: c3.cobroId });
    });

    it('cobrar con el total viejo (300.00) no escribe en ningún mes; con el ajustado (250.00), entra entero', async () => {
      const cookies = await irA(ctx, esc);
      const c3 = await sembrarC3(esc);
      await ajustar(ctx, cookies.secretaria, c3, '250');
      const antes = await instantaneaDeLaAcademia(esc.e.A.id);

      const viejo = await cobrar(ctx, cookies.secretaria, c3, '300.00');

      expect(viejo.status, viejo.texto).toBe(409);
      expect(codigoDeRespuesta(viejo)).toMatch(/^MONTO_(CAMBIO|DISTINTO)$/);
      expect(await instantaneaDeLaAcademia(esc.e.A.id)).toBe(antes);

      const bien = await cobrar(ctx, cookies.secretaria, c3, '250.00');

      expect(bien.status, bien.texto).toBe(201);
      expect((await leerPagos(esc.e.A.id)).map((p) => [p.cobro_id, p.monto])).toEqual([[c3.cobroId, '250.00']]);
    });

    it('una solicitud PAGO_RECHAZADO de tres meses se ajusta y se vuelve a cobrar por el ajuste', async () => {
      const cookies = await irA(ctx, esc);
      const c3 = await sembrarC3(esc);
      await sembrarPagoRechazado(c3, esc.e.secretariaA.id);

      expect((await ajustar(ctx, cookies.secretaria, c3, '250')).status).toBe(200);
      const respuesta = await cobrar(ctx, cookies.secretaria, c3, '250.00');

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await estadosDe(c3)).toEqual(['VIGENTE', 'VIGENTE', 'VIGENTE']);
    });
  });
});
