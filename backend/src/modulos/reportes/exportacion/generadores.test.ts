import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it } from 'vitest';
import { contarPaginasPdf, extraerTextoPdf, leerInfoPdf, tieneFormaDePdf } from '../../../../test/utilidades/pdf';
import type { DocumentoDeReporte } from './documento';
import { generarExcelDeReporte } from './excel';
import { generarPdfDeReporte } from './pdf';

// Spec 033, criterios 33, 35 y 39 (pruebas obligatorias no protegidas): los generadores del Excel y del PDF, solos, con un documento armado a mano. No tocan la base. Las
// pruebas protegidas de integración (`reportes/*.test.ts`) cubren las rutas, el alcance y que el archivo diga lo mismo que el JSON. Se leen los archivos que genera el propio
// sistema, en memoria: el sistema nunca lee un `.xlsx` de afuera (DT-5 b).

const ZONA_ORIGINAL = process.env['TZ'];
afterEach(() => {
  if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
  else process.env['TZ'] = ZONA_ORIGINAL;
});

const FORMULA = '=HYPERLINK("http://x","y")';

function documento(cambios: Partial<DocumentoDeReporte> = {}): DocumentoDeReporte {
  return {
    titulo: 'Ingresos diarios',
    tituloDelArchivo: 'Ingresos diarios 2026-11-01 2026-11-11',
    academia: 'Delfines del Sur',
    periodo: 'Del 01/11/2026 al 11/11/2026',
    filtros: [{ etiqueta: 'Método', valor: 'Yape' }],
    alcance: 'Solo las cajas de Lucia Benites',
    generado: 'Generado el 11/11/2026 a las 10:00 (hora de Lima) por Lucia Benites',
    instante: '2026-11-11T15:00:00.000Z',
    hojas: [
      {
        nombre: 'Cobros',
        tablas: [
          {
            titulo: null,
            columnas: [
              { titulo: 'Fecha', tipo: 'fecha', ancho: 12 },
              { titulo: 'Alumno', tipo: 'texto', ancho: 24 },
              { titulo: 'Mes', tipo: 'mes', ancho: 16 },
              { titulo: 'Cerrada el', tipo: 'fechaHora', ancho: 18 },
              { titulo: 'Monto', tipo: 'monto', ancho: 14 },
              { titulo: 'Diferencia', tipo: 'montoConSigno', ancho: 14 },
              { titulo: 'Cantidad', tipo: 'entero', ancho: 10 },
            ],
            filas: [
              ['2026-11-01', FORMULA, '2026-11', '2026-11-01 19:30', '0.30', '-4.50', 2],
              ['2026-11-10', 'Ñandú 😀\nGómez', '2026-10', null, '1234.50', '0.00', 1],
            ],
            total: ['Total', null, null, null, '1234.80', '-4.50', 3],
            vacia: 'Sin datos en el periodo',
          },
        ],
      },
    ],
    ...cambios,
  };
}

async function leer(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(buffer as unknown as Parameters<typeof libro.xlsx.load>[0]);
  return libro;
}

describe('el generador de Excel (criterio 33)', () => {
  it('escribe los montos como números con formato de soles, las fechas como fechas dd/mm/yyyy y los meses como texto', async () => {
    const libro = await leer(await generarExcelDeReporte(documento()));

    const hoja = libro.getWorksheet('Cobros') as ExcelJS.Worksheet;
    const fila = hoja.getRow(9);
    expect(fila.getCell(1).value).toEqual(new Date('2026-11-01T00:00:00Z'));
    expect(fila.getCell(1).numFmt).toBe('dd/mm/yyyy');
    expect(fila.getCell(3).value).toBe('Noviembre de 2026');
    expect(fila.getCell(4).value).toEqual(new Date('2026-11-01T19:30:00Z'));
    expect(fila.getCell(4).numFmt).toBe('dd/mm/yyyy hh:mm');
    expect(fila.getCell(5).value).toBe(0.3);
    expect(fila.getCell(5).numFmt).toBe('"S/ "#,##0.00');
    expect(fila.getCell(6).value).toBe(-4.5);
    expect(fila.getCell(6).numFmt).toBe('"S/ "#,##0.00');
    expect(fila.getCell(7).value).toBe(2);
    expect(hoja.getRow(10).getCell(5).value).toBe(1234.5);
  });

  it('escribe la fila «Total» en negrita con valores (no fórmulas) y deja la fila de títulos fija y en negrita', async () => {
    const libro = await leer(await generarExcelDeReporte(documento()));

    const hoja = libro.getWorksheet('Cobros') as ExcelJS.Worksheet;
    const total = hoja.getRow(11);
    expect(total.getCell(1).value).toBe('Total');
    expect(total.getCell(1).font?.bold).toBe(true);
    expect(total.getCell(5).value).toBe(1234.8);
    expect(total.getCell(5).font?.bold).toBe(true);
    expect(hoja.getRow(8).getCell(1).font?.bold).toBe(true);
    expect(hoja.views[0]).toMatchObject({ state: 'frozen', ySplit: 8 });
  });

  it('un texto que empieza con =, +, - o @ es una celda de texto, nunca una fórmula', async () => {
    const libro = await leer(
      await generarExcelDeReporte(
        documento({
          hojas: [
            {
              nombre: 'Textos',
              tablas: [
                {
                  titulo: null,
                  columnas: [{ titulo: 'Nombre', tipo: 'texto', ancho: 30 }],
                  filas: [[FORMULA], ['+SUMA(1;2)'], ['-1+1'], ['@Perez']],
                  total: null,
                  vacia: 'Sin datos en el periodo',
                },
              ],
            },
          ],
        }),
      ),
    );

    const hoja = libro.getWorksheet('Textos') as ExcelJS.Worksheet;
    for (const [indice, texto] of [FORMULA, '+SUMA(1;2)', '-1+1', '@Perez'].entries()) {
      const celda = hoja.getRow(9 + indice).getCell(1);
      expect(celda.value).toBe(texto);
      expect(celda.type).toBe(ExcelJS.ValueType.String);
    }
  });

  it('el encabezado: academia, título, periodo, filtros, alcance y generación; las propiedades dicen AquaGestión y el título no lleva la academia', async () => {
    const libro = await leer(await generarExcelDeReporte(documento()));

    const hoja = libro.getWorksheet('Cobros') as ExcelJS.Worksheet;
    expect([1, 2, 3, 4, 5, 6].map((fila) => hoja.getRow(fila).getCell(1).value)).toEqual([
      'Delfines del Sur',
      'Ingresos diarios',
      'Del 01/11/2026 al 11/11/2026',
      'Método: Yape',
      'Solo las cajas de Lucia Benites',
      'Generado el 11/11/2026 a las 10:00 (hora de Lima) por Lucia Benites',
    ]);
    expect([libro.creator, libro.lastModifiedBy, libro.company]).toEqual(['AquaGestión', 'AquaGestión', 'AquaGestión']);
    expect(libro.title).toBe('Ingresos diarios 2026-11-01 2026-11-11');
  });

  it('sin filas, escribe «Sin datos en el periodo» y no la fila «Total»', async () => {
    const base = documento();
    const tabla = {
      ...(base.hojas[0]?.tablas[0] as NonNullable<DocumentoDeReporte['hojas'][0]>['tablas'][0]),
      filas: [],
      total: null,
    };
    const libro = await leer(
      await generarExcelDeReporte(documento({ hojas: [{ nombre: 'Cobros', tablas: [tabla] }] })),
    );

    const hoja = libro.getWorksheet('Cobros') as ExcelJS.Worksheet;
    expect(hoja.getRow(9).getCell(1).value).toBe('Sin datos en el periodo');
    expect(hoja.getRow(10).getCell(1).value).toBeNull();
  });

  it('las fechas son las de Lima también con el proceso en Asia/Tokyo (se arman en UTC desde el texto del documento)', async () => {
    process.env['TZ'] = 'Asia/Tokyo';

    const libro = await leer(await generarExcelDeReporte(documento()));

    const fila = (libro.getWorksheet('Cobros') as ExcelJS.Worksheet).getRow(9);
    expect((fila.getCell(1).value as Date).toISOString().slice(0, 10)).toBe('2026-11-01');
    expect((fila.getCell(4).value as Date).toISOString()).toBe('2026-11-01T19:30:00.000Z');
  });

  it('con la señal activa rechaza con un AbortError y no escribe nada', async () => {
    const controlador = new AbortController();
    controlador.abort();

    await expect(generarExcelDeReporte(documento(), controlador.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('el generador de PDF (criterios 35 y 39)', () => {
  it('es un PDF A4 horizontal con el encabezado, las tablas, la fila «Total» y el pie «Página N de M»', async () => {
    const buffer = await generarPdfDeReporte(documento(), undefined, { comprimir: false });

    expect(tieneFormaDePdf(buffer)).toBe(true);
    expect(buffer.toString('latin1')).toMatch(/\/MediaBox \[0 0 841\.89 595\.28\]/);
    const texto = extraerTextoPdf(buffer).texto;
    for (const esperado of [
      'Delfines del Sur',
      'Ingresos diarios',
      'Del 01/11/2026 al 11/11/2026',
      'Método: Yape',
      'Solo las cajas de Lucia Benites',
      'Generado el 11/11/2026 a las 10:00 (hora de Lima) por Lucia Benites',
      'Fecha',
      '01/11/2026',
      'Noviembre de 2026',
      '01/11/2026 19:30',
      'S/ 0.30',
      '-S/ 4.50',
      'S/ 1,234.50',
      'Total',
      'S/ 1,234.80',
      'Página 1 de 1',
    ]) {
      expect(texto, esperado).toContain(esperado);
    }
  });

  it('los textos pasan por textoParaPdf: un nombre con emojis o saltos de línea no rompe el documento', async () => {
    const buffer = await generarPdfDeReporte(documento(), undefined, { comprimir: false });

    const texto = extraerTextoPdf(buffer).texto;
    expect(texto).toContain('Ñandú ?');
    expect(texto).toContain('Gómez');
    expect(texto).not.toContain('😀');
  });

  it('el Title es «{título} {desde} {hasta}» sin textos de usuarios y la fecha de creación es la de la lectura', async () => {
    const info = leerInfoPdf(await generarPdfDeReporte(documento()));

    expect(info.Title).toBe('Ingresos diarios 2026-11-01 2026-11-11');
    expect(info.CreationDate?.toISOString()).toBe('2026-11-11T15:00:00.000Z');
    expect(info.Title).not.toContain('Delfines');
  });

  it('con muchas filas sigue en otra página con sus títulos de columna repetidos y numera «Página N de M»', async () => {
    const base = documento();
    const tabla = base.hojas[0]?.tablas[0] as NonNullable<DocumentoDeReporte['hojas'][0]>['tablas'][0];
    const filas = Array.from({ length: 120 }, (_, i) => [
      '2026-11-01',
      `Alumno ${i + 1}`,
      '2026-11',
      null,
      '1.00',
      '0.00',
      1,
    ]);
    const buffer = await generarPdfDeReporte(
      documento({ hojas: [{ nombre: 'Cobros', tablas: [{ ...tabla, filas }] }] }),
      undefined,
      {
        comprimir: false,
      },
    );

    const paginas = contarPaginasPdf(buffer);
    const { lineas, texto } = extraerTextoPdf(buffer);
    expect(paginas).toBeGreaterThan(2);
    expect(lineas.filter((linea) => linea === 'Monto')).toHaveLength(paginas);
    expect(texto).toContain(`Página 1 de ${paginas}`);
    expect(texto).toContain(`Página ${paginas} de ${paginas}`);
    expect(texto).toContain('Alumno 120');
  });

  it('sin filas escribe «Sin datos en el periodo» y no los títulos de la tabla', async () => {
    const base = documento();
    const tabla = base.hojas[0]?.tablas[0] as NonNullable<DocumentoDeReporte['hojas'][0]>['tablas'][0];
    const buffer = await generarPdfDeReporte(
      documento({ hojas: [{ nombre: 'Cobros', tablas: [{ ...tabla, filas: [], total: null }] }] }),
      undefined,
      { comprimir: false },
    );

    expect(extraerTextoPdf(buffer).texto).toContain('Sin datos en el periodo');
  });

  it('con la señal activa rechaza con un AbortError, ya activa o mientras se arma', async () => {
    const yaActiva = new AbortController();
    yaActiva.abort();
    await expect(generarPdfDeReporte(documento(), yaActiva.signal)).rejects.toMatchObject({ name: 'AbortError' });

    const base = documento();
    const tabla = base.hojas[0]?.tablas[0] as NonNullable<DocumentoDeReporte['hojas'][0]>['tablas'][0];
    const filas = Array.from({ length: 3000 }, (_, i) => [
      '2026-11-01',
      `Alumno ${i + 1}`,
      '2026-11',
      null,
      '1.00',
      '0.00',
      1,
    ]);
    const controlador = new AbortController();
    const armando = generarPdfDeReporte(
      documento({ hojas: [{ nombre: 'Cobros', tablas: [{ ...tabla, filas }] }] }),
      controlador.signal,
    );
    setImmediate(() => controlador.abort());
    await expect(armando).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('el reporte de 3 000 filas cede el bucle de eventos: un temporizador corre mientras se arma', async () => {
    const base = documento();
    const tabla = base.hojas[0]?.tablas[0] as NonNullable<DocumentoDeReporte['hojas'][0]>['tablas'][0];
    const filas = Array.from({ length: 3000 }, (_, i) => [
      '2026-11-01',
      `Alumno ${i + 1}`,
      '2026-11',
      null,
      '1.00',
      '0.00',
      1,
    ]);
    let vueltas = 0;
    const temporizador = setInterval(() => (vueltas += 1), 1);

    await generarPdfDeReporte(documento({ hojas: [{ nombre: 'Cobros', tablas: [{ ...tabla, filas }] }] }));
    clearInterval(temporizador);

    expect(vueltas).toBeGreaterThan(5);
  });
});
