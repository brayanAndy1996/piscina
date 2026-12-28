// spec: 035-asistencia-entrenadores, criterio 27 (pruebas de quien implementó, no protegidas): el Excel y el PDF de R6 salen de la respuesta de la pantalla, con sus hojas, su encabezado, el límite de 5 000 y el nombre del archivo.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type ExcelJS from 'exceljs';
import { ejecutarComo } from '../../utilidades/base-datos';
import { extraerTextoPdf } from '../../utilidades/pdf';
import { type AppReportes, codigoDe, crearAppReportes, filasDe, hojaDe, leerExcel } from '../../utilidades/reportes';
import { en, enLima, type Escenario035, LUNES, LUNES_SIGUIENTE, prepararEscenario, crearClase } from './utilidades';
import {
  abrirCaja035,
  cuerpoDe,
  type RespuestaR6,
  RUTA_R6_PDF,
  RUTA_R6_XLSX,
  rutaR6,
  sembrarDictada,
  sembrarFaltaDe,
  sembrarParticularDe016,
  sembrarReemplazo,
} from './utilidades-consultar';

const AHORA = enLima('2027-03-18', '10:00');
const AVISO = 'Control de puntualidad. No calcula pagos.';
const RESULTADOS = { DICTADA: 'Dictada', REEMPLAZO: 'Reemplazo', FALTA: 'Falta' } as const;

/** Los valores de las filas que siguen a la fila de títulos cuya primera celda es `primerTitulo`, hasta la primera fila vacía. */
function tablaDe(hoja: ExcelJS.Worksheet, primerTitulo: string, columnas: number): unknown[][] {
  let desde = 0;
  hoja.eachRow((fila, numero) => {
    if (desde === 0 && fila.getCell(1).value === primerTitulo) desde = numero + 1;
  });
  expect(desde, `la hoja «${hoja.name}» tiene la tabla de «${primerTitulo}»`).toBeGreaterThan(0);
  const filas: unknown[][] = [];
  for (let numero = desde; numero <= hoja.rowCount; numero += 1) {
    const fila = hoja.getRow(numero);
    const celdas = Array.from({ length: columnas }, (_, indice) => {
      const valor = fila.getCell(indice + 1).value;
      return valor instanceof Date ? valor.toISOString().slice(0, 10) : (valor ?? null);
    });
    if (celdas.every((celda) => celda === null)) break;
    filas.push(celdas);
  }
  return filas;
}

const textoDeHoja = (hoja: ExcelJS.Worksheet): string =>
  filasDe(hoja)
    .flatMap((fila) => fila.celdas.map((celda) => (typeof celda.valor === 'string' ? celda.valor : '')))
    .join('\n');

describe('R6 en Excel y PDF (criterio 27)', () => {
  let ctx: AppReportes;
  let esc: Escenario035;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA });
  });
  beforeEach(async () => {
    esc = await prepararEscenario(ctx);
    ctx.reloj.fijar(AHORA);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const cookie = () => en(ctx, esc, AHORA).secretaria;
  const leer = (ruta: string, deQuien: string) => ctx.http.get(ruta, deQuien);
  it('las hojas «Por entrenador» (con «Total») y «Registros» dicen lo mismo que el JSON, con el aviso en el encabezado', async () => {
    await sembrarFaltaDe(esc.c1, LUNES);
    await sembrarReemplazo(esc, esc.c1, LUNES, esc.e2);
    await sembrarDictada(esc, esc.c2, LUNES, { llegada: '18:20', tarde: true });
    await sembrarFaltaDe(esc.c3, LUNES);
    await sembrarDictada(esc, esc.c1, LUNES_SIGUIENTE, { motivo: 'Olvidó el celular' });
    await abrirCaja035(esc);
    await sembrarParticularDe016(esc, esc.e2.id, LUNES_SIGUIENTE, '08:00');
    ctx.reloj.fijar(AHORA);
    const json = await cuerpoDe<RespuestaR6>(leer, rutaR6(), cookie());
    expect(json.registros).toHaveLength(5);

    const archivo = await ctx.http.get(RUTA_R6_XLSX, cookie());
    expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
    const libro = await leerExcel(archivo.cuerpo);

    expect(libro.worksheets.map((hoja) => hoja.name)).toEqual(['Por entrenador', 'Registros']);
    for (const hoja of libro.worksheets) expect(textoDeHoja(hoja), hoja.name).toContain(AVISO);
    const t = json.totales;
    expect(tablaDe(hojaDe(libro, 'Por entrenador'), 'Apellidos', 8)).toEqual([
      ...json.porEntrenador.map((f) => [
        f.entrenador.apellidos,
        f.entrenador.nombres,
        f.dictadas,
        f.reemplazos,
        f.tardanzas,
        f.faltas,
        f.faltasReemplazadas,
        f.particulares,
      ]),
      ['Total', null, t.dictadas, t.reemplazos, t.tardanzas, t.faltas, t.faltasReemplazadas, t.particulares],
    ]);
    const persona = (p: { nombres: string; apellidos: string } | null) =>
      p === null ? null : `${p.nombres} ${p.apellidos}`;
    expect(tablaDe(hojaDe(libro, 'Registros'), 'Fecha', 9)).toEqual(
      json.registros.map((r) => [
        r.fecha,
        `${r.horaInicio} a ${r.horaFin}`,
        'Básico',
        persona(r.entrenador),
        RESULTADOS[r.resultado as keyof typeof RESULTADOS],
        r.horaLlegada,
        r.estadoLlegada === null ? null : r.estadoLlegada === 'TARDE' ? 'Tarde' : 'Puntual',
        r.metodo === null ? null : r.metodo === 'QR' ? 'Código QR' : 'Manual',
        persona(r.reemplazadoPor),
      ]),
    );
  });

  it('el PDF lleva el aviso y los dos apartados, y los archivos se llaman por el reporte y el periodo, sin el entrenador', async () => {
    await sembrarDictada(esc, esc.c1, LUNES);
    ctx.reloj.fijar(AHORA);
    const nombre = `${esc.A.nombreCorto}-asistencia-entrenadores-2027-03-01-al-2027-03-18`;

    for (const consulta of ['', `?entrenadorId=${esc.e1.id}`]) {
      for (const [ruta, extension] of [
        [RUTA_R6_XLSX, 'xlsx'],
        [RUTA_R6_PDF, 'pdf'],
      ] as const) {
        const archivo = await ctx.http.get(`${ruta}${consulta}`, cookie());

        expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
        expect(archivo.headers.get('content-disposition')).toBe(`attachment; filename="${nombre}.${extension}"`);
        if (extension === 'pdf') {
          const { texto } = extraerTextoPdf(archivo.cuerpo);
          expect(texto).toContain(AVISO);
          expect(texto).toContain('Por entrenador');
          expect(texto).toContain('Registros');
        }
      }
    }
  });

  it('con 5 000 registros responde 200 y con 5 001, 422 REPORTE_DEMASIADO_GRANDE en las tres rutas; filtrando, sale', async () => {
    const clases: string[] = [];
    for (let indice = 0; indice < 14; indice += 1) {
      const hora = `${String(6 + indice).padStart(2, '0')}:00`;
      clases.push((await crearClase(esc.A.id, esc.e1.id, hora, { dia: 2, activo: false })).id);
    }
    const sembrar = (entrenadorId: string, ids: readonly string[], limite: number) =>
      ejecutarComo(
        'propietario',
        `INSERT INTO faltas_entrenador (academia_id, entrenador_id, clase_id, fecha, hora_inicio, hora_fin, registrada_en)
         SELECT $1::uuid, $2::uuid, c, d::date, '07:00', '08:00', $3::timestamptz
           FROM unnest($4::uuid[]) c CROSS JOIN generate_series(date '2026-03-19', date '2027-03-18', interval '1 day') d
          ORDER BY d, c LIMIT $5::int`,
        [esc.A.id, entrenadorId, AHORA, ids, limite],
        { academiaId: esc.A.id },
      );
    const rango = 'desde=2026-03-19&hasta=2027-03-18';
    await sembrar(esc.e1.id, clases, 5000);
    ctx.reloj.fijar(AHORA);

    const lleno = await cuerpoDe<RespuestaR6>(leer, rutaR6(`?${rango}`), cookie());
    expect(lleno.registros).toHaveLength(5000);
    expect(lleno.totales.faltas).toBe(5000);

    await sembrar(esc.e2.id, [(await crearClase(esc.A.id, esc.e2.id, '20:00', { dia: 3, activo: false })).id], 1);

    for (const ruta of [rutaR6(), RUTA_R6_XLSX, RUTA_R6_PDF]) {
      const respuesta = await ctx.http.get(`${ruta}?${rango}`, cookie());
      expect([respuesta.status, codigoDe(respuesta)], ruta).toEqual([422, 'REPORTE_DEMASIADO_GRANDE']);
      expect(respuesta.headers.get('content-disposition'), ruta).toBeNull();
    }
    const filtrado = await cuerpoDe<RespuestaR6>(leer, rutaR6(`?${rango}&entrenadorId=${esc.e2.id}`), cookie());
    expect(filtrado.registros).toHaveLength(1);
  });
});
