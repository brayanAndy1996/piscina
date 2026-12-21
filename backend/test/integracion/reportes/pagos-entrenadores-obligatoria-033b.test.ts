import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearCajaDePrueba, enLima, type Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  anularPagoSembrado,
  crearEntrenadorDePrueba,
  sembrarPagoDesdeCaja,
  sembrarPagoExterno,
} from '../../utilidades/pagos-entrenadores';
import {
  type AppReportes,
  AHORA_033,
  camposDelError,
  codigoDe,
  crearAppReportes,
  cuerpoJson,
  rutaDe,
} from '../../utilidades/reportes';
import { exigirRutasDe033b } from '../../utilidades/reportes-033b';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Spec 033b, criterios 10 d y 31 (pruebas obligatorias no protegidas, contra PostgreSQL real): R14 «Pagos a entrenadores» contra `GET /api/pagos-entrenadores` (019) y el rango de meses.
// Para el mismo rango y entrenador, las filas de R14 son las `CANCELADO` del listado de la 019, en su orden; los `ANULADO` no entran (siguen en la pantalla de la 019) y su egreso desde caja
// sigue en los egresos de R1 y en la caja. R14 va por periodo (el mes que se paga), no por la fecha de la caja. El rango de meses es `AAAA-MM`: sin `hasta`, el mes de hoy en Lima; sin `desde`,
// igual a `hasta`; como mucho 12 meses contando los dos; sin meses futuros ni anteriores a `2000-01`.

describe('R14 contra la pantalla de pagos a entrenadores de la 019 (criterio 31)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let admin: string;
  let entrenadores: { uno: { id: string }; dos: { id: string } };

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    admin = cookiesDePagos(e, AHORA_033).admin;
    const uno = await crearEntrenadorDePrueba(e.A.id, { nombres: 'Ernesto', apellidos: 'Zavala Rios' });
    const dos = await crearEntrenadorDePrueba(e.A.id, { nombres: 'Alonso', apellidos: 'Arce Vidal' });
    entrenadores = { uno, dos };
    const caja = await crearCajaDePrueba(e.A.id, e.adminA.id, {
      fecha: '2026-11-10',
      abierta_en: enLima('2026-11-10', '08:00'),
      monto_inicial: '1000.00',
    });
    const externo = (
      entrenador: { id: string },
      por: string,
      periodo: string,
      monto: string,
      concepto: string,
      fechaPago: string,
    ) =>
      sembrarPagoExterno(e.A.id, entrenador.id, por, {
        periodo: `${periodo}-01`,
        monto,
        concepto,
        fecha_pago: fechaPago,
      });
    await externo(uno, e.adminA.id, '2026-11', '1200.00', 'Sueldo de noviembre', '2026-11-05');
    await externo(uno, e.adminA2.id, '2026-10', '800.10', 'Sueldo de octubre', '2026-10-31');
    await externo(dos, e.adminA.id, '2026-10', '950.20', 'Sueldo de octubre de Alonso', '2026-10-30');
    await externo(dos, e.adminA.id, '2026-09', '700.00', 'Sueldo de septiembre de Alonso', '2026-09-30');
    await externo(dos, e.adminA.id, '2025-11', '500.00', 'Sueldo de hace un año', '2025-11-30');
    const anulado = await externo(uno, e.adminA.id, '2026-11', '333.00', 'Quincena anulada', '2026-11-06');
    await anularPagoSembrado(e.A.id, anulado.id, e.adminA.id);
    await sembrarPagoDesdeCaja(e.A.id, uno.id, e.adminA.id, caja, {
      monto: '300.30',
      sobrePago: { periodo: '2026-10-01', concepto: 'Adelanto de octubre' },
    });
    const desdeCajaAnulado = await sembrarPagoDesdeCaja(e.A.id, dos.id, e.adminA.id, caja, {
      monto: '100.00',
      sobrePago: { periodo: '2026-11-01', concepto: 'Adelanto anulado' },
    });
    await anularPagoSembrado(e.A.id, desdeCajaAnulado.id, e.adminA.id);
  }, 60_000);
  beforeEach(() => {
    exigirRutasDe033b(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const leer = async (consulta: string): Promise<Objeto> =>
    cuerpoJson(await ctx.http.get(rutaDe('pagos-entrenadores', undefined, consulta), admin));
  const deLa019 = async (consulta: string): Promise<Objeto[]> => {
    const respuesta = await ctx.http.get(`/api/pagos-entrenadores?${consulta}`, admin);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return (respuesta.body as { pagos: Objeto[] }).pagos;
  };

  it('las filas de R14 son los pagos CANCELADO de la 019 para el mismo rango, en el mismo orden, y los ANULADO no entran (siguen en la 019)', async () => {
    const r14 = await leer('desde=2026-09&hasta=2026-11');
    const de019 = await deLa019('desde=2026-09&hasta=2026-11');

    expect(de019.some((pago) => pago['estado'] === 'ANULADO')).toBe(true);
    const cancelados = de019.filter((pago) => pago['estado'] === 'CANCELADO');
    const delReporte = (r14['pagos'] as Objeto[]).map((pago) => [
      pago['periodo'],
      pago['fechaPago'],
      pago['concepto'],
      pago['monto'],
      pago['origen'],
    ]);
    expect(delReporte).toEqual(
      cancelados.map((pago) => [pago['periodo'], pago['fechaPago'], pago['concepto'], pago['monto'], pago['origen']]),
    );
    expect(delReporte).toHaveLength(5);
    expect(JSON.stringify(r14)).not.toContain('Quincena anulada');
    expect(JSON.stringify(r14)).not.toContain('Adelanto anulado');
  });

  it('con el filtro de entrenador, las filas son las CANCELADO de la 019 para ese entrenador, y «por entrenador» trae solo a ese entrenador', async () => {
    const consulta = `desde=2026-09&hasta=2026-11&entrenadorId=${entrenadores.dos.id}`;

    const r14 = await leer(consulta);
    const de019 = (await deLa019(consulta)).filter((pago) => pago['estado'] === 'CANCELADO');

    expect(r14['filtros']).toEqual({ entrenadorId: entrenadores.dos.id });
    expect((r14['pagos'] as Objeto[]).map((pago) => pago['concepto'])).toEqual(de019.map((pago) => pago['concepto']));
    expect(r14['porEntrenador']).toEqual([
      { entrenador: { nombres: 'Alonso', apellidos: 'Arce Vidal' }, cantidad: 2, monto: '1650.20' },
    ]);
  });

  it('por entrenador va por apellidos con su cantidad y su monto (Decimal, sin errores de céntimos), y los totales separan lo pagado desde la caja de lo externo', async () => {
    const r14 = await leer('desde=2026-09&hasta=2026-11');

    expect(r14['porEntrenador']).toEqual([
      { entrenador: { nombres: 'Alonso', apellidos: 'Arce Vidal' }, cantidad: 2, monto: '1650.20' },
      { entrenador: { nombres: 'Ernesto', apellidos: 'Zavala Rios' }, cantidad: 3, monto: '2300.40' },
    ]);
    expect(r14['totales']).toEqual({ cantidad: 5, monto: '3950.60', desdeCaja: '300.30', externo: '3650.30' });
  });

  it('un pago desde la caja trae la fecha de su caja y quien lo registró; uno externo, cajaFecha nulo', async () => {
    const r14 = await leer('desde=2026-10&hasta=2026-10');

    const adelanto = (r14['pagos'] as Objeto[]).find((pago) => pago['concepto'] === 'Adelanto de octubre');
    const externo = (r14['pagos'] as Objeto[]).find((pago) => pago['concepto'] === 'Sueldo de octubre');
    expect(adelanto).toMatchObject({
      origen: 'DESDE_CAJA',
      cajaFecha: '2026-11-10',
      periodo: '2026-10',
      registradoPor: { nombres: e.adminA.nombres, apellidos: e.adminA.apellidos },
    });
    expect(externo).toMatchObject({
      origen: 'EXTERNO',
      cajaFecha: null,
      registradoPor: { nombres: e.adminA2.nombres, apellidos: e.adminA2.apellidos },
    });
  });

  it('R14 va por periodo y R1 por la fecha de la caja: el adelanto de octubre pagado el 10/11 está en R14 de octubre y en los egresos de R1 de noviembre; el pago anulado no está en R14 pero su egreso sigue en R1', async () => {
    const r14DeOctubre = await leer('desde=2026-10&hasta=2026-10');
    const r14DeNoviembre = await leer('desde=2026-11&hasta=2026-11');
    const r1 = cuerpoJson(
      await ctx.http.get(rutaDe('ingresos', undefined, 'desde=2026-11-01&hasta=2026-11-11'), admin),
    );

    expect((r14DeOctubre['pagos'] as Objeto[]).map((pago) => pago['concepto'])).toContain('Adelanto de octubre');
    expect((r14DeNoviembre['pagos'] as Objeto[]).map((pago) => pago['concepto'])).not.toContain('Adelanto de octubre');
    expect((r14DeNoviembre['pagos'] as Objeto[]).map((pago) => pago['concepto'])).not.toContain('Adelanto anulado');
    const egresos = (r1['egresos'] as { porConcepto: Objeto[] }).porConcepto;
    expect(egresos.find((fila) => fila['concepto'] === 'PAGO_ENTRENADOR')).toEqual({
      concepto: 'PAGO_ENTRENADOR',
      monto: '400.30',
      cantidad: 2,
    });
  });

  it('el periodo es el límite: un pago de 2026-09 entra con desde=2026-09 y no con desde=2026-10; uno de 2025-11 entra con desde=2025-11&hasta=2026-10 y no con desde=2025-12', async () => {
    const desdeSeptiembre = await leer('desde=2026-09&hasta=2026-09');
    const desdeOctubre = await leer('desde=2026-10&hasta=2026-10');
    const hace12 = await leer('desde=2025-11&hasta=2026-10');
    const hace11 = await leer('desde=2025-12&hasta=2026-10');

    expect((desdeSeptiembre['pagos'] as Objeto[]).map((pago) => pago['periodo'])).toEqual(['2026-09']);
    expect((desdeOctubre['pagos'] as Objeto[]).map((pago) => pago['periodo'])).toEqual([
      '2026-10',
      '2026-10',
      '2026-10',
    ]);
    expect((hace12['pagos'] as Objeto[]).map((pago) => pago['periodo'])).toContain('2025-11');
    expect((hace11['pagos'] as Objeto[]).map((pago) => pago['periodo'])).not.toContain('2025-11');
  });

  it('el orden es el de la 019: periodo, fecha de pago y registro, del más reciente al más antiguo', async () => {
    const r14 = await leer('desde=2025-12&hasta=2026-11');

    const periodos = (r14['pagos'] as Objeto[]).map((pago) => String(pago['periodo']));
    expect(periodos).toEqual([...periodos].sort().reverse());
    const octubre = (r14['pagos'] as Objeto[]).filter((pago) => pago['periodo'] === '2026-10');
    const fechas = octubre.map((pago) => String(pago['fechaPago']));
    expect(fechas).toEqual([...fechas].sort().reverse());
  });
});

describe('el rango de meses de R14 (criterio 10 d)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  const instanteEnLima = (fecha: string, hora: string): Date => new Date(`${fecha}T${hora}:00-05:00`);

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
  });
  beforeEach(() => {
    exigirRutasDe033b(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const pedir = (consulta: string, ahora: Date = AHORA_033) => {
    ctx.reloj.fijar(ahora);
    return ctx.http.get(rutaDe('pagos-entrenadores', undefined, consulta), cookieDeUsuario(e.adminA, ahora));
  };
  const rango = (cuerpo: Objeto | null): string[] => [String(cuerpo?.['desde']), String(cuerpo?.['hasta'])];

  it('sin parámetros es el mes de hoy; con solo hasta, desde es ese mismo mes; con solo desde, hasta es el mes de hoy; la respuesta trae el rango aplicado en meses', async () => {
    expect(rango((await pedir('')).body)).toEqual(['2026-11', '2026-11']);
    expect(rango((await pedir('hasta=2026-08')).body)).toEqual(['2026-08', '2026-08']);
    expect(rango((await pedir('desde=2026-06')).body)).toEqual(['2026-06', '2026-11']);
  });

  it('12 meses contando los dos valen (2025-12 a 2026-11) y 13 son un 400 en desde con el mensaje del periodo; un mes solo vale', async () => {
    expect((await pedir('desde=2025-12&hasta=2026-11')).status).toBe(200);
    expect((await pedir('desde=2026-11&hasta=2026-11')).status).toBe(200);
    const trece = await pedir('desde=2025-11&hasta=2026-11');

    expect(trece.status).toBe(400);
    expect(codigoDe(trece)).toBe('SOLICITUD_INVALIDA');
    expect(camposDelError(trece)).toEqual(['desde']);
    expect(trece.texto).toContain('El periodo no puede pasar de 12 meses. Consulta o exporta en partes.');
    expect(camposDelError(await pedir('desde=2025-10'))).toEqual(['desde']);
  });

  it('desde posterior a hasta es un 400 en desde; un mes futuro es un 400 en hasta; uno anterior a 2000-01, un 400 en su campo; un día en lugar de un mes, un 400', async () => {
    expect(camposDelError(await pedir('desde=2026-10&hasta=2026-09'))).toEqual(['desde']);
    expect(camposDelError(await pedir('hasta=2026-12'))).toEqual(['hasta']);
    expect(camposDelError(await pedir('desde=1999-12&hasta=2000-01'))).toEqual(['desde']);
    expect((await pedir('desde=2000-01&hasta=2000-01')).status).toBe(200);
    expect(camposDelError(await pedir('desde=2026-10-01'))).toEqual(['desde']);
    expect(camposDelError(await pedir('hasta=2026-13'))).toEqual(['hasta']);
  });

  it('el mes de hoy es el de Lima: el 31/12 a las 21:00 de Lima (02:00 UTC del 01/01) hoy sigue en 2026-12 y 2027-01 es futuro; a las 00:00 de Lima del 01/01, 2027-01 vale', async () => {
    const nocheAnterior = instanteEnLima('2026-12-31', '21:00');
    const medianoche = instanteEnLima('2027-01-01', '00:00');

    const sinParametros = await pedir('', nocheAnterior);
    const futuro = await pedir('hasta=2027-01', nocheAnterior);
    const conMedianoche = await pedir('hasta=2027-01', medianoche);

    expect(rango(sinParametros.body)).toEqual(['2026-12', '2026-12']);
    expect(futuro.status).toBe(400);
    expect(camposDelError(futuro)).toEqual(['hasta']);
    expect(conMedianoche.status, conMedianoche.texto.slice(0, 200)).toBe(200);
    expect(rango(conMedianoche.body)).toEqual(['2027-01', '2027-01']);
  });

  it('un rango sin pagos responde 200 con todo en cero, y el entrenador de otra academia o inventado da lo mismo sin delatar nada', async () => {
    const vacio = await pedir('desde=2026-01&hasta=2026-01');
    const inventado = await pedir('desde=2026-01&hasta=2026-03&entrenadorId=f3a1c9d0-2b4e-4c6a-9a1d-0e7f5b8c2d11');

    for (const respuesta of [vacio, inventado]) {
      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
      expect(respuesta.body).toMatchObject({
        pagos: [],
        porEntrenador: [],
        totales: { cantidad: 0, monto: '0.00', desdeCaja: '0.00', externo: '0.00' },
      });
    }
    expect(inventado.body?.['filtros']).toBeNull();
  });
});
