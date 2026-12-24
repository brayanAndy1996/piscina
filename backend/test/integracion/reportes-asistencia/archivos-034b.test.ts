// spec: 034-reportes-asistencia (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 37; D-43 punto 9, aprobada por Bryan el 22/12/2026): R11 es por día y hora: una hoja sin nombre fijado y sus porcentajes por hora.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { extraerTextoPdf, leerInfoPdf, tieneFormaDePdf } from '../../utilidades/pdf';
import {
  type AppReportes,
  crearAppReportes,
  esFecha,
  exigirGeneradoresInyectables,
  FORMATO_DE_FECHA,
  filasDe,
  GeneradorQueAnota,
  leerExcel,
  textoDelLibro,
} from '../../utilidades/reportes';
import { comprobarEncabezado } from '../../utilidades/reportes-comprobaciones';
import { AHORA_034, UUID } from '../../utilidades/reportes-034';
import {
  comprobarExcelDe034b,
  consultaDe034b,
  exigirRutasDe034b,
  FORMATO_DE_PORCENTAJE_034B,
  R10,
  R11,
  R13,
  R15,
  REPORTES_034B,
  type ReporteDe034b,
  rutaDe034b,
  sembrar034b,
  type Sembrado034b,
} from '../../utilidades/reportes-034b';

// Criterio 32 (crítico, RNF-11): el archivo dice lo mismo que el JSON. El Excel y el PDF salen de la misma respuesta validada (una lectura), con el formato del criterio 33 de la 033 (encabezado, montos como número con formato de
// soles, fechas de Lima, textos nunca como fórmulas, totales en negrita) y estas hojas: R10 «Clases» y «Por entrenador» (y fila «Total»); R11 (una sola hoja) (y fila «Total»); R13 «Excepciones» y «Totales»; R15 «Cierres» y «Clases
// afectadas». Los porcentajes van como número con un decimal y formato `0.0"%"`. Prueba: leído el Excel con `exceljs`, cada fila y cada total coinciden con el JSON de la misma consulta en el mismo instante, sin filas de más ni de menos.
// Criterio 33 (parte de los archivos): en memoria y nunca en disco, sin ids internos ni datos sensibles (en `datos-sensibles-034b.test.ts`); aquí las propiedades del libro y el PDF.
// Lecturas elegidas: (1) el Excel se lee con el generador real y se compara con el JSON por contenido (cifras, fechas, textos), no por posición de columna; (2) «el mismo documento» se prueba con generadores falsos que anotan lo que
// reciben: el documento que llega al del Excel es igual al que llega al del PDF y cada descarga abre una sola transacción de lectura; (3) las cifras de cada reporte son las del 11/11/2026 a las 10:00 de Lima; (4) en R15 los
// totales (cierres, anulados, clases afectadas, con y sin recuperación) deben estar en alguna de sus dos hojas.

const GENERADO_11_NOV = 'Generado el 11/11/2026 a las 10:00 (hora de Lima) por';

describe('el Excel dice lo mismo que el JSON en R10, R11, R13 y R15 (criterio 32)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    await sembrar034b(e);
    cookies = cookiesDePagos(e, AHORA_034);
  });
  beforeEach(() => {
    exigirRutasDe034b(ctx.app);
    ctx.reloj.fijar(AHORA_034);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const json = async (reporte: ReporteDe034b, cookie: string, consulta = consultaDe034b(reporte)): Promise<Objeto> => {
    const respuesta = await ctx.http.get(rutaDe034b(reporte, undefined, consulta), cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body as Objeto;
  };

  describe.each([
    ['el administrador de A', () => cookies.admin, 'Academia A', 'Rosa Alvarez'],
    ['el segundo administrador de A', () => cookies.admin2, 'Academia A', 'Pedro Ibarra'],
    ['el administrador de B', () => cookies.adminB, 'Academia B', 'Elena Espinoza'],
  ] as const)('lee %s', (_nombre, cookieDe, academia, quien) => {
    it.each(REPORTES_034B)(
      'criterio 32: el Excel de «%s» coincide con su JSON fila por fila y total por total, con sus hojas y el encabezado',
      async (reporte) => {
        const delJson = await json(reporte, cookieDe());
        const archivo = await ctx.http.get(rutaDe034b(reporte, 'xlsx', consultaDe034b(reporte)), cookieDe());

        expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
        const libro = await leerExcel(archivo.cuerpo);
        comprobarExcelDe034b(reporte, libro, delJson);
        comprobarEncabezado(libro, { academia, periodo: '', generado: `${GENERADO_11_NOV} ${quien}` });
      },
    );
  });

  it('criterio 32: un periodo sin datos sale con «Sin datos en el periodo» y sin filas en R10, R13 y R15', async () => {
    const vacias: [ReporteDe034b, string, string[]][] = [
      [R10, 'desde=2026-01-01&hasta=2026-01-31', ['clases']],
      [R13, 'desde=2026-01-01&hasta=2026-01-31', ['excepciones']],
      [R15, 'desde=2026-01-01&hasta=2026-01-31', ['cierres']],
    ];
    for (const [reporte, consulta, listas] of vacias) {
      const delJson = await json(reporte, cookies.admin, consulta);
      const archivo = await ctx.http.get(rutaDe034b(reporte, 'xlsx', consulta), cookies.admin);

      expect(archivo.status, `${reporte}: ${archivo.texto.slice(0, 300)}`).toBe(200);
      for (const lista of listas) expect(delJson[lista], `${reporte}: ${lista}`).toEqual([]);
      expect(textoDelLibro(await leerExcel(archivo.cuerpo)), reporte).toContain('Sin datos en el periodo');
    }
  });

  it('criterio 32 (formato): los porcentajes de R11 son números con un decimal y el formato 0.0"%", las fechas son celdas de fecha con dd/mm/yyyy, ninguna celda es una fórmula y los títulos de columna quedan fijos', async () => {
    const r11 = await ctx.http.get(rutaDe034b(R11, 'xlsx'), cookies.admin);

    expect(r11.status, r11.texto.slice(0, 300)).toBe(200);
    const libro = await leerExcel(r11.cuerpo);
    const celdas = libro.worksheets.flatMap((hoja) => filasDe(hoja).flatMap((fila) => fila.celdas));
    const porcentajes = celdas.filter((c) => c.formato === FORMATO_DE_PORCENTAJE_034B);
    expect(porcentajes.length, 'hay celdas con el formato de porcentaje').toBeGreaterThan(0);
    for (const celda of porcentajes) {
      expect(typeof celda.valor, 'un porcentaje es un número').toBe('number');
      expect(Math.round((celda.valor as number) * 10) / 10, 'con un decimal').toBe(celda.valor);
    }
    expect(libro.worksheets[0]?.views[0]?.state, 'los títulos de columna quedan fijos al desplazar').toBe('frozen');
    for (const reporte of [R10, R13, R15] as const) {
      const archivo = await ctx.http.get(rutaDe034b(reporte, 'xlsx', consultaDe034b(reporte)), cookies.admin);
      const delLibro = await leerExcel(archivo.cuerpo);
      const fechas = delLibro.worksheets.flatMap((hoja) =>
        filasDe(hoja).flatMap((fila) => fila.celdas.filter(esFecha)),
      );
      expect(fechas.length, `${reporte}: trae celdas de fecha`).toBeGreaterThan(0);
      for (const fecha of fechas) expect(fecha.formato, reporte).toMatch(new RegExp(`^${FORMATO_DE_FECHA}( hh:mm)?$`));
    }
  });

  it('criterio 32: las propiedades del libro dicen «AquaGestión» y nada más, y ninguna celda lleva un id interno', async () => {
    for (const reporte of REPORTES_034B) {
      const archivo = await ctx.http.get(rutaDe034b(reporte, 'xlsx', consultaDe034b(reporte)), cookies.admin);

      expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
      const libro = await leerExcel(archivo.cuerpo);
      expect([libro.creator, libro.lastModifiedBy, libro.company], reporte).toEqual([
        'AquaGestión',
        'AquaGestión',
        'AquaGestión',
      ]);
      expect(libro.title ?? '', reporte).not.toContain('Academia A');
      expect(textoDelLibro(libro), `${reporte}: un id interno`).not.toMatch(UUID);
    }
  });

  it('criterio 32: el PDF de cada reporte tiene la forma de un PDF, un título sin textos de usuarios, las fechas y los apellidos del JSON en su texto y ningún id', async () => {
    for (const reporte of REPORTES_034B) {
      const delJson = await json(reporte, cookies.admin);
      const archivo = await ctx.http.get(rutaDe034b(reporte, 'pdf', consultaDe034b(reporte)), cookies.admin);

      expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
      expect(tieneFormaDePdf(archivo.cuerpo), `${reporte}: la forma de un PDF`).toBe(true);
      const titulo = leerInfoPdf(archivo.cuerpo).Title ?? '';
      for (const usuario of ['Rosa', 'Alvarez', 'Lucia', 'Academia', 'Zapata'])
        expect(titulo, `${reporte}: «${usuario}» en el título`).not.toContain(usuario);
      const texto = extraerTextoPdf(archivo.cuerpo).texto;
      expect(texto, `${reporte}: un id interno`).not.toMatch(UUID);
      const enDDMMAAAA = (fecha: unknown): string => {
        const [anio, mes, dia] = String(fecha).split('-');
        return `${dia}/${mes}/${anio}`;
      };
      if (reporte === R10)
        for (const clase of delJson['clases'] as Objeto[]) {
          expect(texto, 'R10: la fecha de una clase').toContain(enDDMMAAAA(clase['fecha']));
          expect(texto, 'R10: el apellido del alumno').toContain(String((clase['alumno'] as Objeto)['apellidos']));
        }
      if (reporte === R11)
        for (const fila of delJson['horas'] as Objeto[])
          expect(texto, 'R11: la hora de una fila').toContain(String(fila['horaInicio']));
      if (reporte === R13)
        for (const x of delJson['excepciones'] as Objeto[]) {
          expect(texto, 'R13: la fecha de una excepción').toContain(enDDMMAAAA(x['fecha']));
          expect(texto, 'R13: el apellido del alumno').toContain(String((x['alumno'] as Objeto)['apellidos']));
        }
      if (reporte === R15)
        for (const cierre of delJson['cierres'] as Objeto[])
          expect(texto, 'R15: la fecha de un cierre').toContain(enDDMMAAAA(cierre['fecha']));
    }
  });
});

describe('el PDF recibe el mismo documento que el Excel, de una sola lectura (criterio 32)', () => {
  const excel = new GeneradorQueAnota();
  const pdf = new GeneradorQueAnota();
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034b;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034, excel, pdf });
    e = await crearEscenarioDePagos();
    s = await sembrar034b(e);
    cookies = cookiesDePagos(e, AHORA_034);
  });
  beforeEach(async () => {
    exigirRutasDe034b(ctx.app);
    await exigirGeneradoresInyectables();
    ctx.reloj.fijar(AHORA_034);
    excel.restablecer();
    pdf.restablecer();
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it.each(REPORTES_034B)(
    'criterio 32: «%s» arma un solo documento por lectura: el generador del Excel y el del PDF reciben el mismo, cada descarga abre una sola transacción de lectura y el documento no lleva ids ni DNI',
    async (reporte) => {
      const consulta = consultaDe034b(reporte);
      const delExcel = await ctx.http.get(rutaDe034b(reporte, 'xlsx', consulta), cookies.admin);
      const lecturasDelExcel = ctx.lecturasAbiertas();
      const delPdf = await ctx.http.get(rutaDe034b(reporte, 'pdf', consulta), cookies.admin);

      expect(delExcel.status, delExcel.texto.slice(0, 300)).toBe(200);
      expect(delPdf.status, delPdf.texto.slice(0, 300)).toBe(200);
      expect(lecturasDelExcel, 'una lectura por el Excel').toBe(1);
      expect(ctx.lecturasAbiertas() - lecturasDelExcel, 'una lectura por el PDF').toBe(1);
      expect(excel.documentos, 'el Excel recibió un documento').toHaveLength(1);
      expect(pdf.documentos, 'el PDF recibió un documento').toHaveLength(1);
      expect(JSON.stringify(excel.documentos[0]), 'el mismo documento').toEqual(JSON.stringify(pdf.documentos[0]));
      const texto = JSON.stringify(excel.documentos[0]);
      expect(texto, 'ningún id interno').not.toMatch(UUID);
      for (const secreto of s.A.secretos) expect(texto, `el dato «${secreto}» en el documento`).not.toContain(secreto);
    },
  );

  it('criterio 32: una descarga que falla (400) no llama a ningún generador', async () => {
    const respuesta = await ctx.http.get(rutaDe034b(R13, 'xlsx', 'desde=basura'), cookies.admin);

    expect(respuesta.status).toBe(400);
    expect(excel.documentos).toHaveLength(0);
    expect(pdf.documentos).toHaveLength(0);
    expect(ctx.lecturasAbiertas()).toBe(0);
  });

  it('criterio 32: una descarga de la secretaria (403) no llama a ningún generador ni abre una lectura', async () => {
    for (const reporte of REPORTES_034B) {
      const respuesta = await ctx.http.get(rutaDe034b(reporte, 'pdf', consultaDe034b(reporte)), cookies.secretaria);
      expect(respuesta.status, reporte).toBe(403);
    }
    expect(excel.documentos).toHaveLength(0);
    expect(pdf.documentos).toHaveLength(0);
    expect(ctx.lecturasAbiertas()).toBe(0);
  });

  it('criterio 32: el documento de R11 lleva los porcentajes de las horas (8.2 en A) y el de R10 la cifra cobrada, tal como las cifras del JSON', async () => {
    await ctx.http.get(rutaDe034b(R11, 'xlsx'), cookies.admin);
    await ctx.http.get(rutaDe034b(R10, 'pdf', consultaDe034b(R10)), cookies.admin);

    expect(JSON.stringify(excel.documentos[0])).toContain('8.2');
    expect(JSON.stringify(pdf.documentos[0])).toContain('130');
  });
});
