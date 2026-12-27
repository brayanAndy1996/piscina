// spec: 044-reporte-inscripciones-en-linea (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { camposDelError, codigoDe } from '../../utilidades/reportes';
import {
  abrirCaja044,
  abrirLibro044,
  type App044,
  celdasDe,
  crearApp044,
  exigirRutasDe044,
  filaDeOperacion,
  filaPorNumero,
  type InscripcionSembrada,
  numerosDe,
  numerosEsperados,
  reporteDe,
  rutaJson,
  rutaXlsx,
  sembrarInscripciones,
} from './utilidades';

// Criterio 6 (crítico; D-04, D-39, D-42 punto 7, RNF-12): cada inscripción entra por la fecha de la caja en que entró el pago (el día de Lima en que se aprobó), aunque se
// haya enviado otro día; `desde` y `hasta` siguen el criterio 10 de la 033; con `TZ=UTC` y `TZ=Asia/Tokyo`, igual. Caso límite: una aprobación que cruza la medianoche
// mientras espera vale por la fecha de la caja en que quedó el ingreso. «Ahora» es el 02/01/2027 a las 10:00 de Lima.

const AHORA = new Date('2027-01-02T15:00:00.000Z');
/** El 31/12/2026 a las 22:00 en Lima, que en UTC ya es el 01/01/2027. */
const NOCHE_DE_FIN_DE_ANIO = new Date('2027-01-01T03:00:00.000Z');

describe('044: la fecha y el rango (criterio 6)', () => {
  let ctx: App044;
  let e: EscenarioPagos;
  let noviembre: InscripcionSembrada;
  let antesDeMedianoche: InscripcionSembrada;
  let despuesDeMedianoche: InscripcionSembrada;
  let cruzaEsperando: InscripcionSembrada;

  beforeAll(async () => {
    ctx = await crearApp044({ ahora: AHORA });
    e = await crearEscenarioDePagos();
    const deNoviembre = await abrirCaja044(e.A.id, e.adminA.id, '2026-11-30');
    const deDiciembre = await abrirCaja044(e.A.id, e.adminA2.id, '2026-12-31');
    const deEnero = await abrirCaja044(e.A.id, e.secretariaA.id, '2027-01-01', '00:05');
    const enviado = enLima('2026-12-31', '20:00');
    [noviembre, antesDeMedianoche, despuesDeMedianoche, cruzaEsperando] = (await sembrarInscripciones(
      { academiaId: e.A.id, planId: e.plan.id },
      [
        { caja: deNoviembre, enviadoEn: enLima('2026-11-30', '20:00'), aprobadoEn: enLima('2026-11-30', '23:59') },
        { caja: deDiciembre, enviadoEn: enviado, aprobadoEn: enLima('2026-12-31', '23:50') },
        { caja: deEnero, enviadoEn: enviado, aprobadoEn: enLima('2027-01-01', '00:10') },
        // Se verificó pasada la medianoche, pero el ingreso quedó en la caja del 31.
        { caja: deDiciembre, enviadoEn: enviado, aprobadoEn: enLima('2027-01-01', '00:00:05') },
      ],
    )) as [InscripcionSembrada, InscripcionSembrada, InscripcionSembrada, InscripcionSembrada];
  });
  beforeEach(() => {
    exigirRutasDe044(ctx.app);
    ctx.reloj.fijar(AHORA);
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const cookieEn = (instante: Date) => cookiesDePagos(e, instante).admin;
  const leer = async (consulta?: string, ahora: Date = AHORA) =>
    reporteDe(await ctx.http.get(rutaJson(consulta), cookieEn(ahora)));

  it.each(['UTC', 'Asia/Tokyo'])(
    'criterio 6: con TZ=%s, cada pago entra en el mes de su caja (no en el del envío ni en el de UTC), también en el Excel',
    async (zona) => {
      const original = process.env['TZ'];
      process.env['TZ'] = zona;
      try {
        expect(new Date(2027, 0, 1).getTimezoneOffset()).toBe(zona === 'UTC' ? 0 : -540);

        const diciembre = await leer('desde=2026-12-01&hasta=2026-12-31');
        const enero = await leer('desde=2027-01-01&hasta=2027-01-02');
        const deNoviembre = await leer('desde=2026-11-01&hasta=2026-11-30');

        expect(numerosDe(diciembre)).toEqual(numerosEsperados([antesDeMedianoche, cruzaEsperando]));
        expect(diciembre.inscripciones.map((x) => x.fecha)).toEqual(['2026-12-31', '2026-12-31']);
        expect(numerosDe(enero)).toEqual([despuesDeMedianoche.numeroOperacion]);
        const fila = filaPorNumero(enero, despuesDeMedianoche.numeroOperacion);
        expect(fila.fecha).toBe('2027-01-01');
        expect(new Date(fila.enviadoEn).toISOString()).toBe(enLima('2026-12-31', '20:00').toISOString());
        expect(fila.fechaOperacion).toBe('2026-12-31');
        expect(numerosDe(deNoviembre)).toEqual([noviembre.numeroOperacion]);

        const excel = await abrirLibro044(
          await ctx.http.get(rutaXlsx('desde=2026-12-01&hasta=2026-12-31'), cookieEn(AHORA)),
        );
        for (const s of [antesDeMedianoche, cruzaEsperando]) {
          const texto = celdasDe(excel.hoja, filaDeOperacion(excel.hoja, s.numeroOperacion)).join(' | ');
          expect(texto, 'la fecha y el envío son del 31/12').toContain('2026-12-31');
          expect(texto).not.toContain('2027-01-01');
        }
      } finally {
        if (original === undefined) delete process.env['TZ'];
        else process.env['TZ'] = original;
      }
    },
  );

  it('criterio 6: sin «desde» ni «hasta», del día 1 del mes a hoy, en Lima', async () => {
    const enEnero = await leer();
    expect([enEnero.desde, enEnero.hasta]).toEqual(['2027-01-01', '2027-01-02']);
    expect(numerosDe(enEnero)).toEqual([despuesDeMedianoche.numeroOperacion]);

    ctx.reloj.fijar(NOCHE_DE_FIN_DE_ANIO);
    const enLaNoche = await leer(undefined, NOCHE_DE_FIN_DE_ANIO);
    expect([enLaNoche.desde, enLaNoche.hasta]).toEqual(['2026-12-01', '2026-12-31']);
    expect(numerosDe(enLaNoche)).toEqual(numerosEsperados([antesDeMedianoche, cruzaEsperando]));
  });

  it.each([
    ['hasta=2027-01-03', 'hasta'],
    ['desde=2027-01-02&hasta=2027-01-01', 'desde'],
    ['desde=2026-01-02&hasta=2027-01-02', 'desde'],
    ['desde=1999-12-31', 'desde'],
    ['desde=2026-02-30', 'desde'],
    ['desde=basura', 'desde'],
    ['hasta=2027-1-1', 'hasta'],
  ])(
    'criterio 6: «%s» es 400 SOLICITUD_INVALIDA en el campo «%s», en la pantalla y en el archivo, sin leer',
    async (consulta, campo) => {
      for (const ruta of [rutaJson(consulta), rutaXlsx(consulta)]) {
        const respuesta = await ctx.http.get(ruta, cookieEn(AHORA));

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([
          400,
          'SOLICITUD_INVALIDA',
        ]);
        expect(camposDelError(respuesta), ruta).toContain(campo);
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
    },
  );

  it('criterio 6: un periodo de 12 meses justos se lee y trae los tres meses sembrados hasta hoy', async () => {
    const reporte = await leer('desde=2026-01-03&hasta=2027-01-02');

    expect(numerosDe(reporte)).toEqual(
      numerosEsperados([noviembre, antesDeMedianoche, despuesDeMedianoche, cruzaEsperando]),
    );
  });
});
