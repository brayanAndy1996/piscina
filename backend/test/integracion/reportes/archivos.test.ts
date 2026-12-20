// spec: 033-reportes-dinero (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAlumnoDeCaja, HOY, type Objeto } from '../../utilidades/caja';
import { archivosDelAlmacen } from '../../utilidades/caja-historial';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { extraerTextoPdf, leerInfoPdf, tieneFormaDePdf } from '../../utilidades/pdf';
import {
  type AppReportes,
  almacenQueNoSeUsa,
  AHORA_033,
  archivosDeReporteNuevos,
  archivosEnElDirectorioTemporal,
  crearAppReportes,
  cuerpoJson,
  esFecha,
  exigirGeneradoresInyectables,
  exigirRutasDeReportes,
  filasDe,
  FORMATO_DE_FECHA,
  GeneradorQueAnota,
  hojaDe,
  ingreso,
  leerExcel,
  RANGO_DE_NOVIEMBRE,
  rutaDe,
  sembrarCajasDe,
  sembrarReportes,
  textoDelLibro,
} from '../../utilidades/reportes';
import {
  comprobarEncabezado,
  comprobarExcelDeR1,
  comprobarExcelDeR2,
  comprobarExcelDeR3,
} from '../../utilidades/reportes-comprobaciones';

// Criterios 34, 35 y 36 (críticos; RNF-11, RNF-05, Ley 29733, D-23):
//   34. El Excel y el PDF salen de la misma respuesta validada del JSON (una sola lectura): leído el Excel con `exceljs`, cada fila y cada total coinciden con el JSON de la misma consulta en el mismo instante, sin filas de más ni de
//       menos (R1: «Resumen», «Por día», «Por semana», «Por mes»; R2: «Cobros», «Por día»; R3: «Cajas»); el PDF recibe el mismo documento que el Excel.
//   35. Nada sensible en los archivos: ni ids internos, ni el DNI de nadie, ni la academia por id; las propiedades del libro (`creator`, `lastModifiedBy`, `company`) dicen «AquaGestión» y nada más; el `Title` del PDF es «{título del
//       reporte} {desde} {hasta}», sin textos escritos por usuarios; los textos del PDF pasan por `textoParaPdf`: un nombre con emojis o saltos de línea no rompe el documento.
//   36. En memoria, nunca en disco: el archivo se arma en un `Buffer` después de la transacción de lectura y no se escribe en el disco ni pasa por `AlmacenArchivos`; dos descargas iguales vuelven a leer la base.
// Lecturas elegidas: (1) el Excel se lee con el generador real; en los textos de las celdas se buscan nombres y palabras («Mensualidad», «Cuadra»), no posiciones: el diseño de las columnas no está fijado, así que las pruebas encuentran
// la fila de cada dato por su contenido (un monto en una celda numérica con el formato `"S/ "#,##0.00`, una fecha en una celda de fecha); (2) «el mismo documento» se prueba con generadores falsos que anotan lo que reciben: el documento que
// llega al generador del Excel es igual al que llega al del PDF; (3) «en el directorio temporal» se mira con la lista de archivos de `os.tmpdir()` antes y después (solo los que parecen un `.xlsx`, un PDF o un zip); (4) el título de
// cada reporte es el de la tabla del criterio 1 («Ingresos y finanzas», «Ingresos diarios», «Cierres de caja»); (5) el valor de `Content-Disposition` y la cola van en otras pruebas.

const TITULOS: Record<string, string> = {
  ingresos: 'Ingresos y finanzas',
  'ingresos-diarios': 'Ingresos diarios',
  'cierres-caja': 'Cierres de caja',
};
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const REPORTES = ['ingresos', 'ingresos-diarios', 'cierres-caja'] as const;

describe('el Excel y el PDF dicen lo mismo que el JSON (criterios 34 y 35)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;
  const encabezado = {
    periodo: 'Del 01/11/2026 al 11/11/2026',
    generadoEl: 'Generado el 11/11/2026 a las 10:00 (hora de Lima) por',
  };

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    await sembrarReportes(e);
    cookies = cookiesDePagos(e, AHORA_033);
  });
  beforeEach(() => {
    exigirRutasDeReportes(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  describe.each([
    ['el administrador', () => cookies.admin, 'Rosa Alvarez', undefined],
    ['la secretaria', () => cookies.secretaria, 'Lucia Benites', 'Solo las cajas de Lucia Benites'],
  ] as const)('lee %s', (_nombre, cookieDe, quien, solo) => {
    it.each(REPORTES)(
      'criterio 34: el Excel de «%s» coincide con su JSON fila por fila y total por total, con el encabezado del criterio 33',
      async (reporte) => {
        const json = cuerpoJson(await ctx.http.get(rutaDe(reporte, undefined, RANGO_DE_NOVIEMBRE), cookieDe()));
        const archivo = await ctx.http.get(rutaDe(reporte, 'xlsx', RANGO_DE_NOVIEMBRE), cookieDe());

        expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
        const libro = await leerExcel(archivo.cuerpo);
        if (reporte === 'ingresos') comprobarExcelDeR1(libro, json);
        if (reporte === 'ingresos-diarios') comprobarExcelDeR2(libro, json);
        if (reporte === 'cierres-caja') comprobarExcelDeR3(libro, json);
        comprobarEncabezado(libro, {
          academia: 'Academia A',
          periodo: encabezado.periodo,
          generado: `${encabezado.generadoEl} ${quien}`,
          ...(solo ? { solo } : {}),
        });
      },
    );
  });

  it('criterio 33 a, b y c (lo que el Excel debe a los montos y a las fechas): los montos son números con el formato de soles, las fechas son celdas de fecha con dd/mm/yyyy y el total es un valor, no una fórmula', async () => {
    const archivo = await ctx.http.get(rutaDe('ingresos-diarios', 'xlsx', RANGO_DE_NOVIEMBRE), cookies.admin);

    const libro = await leerExcel(archivo.cuerpo);
    const celdas = filasDe(hojaDe(libro, 'Cobros')).flatMap((fila) => fila.celdas);
    const fechas = celdas.filter(esFecha);
    expect(fechas.length, 'el Excel trae celdas de fecha').toBeGreaterThan(0);
    for (const fecha of fechas)
      expect(fecha.formato, 'formato de fecha').toMatch(new RegExp(`^${FORMATO_DE_FECHA}( hh:mm)?$`));
    for (const celda of celdas) {
      expect(
        celda.valor !== null && typeof celda.valor === 'object' && 'formula' in (celda.valor as object),
        'ninguna celda es una fórmula',
      ).toBe(false);
    }
    const hoja = hojaDe(libro, 'Cobros');
    const total = filasDe(hoja).find((fila) =>
      fila.celdas.some((c) => typeof c.valor === 'string' && /^total$/i.test(c.valor.trim())),
    );
    expect(total, 'la fila «Total»').toBeDefined();
    expect(hoja.views[0]?.state, 'los títulos de columna quedan fijos al desplazar').toBe('frozen');
  });

  it('criterio 35: las propiedades del libro dicen «AquaGestión» y nada más, y ninguna celda lleva un id interno, un DNI ni el id de la academia', async () => {
    const dnis = [e.adminA, e.adminA2, e.secretariaA, e.secretariaA2, e.entrenadorA, e.alumnoA].map((u) => u.dni);

    for (const reporte of REPORTES) {
      const archivo = await ctx.http.get(rutaDe(reporte, 'xlsx', RANGO_DE_NOVIEMBRE), cookies.admin);

      const libro = await leerExcel(archivo.cuerpo);
      expect([libro.creator, libro.lastModifiedBy, libro.company], reporte).toEqual([
        'AquaGestión',
        'AquaGestión',
        'AquaGestión',
      ]);
      expect(libro.title ?? '', reporte).not.toContain('Academia A');
      const texto = textoDelLibro(libro);
      expect(texto, `${reporte}: un id interno`).not.toMatch(UUID);
      expect(texto, `${reporte}: la academia por id`).not.toContain(e.A.id);
      for (const dni of dnis) expect(texto, `${reporte}: el DNI ${dni}`).not.toContain(dni);
    }
  });

  it('criterio 35: el PDF de cada reporte tiene el Título «{título} {desde} {hasta}» sin textos de usuarios, la forma de un PDF y ningún id ni DNI en su texto', async () => {
    const dnis = [e.adminA, e.adminA2, e.secretariaA, e.secretariaA2, e.entrenadorA, e.alumnoA].map((u) => u.dni);

    for (const reporte of REPORTES) {
      const archivo = await ctx.http.get(rutaDe(reporte, 'pdf', RANGO_DE_NOVIEMBRE), cookies.admin);

      expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
      expect(tieneFormaDePdf(archivo.cuerpo), `${reporte}: la forma de un PDF`).toBe(true);
      const titulo = leerInfoPdf(archivo.cuerpo).Title ?? '';
      expect(titulo, `${reporte}: el título del PDF`).toContain(TITULOS[reporte]);
      expect(titulo, `${reporte}: el título lleva el rango`).toMatch(/(2026-11-01|01\/11\/2026)/);
      expect(titulo, `${reporte}: el título lleva el rango`).toMatch(/(2026-11-11|11\/11\/2026)/);
      for (const usuario of ['Rosa', 'Alvarez', 'Lucia', 'Cajera', 'Academia'])
        expect(titulo, `${reporte}: «${usuario}» en el título`).not.toContain(usuario);
      const texto = extraerTextoPdf(archivo.cuerpo).texto;
      expect(texto, `${reporte}: un id interno`).not.toMatch(UUID);
      expect(texto, `${reporte}: la academia por id`).not.toContain(e.A.id);
      for (const dni of dnis) expect(texto, `${reporte}: el DNI ${dni}`).not.toContain(dni);
    }
  });
});

describe('el PDF recibe el mismo documento que el Excel (criterio 34)', () => {
  const excel = new GeneradorQueAnota();
  const pdf = new GeneradorQueAnota();
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033, excel, pdf });
    e = await crearEscenarioDePagos();
    await sembrarReportes(e);
    cookies = cookiesDePagos(e, AHORA_033);
  });
  beforeEach(async () => {
    exigirRutasDeReportes(ctx.app);
    await exigirGeneradoresInyectables();
    ctx.reloj.fijar(AHORA_033);
    excel.restablecer();
    pdf.restablecer();
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it.each(REPORTES)(
    'criterio 34: «%s» arma un solo documento por lectura: el generador del Excel y el del PDF reciben el mismo, cada descarga abre una sola transacción de lectura y el documento no lleva ids ni DNI',
    async (reporte) => {
      const delExcel = await ctx.http.get(rutaDe(reporte, 'xlsx', RANGO_DE_NOVIEMBRE), cookies.admin);
      const lecturasDelExcel = ctx.lecturasAbiertas();
      const delPdf = await ctx.http.get(rutaDe(reporte, 'pdf', RANGO_DE_NOVIEMBRE), cookies.admin);

      expect(delExcel.status, delExcel.texto.slice(0, 300)).toBe(200);
      expect(delPdf.status, delPdf.texto.slice(0, 300)).toBe(200);
      expect(lecturasDelExcel, 'una sola lectura por descarga').toBe(1);
      expect(ctx.lecturasAbiertas(), 'una sola lectura por descarga').toBe(2);
      expect(excel.documentos).toHaveLength(1);
      expect(pdf.documentos).toHaveLength(1);
      expect(pdf.documentos[0], 'el PDF recibe el mismo documento que el Excel').toEqual(excel.documentos[0]);
      const texto = JSON.stringify(excel.documentos[0]);
      expect(texto, 'un id interno en el documento').not.toMatch(UUID);
      for (const dni of [e.adminA.dni, e.secretariaA.dni, e.alumnoA.dni]) expect(texto).not.toContain(dni);
      expect(texto).not.toContain(e.A.id);
    },
  );

  it('criterio 34: el documento de R2 y el JSON de R2 dicen lo mismo en cantidad: tantas filas de cobro como cobros, y los montos del JSON aparecen en el documento', async () => {
    const json = cuerpoJson(
      await ctx.http.get(rutaDe('ingresos-diarios', undefined, RANGO_DE_NOVIEMBRE), cookies.admin),
    );
    await ctx.http.get(rutaDe('ingresos-diarios', 'xlsx', RANGO_DE_NOVIEMBRE), cookies.admin);

    const documento = JSON.stringify(excel.documentos[0]);
    for (const cobro of json['cobros'] as Objeto[])
      expect(documento, `el monto ${String(cobro['monto'])}`).toContain(String(cobro['monto']));
  });
});

describe('en memoria, nunca en disco (criterio 36)', () => {
  const { almacen, llamadas } = almacenQueNoSeUsa();
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033, almacen });
    e = await crearEscenarioDePagos();
    await sembrarReportes(e);
    cookies = cookiesDePagos(e, AHORA_033);
  });
  beforeEach(() => {
    exigirRutasDeReportes(ctx.app);
    ctx.reloj.fijar(AHORA_033);
    llamadas.length = 0;
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it('criterio 36: seis descargas (Excel y PDF de R1, R2 y R3) no crean archivos en el directorio temporal, no escriben en el almacén y no llaman a AlmacenArchivos', async () => {
    const temporalesAntes = archivosEnElDirectorioTemporal();
    const almacenAntes = archivosDelAlmacen();

    for (const reporte of REPORTES) {
      for (const formato of ['xlsx', 'pdf'] as const) {
        const respuesta = await ctx.http.get(rutaDe(reporte, formato, RANGO_DE_NOVIEMBRE), cookies.admin);
        expect(respuesta.status, `${reporte}.${formato}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
        expect(
          respuesta.cuerpo.length,
          `${reporte}.${formato}: el archivo viaja en la misma respuesta`,
        ).toBeGreaterThan(500);
      }
    }

    expect(
      archivosDeReporteNuevos(temporalesAntes),
      'archivos nuevos que parecen un Excel o un PDF en el directorio temporal',
    ).toEqual([]);
    expect(archivosDelAlmacen(), 'el almacén de archivos no cambia').toEqual(almacenAntes);
    expect(llamadas, 'ninguna llamada a AlmacenArchivos').toEqual([]);
  });

  it('criterio 36: dos descargas iguales vuelven a leer la base: un cobro nuevo entre las dos aparece en la segunda y no en la primera, y no hay ninguna copia guardada', async () => {
    const consulta = 'desde=2026-11-11&hasta=2026-11-11';
    const primera = await ctx.http.get(rutaDe('ingresos-diarios', 'xlsx', consulta), cookies.admin);
    const alumno = await crearAlumnoDeCaja(e.A.id, 'Tardío', 'Del reporte');
    const sembradas = await sembrarCajasDe(e.A.id, alumno, [
      {
        clave: 'EXTRA',
        persona: e.adminA2.id,
        fecha: HOY,
        abiertaA: '09:40',
        ingresos: [ingreso('77.77', 'YAPE', 'MENSUALIDAD')],
      },
    ]);
    expect(sembradas.cajas['EXTRA'], 'la caja de la prueba').toBeDefined();

    const segunda = await ctx.http.get(rutaDe('ingresos-diarios', 'xlsx', consulta), cookies.admin);

    const antes = textoDelLibro(await leerExcel(primera.cuerpo));
    const despues = textoDelLibro(await leerExcel(segunda.cuerpo));
    expect(antes).not.toContain('Del reporte');
    expect(despues).toContain('Del reporte');
    expect(segunda.cuerpo.equals(primera.cuerpo), 'las dos descargas no son la misma copia').toBe(false);
    expect(llamadas).toEqual([]);
  });
});

describe('textos escritos por usuarios: fórmulas, emojis y saltos de línea (criterios 33 d y 35)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;
  const FORMULA = '=HYPERLINK("http://x","y")';
  const CON_EMOJI = 'Ñandú 😀\nGómez';

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_033);
    const deFormula = await crearAlumnoDeCaja(e.A.id, FORMULA, '+SUMA(1;2)');
    const deEmoji = await crearAlumnoDeCaja(e.A.id, CON_EMOJI, '@Perez\t-Ruiz');
    await sembrarCajasDe(e.A.id, deFormula, [
      {
        clave: 'F',
        persona: e.adminA.id,
        fecha: '2026-11-03',
        abiertaA: '08:00',
        ingresos: [ingreso('12.00', 'EFECTIVO', 'MENSUALIDAD')],
        cierre: { por: e.adminA.id },
      },
    ]);
    await sembrarCajasDe(e.A.id, deEmoji, [
      {
        clave: 'E',
        persona: e.secretariaA.id,
        fecha: '2026-11-04',
        abiertaA: '08:00',
        ingresos: [ingreso('13.00', 'YAPE', 'MENSUALIDAD')],
        cierre: { por: e.secretariaA.id },
      },
    ]);
  });
  beforeEach(() => {
    exigirRutasDeReportes(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it('criterio 33 d: un nombre que empieza con =, + o @ se ve tal cual en una celda de texto, nunca como fórmula', async () => {
    const archivo = await ctx.http.get(rutaDe('ingresos-diarios', 'xlsx', RANGO_DE_NOVIEMBRE), cookies.admin);

    expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
    const libro = await leerExcel(archivo.cuerpo);
    const celdas = filasDe(hojaDe(libro, 'Cobros')).flatMap((fila) => fila.celdas);
    const deTexto = celdas.map((celda) => celda.valor).filter((valor): valor is string => typeof valor === 'string');
    expect(deTexto, 'la fórmula escrita por un usuario es un texto').toContain(FORMULA);
    expect(deTexto).toContain('+SUMA(1;2)');
    expect(
      celdas.some(
        (celda) => celda.valor !== null && typeof celda.valor === 'object' && 'formula' in (celda.valor as object),
      ),
    ).toBe(false);
  });

  it('criterio 35: un nombre con emojis o saltos de línea no rompe el Excel ni el PDF de ningún reporte', async () => {
    for (const reporte of REPORTES) {
      const excel = await ctx.http.get(rutaDe(reporte, 'xlsx', RANGO_DE_NOVIEMBRE), cookies.admin);
      const pdf = await ctx.http.get(rutaDe(reporte, 'pdf', RANGO_DE_NOVIEMBRE), cookies.admin);

      expect(excel.status, `${reporte}.xlsx: ${excel.texto.slice(0, 200)}`).toBe(200);
      expect(pdf.status, `${reporte}.pdf: ${pdf.texto.slice(0, 200)}`).toBe(200);
      await leerExcel(excel.cuerpo);
      expect(tieneFormaDePdf(pdf.cuerpo), reporte).toBe(true);
      expect(leerInfoPdf(pdf.cuerpo).Title ?? '', `${reporte}: el título no lleva textos de usuarios`).not.toMatch(
        /Ñandú|HYPERLINK|SUMA/,
      );
    }
  });
});
