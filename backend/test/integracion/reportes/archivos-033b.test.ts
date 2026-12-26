// spec: 033-reportes-dinero (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterios 7 y 12; D-43 puntos 11 y 13, aprobada por Bryan el 23/12/2026): R9 es `ajustes-de-monto`, con las hojas «Por persona» y «Ajustes» y el filtro `ajustadoPorId`.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  type AppReportes,
  AHORA_033,
  crearAppReportes,
  cuerpoJson,
  exigirGeneradoresInyectables,
  GeneradorQueAnota,
  hojaDe,
  filasDeDatos,
  leerExcel,
  rutaDe,
  textoDelLibro,
} from '../../utilidades/reportes';
import { comprobarEncabezado } from '../../utilidades/reportes-comprobaciones';
import {
  comprobarExcelDe033b,
  consultaDe033b,
  exigirRutasDe033b,
  HOJAS_033B,
  RANGO_DE_DIAS_033B,
  RANGO_DE_MESES_033B,
  REPORTES_033B,
  sembrar033b,
  type Sembrado033b,
} from '../../utilidades/reportes-033b';

// Criterio 34 (crítico; RNF-11; montos que cuadran) y encabezado del criterio 33 para R8, R9 y R14: el Excel y el PDF salen de la misma respuesta validada del JSON (una sola lectura), con las hojas de la tabla del criterio 34
// (R8: «Pagos» y «Totales»; R9: «Por persona» y «Ajustes»; R14: «Pagos» y «Por entrenador»): leído el Excel con `exceljs`, cada fila y cada total coinciden con el JSON de la misma consulta en el mismo instante (montos como número
// igual al texto, fechas, nombres, estados y métodos en palabras), sin filas de más ni de menos; el PDF recibe el mismo documento.
// Lecturas elegidas: (1) el Excel se lee con el generador real y en los textos de las celdas se buscan nombres y palabras, no posiciones (el diseño de las columnas no está fijado): las filas se encuentran por su contenido y
// por sus montos; (2) «el mismo documento» se prueba con generadores falsos que anotan lo que reciben; (3) las descargas con filtros (`estado`, `ajustadoPorId`, `entrenadorId`) también coinciden con su JSON; (4) los archivos de la
// secretaria en R8 y los de otra academia se prueban en `secretaria-r8-033b` y `aislamiento-033b`.

describe('el Excel dice lo mismo que el JSON en R8, R9 y R14 (criterios 33 y 34)', () => {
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

  it.each(REPORTES_033B)(
    'criterio 34: el Excel de «%s» tiene sus hojas y coincide con su JSON fila por fila y total por total',
    async (reporte) => {
      const json = cuerpoJson(await ctx.http.get(rutaDe(reporte, undefined, consultaDe033b(reporte)), cookies.admin));
      const archivo = await ctx.http.get(rutaDe(reporte, 'xlsx', consultaDe033b(reporte)), cookies.admin);

      expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
      const libro = await leerExcel(archivo.cuerpo);
      expect(libro.worksheets.map((hoja) => hoja.name)).toEqual([...HOJAS_033B[reporte]]);
      comprobarExcelDe033b(reporte, libro, json);
    },
  );

  it.each([
    ['pagos-yape-transferencia', `${RANGO_DE_DIAS_033B}&estado=RECHAZADO`],
    ['pagos-yape-transferencia', `${RANGO_DE_DIAS_033B}&estado=PENDIENTE_VERIFICACION`],
    ['ajustes-de-monto', `${RANGO_DE_DIAS_033B}&ajustadoPorId=__ADMIN__`],
    ['ajustes-de-monto', `${RANGO_DE_DIAS_033B}&ajustadoPorId=__SECRETARIA__`],
    ['pagos-entrenadores', 'desde=2026-11&hasta=2026-11'],
  ] as const)(
    'criterio 34: el Excel de «%s» con la consulta «%s» coincide con el JSON de la misma consulta',
    async (reporte, plantilla) => {
      const consulta = plantilla.replace('__ADMIN__', e.adminA.id).replace('__SECRETARIA__', e.secretariaA.id);
      const json = cuerpoJson(await ctx.http.get(rutaDe(reporte, undefined, consulta), cookies.admin));
      const archivo = await ctx.http.get(rutaDe(reporte, 'xlsx', consulta), cookies.admin);

      expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
      comprobarExcelDe033b(reporte, await leerExcel(archivo.cuerpo), json);
      expect((json['pagos'] ?? json['cobros']) as unknown[]).not.toHaveLength(0);
    },
  );

  it('criterio 34: el Excel de R14 por entrenador coincide con su JSON y no trae los pagos de otro entrenador', async () => {
    const entrenador = sembrado.A.entrenadores['ent2'] as { id: string };
    const consulta = `${RANGO_DE_MESES_033B}&entrenadorId=${entrenador.id}`;

    const json = cuerpoJson(await ctx.http.get(rutaDe('pagos-entrenadores', undefined, consulta), cookies.admin));
    const archivo = await ctx.http.get(rutaDe('pagos-entrenadores', 'xlsx', consulta), cookies.admin);

    const libro = await leerExcel(archivo.cuerpo);
    comprobarExcelDe033b('pagos-entrenadores', libro, json);
    expect(json['pagos'] as Objeto[]).toHaveLength(1);
    expect(textoDelLibro(libro)).not.toContain('Castro Vega');
    expect(textoDelLibro(libro)).toContain('Salazar Rojas');
  });

  it('criterio 33: cada hoja empieza con el encabezado (academia, periodo y quién generó): R8 y R9 con «Del 01/11/2026 al 11/11/2026» y R14 con los meses en palabras', async () => {
    for (const reporte of REPORTES_033B) {
      const archivo = await ctx.http.get(rutaDe(reporte, 'xlsx', consultaDe033b(reporte)), cookies.admin);

      const libro = await leerExcel(archivo.cuerpo);
      comprobarEncabezado(libro, {
        academia: 'Academia A',
        periodo: reporte === 'pagos-entrenadores' ? 'a noviembre de 2026' : 'Del 01/11/2026 al 11/11/2026',
        generado: 'Generado el 11/11/2026 a las 10:00 (hora de Lima) por Rosa Alvarez',
      });
      if (reporte === 'pagos-entrenadores')
        expect(textoDelLibro(libro)).toMatch(/De (septiembre|setiembre) de 2026 a noviembre de 2026/);
    }
  });

  it('criterio 33: el encabezado del Excel de R8 de la secretaria dice quién lo generó', async () => {
    const archivo = await ctx.http.get(
      rutaDe('pagos-yape-transferencia', 'xlsx', RANGO_DE_DIAS_033B),
      cookies.secretaria,
    );

    const libro = await leerExcel(archivo.cuerpo);
    comprobarEncabezado(libro, {
      academia: 'Academia A',
      periodo: 'Del 01/11/2026 al 11/11/2026',
      generado: 'Generado el 11/11/2026 a las 10:00 (hora de Lima) por Lucia Benites',
    });
  });

  it('criterio 13 y 34: un rango sin datos genera el Excel con sus hojas, sin filas de datos y con la línea «Sin datos en el periodo» (200, nunca 404 ni 500)', async () => {
    const consultas: Record<(typeof REPORTES_033B)[number], string> = {
      'pagos-yape-transferencia': 'desde=2026-01-01&hasta=2026-01-31',
      'ajustes-de-monto': 'desde=2026-01-01&hasta=2026-01-31',
      'pagos-entrenadores': 'desde=2026-01&hasta=2026-01',
    };
    for (const reporte of REPORTES_033B) {
      const json = await ctx.http.get(rutaDe(reporte, undefined, consultas[reporte]), cookies.admin);
      const archivo = await ctx.http.get(rutaDe(reporte, 'xlsx', consultas[reporte]), cookies.admin);
      const pdf = await ctx.http.get(rutaDe(reporte, 'pdf', consultas[reporte]), cookies.admin);

      expect(json.status, `${reporte}: ${json.texto.slice(0, 200)}`).toBe(200);
      expect(archivo.status, `${reporte}.xlsx: ${archivo.texto.slice(0, 200)}`).toBe(200);
      expect(pdf.status, `${reporte}.pdf: ${pdf.texto.slice(0, 200)}`).toBe(200);
      const libro = await leerExcel(archivo.cuerpo);
      expect(libro.worksheets.map((hoja) => hoja.name)).toEqual([...HOJAS_033B[reporte]]);
      expect(textoDelLibro(libro)).toContain('Sin datos en el periodo');
      expect(filasDeDatos(hojaDe(libro, HOJAS_033B[reporte][0] as string)), reporte).toHaveLength(0);
    }
  });
});

describe('el PDF recibe el mismo documento que el Excel en R8, R9 y R14 (criterio 34)', () => {
  const excel = new GeneradorQueAnota();
  const pdf = new GeneradorQueAnota();
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let sembrado: Sembrado033b;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033, excel, pdf });
    e = await crearEscenarioDePagos();
    sembrado = await sembrar033b(e);
    cookies = cookiesDePagos(e, AHORA_033);
  });
  beforeEach(async () => {
    exigirRutasDe033b(ctx.app);
    await exigirGeneradoresInyectables();
    ctx.reloj.fijar(AHORA_033);
    excel.restablecer();
    pdf.restablecer();
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it.each(REPORTES_033B)(
    'criterio 34: «%s» arma un solo documento por lectura: el generador del Excel y el del PDF reciben el mismo, cada descarga abre una sola transacción de lectura y el documento no lleva ids ni DNI',
    async (reporte) => {
      const delExcel = await ctx.http.get(rutaDe(reporte, 'xlsx', consultaDe033b(reporte)), cookies.admin);
      const lecturasDelExcel = ctx.lecturasAbiertas();
      const delPdf = await ctx.http.get(rutaDe(reporte, 'pdf', consultaDe033b(reporte)), cookies.admin);

      expect(delExcel.status, delExcel.texto.slice(0, 300)).toBe(200);
      expect(delPdf.status, delPdf.texto.slice(0, 300)).toBe(200);
      expect(lecturasDelExcel, 'una sola lectura por descarga').toBe(1);
      expect(ctx.lecturasAbiertas(), 'una sola lectura por descarga').toBe(2);
      expect(excel.documentos).toHaveLength(1);
      expect(pdf.documentos).toHaveLength(1);
      expect(pdf.documentos[0], 'el PDF recibe el mismo documento que el Excel').toEqual(excel.documentos[0]);
      const texto = JSON.stringify(excel.documentos[0]);
      expect(texto, 'un id interno en el documento').not.toMatch(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
      );
      for (const valor of sembrado.sensibles) expect(texto, `«${valor}» en el documento`).not.toContain(valor);
      expect(texto).not.toContain(e.A.id);
    },
  );

  it('criterio 34: el documento de R8 tiene tantas filas de pago como pagos, y los montos del JSON aparecen en el documento', async () => {
    const json = cuerpoJson(
      await ctx.http.get(rutaDe('pagos-yape-transferencia', undefined, RANGO_DE_DIAS_033B), cookies.admin),
    );
    ctx.reiniciarContadores();

    await ctx.http.get(rutaDe('pagos-yape-transferencia', 'xlsx', RANGO_DE_DIAS_033B), cookies.admin);

    const documento = JSON.stringify(excel.documentos[0]);
    for (const pago of json['pagos'] as Objeto[]) {
      expect(documento, `el monto de ${String(pago['numeroOperacion'])}`).toContain(
        String(pago['monto']).replace(/\.00$/, ''),
      );
      expect(documento).toContain(String(pago['numeroOperacion']));
    }
  });

  it('criterio 34: dos descargas iguales vuelven a leer la base (R8, R9 y R14 no guardan el archivo ni la lectura)', async () => {
    for (const reporte of REPORTES_033B) {
      ctx.reiniciarContadores();

      await ctx.http.get(rutaDe(reporte, 'xlsx', consultaDe033b(reporte)), cookies.admin);
      await ctx.http.get(rutaDe(reporte, 'xlsx', consultaDe033b(reporte)), cookies.admin);

      expect(ctx.lecturasAbiertas(), reporte).toBe(2);
    }
  });
});
