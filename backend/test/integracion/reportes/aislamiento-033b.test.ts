// spec: 033-reportes-dinero (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterios 7, 12 y 13; D-43 puntos 11 y 13, aprobada por Bryan el 23/12/2026): R9 son los ajustes de monto en lugar de los códigos.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAlumnoDeCaja, type Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { extraerTextoPdf } from '../../utilidades/pdf';
import {
  type AppReportes,
  AHORA_033,
  crearAppReportes,
  cuerpoJson,
  ingreso,
  leerExcel,
  rutaDe,
  sembrarCajasDe,
  textoDelLibro,
} from '../../utilidades/reportes';
import {
  comprobarExcelDe033b,
  comprobarR14,
  comprobarR8,
  comprobarR9,
  comprobarR9EnCero,
  porPersonaEsperadoR9,
  totalesEsperadosR9,
  consultaDe033b,
  exigirRutasDe033b,
  NOMBRES_DE_A_033B,
  NOMBRES_DE_B_033B,
  RANGO_DE_DIAS_033B,
  RANGO_DE_MESES_033B,
  REPORTES_033B,
  sembrar033b,
  sembrarPagoPendienteDeB,
  type Sembrado033b,
} from '../../utilidades/reportes-033b';
import { sembrarPagoExterno } from '../../utilidades/pagos-entrenadores';

// Criterio 5 (crítico, D-23) para R8, R9 y R14: cada academia ve solo lo suyo. A y B se siembran de modo que cada cifra de B es distinta de cero y de la de A, con sus propios ajustes de monto (quién y por qué).
// AD recibe solo cifras y filas de A y ADB solo las de B, en JSON y en los archivos. Un `ajustadoPorId` o un `entrenadorId` de B usado por AD da el reporte de A con ese filtro: sin filas y en cero, igual que un valor que no existe
// (ni un 404 ni un 400 que delate que existe en otra academia). Agregar datos en B entre dos lecturas de AD no cambia nada de lo de AD.
// Lecturas elegidas: (1) «exactamente las cifras» es la igualdad de cada reporte con el modelo de referencia de `utilidades/reportes-033b.ts` (céntimos enteros, calculado aparte de lo sembrado); (2) con «ahora» el 11/11/2026 el
// rango de días es del 01 al 11 de noviembre y el de meses, de septiembre a noviembre; (3) ninguna respuesta de A contiene un id, un DNI, un nombre ni un motivo solo de B, ni al revés;
// (4) un filtro de B usado en A se trata como un valor que no existe: `filtros` es `null` (criterio 15); (5) los archivos se leen con el generador real.

describe('cada academia ve solo lo suyo en R8, R9 y R14 (criterio 5)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let sembrado: Sembrado033b;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    sembrado = await sembrar033b(e);
    cookies = cookiesDePagos(e, AHORA_033);
  });
  beforeEach(() => {
    exigirRutasDe033b(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const dias = { desde: '2026-11-01', hasta: '2026-11-11' };
  const meses = { desde: '2026-09', hasta: '2026-11' };

  it('el escenario es válido: A y B tienen ajustes distintos, de su administrador y de su secretaria', () => {
    expect(totalesEsperadosR9(sembrado.A, dias)).toEqual({
      cantidad: 4,
      montoCalculado: '480.00',
      rebajas: '56.00',
      recargos: '10.00',
      montoCobrado: '434.00',
    });
    expect(totalesEsperadosR9(sembrado.B, dias)).toEqual({
      cantidad: 2,
      montoCalculado: '240.00',
      rebajas: '54.00',
      recargos: '0.00',
      montoCobrado: '186.00',
    });
    expect(porPersonaEsperadoR9(sembrado.A, dias)).toHaveLength(2);
    expect(porPersonaEsperadoR9(sembrado.B, dias)).toHaveLength(2);
  });

  it('criterio 5: el administrador de A recibe exactamente lo de A en R8, R9 y R14, y el de B exactamente lo de B', async () => {
    for (const [cookie, academia] of [
      [cookies.admin, sembrado.A],
      [cookies.adminB, sembrado.B],
    ] as const) {
      const r8 = await ctx.http.get(rutaDe('pagos-yape-transferencia', undefined, RANGO_DE_DIAS_033B), cookie);
      const r9 = await ctx.http.get(rutaDe('ajustes-de-monto', undefined, RANGO_DE_DIAS_033B), cookie);
      const r14 = await ctx.http.get(rutaDe('pagos-entrenadores', undefined, RANGO_DE_MESES_033B), cookie);

      comprobarR8(cuerpoJson(r8), academia, dias, 'TODO');
      comprobarR9(cuerpoJson(r9), academia, dias, 'TODO');
      comprobarR14(cuerpoJson(r14), academia, meses);
    }
  });

  it('criterio 5: el `ajustadoPorId` de cada persona trae solo sus ajustes, dentro de su academia', async () => {
    for (const [cookie, academia, quien] of [
      [cookies.admin, sembrado.A, e.secretariaA.id],
      [cookies.adminB, sembrado.B, e.adminB.id],
    ] as const) {
      const respuesta = await ctx.http.get(
        rutaDe('ajustes-de-monto', undefined, `${RANGO_DE_DIAS_033B}&ajustadoPorId=${quien}`),
        cookie,
      );

      comprobarR9(cuerpoJson(respuesta), academia, { ...dias, ajustadoPorId: quien }, 'TODO');
      expect((respuesta.body?.['cobros'] as Objeto[]).length).toBeGreaterThan(0);
    }
  });

  it('criterio 5: un `ajustadoPorId` de B, usado por AD de A, da R9 de A en cero con ese filtro (200, ni 404 ni 400), igual que un id que no existe en ninguna academia', async () => {
    for (const id of [e.adminB.id, e.secretariaB.id, 'f3a1c9d0-2b4e-4c6a-9a1d-0e7f5b8c2d11']) {
      const respuesta = await ctx.http.get(
        rutaDe('ajustes-de-monto', undefined, `${RANGO_DE_DIAS_033B}&ajustadoPorId=${id}`),
        cookies.admin,
      );

      expect(respuesta.status, `${id}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      comprobarR9EnCero(respuesta.body, id);
      expect(
        respuesta.body?.['filtros'],
        'alguien que no existe en la academia no se devuelve (criterio 15)',
      ).toBeNull();
      expect(respuesta.texto).not.toContain('solo en B');
    }
  });

  it('criterio 5: un entrenadorId de B usado por AD de A da R14 de A en cero (200, ni 404 ni 400), igual que uno inventado', async () => {
    const deB = Object.values(sembrado.B.entrenadores)[0] as { id: string };
    for (const id of [deB.id, 'f3a1c9d0-2b4e-4c6a-9a1d-0e7f5b8c2d11']) {
      const respuesta = await ctx.http.get(
        rutaDe('pagos-entrenadores', undefined, `${RANGO_DE_MESES_033B}&entrenadorId=${id}`),
        cookies.admin,
      );

      expect(respuesta.status, `${id}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      const cuerpo = respuesta.body as Objeto;
      expect(cuerpo['pagos']).toEqual([]);
      expect(cuerpo['porEntrenador']).toEqual([]);
      expect(cuerpo['totales']).toMatchObject({ cantidad: 0, monto: '0.00' });
      expect(cuerpo['filtros'], 'un entrenador que no existe en la academia no se devuelve (criterio 15)').toBeNull();
      expect(respuesta.texto).not.toContain('Tapia');
    }
  });

  it('criterio 5: el filtro de entrenador con uno de A trae solo sus pagos (R14 por entrenador)', async () => {
    const entrenador = sembrado.A.entrenadores['ent1'] as { id: string };

    const respuesta = await ctx.http.get(
      rutaDe('pagos-entrenadores', undefined, `${RANGO_DE_MESES_033B}&entrenadorId=${entrenador.id}`),
      cookies.admin,
    );

    comprobarR14(cuerpoJson(respuesta), sembrado.A, { ...meses, entrenadorId: entrenador.id });
    expect((respuesta.body?.['pagos'] as Objeto[]).length).toBe(3);
  });

  it('criterio 5: el segundo administrador de A ve exactamente lo mismo que el primero (la respuesta es de la academia, no de quien pide)', async () => {
    for (const reporte of REPORTES_033B) {
      const primero = await ctx.http.get(rutaDe(reporte, undefined, consultaDe033b(reporte)), cookies.admin);
      const segundo = await ctx.http.get(rutaDe(reporte, undefined, consultaDe033b(reporte)), cookies.admin2);

      expect(segundo.status, segundo.texto.slice(0, 200)).toBe(200);
      expect(segundo.body, reporte).toEqual(primero.body);
    }
  });

  it('criterio 5: ninguna respuesta JSON de A contiene un identificador, un DNI, un nombre ni un código de B, y al revés', async () => {
    for (const reporte of REPORTES_033B) {
      const ruta = rutaDe(reporte, undefined, consultaDe033b(reporte));
      const deA = await ctx.http.get(ruta, cookies.admin);
      const deB = await ctx.http.get(ruta, cookies.adminB);

      expect(deA.status, ruta).toBe(200);
      expect(deB.status, ruta).toBe(200);
      for (const huella of [...sembrado.B.huellas, ...NOMBRES_DE_B_033B, e.planB.id])
        expect(deA.texto, `una huella de B (${huella}) en ${reporte} de A`).not.toContain(huella);
      for (const huella of [...sembrado.A.huellas, ...NOMBRES_DE_A_033B])
        expect(deB.texto, `una huella de A (${huella}) en ${reporte} de B`).not.toContain(huella);
    }
  });

  it.each(REPORTES_033B)(
    'criterio 5: el Excel y el PDF de «%s» de A no traen nada de B, y los de B nada de A; cada Excel coincide con el JSON de su academia',
    async (reporte) => {
      const ruta = (formato: 'xlsx' | 'pdf') => rutaDe(reporte, formato, consultaDe033b(reporte));
      for (const [cookie, propia, ajena, nombresAjenos, huellasAjenas] of [
        [cookies.admin, 'A', 'B', NOMBRES_DE_B_033B, sembrado.B.huellas],
        [cookies.adminB, 'B', 'A', NOMBRES_DE_A_033B, sembrado.A.huellas],
      ] as const) {
        const json = cuerpoJson(await ctx.http.get(rutaDe(reporte, undefined, consultaDe033b(reporte)), cookie));
        const excel = await ctx.http.get(ruta('xlsx'), cookie);
        const pdf = await ctx.http.get(ruta('pdf'), cookie);

        expect(excel.status, `${reporte}.xlsx de ${propia}: ${excel.texto.slice(0, 200)}`).toBe(200);
        expect(pdf.status, `${reporte}.pdf de ${propia}: ${pdf.texto.slice(0, 200)}`).toBe(200);
        const libro = await leerExcel(excel.cuerpo);
        comprobarExcelDe033b(reporte, libro, json);
        const textos = [textoDelLibro(libro), extraerTextoPdf(pdf.cuerpo).texto];
        for (const texto of textos) {
          for (const huella of [...huellasAjenas, ...nombresAjenos])
            expect(texto, `una huella de ${ajena} (${huella}) en el archivo de ${propia}`).not.toContain(huella);
        }
      }
    },
  );

  it('criterio 5: agregar datos en B entre dos lecturas de AD (un pago pendiente, un cobro con ajuste y un pago a un entrenador) no cambia nada de lo de AD, y sí cambia lo de ADB', async () => {
    const lecturas = async (cookie: string) =>
      Promise.all(
        REPORTES_033B.map(
          async (reporte) => (await ctx.http.get(rutaDe(reporte, undefined, consultaDe033b(reporte)), cookie)).body,
        ),
      );
    const antesDeA = await lecturas(cookies.admin);
    const antesDeB = await lecturas(cookies.adminB);

    await sembrarPagoPendienteDeB(e, 'ya-00-8999', '66.00');
    const alumnoNuevo = await crearAlumnoDeCaja(e.B.id, 'Cajero', 'Del bazar');
    await sembrarCajasDe(e.B.id, alumnoNuevo, [
      {
        clave: 'BN2',
        persona: e.adminB.id,
        fecha: '2026-11-09',
        abiertaA: '08:00',
        ingresos: [ingreso('96.00', 'EFECTIVO', 'MENSUALIDAD', { por: e.adminB, motivo: 'Otra rebaja solo en B' })],
        cierre: { por: e.adminB.id },
      },
    ]);
    const entrenadorDeB = Object.values(sembrado.B.entrenadores)[0] as { id: string };
    await sembrarPagoExterno(e.B.id, entrenadorDeB.id, e.adminB.id, { monto: '777.00', concepto: 'Otro sueldo de B' });
    const despuesDeA = await lecturas(cookies.admin);
    const despuesDeB = await lecturas(cookies.adminB);

    expect(despuesDeA, 'lo de A no cambia').toEqual(antesDeA);
    for (const [i, reporte] of REPORTES_033B.entries())
      expect(despuesDeB[i], `lo de B sí cambia en ${reporte}`).not.toEqual(antesDeB[i]);
  });
});
