// spec: 033-reportes-dinero (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAlumnoDeCaja, HOY, type Objeto } from '../../utilidades/caja';
import { resumenDe, rutaResumen, type ResumenDelDiaApi } from '../../utilidades/caja-resumen-del-dia';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { extraerTextoPdf } from '../../utilidades/pdf';
import {
  type AppReportes,
  AHORA_033,
  crearAppReportes,
  cuerpoJson,
  diasDe,
  exigirRutasDeReportes,
  filasDe,
  ingreso,
  leerExcel,
  RANGO_DE_NOVIEMBRE,
  type ReportesSembrados,
  rutaDe,
  sembrarCajasDe,
  textoDeLaFila,
} from '../../utilidades/reportes';
import {
  comprobarExcelDeR1,
  comprobarExcelDeR2,
  comprobarExcelDeR3,
  comprobarR1,
  comprobarR2,
  comprobarR3,
  type PersonasPorId,
  personasDeEscenario,
} from '../../utilidades/reportes-comprobaciones';

// Criterio 7 e (crítico; ataque ronda 1 de 033a, F1 y F2) y criterio 21 a: la secretaria con su propio `personaId`, escrito en minúsculas, en MAYÚSCULAS o mezclado, obtiene exactamente lo mismo que sin el filtro en R1, R2 y R3, en
// JSON, Excel y PDF (salvo `filtros.personaId`, que se devuelve), incluidas las cajas que solo cerró. R1 con su `personaId` sigue cuadrando con su resumen del día. Ningún id propio da 403.
// Lecturas elegidas: (1) el sembrado es propio de este archivo y reproduce el del adversarial: una caja de S2 del 05/11 con 77.70 en efectivo, cerrada por S; una caja de S del 06/11 con 10.00 por Yape; se suman una caja de AD del 07/11
// cerrada por S (las compartidas de antes de la 030) y dos cajas de S2 y de AD que S no abrió ni cerró, que no debe ver; (2) lo que S recibe sin filtro es el modelo de referencia con `lector` = S (cajas que abrió o cerró); (3) los
// archivos se comparan por el contenido de datos (las filas con montos y la fila «Total» del Excel; las líneas del PDF que no nombran el filtro), porque la cabecera puede mostrar el filtro aplicado; (4) con el reloj fijo (11/11/2026)
// la base no cambia entre las lecturas.

const REPORTES = ['ingresos', 'ingresos-diarios', 'cierres-caja'] as const;

/** El mismo UUID con las letras alternadas en mayúsculas y minúsculas (los dígitos no cambian). */
const mezclado = (id: string): string =>
  [...id].map((letra, i) => (i % 2 === 0 ? letra.toUpperCase() : letra.toLowerCase())).join('');

describe('la secretaria con su propio personaId obtiene lo mismo que sin el filtro (criterios 7 e y 21 a)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let sembrado: ReportesSembrados['A'];
  let cookies: ReturnType<typeof cookiesDePagos>;
  let personas: PersonasPorId;
  let formas: { nombre: string; id: string }[];

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_033);
    personas = personasDeEscenario(e);
    const alumno = await crearAlumnoDeCaja(e.A.id, 'Cajera', 'Del cobro');
    const cajas = await sembrarCajasDe(e.A.id, alumno, [
      {
        clave: 'X1',
        persona: e.secretariaA2.id,
        fecha: '2026-11-05',
        abiertaA: '08:00',
        ingresos: [ingreso('77.70', 'EFECTIVO', 'MENSUALIDAD')],
        cierre: { por: e.secretariaA.id },
      },
      {
        clave: 'X2',
        persona: e.secretariaA.id,
        fecha: '2026-11-06',
        abiertaA: '08:00',
        ingresos: [ingreso('10.00', 'YAPE', 'MENSUALIDAD')],
        cierre: { por: e.secretariaA.id },
      },
      {
        clave: 'X3',
        persona: e.adminA.id,
        fecha: '2026-11-07',
        abiertaA: '08:00',
        ingresos: [ingreso('5.55', 'TRANSFERENCIA', 'INSCRIPCION')],
        egresos: ['1.00'],
        cierre: { por: e.secretariaA.id },
      },
      {
        clave: 'X4',
        persona: e.secretariaA2.id,
        fecha: '2026-11-08',
        abiertaA: '08:00',
        ingresos: [ingreso('3.33', 'EFECTIVO', 'MENSUALIDAD')],
        cierre: { por: e.adminA.id },
      },
      {
        clave: 'X5',
        persona: e.adminA.id,
        fecha: '2026-11-09',
        abiertaA: '08:00',
        ingresos: [ingreso('8.80', 'YAPE', 'MENSUALIDAD')],
        cierre: { por: e.adminA.id },
      },
    ]);
    sembrado = { academiaId: e.A.id, alumno, ...cajas, huellas: [] };
    formas = [
      { nombre: 'minúsculas', id: e.secretariaA.id.toLowerCase() },
      { nombre: 'MAYÚSCULAS', id: e.secretariaA.id.toUpperCase() },
      { nombre: 'mezclado', id: mezclado(e.secretariaA.id) },
    ];
  });
  beforeEach(() => {
    exigirRutasDeReportes(ctx.app);
    ctx.reloj.fijar(AHORA_033);
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const delaS = () => ({ desde: '2026-11-01', hasta: HOY, lector: e.secretariaA.id });
  const conPersona = (id: string) => `${RANGO_DE_NOVIEMBRE}&personaId=${id}`;
  const sinFiltros = (cuerpo: Objeto | null): Objeto => ({ ...(cuerpo as Objeto), filtros: null });

  /** Del Excel, lo que son datos: las filas con algún monto y la fila «Total», por hoja. */
  async function datosDelExcel(cuerpo: Buffer): Promise<Record<string, string[]>> {
    const libro = await leerExcel(cuerpo);
    return Object.fromEntries(
      libro.worksheets.map((hoja) => [
        hoja.name,
        filasDe(hoja)
          .filter(
            (fila) =>
              fila.celdas.some((celda) => typeof celda.valor === 'number') ||
              fila.celdas.some((celda) => typeof celda.valor === 'string' && /^\s*total\s*$/i.test(celda.valor)),
          )
          .map(textoDeLaFila),
      ]),
    );
  }

  /** Del PDF, las líneas que no hablan del filtro aplicado (ni lo nombran con el id). */
  const lineasDelPdf = (archivo: Buffer, id: string): string[] =>
    extraerTextoPdf(archivo)
      .texto.split('\n')
      .map((linea) => linea.trim())
      .filter((linea) => linea !== '' && !/persona/i.test(linea) && !linea.toLowerCase().includes(id.toLowerCase()));

  it('el escenario es válido: S ve tres cajas (una abierta por S2 y otra por AD que solo cerró), y hay cajas de S2 y de AD que no debe ver', () => {
    const suyas = Object.values(sembrado.cajas)
      .filter((caja) => caja.abiertaPor === e.secretariaA.id || caja.cerradaPor === e.secretariaA.id)
      .map((caja) => caja.clave);

    expect(suyas.sort()).toEqual(['X1', 'X2', 'X3']);
    expect(Object.keys(sembrado.cajas).sort()).toEqual(['X1', 'X2', 'X3', 'X4', 'X5']);
  });

  it('criterio 7 e: sin filtro, R1 de S da 93.25 y R3 lista sus 3 cajas (referencia de las demás pruebas)', async () => {
    const r1 = cuerpoJson(await ctx.http.get(rutaDe('ingresos', undefined, RANGO_DE_NOVIEMBRE), cookies.secretaria));
    const r3 = cuerpoJson(
      await ctx.http.get(rutaDe('cierres-caja', undefined, RANGO_DE_NOVIEMBRE), cookies.secretaria),
    );

    expect((r1['ingresos'] as Objeto)['total']).toMatchObject({
      efectivo: '77.70',
      yape: '10.00',
      transferencia: '5.55',
      total: '93.25',
    });
    expect((r3['cajas'] as Objeto[]).map((caja) => caja['id'])).toEqual(
      ['X1', 'X2', 'X3'].map((clave) => sembrado.cajas[clave]?.id),
    );
  });

  describe('JSON', () => {
    it.each(REPORTES)(
      'criterio 7 e: %s con su propio personaId, en minúsculas, MAYÚSCULAS o mezclado, da 200 y lo mismo que sin el filtro (también las cajas que solo cerró)',
      async (reporte) => {
        const sin = await ctx.http.get(rutaDe(reporte, undefined, RANGO_DE_NOVIEMBRE), cookies.secretaria);
        expect(sin.status, sin.texto.slice(0, 200)).toBe(200);

        for (const forma of formas) {
          const con = await ctx.http.get(rutaDe(reporte, undefined, conPersona(forma.id)), cookies.secretaria);

          expect(con.status, `${reporte} con personaId en ${forma.nombre}: ${con.texto.slice(0, 200)}`).toBe(200);
          expect(sinFiltros(con.body), `${reporte} con personaId en ${forma.nombre}`).toEqual(sinFiltros(sin.body));
          expect(
            String(((con.body as Objeto)['filtros'] as Objeto)['personaId']).toLowerCase(),
            `${reporte}: filtros.personaId se sigue devolviendo`,
          ).toBe(e.secretariaA.id.toLowerCase());
        }
      },
    );

    it('criterio 7 e: con su propio personaId (en las tres formas), R1, R2 y R3 coinciden con el modelo de las cajas que S abrió o cerró', async () => {
      for (const forma of formas) {
        const r1 = await ctx.http.get(rutaDe('ingresos', undefined, conPersona(forma.id)), cookies.secretaria);
        const r2 = await ctx.http.get(rutaDe('ingresos-diarios', undefined, conPersona(forma.id)), cookies.secretaria);
        const r3 = await ctx.http.get(rutaDe('cierres-caja', undefined, conPersona(forma.id)), cookies.secretaria);

        comprobarR1(cuerpoJson(r1), sembrado, delaS(), 'SU_CAJA');
        comprobarR2(cuerpoJson(r2), sembrado, delaS(), 'SU_CAJA', personas);
        comprobarR3(cuerpoJson(r3), sembrado, delaS(), 'SU_CAJA', personas);
      }
    });

    it('criterio 7 e: R1 del 05/11 con su propio personaId da 77.70 (la caja de S2 que S cerró), no 0.00', async () => {
      for (const forma of formas) {
        const r1 = cuerpoJson(
          await ctx.http.get(
            rutaDe('ingresos', undefined, `desde=2026-11-05&hasta=2026-11-05&personaId=${forma.id}`),
            cookies.secretaria,
          ),
        );

        expect(((r1['ingresos'] as Objeto)['total'] as Objeto)['total'], `personaId en ${forma.nombre}`).toBe('77.70');
      }
    });
  });

  describe('criterio 21 a: R1 con su propio personaId cuadra con su resumen del día', () => {
    it('cada día de R1 con personaId propio (en las tres formas) es igual a totales.ingresos del resumen del día de S, por método', async () => {
      const dias = diasDe('2026-11-01', HOY);
      const delDia = new Map<string, ResumenDelDiaApi>();
      for (const dia of dias) delDia.set(dia, resumenDe(await ctx.http.get(rutaResumen(dia), cookies.secretaria)));

      for (const forma of formas) {
        const r1 = cuerpoJson(
          await ctx.http.get(rutaDe('ingresos', undefined, conPersona(forma.id)), cookies.secretaria),
        );

        const porDia = r1['porDia'] as Objeto[];
        expect(porDia.map((fila) => fila['fecha'])).toEqual(dias);
        for (const fila of porDia) {
          const resumen = delDia.get(String(fila['fecha'])) as ResumenDelDiaApi;
          expect(
            {
              efectivo: fila['efectivo'],
              yape: fila['yape'],
              transferencia: fila['transferencia'],
            },
            `R1 del ${String(fila['fecha'])} con personaId en ${forma.nombre} contra el resumen del día`,
          ).toEqual(resumen.totales.ingresos);
        }
      }
    });
  });

  describe('Excel y PDF', () => {
    it.each(REPORTES)(
      'criterio 7 e: el Excel de %s con su propio personaId (en las tres formas) tiene los mismos datos que sin el filtro y coincide con el JSON',
      async (reporte) => {
        const sin = await ctx.http.get(rutaDe(reporte, 'xlsx', RANGO_DE_NOVIEMBRE), cookies.secretaria);
        expect(sin.status, sin.texto.slice(0, 200)).toBe(200);
        const datosSin = await datosDelExcel(sin.cuerpo);

        for (const forma of formas) {
          ctx.reiniciarContadores();
          const archivo = await ctx.http.get(rutaDe(reporte, 'xlsx', conPersona(forma.id)), cookies.secretaria);
          expect(
            archivo.status,
            `${reporte}.xlsx con personaId en ${forma.nombre}: ${archivo.texto.slice(0, 200)}`,
          ).toBe(200);

          expect(await datosDelExcel(archivo.cuerpo), `${reporte}.xlsx con personaId en ${forma.nombre}`).toEqual(
            datosSin,
          );
          const json = cuerpoJson(
            await ctx.http.get(rutaDe(reporte, undefined, conPersona(forma.id)), cookies.secretaria),
          );
          const libro = await leerExcel(archivo.cuerpo);
          if (reporte === 'ingresos') comprobarExcelDeR1(libro, json);
          if (reporte === 'ingresos-diarios') comprobarExcelDeR2(libro, json);
          if (reporte === 'cierres-caja') comprobarExcelDeR3(libro, json);
        }
      },
    );

    it.each(REPORTES)(
      'criterio 7 e: el PDF de %s con su propio personaId (en las tres formas) dice lo mismo que sin el filtro',
      async (reporte) => {
        const sin = await ctx.http.get(rutaDe(reporte, 'pdf', RANGO_DE_NOVIEMBRE), cookies.secretaria);
        expect(sin.status, sin.texto.slice(0, 200)).toBe(200);

        for (const forma of formas) {
          ctx.reiniciarContadores();
          const archivo = await ctx.http.get(rutaDe(reporte, 'pdf', conPersona(forma.id)), cookies.secretaria);
          expect(
            archivo.status,
            `${reporte}.pdf con personaId en ${forma.nombre}: ${archivo.texto.slice(0, 200)}`,
          ).toBe(200);

          expect(lineasDelPdf(archivo.cuerpo, forma.id), `${reporte}.pdf con personaId en ${forma.nombre}`).toEqual(
            lineasDelPdf(sin.cuerpo, forma.id),
          );
        }
      },
    );
  });

  describe('ningún id propio da 403', () => {
    it('criterio 7 e: ni en minúsculas, ni en MAYÚSCULAS, ni mezclado, en los tres reportes y en sus archivos', async () => {
      for (const reporte of REPORTES) {
        for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
          for (const forma of formas) {
            ctx.reiniciarContadores();
            const respuesta = await ctx.http.get(rutaDe(reporte, formato, conPersona(forma.id)), cookies.secretaria);

            expect(
              respuesta.status,
              `${reporte} ${formato ?? 'json'} con personaId en ${forma.nombre}: ${respuesta.texto.slice(0, 200)}`,
            ).toBe(200);
          }
        }
      }
    });
  });
});
