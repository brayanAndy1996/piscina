// spec: 033-reportes-dinero (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearIngresoDePrueba, enLima, HOY, type Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { extraerTextoPdf } from '../../utilidades/pdf';
import {
  type AppReportes,
  AHORA_033,
  crearAppReportes,
  cuerpoJson,
  egresosDe,
  exigirRutasDeReportes,
  filasDeDatos,
  hojaDe,
  ingresosDe,
  leerExcel,
  montosDe,
  movimientosVisibles,
  NOMBRES_DE_A,
  NOMBRES_DE_B,
  RANGO_DE_NOVIEMBRE,
  type ReportesSembrados,
  rutaDe,
  sembrarReportes,
  textoDelLibro,
} from '../../utilidades/reportes';
import {
  comprobarR1,
  comprobarR2,
  comprobarR3,
  type PersonasPorId,
  personasDeEscenario,
} from '../../utilidades/reportes-comprobaciones';

// Criterio 5 (crítico, D-23): cada academia ve solo lo suyo. A y B se siembran de modo que cada cifra de B es distinta de cero y de la de A (cajas abiertas y cerradas con ingresos por los tres métodos, egresos, ajustes, un código con
// el mismo texto en las dos academias): AD recibe solo cifras y filas de A y ADB solo las de B, en JSON y en los archivos. Un `planId`, `personaId` o `codigo` de B usado por AD da el reporte de A con ese filtro: sin filas y en cero,
// igual que un id que no existe (ni un 404 ni un 400 que delate que existe en otra academia). Agregar datos en B entre dos lecturas de AD no cambia nada de lo de AD.
// Lecturas elegidas: (1) «exactamente las cifras» es la igualdad de cada reporte con el modelo de referencia de `utilidades/reportes.ts` (céntimos enteros, calculado aparte a partir de lo sembrado); (2) con «ahora» el 11/11/2026
// a las 10:00 de Lima el rango del mes es del 01 al 11 de noviembre; (3) ninguna respuesta de A contiene un id, un DNI, un nombre ni un código solo de B, ni al revés; (4) los archivos se leen con el generador real: el Excel con `exceljs` y
// el PDF con la utilidad de la 006b; (5) R8, R9 y R14 son de la 033b.

describe('cada academia ve solo lo suyo en los reportes de dinero (criterio 5)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let sembrado: ReportesSembrados;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let personas: PersonasPorId;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    sembrado = await sembrarReportes(e);
    cookies = cookiesDePagos(e, AHORA_033);
    personas = personasDeEscenario(e);
  });
  beforeEach(() => {
    exigirRutasDeReportes(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const rango = { desde: '2026-11-01', hasta: HOY };
  const sinFiltros = (cuerpo: Objeto): Objeto => ({ ...cuerpo, filtros: null });

  it('el escenario es válido: cada cifra de B es distinta de cero y distinta de la de A', () => {
    const deA = montosDe(ingresosDe(movimientosVisibles(sembrado.A, rango)));
    const deB = montosDe(ingresosDe(movimientosVisibles(sembrado.B, rango)));
    const egresosA = montosDe(egresosDe(movimientosVisibles(sembrado.A, rango)));
    const egresosB = montosDe(egresosDe(movimientosVisibles(sembrado.B, rango)));

    for (const [campo, valorB, valorA] of [
      ['efectivo', deB.efectivo, deA.efectivo],
      ['yape', deB.yape, deA.yape],
      ['transferencia', deB.transferencia, deA.transferencia],
      ['total', deB.total, deA.total],
      ['cantidad', deB.cantidad, deA.cantidad],
      ['egresos', egresosB.total, egresosA.total],
    ] as const) {
      expect(valorB, `la cifra ${campo} de B`).not.toBe('0.00');
      expect(valorB, `la cifra ${campo} de B`).not.toBe(0);
      expect(valorB, `la cifra ${campo} de B es igual a la de A`).not.toBe(valorA);
    }
  });

  it('criterio 5: el administrador de A recibe exactamente lo de A en R1, R2 y R3, y el de B exactamente lo de B', async () => {
    for (const [cookie, academia] of [
      [cookies.admin, sembrado.A],
      [cookies.adminB, sembrado.B],
    ] as const) {
      const r1 = await ctx.http.get(rutaDe('ingresos', undefined, RANGO_DE_NOVIEMBRE), cookie);
      const r2 = await ctx.http.get(rutaDe('ingresos-diarios', undefined, RANGO_DE_NOVIEMBRE), cookie);
      const r3 = await ctx.http.get(rutaDe('cierres-caja', undefined, RANGO_DE_NOVIEMBRE), cookie);

      comprobarR1(cuerpoJson(r1), academia, rango, 'TODO');
      comprobarR2(cuerpoJson(r2), academia, rango, 'TODO', personas);
      comprobarR3(cuerpoJson(r3), academia, rango, 'TODO', personas);
    }
  });

  it('criterio 5: un rango que incluye el último día de octubre suma la caja de octubre de A y nada de B', async () => {
    const mas = { desde: '2026-10-31', hasta: HOY };

    const deA = await ctx.http.get(
      rutaDe('ingresos', undefined, `desde=${mas.desde}&hasta=${mas.hasta}`),
      cookies.admin,
    );
    const deB = await ctx.http.get(
      rutaDe('ingresos', undefined, `desde=${mas.desde}&hasta=${mas.hasta}`),
      cookies.adminB,
    );

    comprobarR1(cuerpoJson(deA), sembrado.A, mas, 'TODO');
    comprobarR1(cuerpoJson(deB), sembrado.B, mas, 'TODO');
  });

  it('criterio 5: el segundo administrador de A ve exactamente lo mismo que el primero (la respuesta es de la academia, no de quien pide)', async () => {
    for (const reporte of ['ingresos', 'ingresos-diarios', 'cierres-caja']) {
      const primero = await ctx.http.get(rutaDe(reporte, undefined, RANGO_DE_NOVIEMBRE), cookies.admin);
      const segundo = await ctx.http.get(rutaDe(reporte, undefined, RANGO_DE_NOVIEMBRE), cookies.admin2);

      expect(segundo.status, segundo.texto.slice(0, 200)).toBe(200);
      expect(segundo.body, reporte).toEqual(primero.body);
    }
  });

  it('criterio 5: ninguna respuesta JSON de A contiene un identificador, un DNI, un nombre ni un código de B, y al revés', async () => {
    const rutas = [
      ...['ingresos', 'ingresos-diarios', 'cierres-caja'].map((r) => rutaDe(r, undefined, RANGO_DE_NOVIEMBRE)),
      rutaDe('opciones'),
    ];
    for (const ruta of rutas) {
      const deA = await ctx.http.get(ruta, cookies.admin);
      const deB = await ctx.http.get(ruta, cookies.adminB);

      expect(deA.status, ruta).toBe(200);
      expect(deB.status, ruta).toBe(200);
      for (const huella of [...sembrado.B.huellas, ...NOMBRES_DE_B, e.planB.id])
        expect(deA.texto, `una huella de B (${huella}) en ${ruta} de A`).not.toContain(huella);
      for (const huella of [...sembrado.A.huellas, ...NOMBRES_DE_A, e.plan.id])
        expect(deB.texto, `una huella de A (${huella}) en ${ruta} de B`).not.toContain(huella);
    }
  });

  it('criterio 5: el Excel y el PDF de cada academia traen solo lo suyo: ni un nombre, ni un DNI, ni un código, ni una cifra de la otra', async () => {
    for (const [cookie, propia, ajena, nombreDeLaAcademia] of [
      [cookies.admin, sembrado.A, [...sembrado.B.huellas, ...NOMBRES_DE_B], 'Academia A'],
      [cookies.adminB, sembrado.B, [...sembrado.A.huellas, ...NOMBRES_DE_A], 'Academia B'],
    ] as const) {
      for (const reporte of ['ingresos', 'ingresos-diarios', 'cierres-caja']) {
        const excel = await ctx.http.get(rutaDe(reporte, 'xlsx', RANGO_DE_NOVIEMBRE), cookie);
        const pdf = await ctx.http.get(rutaDe(reporte, 'pdf', RANGO_DE_NOVIEMBRE), cookie);

        expect(excel.status, `${reporte}.xlsx: ${excel.texto.slice(0, 200)}`).toBe(200);
        expect(pdf.status, `${reporte}.pdf: ${pdf.texto.slice(0, 200)}`).toBe(200);
        const textoDelExcel = textoDelLibro(await leerExcel(excel.cuerpo));
        const textoDelPdf = extraerTextoPdf(pdf.cuerpo).texto;
        expect(textoDelExcel, `${reporte}.xlsx`).toContain(nombreDeLaAcademia);
        expect(textoDelPdf, `${reporte}.pdf`).toContain(nombreDeLaAcademia);
        for (const huella of ajena) {
          expect(textoDelExcel, `${reporte}.xlsx de ${nombreDeLaAcademia}: ${huella}`).not.toContain(huella);
          expect(textoDelPdf, `${reporte}.pdf de ${nombreDeLaAcademia}: ${huella}`).not.toContain(huella);
        }
      }
      expect(propia.academiaId).toBeTruthy();
    }
  });

  describe('un id, una persona o un código de otra academia usados como filtro', () => {
    it('criterio 5: planId, personaId y codigo de B usados por el administrador de A dan 200 en cero en R1, igual que un id que no existe, sin delatar que existen en B', async () => {
      const inexistente = '5c1e4a3b-0a65-4d7e-9f0c-2b8f6b6f1a11';
      const casos: [string, string, boolean][] = [
        [`planId=${e.planB.id}`, `planId=${inexistente}`, true],
        [`personaId=${e.adminB.id}`, `personaId=${inexistente}`, false],
        [`personaId=${e.secretariaB.id}`, `personaId=${inexistente}`, false],
        ['codigo=SOLOENB26', 'codigo=NOEXISTE99', true],
      ];

      for (const [deB, inventado, anulaEgresos] of casos) {
        const conDeB = await ctx.http.get(rutaDe('ingresos', undefined, `${RANGO_DE_NOVIEMBRE}&${deB}`), cookies.admin);
        const conInventado = await ctx.http.get(
          rutaDe('ingresos', undefined, `${RANGO_DE_NOVIEMBRE}&${inventado}`),
          cookies.admin,
        );

        expect(conDeB.status, `${deB}: ${conDeB.texto.slice(0, 200)}`).toBe(200);
        expect(conInventado.status, `${inventado}: ${conInventado.texto.slice(0, 200)}`).toBe(200);
        const cuerpo = conDeB.body as Objeto;
        expect((cuerpo['ingresos'] as Objeto)['total'], deB).toEqual({
          efectivo: '0.00',
          yape: '0.00',
          transferencia: '0.00',
          total: '0.00',
          cantidad: 0,
        });
        if (anulaEgresos) {
          expect([cuerpo['egresos'], cuerpo['neto']], `${deB}: con este filtro los egresos no aplican`).toEqual([
            null,
            null,
          ]);
        } else {
          expect(cuerpo['neto'], deB).toBe('0.00');
        }
        expect({ ...cuerpo, filtros: null }, `${deB} responde como un id que no existe`).toEqual({
          ...(conInventado.body as Objeto),
          filtros: null,
        });
        for (const huella of [...sembrado.B.huellas, ...NOMBRES_DE_B]) expect(conDeB.texto).not.toContain(huella);
      }
    });

    it('criterio 5: personaId de B (o inexistente) en R2 y en R3 da 200 con listas vacías y totales en cero, igual que un id que no existe', async () => {
      const inexistente = '5c1e4a3b-0a65-4d7e-9f0c-2b8f6b6f1a11';

      for (const reporte of ['ingresos-diarios', 'cierres-caja']) {
        const deB = await ctx.http.get(
          rutaDe(reporte, undefined, `${RANGO_DE_NOVIEMBRE}&personaId=${e.adminB.id}`),
          cookies.admin,
        );
        const inventado = await ctx.http.get(
          rutaDe(reporte, undefined, `${RANGO_DE_NOVIEMBRE}&personaId=${inexistente}`),
          cookies.admin,
        );

        expect(deB.status, `${reporte}: ${deB.texto.slice(0, 200)}`).toBe(200);
        const cuerpo = deB.body as Objeto;
        expect(cuerpo[reporte === 'ingresos-diarios' ? 'cobros' : 'cajas'], reporte).toEqual([]);
        expect(sinFiltros(cuerpo), reporte).toEqual(sinFiltros(inventado.body as Objeto));
        for (const huella of [...sembrado.B.huellas, ...NOMBRES_DE_B]) expect(deB.texto).not.toContain(huella);
      }
    });

    it('criterio 5: el código VERANO26 existe en A y en B con distinta regla: cada administrador ve en R1 solo el ingreso con el código de su academia, escrito con mayúsculas, minúsculas o espacios', async () => {
      for (const texto of ['VERANO26', 'verano26', '%20verano26%20']) {
        const deA = await ctx.http.get(
          rutaDe('ingresos', undefined, `${RANGO_DE_NOVIEMBRE}&codigo=${texto}`),
          cookies.admin,
        );
        const deB = await ctx.http.get(
          rutaDe('ingresos', undefined, `${RANGO_DE_NOVIEMBRE}&codigo=${texto}`),
          cookies.adminB,
        );

        const cuerpoA = cuerpoJson(deA);
        const cuerpoB = cuerpoJson(deB);
        expect((cuerpoA['ingresos'] as Objeto)['total'], texto).toMatchObject({ total: '108.00', cantidad: 1 });
        expect((cuerpoB['ingresos'] as Objeto)['total'], texto).toMatchObject({ total: '96.00', cantidad: 1 });
        expect(cuerpoA['descuentos'], texto).toEqual({
          cantidad: 1,
          totalSinDescuento: '120.00',
          montoDescontado: '12.00',
          totalCobrado: '108.00',
        });
        expect(cuerpoB['descuentos'], texto).toEqual({
          cantidad: 1,
          totalSinDescuento: '120.00',
          montoDescontado: '24.00',
          totalCobrado: '96.00',
        });
        expect([cuerpoA['egresos'], cuerpoA['neto']], 'con un código los egresos no aplican').toEqual([null, null]);
      }
    });
  });

  // Este bloque va al final: cambia los datos de B.
  describe('lo que pasa en B no cambia lo de A', () => {
    it('criterio 5: agregar en B un cobro en Yape y una caja entre dos lecturas del administrador de A no cambia nada de lo que recibe (JSON y archivos), y sí cambia lo de B', async () => {
      const rutas = ['ingresos', 'ingresos-diarios', 'cierres-caja'].map((r) =>
        rutaDe(r, undefined, RANGO_DE_NOVIEMBRE),
      );
      const antesA = await Promise.all(rutas.map((ruta) => ctx.http.get(ruta, cookies.admin)));
      const antesB = await Promise.all(rutas.map((ruta) => ctx.http.get(ruta, cookies.adminB)));
      const excelAntes = textoDelLibro(
        await leerExcel(
          (await ctx.http.get(rutaDe('ingresos-diarios', 'xlsx', RANGO_DE_NOVIEMBRE), cookies.admin)).cuerpo,
        ),
      );

      await crearIngresoDePrueba(e.B.id, sembrado.B.cajas['BHOY']?.id as string, e.adminB.id, sembrado.B.alumno.id, {
        monto: '500.00',
        metodo: 'YAPE',
        concepto: 'MENSUALIDAD',
        numero: 6,
        registrado_en: enLima(HOY, '09:50'),
      });

      const despuesA = await Promise.all(rutas.map((ruta) => ctx.http.get(ruta, cookies.admin)));
      const despuesB = await Promise.all(rutas.map((ruta) => ctx.http.get(ruta, cookies.adminB)));
      const excelDespues = await ctx.http.get(rutaDe('ingresos-diarios', 'xlsx', RANGO_DE_NOVIEMBRE), cookies.admin);

      for (const [i, ruta] of rutas.entries()) {
        expect(despuesA[i]?.status, ruta).toBe(200);
        expect(despuesA[i]?.body, `${ruta} de A no cambia`).toEqual(antesA[i]?.body);
      }
      expect(textoDelLibro(await leerExcel(excelDespues.cuerpo))).toBe(excelAntes);
      // Control: lo agregado sí se nota en B (si no, la prueba no probaría nada).
      expect(despuesB[0]?.body).not.toEqual(antesB[0]?.body);
      expect(despuesB[1]?.texto).toContain('500.00');
      expect(filasDeDatos(hojaDe(await leerExcel(excelDespues.cuerpo), 'Cobros')).length).toBeGreaterThan(0);
    });
  });
});
