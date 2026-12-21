// spec: 033-reportes-dinero (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HOY, type Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { extraerTextoPdf } from '../../utilidades/pdf';
import {
  type AppReportes,
  AHORA_033,
  cajasVisibles,
  codigoDe,
  crearAppReportes,
  cuerpoJson,
  exigirRutasDeReportes,
  leerExcel,
  RANGO_DE_NOVIEMBRE,
  type ReportesSembrados,
  rutaDe,
  sembrarReportes,
  textoDelLibro,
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

// Criterio 7 (crítico; 2.1 «Parcial (su caja)», D-39 punto 6, D-42 punto 2): la secretaria solo ve su caja en R1, R2 y R3. Con cajas de S, S2 y AD en el rango, cada una con ingresos, egresos y cierre:
//   a) S solo recibe cifras y filas de las cajas que abrió o cerró; nada de S2 ni de AD (tampoco un ajuste de AD que corrige una caja de S: está en la caja de AD);
//   b) sin `personaId`, el resultado es el de sus cajas; con `personaId` igual a su propio id, el mismo;
//   c) con `personaId` de S2, de AD, de B o inventado (con forma de UUID), 403 SIN_PERMISO antes de leer, el mismo para todos;
//   d) lo mismo vale para `/xlsx` y `/pdf`: el archivo de S no tiene datos de otra persona.
// Lecturas elegidas: (1) lo que S debe recibir es el modelo de referencia de `utilidades/reportes.ts` con `lector` = S (las cajas que abrió o cerró); en el sembrado ninguna caja de otra persona la cierra S, así que son las que abrió
// (la segunda del 09/11 la cerró AD, y sigue siendo de S); (2) «antes de leer» se mide con las transacciones `REPEATABLE READ` que abre la API; (3) el archivo de S se lee con el generador real: el Excel con `exceljs` (comparado con el JSON
// de la misma consulta) y el PDF con la utilidad de la 006b; (4) AD con `personaId` de S recibe lo mismo que S: son las cajas de esa persona.

describe('la secretaria solo ve su caja en R1, R2 y R3 (criterio 7)', () => {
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
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const delaS = () => ({ desde: '2026-11-01', hasta: HOY, lector: e.secretariaA.id });
  const sinFiltros = (cuerpo: Objeto | null): Objeto => ({ ...(cuerpo as Objeto), filtros: null });

  it('el escenario es válido: S tiene cuatro cajas en el rango (una cerrada por AD), y hay cajas de S2 y de AD que ella no debe ver', () => {
    const suyas = cajasVisibles(sembrado.A, delaS()).map((caja) => caja.clave);
    const todas = cajasVisibles(sembrado.A, { desde: '2026-11-01', hasta: HOY }).map((caja) => caja.clave);

    expect(suyas.sort()).toEqual(['S', 'S1', 'S1b', 'S1c']);
    expect(todas.length).toBeGreaterThan(suyas.length);
    expect(todas).toEqual(expect.arrayContaining(['AD1', 'AD2', 'S2c', 'S2d']));
  });

  describe('a) y b) lo que recibe S', () => {
    it('criterio 7 a: R1, R2 y R3 de S traen solo cifras y filas de las cajas que abrió: nada de S2, nada de AD ni de sus ajustes', async () => {
      const r1 = await ctx.http.get(rutaDe('ingresos', undefined, RANGO_DE_NOVIEMBRE), cookies.secretaria);
      const r2 = await ctx.http.get(rutaDe('ingresos-diarios', undefined, RANGO_DE_NOVIEMBRE), cookies.secretaria);
      const r3 = await ctx.http.get(rutaDe('cierres-caja', undefined, RANGO_DE_NOVIEMBRE), cookies.secretaria);

      comprobarR1(cuerpoJson(r1), sembrado.A, delaS(), 'SU_CAJA');
      comprobarR2(cuerpoJson(r2), sembrado.A, delaS(), 'SU_CAJA', personas);
      comprobarR3(cuerpoJson(r3), sembrado.A, delaS(), 'SU_CAJA', personas);
    });

    it('criterio 7 a: el ajuste de AD que corrige una caja de S está en la caja de AD: S no lo ve en ningún reporte, y la caja de S conserva sus montos y su diferencia originales', async () => {
      const r1 = cuerpoJson(await ctx.http.get(rutaDe('ingresos', undefined, RANGO_DE_NOVIEMBRE), cookies.secretaria));
      const r2 = cuerpoJson(
        await ctx.http.get(rutaDe('ingresos-diarios', undefined, RANGO_DE_NOVIEMBRE), cookies.secretaria),
      );
      const r3 = cuerpoJson(
        await ctx.http.get(rutaDe('cierres-caja', undefined, RANGO_DE_NOVIEMBRE), cookies.secretaria),
      );

      const ajuste = ((r1['ingresos'] as Objeto)['porConcepto'] as Objeto[]).find(
        (fila) => fila['concepto'] === 'AJUSTE',
      );
      expect(ajuste, 'R1 siempre trae la fila AJUSTE').toMatchObject({ total: '0.00', cantidad: 0 });
      expect(
        ((r1['egresos'] as Objeto)['porConcepto'] as Objeto[]).filter(
          (fila) => fila['concepto'] === 'AJUSTE' && Number(fila['cantidad']) > 0,
        ),
      ).toEqual([]);
      expect((r2['cobros'] as Objeto[]).map((cobro) => cobro['concepto'])).not.toContain('AJUSTE');
      const deLaCajaCorregida = (r3['cajas'] as Objeto[]).find(
        (caja) => caja['id'] === sembrado.A.cajas['S1']?.id,
      ) as Objeto;
      expect(deLaCajaCorregida, 'la caja de S del 04/11 sigue en su R3').toBeDefined();
      expect(deLaCajaCorregida['cierre']).toMatchObject({
        montoDeclarado: '125.10',
        diferencia: '0.00',
        resultado: 'CUADRA',
      });
      expect(deLaCajaCorregida['ingresos']).toEqual({ efectivo: '30.10', yape: '20.20', transferencia: '0.00' });
    });

    it('criterio 7 a: ningún reporte de S nombra a S2 ni a AD como persona de una fila (AD solo aparece como quien cerró la segunda caja del 09/11)', async () => {
      const textos = [
        (await ctx.http.get(rutaDe('ingresos', undefined, RANGO_DE_NOVIEMBRE), cookies.secretaria)).texto,
        (await ctx.http.get(rutaDe('ingresos-diarios', undefined, RANGO_DE_NOVIEMBRE), cookies.secretaria)).texto,
      ];

      for (const texto of textos) {
        for (const huella of [
          e.secretariaA2.id,
          e.secretariaA2.dni,
          e.adminA.id,
          e.adminA.dni,
          'Marta',
          'Huaman',
          'Rosa',
          'Alvarez',
          'Pedro',
        ]) {
          expect(texto, `una huella (${huella}) de otra persona en el reporte de S`).not.toContain(huella);
        }
      }
    });

    it('criterio 7 b: con personaId igual a su propio id, S recibe exactamente lo mismo que sin personaId, en los tres reportes', async () => {
      for (const reporte of ['ingresos', 'ingresos-diarios', 'cierres-caja']) {
        const sin = await ctx.http.get(rutaDe(reporte, undefined, RANGO_DE_NOVIEMBRE), cookies.secretaria);
        const con = await ctx.http.get(
          rutaDe(reporte, undefined, `${RANGO_DE_NOVIEMBRE}&personaId=${e.secretariaA.id}`),
          cookies.secretaria,
        );

        expect(con.status, `${reporte}: ${con.texto.slice(0, 200)}`).toBe(200);
        expect(sinFiltros(con.body), reporte).toEqual(sinFiltros(sin.body));
      }
    });

    it('criterio 7 a: la segunda secretaria de A ve solo sus dos cajas (una cerrada por AD y una de ayer que sigue abierta), no las de S', async () => {
      const r3 = cuerpoJson(
        await ctx.http.get(rutaDe('cierres-caja', undefined, RANGO_DE_NOVIEMBRE), cookies.secretaria2),
      );

      expect((r3['cajas'] as Objeto[]).map((caja) => caja['id'])).toEqual([
        sembrado.A.cajas['S2c']?.id,
        sembrado.A.cajas['S2d']?.id,
      ]);
      comprobarR3(r3, sembrado.A, { desde: '2026-11-01', hasta: HOY, lector: e.secretariaA2.id }, 'SU_CAJA', personas);
    });
  });

  describe('c) personaId de otra persona', () => {
    it('criterio 7 c: personaId de S2, de AD, del otro AD, de una persona de B o inventado responde 403 SIN_PERMISO, el mismo para todos y antes de leer, en los tres reportes y en sus archivos', async () => {
      const ajenos = [
        e.secretariaA2.id,
        e.adminA.id,
        e.adminA2.id,
        e.adminB.id,
        e.secretariaB.id,
        '5c1e4a3b-0a65-4d7e-9f0c-2b8f6b6f1a11',
      ];
      for (const reporte of ['ingresos', 'ingresos-diarios', 'cierres-caja']) {
        for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
          const respuestas = [];
          for (const personaId of ajenos) {
            respuestas.push(
              await ctx.http.get(
                rutaDe(reporte, formato, `${RANGO_DE_NOVIEMBRE}&personaId=${personaId}`),
                cookies.secretaria,
              ),
            );
          }

          for (const respuesta of respuestas) {
            expect(
              [respuesta.status, codigoDe(respuesta)],
              `${reporte} ${formato ?? ''}: ${respuesta.texto.slice(0, 200)}`,
            ).toEqual([403, 'SIN_PERMISO']);
            expect(respuesta.cacheControl).toBe('no-store');
            expect(respuesta.headers.get('content-disposition')).toBeNull();
            expect(respuesta.body, 'el mismo cuerpo para todos: no dice si la persona existe').toEqual(
              respuestas[0]?.body,
            );
          }
        }
      }
      expect(ctx.lecturasAbiertas(), 'un 403 no lee nada').toBe(0);
    });
  });

  describe('administrador con personaId', () => {
    it('criterio 7 b: AD con personaId de S, de S2 o el suyo recibe, en los tres reportes, solo las cajas de esa persona (con sus ajustes si es AD)', async () => {
      for (const persona of [e.secretariaA, e.secretariaA2, e.adminA]) {
        const f = { desde: '2026-11-01', hasta: HOY, persona: persona.id };
        const r1 = await ctx.http.get(
          rutaDe('ingresos', undefined, `${RANGO_DE_NOVIEMBRE}&personaId=${persona.id}`),
          cookies.admin,
        );
        const r2 = await ctx.http.get(
          rutaDe('ingresos-diarios', undefined, `${RANGO_DE_NOVIEMBRE}&personaId=${persona.id}`),
          cookies.admin,
        );
        const r3 = await ctx.http.get(
          rutaDe('cierres-caja', undefined, `${RANGO_DE_NOVIEMBRE}&personaId=${persona.id}`),
          cookies.admin,
        );

        comprobarR1(cuerpoJson(r1), sembrado.A, f, 'TODO');
        comprobarR2(cuerpoJson(r2), sembrado.A, f, 'TODO', personas);
        comprobarR3(cuerpoJson(r3), sembrado.A, f, 'TODO', personas);
      }
    });

    it('criterio 7 b: AD con personaId de S recibe, en cifras y filas, lo mismo que S (salvo el alcance y los filtros que se ven en la cabecera)', async () => {
      for (const reporte of ['ingresos', 'ingresos-diarios', 'cierres-caja']) {
        const deS = cuerpoJson(await ctx.http.get(rutaDe(reporte, undefined, RANGO_DE_NOVIEMBRE), cookies.secretaria));
        const deAdmin = cuerpoJson(
          await ctx.http.get(
            rutaDe(reporte, undefined, `${RANGO_DE_NOVIEMBRE}&personaId=${e.secretariaA.id}`),
            cookies.admin,
          ),
        );

        expect({ ...deAdmin, alcance: null, filtros: null }, reporte).toEqual({ ...deS, alcance: null, filtros: null });
      }
    });
  });

  describe('d) los archivos de S', () => {
    it('criterio 7 d: el Excel de S coincide con el JSON de S (solo sus cajas) en los tres reportes, sin ningún dato de S2 ni de AD', async () => {
      for (const reporte of ['ingresos', 'ingresos-diarios', 'cierres-caja'] as const) {
        const json = cuerpoJson(await ctx.http.get(rutaDe(reporte, undefined, RANGO_DE_NOVIEMBRE), cookies.secretaria));
        const archivo = await ctx.http.get(rutaDe(reporte, 'xlsx', RANGO_DE_NOVIEMBRE), cookies.secretaria);

        expect(archivo.status, `${reporte}: ${archivo.texto.slice(0, 200)}`).toBe(200);
        const libro = await leerExcel(archivo.cuerpo);
        if (reporte === 'ingresos') comprobarExcelDeR1(libro, json);
        if (reporte === 'ingresos-diarios') comprobarExcelDeR2(libro, json);
        if (reporte === 'cierres-caja') comprobarExcelDeR3(libro, json);
        const texto = textoDelLibro(libro);
        for (const huella of ['Marta', 'Huaman', 'Pedro', 'Ibarra', e.secretariaA2.dni, e.adminA.dni])
          expect(texto, `${reporte}.xlsx de S: ${huella}`).not.toContain(huella);
        if (reporte !== 'cierres-caja')
          for (const huella of ['Rosa', 'Alvarez'])
            expect(texto, `${reporte}.xlsx de S: ${huella}`).not.toContain(huella);
        expect(texto, `${reporte}.xlsx: el aviso del alcance`).toContain('Solo las cajas de Lucia Benites');
      }
    });

    it('criterio 7 d: el PDF de S no nombra a S2, ni a AD en R1 y R2, y dice de quién son las cajas', async () => {
      for (const reporte of ['ingresos', 'ingresos-diarios', 'cierres-caja']) {
        const archivo = await ctx.http.get(rutaDe(reporte, 'pdf', RANGO_DE_NOVIEMBRE), cookies.secretaria);

        expect(archivo.status, `${reporte}: ${archivo.texto.slice(0, 200)}`).toBe(200);
        const texto = extraerTextoPdf(archivo.cuerpo).texto;
        for (const huella of ['Marta', 'Huaman', 'Pedro', 'Ibarra', e.secretariaA2.dni, e.adminA.dni])
          expect(texto, `${reporte}.pdf de S: ${huella}`).not.toContain(huella);
        if (reporte !== 'cierres-caja')
          for (const huella of ['Rosa', 'Alvarez'])
            expect(texto, `${reporte}.pdf de S: ${huella}`).not.toContain(huella);
        expect(texto, `${reporte}.pdf: el aviso del alcance`).toContain('Solo las cajas de Lucia Benites');
      }
    });
  });
});
