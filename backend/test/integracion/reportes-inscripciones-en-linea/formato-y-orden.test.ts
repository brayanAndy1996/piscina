import { TOPE_DE_FILAS_DE_REPORTE } from '@aquagestion/contratos';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as plazos from '../../../src/modulos/reportes/exportacion/plazos';
import { enLima } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { abrirRetenedor } from '../../utilidades/planes-clases';
import { AHORA_033, codigoDe } from '../../utilidades/reportes';
import {
  abrirCaja044,
  abrirLibro044,
  type App044,
  celdasDe,
  crearApp044,
  exigirRutasDe044,
  filaDeOperacion,
  filasCon,
  imagen,
  type InscripcionSembrada,
  reporteDe,
  rutaJson,
  rutaXlsx,
  sembrarEnCantidad,
  sembrarInscripciones,
} from './utilidades';

// 044, criterios 9 (orden, tope de la pantalla y sin bloqueos) y 15 (formato del archivo). Pruebas obligatorias, no protegidas: salieron de la revisión.
vi.mock('../../../src/modulos/reportes/exportacion/plazos', async (original) => {
  const reales = await original<typeof plazos>();
  return { ...reales, enviarConPlazo: vi.fn(reales.enviarConPlazo) };
});

const NOVIEMBRE = 'desde=2026-11-01&hasta=2026-11-10';

describe('044: orden, tope de la pantalla y formato del archivo (criterios 9 y 15)', () => {
  let ctx: App044;
  let e: EscenarioPagos;
  let cookie: string;
  let academia: { academiaId: string; planId: string };
  let sembradas: InscripcionSembrada[];

  beforeAll(async () => {
    ctx = await crearApp044();
    exigirRutasDe044(ctx.app);
    e = await crearEscenarioDePagos();
    cookie = cookiesDePagos(e, AHORA_033).admin;
    academia = { academiaId: e.A.id, planId: e.plan.id };
    const dia3 = await abrirCaja044(e.A.id, e.adminA.id, '2026-11-03');
    const dia2 = await abrirCaja044(e.A.id, e.secretariaA.id, '2026-11-02');
    const caso = (apellidos: string, caja: typeof dia3, hora: string, monto: string) => ({
      nombres: 'Ana',
      apellidos,
      caja,
      monto,
      enviadoEn: enLima('2026-11-01', '20:00'),
      aprobadoEn: enLima(caja.fecha, hora),
    });
    // Sembradas en desorden: el orden es por la fecha de la caja y, dentro del día, por la hora del ingreso.
    sembradas = await sembrarInscripciones(
      academia,
      [
        { ...caso('Tercera', dia3, '09:00', '120.00'), voucher: await imagen(0), foto: await imagen(1) },
        { ...caso('Segunda', dia2, '18:00', '90.00'), voucher: await imagen(2) },
        { ...caso('Cuarta', dia3, '15:00', '45.00'), voucher: await imagen(3) },
        { ...caso('=1+1', dia2, '08:30', '100.00'), voucher: await imagen(4) },
      ],
      ctx.almacen,
    );
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const EN_ORDEN = ['=1+1', 'Segunda', 'Tercera', 'Cuarta'];

  it('criterio 9: por fecha y hora del ingreso, igual en la pantalla y en el archivo', async () => {
    const reporte = reporteDe(await ctx.http.get(rutaJson(NOVIEMBRE), cookie));
    expect(reporte.inscripciones.map((fila) => fila.alumno.apellidos)).toEqual(EN_ORDEN);

    const { hoja } = await abrirLibro044(await ctx.http.get(rutaXlsx(NOVIEMBRE), cookie));
    const filas = reporte.inscripciones.map((fila) => filaDeOperacion(hoja, fila.numeroOperacion));
    expect(filas).toEqual([...filas].sort((a, b) => a - b));
  });

  it('criterio 9: no bloquea filas ni espera a quien las tiene tomadas', async () => {
    const retenedor = await abrirRetenedor(e.A.id);
    try {
      await retenedor.consultar('SELECT id FROM pagos WHERE academia_id = $1::uuid FOR UPDATE', [e.A.id]);
      await retenedor.consultar('SELECT id FROM alumnos WHERE academia_id = $1::uuid FOR UPDATE', [e.A.id]);
      expect((await ctx.http.get(rutaJson(NOVIEMBRE), cookie)).status).toBe(200);
    } finally {
      await retenedor.liberar('ROLLBACK');
    }
  });

  it('criterio 15: nombre, una hoja, encabezado, aviso, tipos de las celdas y la fila «Total» de ese archivo', async () => {
    const respuesta = await ctx.http.get(rutaXlsx(NOVIEMBRE), cookie);
    expect(respuesta.headers.get('content-disposition')).toBe(
      'attachment; filename="academia-a-inscripciones-en-linea-2026-11-01-al-2026-11-10.xlsx"',
    );
    const { libro, hoja } = await abrirLibro044(respuesta);
    expect(libro.worksheets.map((h) => h.name)).toEqual(['Inscripciones']);

    const filas: string[][] = [];
    hoja.eachRow((_fila, numero) => filas.push(celdasDe(hoja, numero)));
    const texto = filas.map((fila) => fila.join(' | ')).join('\n');
    expect(texto).toContain('Inscripciones en línea');
    expect(texto).toContain('Del 01/11/2026 al 10/11/2026');
    expect(texto).toContain('Contiene datos personales y fotos, también de menores de edad. No lo compartas.');

    const encabezado = hoja.getRow(filasCon(hoja, 'Monto')[0]!).values as unknown[];
    const columna = (titulo: string) => encabezado.indexOf(titulo);
    const primera = hoja.getRow(filaDeOperacion(hoja, sembradas[3]!.numeroOperacion));
    expect(primera.getCell(columna('Monto')).value).toBe(100);
    expect(primera.getCell(columna('Fecha')).value).toBeInstanceOf(Date);
    const alumno = primera.getCell(columna('Alumno'));
    expect([alumno.value, alumno.formula], 'un texto que empieza con = no es una fórmula').toEqual([
      '=1+1, Ana',
      undefined,
    ]);

    const total = hoja.getRow(hoja.rowCount);
    expect(total.getCell(1).value).toBe('Total');
    expect(total.getCell(columna('Alumno')).value).toBe('4 inscripciones');
    expect(total.getCell(columna('Monto')).value).toBe(355);
  });

  it('criterio 13: cada archivo se envía con el plazo que corta a quien no recibe', async () => {
    vi.mocked(plazos.enviarConPlazo).mockClear();
    expect((await ctx.http.get(rutaXlsx(NOVIEMBRE), cookie)).status).toBe(200);
    expect(plazos.enviarConPlazo).toHaveBeenCalledWith(expect.anything(), expect.any(Buffer), plazos.PLAZO_DE_ENVIO_MS);
  });

  it('criterio 9: con más de 5 000 en pantalla, 422 con ese tope', async () => {
    const caja = await abrirCaja044(e.A.id, e.secretariaA2.id, '2026-10-05');
    await sembrarEnCantidad(academia, caja, TOPE_DE_FILAS_DE_REPORTE + 1);

    const respuesta = await ctx.http.get(rutaJson('desde=2026-10-01&hasta=2026-10-31'), cookie);

    expect([respuesta.status, codigoDe(respuesta)]).toEqual([422, 'REPORTE_DEMASIADO_GRANDE']);
    expect(respuesta.body?.['detalles']).toMatchObject({ tope: TOPE_DE_FILAS_DE_REPORTE });
  }, 60_000);
});
