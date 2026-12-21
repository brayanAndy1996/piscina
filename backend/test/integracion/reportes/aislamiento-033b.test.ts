// spec: 033-reportes-dinero (pruebas protegidas)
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

// Criterio 5 (crítico, D-23) para R8, R9 y R14: cada academia ve solo lo suyo. A y B se siembran de modo que cada cifra de B es distinta de cero y de la de A, con **el mismo texto de código (`VERANO26`) en las dos academias**
// (al 15 % en A y al 20 % en B): AD recibe solo cifras y filas de A y ADB solo las de B, en JSON y en los archivos. Un `codigo` o un `entrenadorId` de B usado por AD da el reporte de A con ese filtro: sin filas y en cero, igual que
// un valor que no existe (ni un 404 ni un 400 que delate que existe en otra academia). Agregar datos en B entre dos lecturas de AD no cambia nada de lo de AD.
// Lecturas elegidas: (1) «exactamente las cifras» es la igualdad de cada reporte con el modelo de referencia de `utilidades/reportes-033b.ts` (céntimos enteros, calculado aparte de lo sembrado); (2) con «ahora» el 11/11/2026 el
// rango de días es del 01 al 11 de noviembre y el de meses, de septiembre a noviembre; (3) ninguna respuesta de A contiene un id, un DNI, un nombre ni un código solo de B, ni al revés (el código `VERANO26` está en las dos y
// no cuenta); (4) un filtro de B usado en A se trata como un valor que no existe: `filtros` es `null` (criterio 15); (5) los archivos se leen con el generador real.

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

  it('el escenario es válido: el texto VERANO26 está en las dos academias con otro valor, y hay otro código solo en B y otros dos entrenadores', () => {
    expect(Object.keys(sembrado.A.codigos).sort()).toEqual(['INVIERNO26', 'VERANO26']);
    expect(Object.keys(sembrado.B.codigos).sort()).toEqual(['SOLOENB26', 'VERANO26']);
    expect(sembrado.A.codigos['VERANO26']?.valor).toBe('15');
    expect(sembrado.B.codigos['VERANO26']?.valor).toBe('20');
    expect(sembrado.A.codigos['VERANO26']?.id).not.toBe(sembrado.B.codigos['VERANO26']?.id);
  });

  it('criterio 5: el administrador de A recibe exactamente lo de A en R8, R9 y R14, y el de B exactamente lo de B', async () => {
    for (const [cookie, academia] of [
      [cookies.admin, sembrado.A],
      [cookies.adminB, sembrado.B],
    ] as const) {
      const r8 = await ctx.http.get(rutaDe('pagos-yape-transferencia', undefined, RANGO_DE_DIAS_033B), cookie);
      const r9 = await ctx.http.get(rutaDe('descuentos', undefined, RANGO_DE_DIAS_033B), cookie);
      const r14 = await ctx.http.get(rutaDe('pagos-entrenadores', undefined, RANGO_DE_MESES_033B), cookie);

      comprobarR8(cuerpoJson(r8), academia, dias, 'TODO');
      comprobarR9(cuerpoJson(r9), academia, dias, 'TODO');
      comprobarR14(cuerpoJson(r14), academia, meses);
    }
  });

  it('criterio 5: con el mismo texto de código en las dos academias, R9 de A cuenta solo los usos de A (15 %) y R9 de B solo los de B (20 %), sin sumar ni mezclar', async () => {
    const deA = cuerpoJson(await ctx.http.get(rutaDe('descuentos', undefined, RANGO_DE_DIAS_033B), cookies.admin));
    const deB = cuerpoJson(await ctx.http.get(rutaDe('descuentos', undefined, RANGO_DE_DIAS_033B), cookies.adminB));

    const verano26DeA = (deA['codigos'] as Objeto[]).find((c) => c['codigo'] === 'VERANO26') as Objeto;
    const verano26DeB = (deB['codigos'] as Objeto[]).find((c) => c['codigo'] === 'VERANO26') as Objeto;
    expect([verano26DeA['usos'], verano26DeA['montoDescontado'], Number(verano26DeA['valor'])]).toEqual([
      2,
      '36.00',
      15,
    ]);
    expect([verano26DeB['usos'], verano26DeB['montoDescontado'], Number(verano26DeB['valor'])]).toEqual([
      1,
      '24.00',
      20,
    ]);
    expect((deA['codigos'] as Objeto[]).map((c) => c['codigo'])).toEqual(['INVIERNO26', 'VERANO26']);
    expect((deB['codigos'] as Objeto[]).map((c) => c['codigo'])).toEqual(['SOLOENB26', 'VERANO26']);
    expect(deA['totales']).toMatchObject({ usos: 3, montoDescontado: '56.00' });
    expect(deB['totales']).toMatchObject({ usos: 2, montoDescontado: '54.00' });
  });

  it('criterio 5: con `codigo=VERANO26` (o en minúsculas y con espacios) cada administrador recibe solo los usos de su academia', async () => {
    for (const texto of ['VERANO26', '%20verano26%20']) {
      const deA = await ctx.http.get(
        rutaDe('descuentos', undefined, `${RANGO_DE_DIAS_033B}&codigo=${texto}`),
        cookies.admin,
      );
      const deB = await ctx.http.get(
        rutaDe('descuentos', undefined, `${RANGO_DE_DIAS_033B}&codigo=${texto}`),
        cookies.adminB,
      );

      comprobarR9(cuerpoJson(deA), sembrado.A, { ...dias, codigo: 'VERANO26' }, 'TODO');
      comprobarR9(cuerpoJson(deB), sembrado.B, { ...dias, codigo: 'VERANO26' }, 'TODO');
      expect((deA.body?.['usos'] as Objeto[]).length).toBe(2);
      expect((deB.body?.['usos'] as Objeto[]).length).toBe(1);
    }
  });

  it('criterio 5: un código que solo existe en B, usado por AD de A, da R9 de A en cero con ese filtro (200, ni 404 ni 400), igual que un código que no existe en ninguna academia', async () => {
    for (const codigo of ['SOLOENB26', 'NOEXISTE99']) {
      const respuesta = await ctx.http.get(
        rutaDe('descuentos', undefined, `${RANGO_DE_DIAS_033B}&codigo=${codigo}`),
        cookies.admin,
      );

      expect(respuesta.status, `${codigo}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      const cuerpo = respuesta.body as Objeto;
      expect(cuerpo['usos']).toEqual([]);
      expect(cuerpo['codigos']).toEqual([]);
      expect(cuerpo['totales']).toEqual({
        usos: 0,
        totalSinDescuento: '0.00',
        montoDescontado: '0.00',
        totalCobrado: '0.00',
      });
      expect(cuerpo['filtros'], 'un código que no existe en la academia no se devuelve (criterio 15)').toBeNull();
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
      for (const huella of [...sembrado.A.huellas.filter((h) => h !== 'VERANO26'), ...NOMBRES_DE_A_033B])
        expect(deB.texto, `una huella de A (${huella}) en ${reporte} de B`).not.toContain(huella);
    }
  });

  it.each(REPORTES_033B)(
    'criterio 5: el Excel y el PDF de «%s» de A no traen nada de B, y los de B nada de A; cada Excel coincide con el JSON de su academia',
    async (reporte) => {
      const ruta = (formato: 'xlsx' | 'pdf') => rutaDe(reporte, formato, consultaDe033b(reporte));
      for (const [cookie, propia, ajena, nombresAjenos, huellasAjenas] of [
        [cookies.admin, 'A', 'B', NOMBRES_DE_B_033B, sembrado.B.huellas],
        [cookies.adminB, 'B', 'A', NOMBRES_DE_A_033B, sembrado.A.huellas.filter((h) => h !== 'VERANO26')],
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

  it('criterio 5: agregar datos en B entre dos lecturas de AD (un pago pendiente, un uso de VERANO26 y un pago a un entrenador) no cambia nada de lo de AD, y sí cambia lo de ADB', async () => {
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
        ingresos: [ingreso('96.00', 'EFECTIVO', 'MENSUALIDAD', sembrado.B.codigos['VERANO26'])],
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
