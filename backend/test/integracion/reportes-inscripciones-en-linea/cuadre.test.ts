// spec: 044-reporte-inscripciones-en-linea (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { centimos, enLima, montoTexto, sumarMontos } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { AHORA_033, cuerpoJson, rutaDe } from '../../utilidades/reportes';
import {
  abrirCaja044,
  type App044,
  crearApp044,
  exigirRutasDe044,
  type InscripcionSembrada,
  numerosDe,
  numerosEsperados,
  reporteDe,
  rutaJson,
  sembrarInscripciones,
} from './utilidades';

// Criterio 8 (crítico; 033 criterios 21 y 23): en el mismo instante y rango, a) cada fila es un ingreso de R2 con la misma fecha, método, monto y número de operación,
// sin repetirse; b) `yape` es el Yape de R1 con `concepto=INSCRIPCION` menos el de las solicitudes que registró recepción, y lo mismo con la transferencia (si todas
// fueron en línea, son iguales); c) ninguna fila está también en R8. `totales` se suma con `Decimal`.

const RANGO = 'desde=2026-11-01&hasta=2026-11-11';

interface MontosR1 {
  yape: string;
  transferencia: string;
}
interface CobroR2 {
  fecha: string;
  metodo: string;
  monto: string;
  numeroOperacion: string | null;
}

describe('044: el reporte cuadra con la caja (criterio 8)', () => {
  let ctx: App044;
  let e: EscenarioPagos;
  let cookie: string;
  let enLinea: InscripcionSembrada[];
  let deRecepcion: InscripcionSembrada[];

  beforeAll(async () => {
    ctx = await crearApp044();
    e = await crearEscenarioDePagos();
    cookie = cookiesDePagos(e, AHORA_033).admin;
    const hoy = await abrirCaja044(e.A.id, e.adminA.id, '2026-11-11');
    const del5 = await abrirCaja044(e.A.id, e.secretariaA.id, '2026-11-05');
    const recepcion = e.secretariaA.id;
    const academia = { academiaId: e.A.id, planId: e.plan.id };
    const temprano = enLima('2026-11-05', '08:00');
    enLinea = await sembrarInscripciones(academia, [
      { caja: hoy, monto: '100.10' },
      { caja: hoy, monto: '100.20', metodo: 'TRANSFERENCIA' },
      { caja: hoy, monto: '50.20', enviadoPor: recepcion, rechazadoAntes: {}, rechazadoPor: recepcion },
      { caja: del5, monto: '20.20', metodo: 'TRANSFERENCIA', enviadoEn: temprano },
      { caja: del5, monto: '0.10', enviadoEn: temprano },
    ]);
    deRecepcion = await sembrarInscripciones(academia, [
      { caja: hoy, monto: '70.30', registradaPor: recepcion, enviadoPor: recepcion },
      { caja: hoy, monto: '60.40', metodo: 'TRANSFERENCIA', registradaPor: recepcion },
    ]);
    await sembrarInscripciones(academia, [
      { caja: hoy, monto: '40.00', metodo: 'EFECTIVO' },
      { caja: hoy, monto: '30.00', renovacion: true },
      { monto: '45.00', situacion: 'PENDIENTE' },
      { monto: '55.00', situacion: 'RECHAZADA', rechazadoPor: recepcion },
    ]);
  });
  beforeEach(() => {
    exigirRutasDe044(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const reporte = async (consulta: string) => reporteDe(await ctx.http.get(rutaJson(consulta), cookie));
  const ingresosDeInscripcion = async (consulta: string): Promise<MontosR1> => {
    const cuerpo = cuerpoJson(
      await ctx.http.get(rutaDe('ingresos', undefined, `${consulta}&concepto=INSCRIPCION`), cookie),
    );
    return (cuerpo['ingresos'] as { total: MontosR1 }).total;
  };
  const sumaDe = (filas: readonly InscripcionSembrada[], metodo: string) =>
    sumarMontos('0.00', ...filas.filter((f) => f.metodo === metodo).map((f) => f.monto));

  it('criterio 8: la cantidad y los totales por método son exactos (con decimales) y solo suman las inscripciones en línea', async () => {
    const r = await reporte(RANGO);

    expect(numerosDe(r)).toEqual(numerosEsperados(enLinea));
    expect(r.totales).toEqual({ cantidad: 5, yape: '150.40', transferencia: '120.40', monto: '270.80' });
  });

  it('criterio 8 a: cada fila es un ingreso de R2 con la misma fecha, método, monto y número de operación, sin repetirse', async () => {
    const r = await reporte(RANGO);
    const cobros = cuerpoJson(await ctx.http.get(rutaDe('ingresos-diarios', undefined, RANGO), cookie))[
      'cobros'
    ] as CobroR2[];

    for (const fila of r.inscripciones) {
      const iguales = cobros.filter(
        (c) =>
          c.fecha === fila.fecha &&
          c.metodo === fila.metodo &&
          c.monto === fila.monto &&
          c.numeroOperacion === fila.numeroOperacion,
      );
      expect(iguales, `la operación ${fila.numeroOperacion} en R2`).toHaveLength(1);
    }
    expect(new Set(r.inscripciones.map((f) => f.numeroOperacion)).size).toBe(r.inscripciones.length);
  });

  it('criterio 8 b: yape y transferencia son los de R1 con concepto=INSCRIPCION menos los de recepción; si todas fueron en línea, son iguales', async () => {
    const r = await reporte(RANGO);
    const r1 = await ingresosDeInscripcion(RANGO);

    for (const [clave, metodo] of [
      ['yape', 'YAPE'],
      ['transferencia', 'TRANSFERENCIA'],
    ] as const) {
      expect(r.totales[clave], clave).toBe(montoTexto(centimos(r1[clave]) - centimos(sumaDe(deRecepcion, metodo))));
    }

    const soloEnLinea = 'desde=2026-11-05&hasta=2026-11-05';
    const delDia = await reporte(soloEnLinea);
    const r1DelDia = await ingresosDeInscripcion(soloEnLinea);
    expect(delDia.totales.cantidad).toBe(2);
    expect([delDia.totales.yape, delDia.totales.transferencia]).toEqual([r1DelDia.yape, r1DelDia.transferencia]);
  });

  it('criterio 8 c: ninguna fila está también en R8 (pendientes y rechazados)', async () => {
    const r = await reporte(RANGO);
    const enR8 = (
      cuerpoJson(await ctx.http.get(rutaDe('pagos-yape-transferencia', undefined, RANGO), cookie))['pagos'] as {
        numeroOperacion: string;
      }[]
    ).map((p) => p.numeroOperacion);

    expect(enR8.length, 'hay un pendiente y dos rechazados en R8').toBe(3);
    expect(numerosDe(r).filter((numero) => enR8.includes(numero))).toEqual([]);
  });
});
