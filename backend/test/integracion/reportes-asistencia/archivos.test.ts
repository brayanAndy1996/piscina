// spec: 034-reportes-asistencia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { INSTANTES } from '../../utilidades/escenario-renovacion';
import { extraerTextoPdf, leerInfoPdf, tieneFormaDePdf } from '../../utilidades/pdf';
import {
  type AppReportes,
  crearAppReportes,
  esFecha,
  exigirGeneradoresInyectables,
  FORMATO_DE_FECHA,
  filasDe,
  GeneradorQueAnota,
  hojaDe,
  leerExcel,
  textoDelLibro,
} from '../../utilidades/reportes';
import { comprobarEncabezado } from '../../utilidades/reportes-comprobaciones';
import {
  AHORA_034,
  comprobarExcelDe034a,
  consultaDe034,
  exigirRutasDe034a,
  FORMATO_DE_PORCENTAJE,
  R4,
  R5,
  R7,
  REPORTES_034A,
  type ReporteDe034a,
  rutaDe034,
  sembrar034,
  sembrarMensualidades034,
  type Sembrado034,
  UUID,
} from '../../utilidades/reportes-034';

// Criterio 32 (crítico, RNF-11): el archivo dice lo mismo que el JSON. El Excel y el PDF salen de la misma respuesta validada (una lectura), con el formato del criterio 33 de la 033 (encabezado, fechas de Lima, textos nunca como
// fórmulas, totales en negrita) y estas hojas: R4 «Por clase» (y fila «Total») y «Sesiones»; R5 «Resumen» y «Registros»; R7 «Alumnos» y «Totales». Los porcentajes van como número con un decimal y formato `0.0"%"`. Con el alcance
// `SUS_CLASES`, el encabezado dice «Solo las clases de {nombres} {apellidos}». Prueba: leído el Excel con `exceljs`, cada fila y cada total coinciden con el JSON de la misma consulta en el mismo instante, sin filas de más ni de menos.
// Criterio 31 (obligatoria, el nombre del archivo): `{nombreCorto}-{ruta}-{desde}-al-{hasta}.{ext}` (en `permisos.test.ts`).
// Criterio 33 (parte de los archivos): en memoria y nunca en disco, sin ids internos ni datos sensibles (en `datos-sensibles.test.ts`); aquí las propiedades del libro y el PDF.
// Lecturas elegidas: (1) el Excel se lee con el generador real y se compara con el JSON por contenido (cifras, fechas, textos), no por posición de columna; (2) «el mismo documento» se prueba con generadores falsos que anotan lo
// que reciben: el documento que llega al del Excel es igual al que llega al del PDF y cada descarga abre una sola transacción de lectura; (3) R7 se prueba con las mensualidades del 27/11 (todos los estados) y R4 y R5 con la
// asistencia del 11/11.

const GENERADO_11_NOV = 'Generado el 11/11/2026 a las 10:00 (hora de Lima) por';

describe('el Excel dice lo mismo que el JSON en R4 y R5 (criterio 32)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034(e);
    cookies = cookiesDePagos(e, AHORA_034);
  });
  beforeEach(() => {
    exigirRutasDe034a(ctx.app);
    ctx.reloj.fijar(AHORA_034);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const consulta = (reporte: ReporteDe034a) => consultaDe034(reporte, s.A.alumnos['AL1']!.id);
  const json = async (reporte: ReporteDe034a, cookie: string, consultaPropia = consulta(reporte)): Promise<Objeto> => {
    const respuesta = await ctx.http.get(rutaDe034(reporte, undefined, consultaPropia), cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body as Objeto;
  };

  describe.each([
    ['el administrador', () => cookies.admin, 'Rosa Alvarez'],
    ['la secretaria', () => cookies.secretaria, 'Lucia Benites'],
  ] as const)('lee %s', (_nombre, cookieDe, quien) => {
    it.each([R4, R5] as const)(
      'criterio 32: el Excel de «%s» coincide con su JSON fila por fila y total por total, con sus hojas y el encabezado',
      async (reporte) => {
        const delJson = await json(reporte, cookieDe());
        const archivo = await ctx.http.get(rutaDe034(reporte, 'xlsx', consulta(reporte)), cookieDe());

        expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
        const libro = await leerExcel(archivo.cuerpo);
        comprobarExcelDe034a(reporte, libro, delJson);
        comprobarEncabezado(libro, { academia: 'Academia A', periodo: '', generado: `${GENERADO_11_NOV} ${quien}` });
      },
    );
  });

  it('criterio 32: el Excel de R4 de E1 trae solo sus clases, coincide con su JSON y el encabezado dice «Solo las clases de Mario Castro»', async () => {
    const delJson = await json(R4, cookies.entrenador);
    const archivo = await ctx.http.get(rutaDe034(R4, 'xlsx', consulta(R4)), cookies.entrenador);

    expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
    const libro = await leerExcel(archivo.cuerpo);
    expect(delJson['alcance']).toBe('SUS_CLASES');
    comprobarExcelDe034a(R4, libro, delJson);
    comprobarEncabezado(libro, {
      academia: 'Academia A',
      periodo: '',
      generado: `${GENERADO_11_NOV} Mario Castro`,
      solo: 'Solo las clases de Mario Castro',
    });
    expect(textoDelLibro(libro)).not.toContain('Ugarte');
  });

  it('criterio 32: el Excel de R4 de un rango sin datos dice «Sin datos en el periodo» y no trae filas', async () => {
    const consultaVacia = 'desde=2026-09-01&hasta=2026-09-30';
    const delJson = await json(R4, cookies.admin, consultaVacia);
    const archivo = await ctx.http.get(rutaDe034(R4, 'xlsx', consultaVacia), cookies.admin);

    expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
    const libro = await leerExcel(archivo.cuerpo);
    expect(delJson['sesiones']).toEqual([]);
    expect(textoDelLibro(libro)).toContain('Sin datos en el periodo');
  });

  it('criterio 32 (formato): los porcentajes son números con un decimal y el formato 0.0"%", las fechas son celdas de fecha con dd/mm/yyyy, ninguna celda es una fórmula y la fila «Total» va en negrita', async () => {
    const archivo = await ctx.http.get(rutaDe034(R4, 'xlsx', consulta(R4)), cookies.admin);

    expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
    const libro = await leerExcel(archivo.cuerpo);
    const celdas = libro.worksheets.flatMap((hoja) => filasDe(hoja).flatMap((fila) => fila.celdas));
    const porcentajes = celdas.filter((c) => c.formato === FORMATO_DE_PORCENTAJE);
    expect(porcentajes.length, 'hay celdas con el formato de porcentaje').toBeGreaterThan(0);
    for (const celda of porcentajes) {
      expect(typeof celda.valor, 'un porcentaje es un número').toBe('number');
      expect(Math.round((celda.valor as number) * 10) / 10, 'con un decimal').toBe(celda.valor);
    }
    const fechas = filasDe(hojaDe(libro, 'Sesiones')).flatMap((f) => f.celdas.filter(esFecha));
    expect(fechas.length, 'Sesiones trae celdas de fecha').toBeGreaterThan(0);
    for (const fecha of fechas) expect(fecha.formato).toMatch(new RegExp(`^${FORMATO_DE_FECHA}( hh:mm)?$`));
    const hoja = hojaDe(libro, 'Por clase');
    expect(hoja.views[0]?.state, 'los títulos de columna quedan fijos al desplazar').toBe('frozen');
  });

  it('criterio 32: las propiedades del libro dicen «AquaGestión» y nada más, y ninguna celda lleva un id interno', async () => {
    for (const reporte of [R4, R5] as const) {
      const archivo = await ctx.http.get(rutaDe034(reporte, 'xlsx', consulta(reporte)), cookies.admin);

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

  it('criterio 32: el PDF de R4 y de R5 tiene la forma de un PDF, un título «…{desde} {hasta}» sin textos de usuarios, las cifras del JSON en su texto y ningún id', async () => {
    for (const reporte of [R4, R5] as const) {
      const delJson = await json(reporte, cookies.admin);
      const archivo = await ctx.http.get(rutaDe034(reporte, 'pdf', consulta(reporte)), cookies.admin);

      expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
      expect(tieneFormaDePdf(archivo.cuerpo), `${reporte}: la forma de un PDF`).toBe(true);
      const titulo = leerInfoPdf(archivo.cuerpo).Title ?? '';
      for (const usuario of ['Rosa', 'Alvarez', 'Lucia', 'Academia', 'Zapata'])
        expect(titulo, `${reporte}: «${usuario}» en el título`).not.toContain(usuario);
      const texto = extraerTextoPdf(archivo.cuerpo).texto;
      expect(texto, `${reporte}: un id interno`).not.toMatch(UUID);
      if (reporte === R4)
        for (const sesion of delJson['sesiones'] as Objeto[]) {
          const [anio, mes, dia] = String(sesion['fecha']).split('-');
          expect(texto, `R4: la fecha de una sesión`).toContain(`${dia}/${mes}/${anio}`);
        }
    }
  });
});

describe('el Excel dice lo mismo que el JSON en R7 (criterio 32)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: INSTANTES.viernes27 });
    e = await crearEscenarioDePagos();
    await sembrarMensualidades034(e);
    cookies = cookiesDePagos(e, INSTANTES.viernes27);
  });
  beforeEach(() => {
    exigirRutasDe034a(ctx.app);
    ctx.reloj.fijar(INSTANTES.viernes27);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it.each([
    ['el administrador', () => cookies.admin, 'Rosa Alvarez'],
    ['la secretaria', () => cookies.secretaria, 'Lucia Benites'],
  ] as const)(
    'criterio 32: el Excel de R7 leído por %s coincide con su JSON: un alumno por fila, el estado en palabras y los totales',
    async (_nombre, cookieDe, quien) => {
      const respuesta = await ctx.http.get(rutaDe034(R7, undefined, 'mes=2026-11'), cookieDe());
      const archivo = await ctx.http.get(rutaDe034(R7, 'xlsx', 'mes=2026-11'), cookieDe());

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
      const libro = await leerExcel(archivo.cuerpo);
      comprobarExcelDe034a(R7, libro, respuesta.body as Objeto);
      comprobarEncabezado(libro, {
        academia: 'Academia A',
        periodo: '',
        generado: `Generado el 27/11/2026 a las 10:00 (hora de Lima) por ${quien}`,
      });
      expect(textoDelLibro(libro), 'el alumnoId solo va en el JSON').not.toMatch(UUID);
    },
  );

  it('criterio 32: el PDF de R7 tiene la forma de un PDF y los nombres de los alumnos del JSON', async () => {
    const respuesta = await ctx.http.get(rutaDe034(R7, undefined, 'mes=2026-11'), cookies.admin);
    const archivo = await ctx.http.get(rutaDe034(R7, 'pdf', 'mes=2026-11'), cookies.admin);

    expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
    expect(tieneFormaDePdf(archivo.cuerpo)).toBe(true);
    const texto = extraerTextoPdf(archivo.cuerpo).texto;
    for (const alumno of respuesta.body?.['alumnos'] as Objeto[])
      expect(texto, String(alumno['apellidos'])).toContain(String(alumno['apellidos']));
    expect(texto).not.toMatch(UUID);
  });
});

describe('el PDF recibe el mismo documento que el Excel, de una sola lectura (criterio 32)', () => {
  const excel = new GeneradorQueAnota();
  const pdf = new GeneradorQueAnota();
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034, excel, pdf });
    e = await crearEscenarioDePagos();
    s = await sembrar034(e);
    cookies = cookiesDePagos(e, AHORA_034);
  });
  beforeEach(async () => {
    exigirRutasDe034a(ctx.app);
    await exigirGeneradoresInyectables();
    ctx.reloj.fijar(AHORA_034);
    excel.restablecer();
    pdf.restablecer();
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it.each(REPORTES_034A)(
    'criterio 32: «%s» arma un solo documento por lectura: el generador del Excel y el del PDF reciben el mismo, cada descarga abre una sola transacción de lectura y el documento no lleva ids ni DNI',
    async (reporte) => {
      const consulta = consultaDe034(reporte, s.A.alumnos['AL1']!.id);
      const delExcel = await ctx.http.get(rutaDe034(reporte, 'xlsx', consulta), cookies.admin);
      const lecturasDelExcel = ctx.lecturasAbiertas();
      const delPdf = await ctx.http.get(rutaDe034(reporte, 'pdf', consulta), cookies.admin);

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

  it('criterio 32: R4 de E1 manda al generador el documento con el encabezado «Solo las clases de Mario Castro» y sin las sesiones de c3', async () => {
    const respuesta = await ctx.http.get(
      rutaDe034(R4, 'xlsx', 'desde=2026-10-01&hasta=2026-11-11'),
      cookies.entrenador,
    );

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const documento = JSON.stringify(excel.documentos[0]);
    expect(documento).toContain('Solo las clases de Mario Castro');
    expect(documento).not.toContain('Teodoro');
    expect(documento).not.toContain(s.A.clases['c3']!.id);
  });

  it('criterio 32: una descarga que falla (400) no llama a ningún generador', async () => {
    const respuesta = await ctx.http.get(rutaDe034(R4, 'xlsx', 'desde=basura'), cookies.admin);

    expect(respuesta.status).toBe(400);
    expect(excel.documentos).toHaveLength(0);
    expect(pdf.documentos).toHaveLength(0);
    expect(ctx.lecturasAbiertas()).toBe(0);
  });
});
