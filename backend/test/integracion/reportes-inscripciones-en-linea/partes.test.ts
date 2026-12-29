// spec: 044-reporte-inscripciones-en-linea (pruebas protegidas)
import * as contratos from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { codigoDe, GeneradorQueAnota, textoDeCelda } from '../../utilidades/reportes';
import {
  abrirCaja044,
  abrirLibro044,
  ACCION_DESCARGA,
  type App044,
  cerrarCaja044,
  crearApp044,
  exigirRutasDe044,
  filasCon,
  type InscripcionSembrada,
  reporteDe,
  rutaJson,
  rutaXlsx,
  sembrarEnCantidad,
} from './utilidades';

// Criterio 12 (crítico; P10): el archivo admite hasta 200 inscripciones; con 201, 422 `REPORTE_DEMASIADO_GRANDE` con `detalles.tope` 200, sin leer imágenes ni armar nada.
// La respuesta JSON trae `archivos`: el rango pedido partido por fechas, sin huecos ni días repetidos, cada parte con la mayor cantidad que quepa en 200, y la suma es el total.
// Caso límite: un día que solo ya pasa de 200 queda en su propia parte, con su cantidad. «Ahora» es el 31/12/2026 a las 15:00 de Lima.
// Sembrado: diciembre, 150 el día 1, 60 el día 5 y 140 el día 10 (el ejemplo de la spec); noviembre, 1 el día 1, 201 el día 3 y 1 el día 7.

const AHORA = new Date('2026-12-31T20:00:00.000Z');

describe('044: las partes del archivo (criterio 12)', () => {
  let ctx: App044;
  let e: EscenarioPagos;
  let cookie: string;
  const porDia = new Map<string, InscripcionSembrada[]>();

  beforeAll(async () => {
    ctx = await crearApp044({ ahora: AHORA });
    e = await crearEscenarioDePagos();
    cookie = cookiesDePagos(e, AHORA).admin;
    for (const [fecha, cantidad] of [
      ['2026-11-01', 1],
      ['2026-11-03', 201],
      ['2026-11-07', 1],
      ['2026-12-01', 150],
      ['2026-12-05', 60],
      ['2026-12-10', 140],
    ] as const) {
      const caja = await abrirCaja044(e.A.id, e.adminA.id, fecha);
      porDia.set(fecha, await sembrarEnCantidad({ academiaId: e.A.id, planId: e.plan.id }, caja, cantidad));
      await cerrarCaja044(caja, new Date(`${fecha}T23:00:00.000Z`));
    }
  }, 90_000);
  beforeEach(() => {
    exigirRutasDe044(ctx.app);
    ctx.reloj.fijar(AHORA);
    ctx.almacen.restablecer();
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const leer = async (desde: string, hasta: string) =>
    reporteDe(await ctx.http.get(rutaJson(`desde=${desde}&hasta=${hasta}`), cookie));
  const descargar = (desde: string, hasta: string) => ctx.http.get(rutaXlsx(`desde=${desde}&hasta=${hasta}`), cookie);
  const parte = (desde: string, hasta: string, cantidad: number) => ({ desde, hasta, cantidad });
  const auditorias = () => leerAuditoriaDeAcademia(e.A.id, ACCION_DESCARGA);

  async function filasDelArchivo(desde: string, hasta: string, dias: readonly string[]): Promise<number> {
    const { hoja } = await abrirLibro044(await descargar(desde, hasta));
    let halladas = 0;
    const numeros = new Set<string>();
    hoja.eachRow((fila) => {
      fila.eachCell((celda) => numeros.add(textoDeCelda(celda.value)));
    });
    for (const dia of dias)
      for (const sembrada of porDia.get(dia) ?? []) if (numeros.has(sembrada.numeroOperacion)) halladas += 1;
    return halladas;
  }

  it('criterio 12: el tope del contrato es 200 inscripciones por archivo', () => {
    expect((contratos as Record<string, unknown>)['TOPE_DE_INSCRIPCIONES_POR_ARCHIVO']).toBe(200);
  });

  it('criterio 12: el ejemplo de la spec: del 01/12 al 31/12 salen dos partes, del 01 al 04 (150) y del 05 al 31 (200), y la suma es el total (la pantalla no tiene ese tope)', async () => {
    const reporte = await leer('2026-12-01', '2026-12-31');

    expect(reporte.archivos).toEqual([parte('2026-12-01', '2026-12-04', 150), parte('2026-12-05', '2026-12-31', 200)]);
    expect(reporte.inscripciones).toHaveLength(350);
    expect(reporte.totales.cantidad).toBe(350);
  });

  it('criterio 12: las partes cubren el rango pedido sin huecos ni días repetidos, con la mayor cantidad que quepa', async () => {
    expect((await leer('2026-12-02', '2026-12-31')).archivos).toEqual([parte('2026-12-02', '2026-12-31', 200)]);
    expect((await leer('2026-12-06', '2026-12-31')).archivos).toEqual([parte('2026-12-06', '2026-12-31', 140)]);
    expect((await leer('2026-12-01', '2026-12-05')).archivos).toEqual([
      parte('2026-12-01', '2026-12-04', 150),
      parte('2026-12-05', '2026-12-05', 60),
    ]);
    expect((await leer('2026-11-28', '2026-12-05')).archivos).toEqual([
      parte('2026-11-28', '2026-12-04', 150),
      parte('2026-12-05', '2026-12-05', 60),
    ]);
  });

  it('criterio 12: sin datos, una sola parte con 0', async () => {
    const reporte = await leer('2026-11-15', '2026-11-30');

    expect(reporte.archivos).toEqual([parte('2026-11-15', '2026-11-30', 0)]);
    expect(reporte.inscripciones).toEqual([]);
  });

  it('criterio 12: cada parte se descarga, también la de 200 justas, con todas sus filas y su auditoría con esa cantidad', async () => {
    const ya = new Set((await auditorias()).map((a) => a.id));

    expect(await filasDelArchivo('2026-12-01', '2026-12-04', ['2026-12-01'])).toBe(150);
    expect(await filasDelArchivo('2026-12-05', '2026-12-31', ['2026-12-05', '2026-12-10'])).toBe(200);

    // Con el reloj fijo las dos tienen la misma hora: se comparan sin contar el orden.
    const cantidades = (await auditorias())
      .filter((a) => !ya.has(a.id))
      .map((a) => (a.datos_despues as { cantidad: number }).cantidad);
    expect(cantidades.sort((x, y) => x - y)).toEqual([150, 200]);
  });

  it('criterio 12: con 201 o más, 422 REPORTE_DEMASIADO_GRANDE con detalles.tope 200, sin archivo, sin leer imágenes y sin auditar', async () => {
    const antes = (await auditorias()).length;

    for (const [desde, hasta] of [
      ['2026-12-01', '2026-12-31'],
      ['2026-11-03', '2026-11-03'],
    ] as const) {
      const respuesta = await descargar(desde, hasta);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([
        422,
        'REPORTE_DEMASIADO_GRANDE',
      ]);
      expect((respuesta.body?.['detalles'] as { tope?: number } | undefined)?.tope).toBe(200);
      expect(respuesta.headers.get('content-disposition')).toBeNull();
      expect(respuesta.cacheControl).toBe('no-store');
    }
    expect(ctx.almacen.lecturas).toEqual([]);
    expect((await auditorias()).length).toBe(antes);
  });

  it('caso límite: un día que solo pasa de 200 queda en su propia parte, con su cantidad', async () => {
    const reporte = await leer('2026-11-01', '2026-11-10');

    expect(reporte.archivos).toEqual([
      parte('2026-11-01', '2026-11-02', 1),
      parte('2026-11-03', '2026-11-06', 201),
      parte('2026-11-07', '2026-11-10', 1),
    ]);
    expect(reporte.inscripciones).toHaveLength(203);
    const { hoja } = await abrirLibro044(await descargar('2026-11-07', '2026-11-10'));
    const [sola] = porDia.get('2026-11-07') as [InscripcionSembrada];
    expect(filasCon(hoja, sola.numeroOperacion)).toHaveLength(1);
  });

  it('criterio 12: con más de 200 no se arma nada: el generador del Excel no se llama', async () => {
    const generador = new GeneradorQueAnota();
    const otra = await crearApp044({ ahora: AHORA, excel: generador });
    try {
      const respuesta = await otra.http.get(rutaXlsx('desde=2026-12-01&hasta=2026-12-31'), cookie);

      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(422);
      expect(generador.documentos).toEqual([]);
      expect(otra.almacen.lecturas).toEqual([]);
    } finally {
      await otra.cerrar();
    }
  });
});
